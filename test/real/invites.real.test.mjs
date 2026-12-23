import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { test } from "node:test";
import { createInvite } from "../../dist/invites.js";
import { isolatedDatabase, testDatabaseUrl } from "../helpers/database.mjs";
import { loopbackUrl } from "./stack.mjs";

// bipe#231: personal invites and invite pairs through the running API (dist/server.js over HTTP), with sessions of real
// MAS 1.26.0 and Synapse v1.162.0 (test/real/up.sh). The other files here call the modules directly; this one checks
// who may do what. Synthetic accounts only. Assertions never print a password, token, PIN or invite code.

const SYNAPSE = loopbackUrl("BIPE_REAL_SYNAPSE_URL");
const MAS = loopbackUrl("BIPE_REAL_MAS_URL");
const PIN = "49382615";
const QUOTA = 2;
// Every secret that the test makes or receives. No log may hold one.
const secrets = [];
const keep = (...values) => { secrets.push(...values.filter(Boolean)); return values[0]; };

async function freePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Starts the built API on the test's own schema. Only the settings below reach it. */
async function startApi(t, db) {
  const { rows: [{ schema }] } = await db.query("SELECT current_schema() AS schema");
  const database = testDatabaseUrl(process.env.BIPE_TEST_DATABASE_URL);
  database.search = `?options=${encodeURIComponent(`-c search_path=${schema}`)}`;
  const port = await freePort();
  const child = spawn(process.execPath, ["dist/server.js"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH, PORT: String(port), DATABASE_URL: database.href,
      SERVER_NAME: process.env.BIPE_REAL_SERVER_NAME ?? "bipe.test",
      SYNAPSE_URL: SYNAPSE, MAS_URL: MAS, MAS_ADMIN_URL: loopbackUrl("BIPE_REAL_MAS_ADMIN_URL"),
      MAS_CLIENT_ID: process.env.BIPE_REAL_MAS_CLIENT_ID, MAS_CLIENT_SECRET: process.env.BIPE_REAL_MAS_CLIENT_SECRET,
      APP_ATTEST_ENVIRONMENT: "production", APP_ATTEST_APP_IDS: "TESTTEAM01.chat.bipe.test",
      SIGNUP_ATTEST_REQUIRED: "false", SIGNUP_TERMS_REQUIRED: "false", SIGNUP_INVITE_REQUIRED: "true",
      INVITES_PER_USER: String(QUOTA), CVM_REFRESH: "false",
      BIPE_INTERNAL_SECRET: keep(randomBytes(32).toString("hex")), BIPE_PIN_PEPPER: keep(randomBytes(32).toString("hex")),
      // Nothing listens there: the API must not call the public site from a test.
      PUBLIC_SITE_URL: "http://127.0.0.1:9", PUBLIC_API_URL: `http://127.0.0.1:${port}`,
    },
  });
  let log = "";
  child.stdout.on("data", (chunk) => { log += chunk; });
  child.stderr.on("data", (chunk) => { log += chunk; });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const stop = async () => {
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    await exited;
    clearTimeout(timer);
  };
  // node:test runs `after` hooks in order: isolatedDatabase drops the schema first. The test stops the API itself, and
  // this hook only covers a failed test.
  t.after(stop);
  for (let i = 0; !log.includes("bipe-api listening on"); i += 1) {
    assert.ok(i < 150 && child.exitCode === null, `the API did not start (exit code ${child.exitCode})`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  let caller = 0;
  const call = async (method, path, { token, body } = {}) => {
    caller += 1;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      // One address per call: the per-address limits are not what this test checks.
      headers: { "x-forwarded-for": `10.0.0.${caller}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { call, stop, log: () => log };
}

async function matrixLogin(made) {
  const res = await fetch(`${MAS}/_matrix/client/v3/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "m.login.password", identifier: { type: "m.id.user", user: made.user_id }, password: made.password, initial_device_display_name: "bipe#231 invites" }),
  });
  assert.equal(res.status, 200, "compatibility login");
  const session = await res.json();
  return keep(session.access_token, session.refresh_token);
}

const refused = (answer, status, error, what) => {
  assert.equal(answer.status, status, what);
  assert.equal(answer.body.error, error, what);
};

test("invites and invite pairs through the API: only the owner of a live session acts on its own invites", { timeout: 180000 }, async (t) => {
  const db = await isolatedDatabase(t);
  const api = await startApi(t, db);
  const signUp = async (code) => {
    const answer = await api.call("POST", "/v1/signup", { body: { invite_code: code, pin: PIN } });
    if (answer.status === 201) keep(answer.body.password, answer.body.recovery_token);
    return answer;
  };
  const newcomer = async (code) => {
    const answer = await signUp(code);
    assert.equal(answer.status, 201, "sign-up with an invite");
    return { id: answer.body.user_id, password: answer.body.password, token: await matrixLogin(answer.body) };
  };
  const staffCode = async () => keep((await createInvite(db, 1, 30, "real-stack")).code);
  const invite = async (person) => {
    const answer = await api.call("POST", "/v1/me/invites", { token: person.token });
    assert.equal(answer.status, 201, "a new personal invite");
    keep(answer.body.code);
    return answer.body;
  };
  const listed = async (person) => {
    const answer = await api.call("GET", "/v1/me/invites", { token: person.token });
    assert.equal(answer.status, 200);
    return answer.body;
  };
  const pairs = async (person) => {
    const answer = await api.call("GET", "/v1/me/invite-connections", { token: person.token });
    assert.equal(answer.status, 200);
    // An invite pair says who invited whom. It never says that somebody confirmed an identity.
    assert.deepEqual(Object.keys(answer.body), ["user_ids"]);
    return answer.body.user_ids;
  };

  // No session, or a token that MAS did not issue: nothing.
  for (const token of [undefined, "mct_not_a_real_token_000000"]) {
    for (const [method, path] of [["GET", "/v1/me/invites"], ["POST", "/v1/me/invites"], ["GET", "/v1/me/invite-connections"], ["DELETE", "/v1/me/invites/1"]]) {
      refused(await api.call(method, path, { token }), 401, "unauthorized", `${method} ${path} without a valid session`);
    }
  }
  refused(await signUp(undefined), 403, "invite_invalid", "sign-up stays invite-only (ADR 0072)");

  const ana = await newcomer(await staffCode());
  const stranger = await newcomer(await staffCode());

  // The pair: ana invites bia, and the code works once.
  const forBia = await invite(ana);
  assert.equal((await api.call("GET", `/v1/invites/${forBia.code}`)).body.valid, true);
  const bia = await newcomer(forBia.code);
  assert.equal((await api.call("GET", `/v1/invites/${forBia.code}`)).body.valid, false, "a used code is no longer valid");
  refused(await signUp(forBia.code), 403, "invite_invalid", "a used code makes no second account");
  const used = (await listed(ana)).invites.find((i) => i.id === forBia.id);
  assert.equal(used.status, "used");
  assert.equal(used.joined_user_id, bia.id);
  assert.deepEqual(await pairs(ana), [bia.id]);
  assert.deepEqual(await pairs(bia), [ana.id]);
  assert.deepEqual(await pairs(stranger), [], "an account with a staff invite has no pair");

  // Another account, the invited one included, cannot see, name or revoke the invite.
  const pending = await invite(ana);
  for (const other of [bia, stranger]) {
    assert.ok(!(await listed(other)).invites.some((i) => i.id === pending.id));
    refused(await api.call("DELETE", `/v1/me/invites/${pending.id}`, { token: other.token }), 404, "not_found", "revoke another account's invite");
    refused(await api.call("PUT", `/v1/me/invites/${pending.id}`, { token: other.token, body: { name: "x" } }), 404, "not_found", "name another account's invite");
  }
  const mine = await listed(ana);
  const still = mine.invites.find((i) => i.id === pending.id);
  assert.equal(still.status, "pending");
  assert.equal(still.name, undefined);
  assert.ok(mine.invites.every((i) => !("code" in i)), "the list never returns a code");

  // A used and a pending invite fill the quota. A revoked one gives its slot back, and its code is dead.
  assert.equal(mine.quota, QUOTA);
  assert.equal(mine.available, 0);
  refused(await api.call("POST", "/v1/me/invites", { token: ana.token }), 403, "invite_quota_exhausted", "over the quota");
  assert.equal((await api.call("DELETE", `/v1/me/invites/${pending.id}`, { token: ana.token })).status, 204);
  refused(await signUp(pending.code), 403, "invite_invalid", "a revoked code makes no account");
  refused(await api.call("DELETE", `/v1/me/invites/${forBia.id}`, { token: ana.token }), 404, "not_found", "a used invite cannot be revoked");
  assert.equal((await listed(ana)).available, 1);

  // A session that ended in MAS gives no access. The API has not seen this token, so its 60-second cache has no entry.
  const ended = await matrixLogin({ user_id: bia.id, password: bia.password });
  const logout = await fetch(`${MAS}/_matrix/client/v3/logout`, { method: "POST", headers: { authorization: `Bearer ${ended}` } });
  assert.equal(logout.status, 200);
  refused(await api.call("GET", "/v1/me/invites", { token: ended }), 401, "unauthorized", "an ended session");

  await api.stop();
  const file = process.env.BIPE_REAL_COMPOSE;
  const envFile = process.env.BIPE_REAL_COMPOSE_ENV;
  assert.ok(file && envFile, "BIPE_REAL_COMPOSE is not set. Run test/real/up.sh first.");
  const containers = execFileSync("docker", ["compose", "-f", file, "--env-file", envFile, "logs", "--no-color"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  assert.ok(secrets.length > 10);
  for (const [name, text] of [["API", api.log()], ["container", containers]]) {
    const leaked = secrets.filter((s) => text.includes(s)).length;
    assert.equal(leaked, 0, `${leaked} secret value(s) found in the ${name} log`);
  }
});
