// Shared by the real stack tests (bipe#231): the addresses of the disposable stack that test/real/up.sh starts.
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The URL in an environment variable. Refuses everything that is not on this machine. */
export function loopbackUrl(name) {
  const raw = process.env[name];
  let url;
  try { url = new URL(raw); } catch { throw new Error(`${name} is not set. Run test/real/up.sh first.`); }
  if (!LOOPBACK.has(url.hostname) || process.env.NODE_ENV === "production") throw new Error(`${name} must be a loopback URL. Public and production stacks are refused.`);
  return url.href.replace(/\/$/, "");
}
