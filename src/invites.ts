import { createHash, randomInt } from "node:crypto";
import type pg from "pg";
import type { Db } from "./db.js";
import { ApiError } from "./errors.js";
import { extractInviteCode } from "./registry.js";

// Unambiguous uppercase alphabet: no 0/O, 1/I/L.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function newInviteCode(): string {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

// Rule: bipe-shared/registries/invite-codes.json, through the generated reference implementation.
export { extractInviteCode };

/** Hash of a code already normalised by extractInviteCode (or created by newInviteCode). */
export function inviteHash(code: string): string {
  return createHash("sha256").update(code.replace(/-/g, "")).digest("hex");
}

export async function createInvite(db: Db, uses: number, days: number, note?: string): Promise<{ id: number; code: string }> {
  const code = newInviteCode();
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO invites (code_hash, uses_left, expires_at, note) VALUES ($1, $2, now() + make_interval(days => $3), $4) RETURNING id",
    [inviteHash(code), uses, days, note ?? null],
  );
  return { id: Number(rows[0]!.id), code };
}

export const inviteUrl = (siteUrl: string, code: string) => `${siteUrl.replace(/\/$/, "")}/convite/${code}`;

/** Takes one use. Returns the invite id, or null when the code is unknown, used up, expired or revoked. */
export async function takeInviteUse(db: Db, text: string): Promise<number | null> {
  const code = extractInviteCode(text);
  if (!code) return null;
  const { rows } = await db.query<{ id: string }>(
    `UPDATE invites SET uses_left = uses_left - 1, used_at = now()
     WHERE code_hash = $1 AND uses_left > 0 AND expires_at > now() AND revoked_at IS NULL
     RETURNING id`,
    [inviteHash(code)],
  );
  return rows[0] ? Number(rows[0].id) : null;
}

export async function returnInviteUse(db: Db, inviteId: number): Promise<void> {
  await db.query("UPDATE invites SET uses_left = uses_left + 1, used_at = NULL WHERE id = $1", [inviteId]);
}

// Personal invites: single use, 7 days, revocable while pending ("Throttle" in the Growth document in Starlings).
const PERSONAL_INVITE_DAYS = 7;

/** An expiry date as the invite page and the link preview show it: day and month in words, Brasília time. */
export const inviteExpiryLabel = (d: Date) =>
  new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(d);

type InviteStatus = "pending" | "used" | "expired" | "revoked";

interface InviteRow {
  id: string;
  name: string | null;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  used_at: Date | null;
  joined_user_id: string | null;
  joined_at: Date | null;
}

export interface InvitePolicy {
  perUser: number;
  respawnDays: number;
}

const DAY_MS = 86_400_000;

/** When an invite gives its slot back, or null when it holds none. Pending: at expiry. Used: respawnDays after the join. */
function slotReleaseAt(row: InviteRow, now: Date, respawnDays: number): Date | null {
  const status = statusOf(row, now);
  if (status === "pending") return row.expires_at;
  const usedAt = row.joined_at ?? row.used_at;
  if (status === "used" && usedAt) {
    const release = new Date(usedAt.getTime() + respawnDays * DAY_MS);
    return release > now ? release : null;
  }
  return null;
}

function statusOf(row: InviteRow, now: Date): InviteStatus {
  // A company sign-up uses the invite without a joined account (bipe#513); so does an invitee who deleted the account.
  if (row.joined_user_id || row.used_at) return "used";
  if (row.revoked_at) return "revoked";
  return row.expires_at > now ? "pending" : "expired";
}

async function quotaOf(db: Db | pg.PoolClient, userId: string, base: number): Promise<number> {
  const { rows } = await db.query<{ extra: number }>("SELECT extra FROM invite_grants WHERE user_id = $1", [userId]);
  return base + (rows[0]?.extra ?? 0);
}

// Pending invites hold a slot until they expire or are revoked. Used invites hold it for respawnDays after the use.
async function slotsTaken(db: Db | pg.PoolClient, userId: string, respawnDays: number): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM invites i
     WHERE i.created_by = $1
       AND (EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id AND s.created_at > now() - make_interval(days => $2))
            OR i.used_at > now() - make_interval(days => $2)
            OR (i.revoked_at IS NULL AND i.expires_at > now() AND i.used_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id)))`,
    [userId, respawnDays],
  );
  return Number(rows[0]?.n ?? 0);
}

export async function myInvites(db: Db, userId: string, policy: InvitePolicy) {
  const { rows } = await db.query<InviteRow>(
    `SELECT i.id, i.name, i.created_at, i.expires_at, i.revoked_at, i.used_at, s.user_id AS joined_user_id, s.created_at AS joined_at
     FROM invites i LEFT JOIN signups s ON s.invite_id = i.id
     WHERE i.created_by = $1 ORDER BY i.created_at DESC LIMIT 200`,
    [userId],
  );
  const quota = await quotaOf(db, userId, policy.perUser);
  const now = new Date();
  const releases = rows.map((r) => slotReleaseAt(r, now, policy.respawnDays)).filter((d): d is Date => d !== null);
  const invites = rows.map((r) => {
    const status = statusOf(r, now);
    return {
      id: String(r.id),
      status,
      created_at: r.created_at.toISOString(),
      expires_at: r.expires_at.toISOString(),
      ...(status === "used" && r.joined_user_id ? { joined_user_id: r.joined_user_id } : {}),
      ...(r.name ? { name: r.name } : {}),
    };
  });
  const available = Math.max(0, quota - releases.length);
  // Only useful when nothing is available: the next moment a slot comes back.
  const next = available === 0 && releases.length > 0 ? new Date(Math.min(...releases.map((d) => d.getTime()))) : null;
  return { quota, available, ...(next ? { next_available_at: next.toISOString() } : {}), invites };
}

export async function createPersonalInvite(db: Db, userId: string, policy: InvitePolicy, siteUrl: string) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // One creation at a time per user, so two requests cannot both take the last slot.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId]);
    if ((await slotsTaken(client, userId, policy.respawnDays)) >= (await quotaOf(client, userId, policy.perUser))) {
      throw new ApiError("invite_quota_exhausted");
    }
    const code = newInviteCode();
    const { rows } = await client.query<{ id: string; expires_at: Date }>(
      `INSERT INTO invites (code_hash, uses_left, expires_at, created_by)
       VALUES ($1, 1, now() + make_interval(days => $2), $3) RETURNING id, expires_at`,
      [inviteHash(code), PERSONAL_INVITE_DAYS, userId],
    );
    await client.query("COMMIT");
    const row = rows[0]!;
    return {
      id: String(row.id),
      code,
      url: inviteUrl(siteUrl, code),
      expires_at: row.expires_at.toISOString(),
    };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Revokes a pending invite of the caller. Used, expired and foreign invites are not_found. */
export async function revokePersonalInvite(db: Db, userId: string, inviteId: string): Promise<void> {
  if (!/^[0-9]{1,18}$/.test(inviteId)) throw new ApiError("not_found");
  const { rowCount } = await db.query(
    `UPDATE invites i SET revoked_at = now()
     WHERE i.id = $1 AND i.created_by = $2 AND i.revoked_at IS NULL AND i.expires_at > now() AND i.used_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id)`,
    [inviteId, userId],
  );
  if (rowCount !== 1) throw new ApiError("not_found");
}

/** Names one of the caller's invites, any status. A blank name removes it. Foreign invites are not_found. */
export async function nameInvite(db: Db, userId: string, inviteId: string, name: string): Promise<void> {
  if (!/^[0-9]{1,18}$/.test(inviteId)) throw new ApiError("not_found");
  const trimmed = name.trim();
  const { rowCount } = await db.query("UPDATE invites SET name = $3 WHERE id = $1 AND created_by = $2", [
    inviteId,
    userId,
    trimmed === "" ? null : trimmed,
  ]);
  if (rowCount !== 1) throw new ApiError("not_found");
}

/** Validity, the expiry and, for a personal invite, the inviter's handle. Never says why a code is invalid. */
export async function previewInvite(db: Db, text: string) {
  const code = extractInviteCode(text);
  if (!code) return { valid: false };
  const { rows } = await db.query<{ handle: string | null; expires_at: Date }>(
    `SELECT h.handle, i.expires_at FROM invites i LEFT JOIN handles h ON h.user_id = i.created_by
     WHERE i.code_hash = $1 AND i.uses_left > 0 AND i.expires_at > now() AND i.revoked_at IS NULL`,
    [inviteHash(code)],
  );
  const row = rows[0];
  if (!row) return { valid: false };
  return { valid: true, ...(row.handle ? { inviter_handle: row.handle } : {}), expires_at: row.expires_at.toISOString() };
}

/** The user who created an invite, or null for admin invites. */
export async function inviterOf(db: Db, inviteId: number): Promise<string | null> {
  const { rows } = await db.query<{ created_by: string | null }>("SELECT created_by FROM invites WHERE id = $1", [inviteId]);
  return rows[0]?.created_by ?? null;
}

export async function grantInvites(db: Db, userId: string, extra: number): Promise<void> {
  await db.query(
    `INSERT INTO invite_grants (user_id, extra) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET extra = invite_grants.extra + EXCLUDED.extra`,
    [userId, extra],
  );
}

/** Revokes every pending invite a user created. For abuse handling. */
export async function revokeAllOf(db: Db, userId: string): Promise<number> {
  const { rowCount } = await db.query(
    `UPDATE invites i SET revoked_at = now()
     WHERE i.created_by = $1 AND i.revoked_at IS NULL AND i.expires_at > now() AND i.used_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id)`,
    [userId],
  );
  return rowCount ?? 0;
}

/** The caller's invite pairs (ADR 0034): people the caller invited who joined, and the caller's own inviter. */
export async function inviteConnections(db: Db, userId: string) {
  // ADR 0138 rule 2: a company account is never an invite pair with the personal account that made it (bipe#513).
  const { rows } = await db.query<{ user_id: string }>(
    `SELECT s.user_id FROM invites i JOIN signups s ON s.invite_id = i.id WHERE i.created_by = $1 AND s.account_type <> 'company'
     UNION
     SELECT i.created_by AS user_id FROM signups s JOIN invites i ON i.id = s.invite_id
     WHERE s.user_id = $1 AND i.created_by IS NOT NULL AND s.account_type <> 'company'
     LIMIT 1000`,
    [userId],
  );
  return { user_ids: rows.map((r) => r.user_id).filter((id) => id !== userId) };
}

/**
 * Inviters ranked by joins, for growth strategy (the Growth document in Starlings). sent: personal invites created.
 * joined: people who signed up with them. downstream: everyone in the invite tree below the user.
 * Only inviters on `serverName`: the old proseio.com.br accounts stay out of the report.
 */
export interface InviterStats {
  user_id: string;
  handle: string | null;
  sent: number;
  joined: number;
  rate_pct: number | null;
  downstream: number;
  depth: number;
  last_join: Date | null;
}

export async function inviterReport(db: Db, limit: number, serverName: string): Promise<InviterStats[]> {
  const { rows } = await db.query<InviterStats>(
    `WITH RECURSIVE edges AS (
       SELECT i.created_by AS inviter, s.user_id AS invitee
       FROM invites i JOIN signups s ON s.invite_id = i.id WHERE i.created_by IS NOT NULL AND s.account_type <> 'company'
     ), tree AS (
       SELECT inviter AS root, invitee, 1 AS depth FROM edges
       UNION ALL
       SELECT t.root, e.invitee, t.depth + 1 FROM tree t JOIN edges e ON e.inviter = t.invitee WHERE t.depth < 50
     ), sent AS (
       SELECT i.created_by AS user_id, count(*)::int AS sent, count(s.user_id)::int AS joined, max(s.created_at) AS last_join
       FROM invites i LEFT JOIN signups s ON s.invite_id = i.id AND s.account_type <> 'company' WHERE i.created_by LIKE '%:' || $2 GROUP BY 1
     ), down AS (
       SELECT root AS user_id, count(DISTINCT invitee)::int AS downstream, max(depth)::int AS depth FROM tree GROUP BY 1
     )
     SELECT s.user_id, h.handle, s.sent, s.joined,
            CASE WHEN s.sent > 0 THEN round(100.0 * s.joined / s.sent)::int END AS rate_pct,
            coalesce(d.downstream, 0) AS downstream, coalesce(d.depth, 0) AS depth, s.last_join
     FROM sent s LEFT JOIN down d USING (user_id) LEFT JOIN handles h USING (user_id)
     ORDER BY s.joined DESC, downstream DESC, s.sent DESC LIMIT $1`,
    [limit, serverName],
  );
  return rows;
}

/**
 * Deletes invites nobody used, 90 days after they expired or were revoked (bipe#402, mz 9 November 2026).
 * A used invite stays while the account it brought in exists: the first-contact rule and the growth report
 * read who invited whom, and account deletion clears the inviter.
 */
export async function pruneUnusedInvites(db: Db): Promise<number> {
  const { rowCount } = await db.query(
    `DELETE FROM invites i
     WHERE COALESCE(LEAST(i.expires_at, i.revoked_at), i.expires_at) < now() - make_interval(days => $1)
       AND NOT EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM waitlist w WHERE w.invite_id = i.id)`,
    [UNUSED_INVITE_KEEP_DAYS],
  );
  return rowCount ?? 0;
}
const UNUSED_INVITE_KEEP_DAYS = 90;
