import { LIST_TYPES, listVersion, loadStoredLists, newestList, publishList } from "./signed-lists.js";
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import pg from "pg";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import { MatrixAuth, StaffGate } from "./auth.js";
import { loadConfig } from "./config.js";
import { migrate, openDb } from "./db.js";
import { ApiError } from "./errors.js";
import { availability, claimHandleMove, handleChanges, lookup, myHandle, pruneHandleChanges, pruneHandleHolds, pruneHandleMoves, removeHandle, resolve, setHandle, startHandleMove } from "./handles.js";
import { createPersonalInvite, inviteConnections, inviterReport, myInvites, nameInvite, previewInvite, pruneUnusedInvites, revokePersonalInvite } from "./invites.js";
import { Mas } from "./mas.js";
import { betaLogin } from "./beta-login.js";
import { RateLimiter } from "./ratelimit.js";
import { SignupLimits } from "./signup-limits.js";
import { newChallenge } from "./attest.js";
import { refreshKeyAttestationStatus } from "./key-attest.js";
import { passwordOnce, registerDeviceKey } from "./device-keys.js";
import { checkInternal, mayInvite, POLICIES, policyOf, setPolicy } from "./messaging.js";
import { Reach } from "./reach.js";
import { ReachTiers, reachSettings } from "./reach-tiers.js";
import { AttestationBody, checkAttestation, forgetSignupReplay, pruneSignupReplays, replaySignup, signup } from "./signup.js";
import { requireOwnerDevice } from "./business-seats.js";
import { forgetChat } from "./business-chats.js";
import { isMemberId, RecoverySealer, retireMembers, sameAccount } from "./business-members.js";
import { checkTermsVersion, recordTerms } from "./terms.js";
import { recordAgeSignal } from "./age.js";
import { blockMove, getDiscovery, loadPhoneKeys, LOOKUP_MAX_PER_REQUEST, lookupContacts, myPhone, PhoneHasher, pruneLapsedLinks, rekeyPhones, runPhoneMoves, setDiscovery, unlinkPhone } from "./phones.js";
import { joinWaitlist, pruneWaitlist, WaitlistBody } from "./waitlist.js";
import { countEvent, ExperimentEventBody } from "./experiments.js";
import { addDomain, checkDomain, createClaim, getClaim, proveControl, runScan, withdrawClaim } from "./business.js";
import { loadPinnedCertificates } from "./cms.js";
import { loadIcpBrasilRoots } from "./ecnpj.js";
import { ecnpjProof } from "./schemes-br.js";
import { createGovbrChallenge, GOVBR_PDF_MAX_BYTES, pruneGovbrChallenges, submitGovbrDocument } from "./govbr.js";
import { ProfileFacts } from "./profile-facts.js";
import { Theft } from "./theft.js";
import { deletePhoto, myProfile, publicPhoto, publicProfile, saveProfile, setPhoto } from "./profiles.js";
import { appString, accountRules, assistantRules, legalRules, profileRules } from "./registry.js";
import { accountStatus, cancelRecovery, claimRecovery, confirmRecoveryEmail, moveToDeviceFirst, redeemToken, removeEmail, requestRecoveryEmail, rotateRecoveryToken, setEmail, setPin, startPinReset, verifyEmail, verifyPin, type AccountDeps } from "./accounts.js";
import { Mailer } from "./mailer.js";
import { PinHasher, SECRET_PATTERN, secretHash } from "./secrets.js";
import { Growth, growthNumbers } from "./growth.js";
import { Visits } from "./visits.js";
import { researchRoutes } from "./research/routes.js";
import { finishWebLink, Geo, signOutDevice, signOutOtherDevices, signOutWebLinks } from "./weblink.js";
import { staffGrowth } from "./staff-report.js";
import { pruneKeychainMoves, recordKeychainMove } from "./transfer.js";
import { cancelDeletion, DELETION_TICK_MS, pruneDeletions, requestDeletion, runDueDeletions, type DeletionDeps } from "./deletion.js";
import { pruneDeletionLog } from "./deletion-log.js";
import { deleteLocalMedia, SynapseAdmin } from "./synapse-admin.js";
import { CAPACITY_SAMPLE_PATH, CapacitySample, capacityReport, checkAlerts, pruneCapacity, recordSample } from "./capacity.js";
import { accountCount, businessReport, experimentsReport, StaffReports, waitlistReport } from "./staff-reports.js";
import { exportData } from "./export.js";
import { Badges } from "./badges.js";
import { BrandMarks } from "./brand-marks.js";
import { BODY_MAX_BYTES, getBugReport, listBugReports, pruneBugReports, readBugReportFile, submitBugReport, type BugReportDeps } from "./bug-reports.js";
import { Intake, verifyIntakeSignature } from "./intake.js";
import { SupportBot } from "./support.js";
import { NewsBot } from "./news.js";
import { langFromHeader, UserLanguages } from "./user-language.js";
import { startCvmRefresh } from "./cvm.js";
import { currentBanner } from "./banner.js";
import { groupLinkPreviewHtml, invitePreviewHtml } from "./invite-preview.js";
import { GroupLinks, MatrixGroupRooms, pruneGroupLinks } from "./group-links.js";
import { MEDIA_ID, VoiceMedia } from "./voice-media.js";
import { type DevicePushDeps, pushToDevices } from "./device-push.js";
import { NOTIFY_PATH, relayNotify } from "./push-filter.js";
import { getWorkHours, setWorkHours } from "./work-hours.js";
import { getNotificationPrefs, pushJoin, setNotificationPrefs } from "./notification-prefs.js";
import { APP_IDS, finishWebFlow, isProvider, linkAccount, Links, type LinkDeps, newNonce, pruneLinks, recoverWithLink, startWebFlow, unlinkAccount, type Provider } from "./links.js";
import { agendaHousekeeping } from "./agenda.js";
import { mayMessage, stoppedBusinesses } from "./business-stops.js";
import { refreshBusyImports } from "./agenda-calendars.js";
import { businessPushes, runBusinessPushes } from "./business-pushes.js";
import { orderHousekeeping } from "./orders.js";
import { assistantFacts, oneAssistant } from "./assistants.js";
import { handleMcp, MCP_MAX_BODY_BYTES } from "./mcp.js";
import { FeedReportForm, pruneFeedReports, reportAlert, reportPost } from "./feed-reports.js";
import { FeedPostBody, feedOfRoom, MyFeedBody, myFeed, setMyFeed, type FeedRoomState, type FeedStatus, feedPageHtml, feedRss, postPageHtml, postUrl, publicFeedJson, publish, readFeed, readPost, removeOwnPost } from "./feeds.js";
import { SiteChromeCache } from "./site-chrome.js";
import { queueHousekeeping } from "./queue.js";
import { quoteHousekeeping } from "./quotes.js";
import { businessRoutes, CATALOG_PHOTO_PATH } from "./business-routes.js";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { login, logout, pageOf, PROPOSTA_COOKIE, PROPOSTA_COOKIE_PATH, PropostaBeaconBody, PropostaLoginBody, propostaReport, prunePropostaLog, recordVisit, referrerOrigin, sendSummaries, sessionVisitor, SESSION_DAYS } from "./proposta.js";

const config = loadConfig();
const db = openDb(config.DATABASE_URL);
await migrate(db);
const mas = new Mas(config);
const auth = new MatrixAuth(config);
const staff = new StaffGate(auth, mas);
const phoneKeys = loadPhoneKeys(config.BIPE_PHONE_KEY_DIR, config.PHONE_HMAC_SECRET);
const phoneHasher = new PhoneHasher(phoneKeys.current);
if (phoneKeys.current && phoneKeys.previous && phoneKeys.current !== phoneKeys.previous) {
  const { rekeyed, dropped } = await rekeyPhones(db, phoneHasher, new PhoneHasher(phoneKeys.previous));
  console.log(`phone keys: ${rekeyed} rekeyed, ${dropped} dropped`);
}
const invitePolicy = { perUser: config.INVITES_PER_USER, respawnDays: config.INVITE_RESPAWN_DAYS };
const growth = new Growth(db, { secret: config.BIPE_GROWTH_HMAC_SECRET, synapseUrl: config.SYNAPSE_DATABASE_URL, serverName: config.SERVER_NAME, skipUsers: [config.SUPPORT_USER_ID, config.NEWS_USER_ID, config.GROUPS_USER_ID] });
const news = new NewsBot(db, config);
// ADR 0298, bipe#1567: the app's language from Accept-Language; a change renames the user's news room.
const languages = new UserLanguages(db, (userId, lang) => news.relabel(userId, lang));
// First-contact outcomes (bipe#845): off without BIPE_GROWTH_HMAC_SECRET; reports need SYNAPSE_DATABASE_URL.
const reach = new Reach(db, { secret: config.BIPE_GROWTH_HMAC_SECRET, synapseUrl: config.SYNAPSE_DATABASE_URL, serverName: config.SERVER_NAME });
// Synapse admin API (account deletion, voice audio expiry, device pushes). Null without SYNAPSE_ADMIN_TOKEN.
const synapseAdmin = config.SYNAPSE_ADMIN_TOKEN ? new SynapseAdmin(config.SYNAPSE_URL, config.SYNAPSE_ADMIN_TOKEN) : null;
// Content-free pushes to an account's devices (approval nudge bipe#628, recovery alerts bipe#171, join pushes bipe#967).
const devicePush: DevicePushDeps = { pushers: synapseAdmin ? (userId: string) => synapseAdmin.pushers(userId) : null, sygnalUrl: config.SYGNAL_URL ?? null };
console.log(`device push: ${devicePush.pushers && devicePush.sygnalUrl ? "on" : "off (no SYNAPSE_ADMIN_TOKEN or SYGNAL_URL)"}`);
const badges = new Badges(db, { keyDir: config.BIPE_BADGE_KEY_DIR, synapseUrl: config.SYNAPSE_DATABASE_URL });
// Group links (ADR 0184, bipe#744): the groups service account invites people who have the link. Off without its token.
const groupLinks = new GroupLinks({
  db,
  rooms: config.GROUPS_ACCESS_TOKEN ? new MatrixGroupRooms(config.SYNAPSE_URL, config.GROUPS_ACCESS_TOKEN, config.GROUPS_USER_ID) : null,
  verified: async (userId) => (await badges.forUser(userId)).status === 200,
  siteUrl: config.PUBLIC_SITE_URL,
  joined: (creatorId, roomId) => void pushJoin(db, devicePush, creatorId, "group_link_joined", { bipe_room_id: roomId }),
});
const accounts: AccountDeps = { db, mas, config, pins: new PinHasher(config.BIPE_PIN_PEPPER), mailer: new Mailer(config), growth, news, push: devicePush, groupLinks };
const linkDeps: LinkDeps = { ...accounts, links: new Links(config) };
const visits = new Visits(config.UMAMI_DATABASE_URL, config.UMAMI_WEBSITE_ID);
const geo = new Geo(config.GEOIP_CITY_DB);
const staffReports = new StaffReports(db, config.SYNAPSE_DATABASE_URL, visits);
const theft = new Theft(db, mas, badges, config.SERVER_NAME);

/** The owner-only account routes: on a company account, only an owner device (ADR 0251 point 11). */
async function ownerOf(c: Context): Promise<string> {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  await requireOwnerDevice({ db, mas }, userId, deviceId);
  return userId;
}
const profileFacts = new ProfileFacts(db, { secret: config.BIPE_GROWTH_HMAC_SECRET, synapseUrl: config.SYNAPSE_DATABASE_URL, serverName: config.SERVER_NAME });
const intake = new Intake(db, config.STARLINGS_INTAKE_URL, config.STARLINGS_APP_INTAKE_KEY);
const support = new SupportBot(db, config, intake);
const bugReports: BugReportDeps = { db, intake, dir: config.BUG_REPORTS_DIR, publicApiUrl: config.PUBLIC_API_URL, support };
console.log(`badges: ${badges.state}`);
// Reach tiers and the first-contact budget (bipe#851). Budgets and thresholds: REACH_* in the environment.
const reachTiers = new ReachTiers(db, reach, reachSettings(config), (id) => badges.verifiedBrand(id));
console.log(`first-contact budget: ${reachTiers.state}`);
const siteChrome = new SiteChromeCache(config.PUBLIC_SITE_URL);
const brandMarks = new BrandMarks(db, (id) => badges.verifiedBrand(id), config.PUBLIC_SITE_URL);
console.log(`problem reports: stored; starlings intake: ${intake.enabled ? "on" : "off (no STARLINGS_APP_INTAKE_KEY)"}`);
console.log(`visit report: ${visits.enabled ? "on" : "off (no UMAMI_DATABASE_URL)"}`);
console.log(`growth events: ${growth.enabled ? (growth.synapseEnabled ? "api and synapse" : "api only (no SYNAPSE_DATABASE_URL)") : "off (no BIPE_GROWTH_HMAC_SECRET)"}`);
console.log(`first-contact outcomes: ${reach.state}`);
console.log(`support bot: ${support.enabled ? "on" : "off (no SUPPORT_ACCESS_TOKEN or SUPPORT_STORE_PASSPHRASE)"}`);
console.log(`news bot: ${news.enabled ? "on" : "off (no NEWS_ACCESS_TOKEN or NEWS_STORE_PASSPHRASE)"}`);
console.log(`group links: ${groupLinks.state}`);
console.log(`cvm register: ${config.CVM_REFRESH ? "daily refresh on" : "off (CVM_REFRESH=false)"}`);
console.log(`pin pepper: ${config.BIPE_PIN_PEPPER ? "set" : "NOT SET (PIN routes answer internal)"}; outgoing email: ${accounts.mailer.enabled ? "on" : "off"}`);
console.log(`strategic page summaries: ${config.PROPOSTA_NOTIFY_EMAIL && accounts.mailer.enabled ? "on" : "off (no PROPOSTA_NOTIFY_EMAIL or no email)"}`);
console.log(`linked recovery: ${JSON.stringify(linkDeps.links.providers().providers)}`);

const limits = {
  signup: new SignupLimits(config.SIGNUP_MAX_PER_HOUR),
  signupResume: new RateLimiter(30, 3_600_000),
  terms: new RateLimiter(10, 3_600_000),
  age: new RateLimiter(10, 3_600_000),
  availability: new RateLimiter(60, 60_000),
  lookup: new RateLimiter(30, 60_000),
  resolve: new RateLimiter(120, 60_000),
  // Per device (bipe-chat/bipe#646, security.md O7): one device cannot use the whole budget of its user.
  lookupDevice: new RateLimiter(20, 60_000),
  resolveDevice: new RateLimiter(80, 60_000),
  contactsLookupDevice: new RateLimiter(20, 3_600_000),
  handleChanges: new RateLimiter(60, 60_000),
  profileFacts: new RateLimiter(60, 60_000),
  theftMarks: new RateLimiter(120, 60_000),
  theftAction: new RateLimiter(10, 60_000),
  setHandle: new RateLimiter(10, 3_600_000),
  invitePreview: new RateLimiter(30, 60_000),
  invitePreviewHead: new RateLimiter(60, 60_000),
  inviteCreate: new RateLimiter(20, 3_600_000),
  contactsLookup: new RateLimiter(30, 3_600_000),
  attestChallenge: new RateLimiter(20, 3_600_000),
  setMessaging: new RateLimiter(30, 3_600_000),
  reach: new RateLimiter(60, 60_000),
  dataExport: new RateLimiter(3, 3_600_000),
  waitlist: new RateLimiter(5, 3_600_000),
  waitlistGlobal: new RateLimiter(500, 3_600_000),
  events: new RateLimiter(30, 3_600_000),
  profile: new RateLimiter(60, 60_000),
  profilePhoto: new RateLimiter(120, 60_000),
  feed: new RateLimiter(120, 60_000),
  feedPost: new RateLimiter(30, 3_600_000),
  feedReport: new RateLimiter(10, 3_600_000),
  badge: new RateLimiter(120, 60_000),
  accountType: new RateLimiter(300, 60_000),
  setProfile: new RateLimiter(30, 3_600_000),
  setProfilePhoto: new RateLimiter(10, 3_600_000),
  eventsGlobal: new RateLimiter(20_000, 3_600_000),
  businessClaim: new RateLimiter(10, 3_600_000),
  businessProof: new RateLimiter(20, 3_600_000),
  businessDomain: new RateLimiter(30, 3_600_000),
  // Device-first accounts (ADR 0057). The PIN limit (5 wrong in total) is in the database; these limit cost and spam.
  pinSet: new RateLimiter(10, 3_600_000),
  pinCheck: new RateLimiter(10, 3_600_000),
  pinReset: new RateLimiter(3, 3_600_000),
  credentials: new RateLimiter(5, 3_600_000),
  emailSet: new RateLimiter(5, 3_600_000),
  keychainMove: new RateLimiter(20, 3_600_000),
  // ADR 0283: a phone registers its key after each new session, and asks for a password at each link approval.
  deviceKey: new RateLimiter(20, 3_600_000),
  passwordOnceChallenge: new RateLimiter(20, 3_600_000),
  passwordOnce: new RateLimiter(10, 3_600_000),
  approvalNudge: new RateLimiter(accountRules.approvalNudgeMaxPerHour, 3_600_000),
  voiceMedia: new RateLimiter(120, 3_600_000),
  keptMedia: new RateLimiter(120, 3_600_000),
  deletion: new RateLimiter(3, 3_600_000),
  deletionCancel: new RateLimiter(20, 3_600_000),
  emailVerify: new RateLimiter(20, 3_600_000),
  recoveryToken: new RateLimiter(10, 3_600_000),
  recoveryTokenGlobal: new RateLimiter(300, 3_600_000),
  recoveryEmail: new RateLimiter(5, 3_600_000),
  recoveryEmailAddress: new RateLimiter(3, 3_600_000),
  betaLogin: new RateLimiter(10, 3_600_000),
  betaLoginAddress: new RateLimiter(5, 3_600_000),
  recoveryConfirm: new RateLimiter(10, 3_600_000),
  recoveryClaim: new RateLimiter(120, 3_600_000),
  // Linked Apple or Google account (ADR 0096).
  linkStart: new RateLimiter(20, 3_600_000),
  linkSet: new RateLimiter(10, 3_600_000),
  recoveryLinkStart: new RateLimiter(20, 3_600_000),
  recoveryLink: new RateLimiter(10, 3_600_000),
  recoveryLinkGlobal: new RateLimiter(300, 3_600_000),
  linkCallback: new RateLimiter(60, 3_600_000),
  // Web sign-in approval (ADR 0118).
  webLinkFinish: new RateLimiter(20, 3_600_000),
  webLinkPlace: new RateLimiter(60, 3_600_000),
  deviceSignOut: new RateLimiter(20, 3_600_000),
  // Problem reports (bipe#367).
  bugReport: new RateLimiter(10, 3_600_000),
  bugReportGlobal: new RateLimiter(500, 3_600_000),
  // Support DM (ADR 0114).
  supportRoom: new RateLimiter(30, 3_600_000),
  newsSwitch: new RateLimiter(20, 3_600_000),
  starlingsReply: new RateLimiter(600, 3_600_000),
  banner: new RateLimiter(120, 60_000),
  signedLists: new RateLimiter(120, 60_000),
  signedListPosts: new RateLimiter(10, 60_000),
  assistant: new RateLimiter(120, 60_000),
  assistantResolve: new RateLimiter(60, 60_000),
  mcp: new RateLimiter(60, 60_000),
  workHours: new RateLimiter(30, 3_600_000),
  notificationPrefs: new RateLimiter(30, 3_600_000),
  // gov.br signed challenge (bipe#543).
  govbrChallenge: new RateLimiter(10, 3_600_000),
  govbrDocument: new RateLimiter(20, 3_600_000),
  propostaLogin: new RateLimiter(10, 15 * 60_000),
  propostaBeacon: new RateLimiter(600, 3_600_000),
  // Brand marks (ADR 0162).
  brandMarks: new RateLimiter(120, 60_000),
  brandMarkInvite: new RateLimiter(30, 3_600_000),
  brandMarkCode: new RateLimiter(60, 3_600_000),
  // Group links (ADR 0184).
  groupLinkCreate: new RateLimiter(30, 3_600_000),
  groupLinkPreview: new RateLimiter(120, 3_600_000),
  groupLinkJoin: new RateLimiter(30, 3_600_000),
};

// CNPJ verification (ADR 0042): pinned ICP-Brasil roots, and a registry scan for claims waiting on it.
const icpBrasilRoots = loadIcpBrasilRoots(config.ICP_BRASIL_ROOTS_DIR);
const ecnpj = ecnpjProof(icpBrasilRoots);
console.log(`icp-brasil roots: ${icpBrasilRoots.length}`);
// gov.br signed challenge (bipe#543): pinned gov.br roots, not ICP-Brasil.
const govbrRoots = loadPinnedCertificates(config.GOVBR_ROOTS_DIR);
console.log(`govbr roots: ${govbrRoots.length}`);
const pruneGovbr = () =>
  void pruneGovbrChallenges(db)
    .then((n) => n > 0 && console.log(`govbr challenges pruned: ${n}`))
    .catch((e) => console.error(`govbr prune failed: ${(e as Error).message}`));
pruneGovbr();
setInterval(pruneGovbr, 24 * 3_600_000).unref();
// Retention limits of bipe#402 (mz, 9 November 2026): lapsed phone links and invites nobody used.
const pruneRetention = () =>
  void Promise.all([pruneLapsedLinks(db), pruneUnusedInvites(db), pruneKeychainMoves(db), pruneHandleHolds(db), pruneHandleMoves(db)])
    .then(([links, invites, keychain, holds, moves]) => {
      const total = links + invites + keychain + holds + moves;
      return total > 0 && console.log(`retention: ${links} lapsed phone links, ${invites} unused invites, ${keychain} keychain moves, ${holds} handle holds, ${moves} handle move codes pruned`);
    })
    .catch((e) => console.error(`retention prune failed: ${(e as Error).message}`));
pruneRetention();
setInterval(pruneRetention, 24 * 3_600_000).unref();
// Feed reports and the action log go after 2 years (bipe#1180).
const pruneFeedReportRows = () => void pruneFeedReports(db).catch((e) => console.error(`feed report prune failed: ${(e as Error).message}`));
pruneFeedReportRows();
setInterval(pruneFeedReportRows, 24 * 3_600_000).unref();
// Signed list versions that came in after this image was built (bipe-chat/bipe#1242), and those a second pod took.
const loadLists = () => void loadStoredLists(db).catch((e) => console.error(`signed list load failed: ${(e as Error).message}`));
await loadStoredLists(db);
setInterval(loadLists, 5 * 60_000).unref();
const pruneLinkRows = () =>
  void pruneLinks(db).catch((e) => console.error(`link prune failed: ${(e as Error).message}`));
pruneLinkRows();
setInterval(pruneLinkRows, 3_600_000).unref();
const kickScan = () => void runScan(db, config, "pending").catch((e) => console.error(`cnpj scan failed: ${(e as Error).message}`));
setInterval(kickScan, 15 * 60_000).unref();

// Android Key Attestation (bipe#92): Google's list of revoked attestation keys.
void refreshKeyAttestationStatus();
setInterval(() => void refreshKeyAttestationStatus(), 6 * 3_600_000).unref();

// Handle change history retention (ADR 0066). Logs the count only.
const pruneChanges = () =>
  void pruneHandleChanges(db)
    .then((n) => n > 0 && console.log(`handle changes pruned: ${n}`))
    .catch((e) => console.error(`handle change prune failed: ${(e as Error).message}`));
pruneChanges();
setInterval(pruneChanges, 24 * 3_600_000).unref();
// Interno (ADR 0284): deactivate the member identities of seats that ended. Off without the Synapse admin token: the
// rows wait, and the fence still holds them inside their account.
setInterval(() => void retireMembers({ db, mas, serverName: config.SERVER_NAME, synapse: synapseAdmin }).catch(() => {}), 60_000).unref();
const pruneReplays = () =>
  void pruneSignupReplays(db)
    .then((n) => n > 0 && console.log(`signup replays pruned: ${n}`))
    .catch((e) => console.error(`signup replay prune failed: ${(e as Error).message}`));
pruneReplays();
setInterval(pruneReplays, 24 * 3_600_000).unref();
const pruneWaitlistEntries = () =>
  void pruneWaitlist(db)
    .then((n) => n > 0 && console.log(`waitlist entries pruned: ${n}`))
    .catch((e) => console.error(`waitlist prune failed: ${(e as Error).message}`));
pruneWaitlistEntries();
setInterval(pruneWaitlistEntries, 24 * 3_600_000).unref();
// Brand marks (ADR 0162): ended marks and events after 365 days, unused invites 30 days after they expire.
const pruneBrandMarks = () =>
  void brandMarks
    .prune()
    .then((n) => n > 0 && console.log(`brand mark rows pruned: ${n}`))
    .catch((e) => console.error(`brand mark prune failed: ${(e as Error).message}`));
pruneBrandMarks();
setInterval(pruneBrandMarks, 24 * 3_600_000).unref();
const pruneGroupLinkRows = () =>
  void pruneGroupLinks(db)
    .then((n) => n > 0 && console.log(`group links pruned: ${n}`))
    .catch((e) => console.error(`group link prune failed: ${(e as Error).message}`));
pruneGroupLinkRows();
setInterval(pruneGroupLinkRows, 24 * 3_600_000).unref();
const leaveEndedGroups = () =>
  void groupLinks
    .leaveUnused()
    .then((n) => n > 0 && console.log(`group links: service account left ${n} groups`))
    .catch((e) => console.error(`group link leave failed: ${(e as Error).message}`));
leaveEndedGroups();
setInterval(leaveEndedGroups, 3_600_000).unref();
support.start();
news.start();
// Profile change facts (ADR 0049): Synapse profile sync every 15 minutes, 30-day retention.
profileFacts.start();
if (config.CVM_REFRESH) startCvmRefresh(db);
const pruneReports = () =>
  void pruneBugReports(db, config.BUG_REPORTS_DIR)
    .then((n) => n > 0 && console.log(`problem reports pruned: ${n}`))
    .catch((e) => console.error(`problem report prune failed: ${(e as Error).message}`));
pruneReports();
setInterval(pruneReports, 24 * 3_600_000).unref();
const capacityLimits = { memory: config.CAPACITY_ALERT_MEMORY, disk: config.CAPACITY_ALERT_DISK, cpu: config.CAPACITY_ALERT_CPU };
console.log(`capacity alerts: ${support.enabled && config.CAPACITY_ALERT_USERS.length > 0 ? `on, ${config.CAPACITY_ALERT_USERS.length} staff` : "off (no CAPACITY_ALERT_USERS or support bot off)"}`);
const pruneCapacityJob = () => void pruneCapacity(db).catch((e) => console.error(`capacity prune failed: ${(e as Error).message}`));
pruneCapacityJob();
setInterval(pruneCapacityJob, 24 * 3_600_000).unref();
// Retries for Starlings intake lines that failed. A new line is sent at once.
setInterval(() => void intake.flush(), 60_000).unref();
void intake.flush();
// Number moves (bipe#469): the notices go through the support room. Without the bot no alert goes out, so no number moves.
if (support.enabled) {
  const phoneMovesJob = () =>
    void runPhoneMoves(db, (userId, key, ...args) => support.notice(userId, appString("pt", key, ...args)))
      .catch((e) => console.error(`phone moves failed: ${(e as Error).message}`));
  phoneMovesJob();
  setInterval(phoneMovesJob, 60_000).unref();
}
// Agenda (bipe#318): confirmed bookings past their end become done, expired holds end, bookings go after two years.
const agendaJob = () =>
  void agendaHousekeeping(db)
    .then((r) => r.pruned > 0 && console.log(`bookings pruned: ${r.pruned}`))
    .catch((e) => console.error(`agenda housekeeping failed: ${(e as Error).message}`));
agendaJob();
setInterval(agendaJob, 5 * 60_000).unref();
// Fila virtual, Orçamento, Pedidos: stale queue places end, records go after their retention (ADRs 0105 to 0107).
const toolsJob = () =>
  void Promise.all([queueHousekeeping(db), quoteHousekeeping(db), orderHousekeeping(db)])
    .then(([q, qt, o]) => q.pruned + qt.pruned + o.pruned > 0 && console.log(`business records pruned: ${q.pruned + qt.pruned + o.pruned}`))
    .catch((e) => console.error(`business housekeeping failed: ${(e as Error).message}`));
toolsJob();
setInterval(toolsJob, 60 * 60_000).unref();
// Strategic pages (ADR 0157, ADR 0158): visits go after 365 days, ended sessions go.
const prunePropostaJob = () =>
  void prunePropostaLog(db)
    .then((n) => n > 0 && console.log(`strategic page visits pruned: ${n}`))
    .catch((e) => console.error(`strategic page prune failed: ${(e as Error).message}`));
prunePropostaJob();
setInterval(prunePropostaJob, 24 * 3_600_000).unref();
// Account deletion (ADR 0140): due requests run every minute; the kept verification records go after their retention.
const deletions: DeletionDeps = {
  ...accounts,
  synapse: synapseAdmin,
  bugReportsDir: config.BUG_REPORTS_DIR,
  serviceUsers: [config.SUPPORT_USER_ID, config.NEWS_USER_ID, config.GROUPS_USER_ID],
  deletionLogDir: config.DELETION_LOG_DIR,
};
console.log(`account deletion job: ${deletions.synapse ? "on" : "off (no SYNAPSE_ADMIN_TOKEN): requests wait"}`);
const deletionJob = () => void runDueDeletions(deletions).catch((e) => console.error(`deletion job failed: ${(e as Error).message}`));
setInterval(deletionJob, DELETION_TICK_MS).unref();
const pruneDeletionRecords = () =>
  void Promise.all([pruneDeletions(db), pruneDeletionLog(config.DELETION_LOG_DIR)])
    .then(([n, lines]) => (n > 0 || lines > 0) && console.log(`deletion records pruned: ${n}, deletion log lines pruned: ${lines}`))
    .catch((e) => console.error(`deletion prune failed: ${(e as Error).message}`));
pruneDeletionRecords();
setInterval(pruneDeletionRecords, 24 * 3_600_000).unref();
// ADR 0160: one summary email per finished sitting to PROPOSTA_NOTIFY_EMAIL. Never log the address or the email.
const propostaSummaryJob = () =>
  void sendSummaries(db, accounts.mailer, config.PROPOSTA_NOTIFY_EMAIL)
    .then((n) => n > 0 && console.log(`strategic page summaries sent: ${n}`))
    .catch((e) => console.error(`strategic page summaries failed: ${(e as Error).message}`));
setInterval(propostaSummaryJob, 5 * 60_000).unref();
// Voice audio expiry (ADR 0164): due files go once a day, and once at start.
const voiceMedia = new VoiceMedia(db, {
  serverName: config.SERVER_NAME,
  synapse: config.SYNAPSE_DATABASE_URL ? new pg.Pool({ connectionString: config.SYNAPSE_DATABASE_URL, max: 2 }) : null,
  deleter: synapseAdmin ? { deleteMedia: (server, mediaId) => deleteLocalMedia(synapseAdmin, server, mediaId) } : null,
});
console.log(`voice audio expiry: ${voiceMedia.state}`);
const purgeVoiceMedia = () =>
  void voiceMedia
    .purge()
    .then((n) => n > 0 && console.log(`voice audio deleted: ${n}`))
    .catch((e) => console.error(`voice audio purge failed: ${(e as Error).message}`));
purgeVoiceMedia();
setInterval(purgeVoiceMedia, 24 * 3_600_000).unref();
// First-contact outcomes (bipe#845): user reports every 15 minutes; first contacts go after recipientDays (hourly).
const syncReachReports = () =>
  void reach
    .syncReports()
    .then((n) => n && console.log(`reach: user reports read: ${n}`))
    .catch((e) => console.error(`reach report sync failed: ${(e as Error).message}`));
syncReachReports();
setInterval(syncReachReports, 15 * 60_000).unref();
const pruneReach = () =>
  void reach
    .prune()
    .then((r) => r.firstContacts + r.days > 0 && console.log(`reach rows pruned: ${r.firstContacts} first contacts, ${r.days} daily counts`))
    .catch((e) => console.error(`reach prune failed: ${(e as Error).message}`));
pruneReach();
setInterval(pruneReach, 3_600_000).unref();
const syncGrowth = () => void growth.sync().catch((e) => console.error(`growth sync failed: ${(e as Error).message}`));
syncGrowth();
setInterval(syncGrowth, 15 * 60_000).unref();
const CnpjBody = z.object({ cnpj: z.string().max(32) });
const BrandMarkInviteBody = z.object({ label: z.string().max(32) });
const AssistantResolveBody = z.object({ user_ids: z.array(z.string().max(512)).max(assistantRules.maxResolve) });
const EcnpjBody = z.object({ signature: z.string().min(1).max(131_072) });
const DomainBody = z.object({ domain: z.string().max(253) });

const Lang = z.enum(["pt", "en"]);
const PinField = z.string().max(64);
const TERMS_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SecretField = z.string().max(128);
const SignupBody = z.object({
  // A code, an invite link or a whole pasted message: the server finds the code in it.
  invite_code: z.string().max(2048).optional(),
  // Device-first: email optional (recovery fallback), no password. Legacy: email and password (login).
  email: z.email().max(254).optional(),
  password: z.string().min(8).max(256).optional(),
  pin: PinField.optional(),
  lang: Lang.optional(),
  handle: z.string().max(64).optional(),
  display_name: z.string().max(100).optional(),
  attestation: AttestationBody.optional(),
  signup_key: z.string().regex(SECRET_PATTERN).optional(),
  terms_version: z.string().regex(TERMS_VERSION_PATTERN).optional(),
  // ADR 0087: company accounts need an attestation and are device-first only.
  account_type: z.enum(["personal", "company"]).optional(),
});
const TermsBody = z.object({ terms_version: z.string().regex(TERMS_VERSION_PATTERN) });
const AgeYears = z.number().int().min(0).max(150);
const AgeBody = z.object({
  source: z.enum(["apple", "play", "none"]),
  lower: AgeYears.optional(),
  upper: AgeYears.optional(),
  method: z.string().max(64).optional(),
});
const SignupResumeBody = z.object({ signup_key: z.string().regex(SECRET_PATTERN) });
const HandleBody = z.object({ handle: z.string().max(64) });
const HandleMoveClaimBody = z.object({ code: z.string().min(8).max(64) });
const PinBody = z.object({ pin: PinField });
// bipe-chat/bipe#908: changing the PIN needs the current one when the account has a PIN.
const PinChangeBody = z.object({ pin: PinField, old_pin: PinField.nullish() });
const EmailBody = z.object({ email: z.email().max(254), lang: Lang.default("pt"), pin: PinField.optional() });
const EmailRemoveBody = z.object({ pin: PinField.optional() });
const TokenBody = z.object({ token: SecretField });
const RedeemBody = z.object({ recovery_token: SecretField, pin: PinField });
const RecoveryEmailBody = z.object({ email: z.email().max(254) });
const BetaLoginBody = z.object({ email: z.email().max(254), password: z.string().min(1).max(512) });
const ConfirmBody = z.object({ token: SecretField, pin: PinField.optional(), new_pin: PinField.optional() });
const ClaimBody = z.object({ claim_secret: SecretField });
const TimeField = z.string().max(5);
const WorkHoursBody = z.object({
  enabled: z.boolean(),
  time_zone: z.string().min(1).max(64),
  days: z.array(z.object({ day: z.number().int(), ranges: z.array(z.object({ start: TimeField, end: TimeField })).max(10) })).max(7),
});
const LinkProofBody = z.object({
  id_token: z.string().min(1).max(8192).optional(),
  flow_id: z.string().min(1).max(64).optional(),
  handoff: z.string().max(128).optional(),
});
const RecoveryLinkBody = LinkProofBody.extend({ provider: z.enum(["apple", "google"]), pin: PinField });
const LinkWebBody = z.object({ app_id: z.enum(APP_IDS) });
const LookupBody = z.object({ phones: z.array(z.string().max(64)).max(LOOKUP_MAX_PER_REQUEST) });
const DiscoveryBody = z.object({ by_phone: z.boolean() });
const ResolveBody = z.object({ user_ids: z.array(z.string().max(255)).max(100) });
const GuardiansBody = z.object({ user_ids: z.array(z.string().max(255)).max(10), pin: PinField });
const PhoneBody = z.object({ phone_id: z.string().min(16).max(64) });
const TheftMarksBody = z.object({ user_ids: z.array(z.string().max(255)).min(1).max(100) });
const ProfileFactsBody = z.object({ user_ids: z.array(z.string().max(255)).min(1).max(100) });
const HandleChangesBody = z.object({ user_ids: z.array(z.string().max(255)).max(100), since: z.iso.datetime({ offset: true }).optional() });
// Lengths are checked by problemWithProfile(); these caps only bound the request.
const ProfileBody = z.object({
  enabled: z.boolean(),
  name: z.string().max(400),
  bio: z.string().max(2000),
  socials: z.record(z.string().max(40), z.string().max(400)).optional(),
});
const PHOTO_PATH = "/v1/me/profile/photo";
const BUG_REPORT_PATH = "/v1/bug-reports/submit";
const GOVBR_DOCUMENT_PATH = /^\/v1\/verifications\/govbr\/[^/]+\/document$/;

// Caddy appends the client address last; earlier X-Forwarded-For entries come from the client.
function clientIp(c: Context): string {
  return c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

async function parse<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const body = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError("bad_request", parsed.error.issues[0]?.path.join("."));
  return parsed.data;
}

const app = new Hono();
// A CMS signature with its certificate chain can pass 16 KB, and a profile photo too; those routes get more room.
const smallBody = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: "bad_request" }, 413) });
const signatureBody = bodyLimit({ maxSize: 160 * 1024, onError: (c) => c.json({ error: "bad_request" }, 413) });
const reportBody = bodyLimit({ maxSize: BODY_MAX_BYTES, onError: (c) => c.json({ error: "bad_request", reason: "too_large" }, 413) });
const govbrBody = bodyLimit({ maxSize: GOVBR_PDF_MAX_BYTES, onError: (c) => c.json({ error: "bad_request", reason: "too_large" }, 413) });
// An ignore list (bipe#845) can hold many IDs; only the Synapse module calls this route.
const ignoredBody = bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "bad_request", reason: "too_large" }, 413) });
const photoBody = bodyLimit({ maxSize: profileRules.photoMaxBytes, onError: (c) => c.json({ error: "photo_invalid", reason: "too_large" }, 413) });
// Routes with a body limit of their own: the 16 KB default ran first and refused a larger body (10 Nov audit, bipe#1361).
const OWN_BODY_LIMIT_PATHS = new Set([...LIST_TYPES.map((typ) => `/v1/${typ}`), "/v1/mcp"]);
app.use("*", (c, next) => {
  if (OWN_BODY_LIMIT_PATHS.has(c.req.path)) return next();
  if (c.req.path === BUG_REPORT_PATH) return reportBody(c, next);
  if (c.req.path === "/v1/me/business/ecnpj") return signatureBody(c, next);
  if (c.req.path === PHOTO_PATH || CATALOG_PHOTO_PATH.test(c.req.path)) return photoBody(c, next);
  if (GOVBR_DOCUMENT_PATH.test(c.req.path)) return govbrBody(c, next);
  if (c.req.path === "/internal/v1/first-contacts/ignored" || c.req.path === CAPACITY_SAMPLE_PATH) return ignoredBody(c, next);
  return smallBody(c, next);
});

// The own web client (ADR 0216, ADR 0225) calls the same routes as the apps, from WEB_CLIENT_ORIGIN, with the
// account's Matrix token in authorization. Only that origin gets CORS here; staff and internal routes never do.
const webOrigin = config.WEB_CLIENT_ORIGIN.replace(/\/$/, "");
const siteOrigin = config.PUBLIC_SITE_URL.replace(/\/$/, "");
/** Public routes the site and the web client both read. */
const siteAndWeb = [siteOrigin, webOrigin];
const webCors = cors({
  origin: (origin) => (origin === webOrigin ? origin : null),
  allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowHeaders: ["authorization", "content-type", "x-matrix-server-name"],
  maxAge: 600,
});
// Only a request from the web origin reaches webCors, so the site's own preflights keep their route's CORS.
app.use("/v1/*", (c, next) =>
  c.req.header("origin") === webOrigin && !c.req.path.startsWith("/v1/admin/") ? webCors(c, next) : next(),
);

// ADR 0298: after a request with an access token of this homeserver succeeds, the app's language (Accept-Language)
// is stored when it changed. The route's own auth call filled the token cache, so this costs no second whoami.
// Staff routes, OpenID tokens of other servers and failed requests change nothing; a failure here never fails the request.
app.use("/v1/*", async (c, next) => {
  await next();
  const lang = langFromHeader(c.req.header("accept-language"));
  const authorization = c.req.header("authorization");
  if (!lang || !authorization || c.res.status >= 400 || c.req.header("x-matrix-server-name") !== undefined) return;
  if (c.req.path.startsWith("/v1/admin/")) return;
  try {
    const { userId } = await auth.session(authorization);
    await languages.observe(userId, lang);
  } catch {
    // An invalid token or a database error: the language waits for the next request.
  }
});

/** Core routes (ADR 0168, bipe-chat/bipe#646): a token of this homeserver, or an OpenID token with X-Matrix-Server-Name. */
function coreSession(c: Context): Promise<{ userId: string; deviceId: string | null }> {
  return auth.coreSession(c.req.header("authorization"), c.req.header("x-matrix-server-name"));
}

/** The per-device limit key. An OpenID token names no device: its limit is the user's. */
function deviceKey(userId: string, deviceId: string | null): string {
  return deviceId === null ? userId : `${userId}\n${deviceId}`;
}

app.get("/healthz", (c) => c.text("ok"));

app.post("/v1/attest/challenge", (c) => {
  limits.attestChallenge.check(clientIp(c));
  return c.json({ challenge: newChallenge() });
});

app.post("/v1/signup", async (c) => {
  const body = await parse(c, SignupBody);
  // A retry of a sign-up that already made the account must not hit the limits (ADR 0094): the app would read a 429
  // as "nothing was made".
  if (body.signup_key !== undefined && body.password === undefined) {
    limits.signupResume.check(clientIp(c));
    const earlier = await replaySignup(db, body.signup_key);
    if (earlier) {
      c.header("cache-control", "no-store");
      return c.json(earlier, 201);
    }
  }
  limits.signup.attempt(clientIp(c), body.attestation !== undefined);
  const result = await signup(accounts, body, limits.signup.creation);
  // Device-first: the body carries the hidden password and the recovery token, once.
  c.header("cache-control", "no-store");
  return c.json(result, 201);
});

// ADR 0072, bipe#232: the apps follow the sign-up mode with no new build.
app.get("/v1/signup/config", (c) => {
  c.header("cache-control", "public, max-age=300");
  return c.json({ invite_required: config.SIGNUP_INVITE_REQUIRED, terms_version: legalRules.legalVersion });
});

// Signed lists (bipe#645, bipe-shared docs/signed-lists.md). No auth: anyone can read the lists and their public log.
// A list is at most a few KB; the apps refuse more than 256 KB.
const listBody = bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: "bad_request", reason: "too_large" }, 413) });
for (const typ of LIST_TYPES) {
  // No auth: only the list signers can make an envelope that passes (bipe-chat/bipe#1242).
  app.post(`/v1/${typ}`, listBody, async (c) => {
    limits.signedListPosts.check(clientIp(c));
    const version = await publishList(db, typ, await c.req.text(), Math.floor(Date.now() / 1000));
    return c.json({ version });
  });
  app.get(`/v1/${typ}`, (c) => {
    limits.signedLists.check(clientIp(c));
    const envelope = newestList(typ);
    if (!envelope) throw new ApiError("not_found");
    c.header("cache-control", "public, max-age=300");
    c.header("content-type", "application/json");
    return c.body(envelope);
  });
  app.get(`/v1/${typ}/versions/:version`, (c) => {
    limits.signedLists.check(clientIp(c));
    const envelope = listVersion(typ, c.req.param("version"));
    if (!envelope) throw new ApiError("not_found");
    c.header("cache-control", "public, max-age=86400, immutable");
    c.header("content-type", "application/json");
    return c.body(envelope);
  });
}

// Remote critical banner (ADR 0117, bipe#386). No auth: the apps read it on launch and on foreground.
app.get("/v1/banner", async (c) => {
  limits.banner.check(clientIp(c));
  c.header("cache-control", "public, max-age=60");
  return c.json({ banner: await currentBanner(db) });
});

// Public MCP server (ADR 0130, ADR 0210, bipe#438). No auth, public data only; the edge serves it as
// https://mcp.bipe.chat/mcp. Stateless: no session, no server-sent events, so GET has nothing to stream.
const mcpBody = bodyLimit({ maxSize: MCP_MAX_BODY_BYTES, onError: (c) => c.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, 413) });
app.get("/v1/mcp", (c) => c.body(null, 405, { allow: "POST" }));
app.post("/v1/mcp", mcpBody, async (c) => {
  limits.mcp.check(clientIp(c));
  const lookup = (handle: string) =>
    publicProfile(db, config.PUBLIC_API_URL, handle, badges).catch((e: unknown) => {
      if (e instanceof ApiError && e.id === "not_found") return null;
      throw e;
    });
  const reply = await handleMcp(await c.req.text(), lookup, config.PUBLIC_SITE_URL);
  c.header("cache-control", "no-store");
  if (reply.status === 202) return c.body(null, 202);
  return c.json(reply.body, reply.status);
});

// ADR 0094: the app lost the answer of a sign-up. The key is the only proof, so no form and no attestation.
app.post("/v1/signup/resume", async (c) => {
  limits.signupResume.check(clientIp(c));
  const result = await replaySignup(db, (await parse(c, SignupResumeBody)).signup_key);
  if (!result) throw new ApiError("not_found");
  c.header("cache-control", "no-store");
  return c.json(result);
});

// --- Device-first accounts (ADR 0057, ADR 0059) --------------------------------------------------------

app.get("/v1/me/account", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  // The app signed in, so it has its credentials: the sealed sign-up copy (ADR 0094) can go.
  await forgetSignupReplay(db, userId);
  growth.onboarded(userId);
  return c.json(await accountStatus(accounts, userId, config.MAX_PERSONAL_ACCOUNTS, deviceId));
});

// ADR 0113: accounts from before the clickwrap, and everyone after a new legalVersion, accept on a re-accept screen.
app.post("/v1/me/terms", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.terms.check(userId);
  const version = checkTermsVersion((await parse(c, TermsBody)).terms_version, true)!;
  await recordTerms(db, userId, version, "app");
  return c.body(null, 204);
});

// ADR 0229: the OS age range. The server keeps only the band.
app.put("/v1/me/age", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.age.check(userId);
  const body = await parse(c, AgeBody);
  if (body.lower !== undefined && body.upper !== undefined && body.lower > body.upper) throw new ApiError("bad_request", "range");
  return c.json({ age_band: await recordAgeSignal(db, userId, body) });
});

app.put("/v1/me/pin", async (c) => {
  const userId = await ownerOf(c);
  limits.pinSet.check(userId);
  const body = await parse(c, PinChangeBody);
  await setPin(accounts, userId, body.pin, body.old_pin ?? undefined);
  return c.body(null, 204);
});

// ADR 0283 rule 13 (bipe#1350): the biometric owner check ran on the phone. The new PIN waits like the email path.
const PinResetBody = z.object({ new_pin: PinField });
app.post("/v1/me/pin/reset", async (c) => {
  const userId = await ownerOf(c);
  limits.pinReset.check(userId);
  const { new_pin } = await parse(c, PinResetBody);
  c.header("cache-control", "no-store");
  return c.json(await startPinReset(accounts, userId, new_pin), 202);
});

app.post("/v1/me/pin/check", async (c) => {
  const userId = await ownerOf(c);
  limits.pinCheck.check(userId);
  await verifyPin(accounts, userId, (await parse(c, PinBody)).pin, "session");
  return c.body(null, 204);
});

// Web sign-in approval on the phone (ADR 0118). Never log the IP.
const WebLinkFinishBody = z.object({ since: z.iso.datetime({ offset: true }), kind: z.enum(["computer", "phone"]).optional(), seat_id: z.string().min(1).max(64).optional() });
app.post("/v1/web-link/finish", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  limits.webLinkFinish.check(userId);
  const body = await parse(c, WebLinkFinishBody);
  const finished = await finishWebLink(mas, userId, body.since, { db, deviceId, kind: body.kind, ...(body.seat_id ? { seatId: body.seat_id } : {}) });
  return c.json({ finished });
});

// The phone signs out the web sessions it approved before it leaves a company account (bipe#398).
app.post("/v1/web-link/sign-out", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  limits.webLinkFinish.check(userId);
  return c.json({ signed_out: await signOutWebLinks(mas, db, userId, deviceId) });
});

// Aparelhos e assistentes (ADR 0291, bipe#1480): the phone signs out one device or all others, after its biometric
// check. Company accounts: owner only (ownerOf). Never log a device ID.
const DeviceIdParam = z.string().min(1).max(255).regex(/^[\x21-\x7e]+$/);
async function masIdOf(userId: string): Promise<string> {
  const user = await mas.userByUsername(userId.slice(1).split(":")[0]!);
  if (!user) throw new ApiError("unauthorized");
  return user.id;
}
app.delete("/v1/me/devices/:deviceId", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  await requireOwnerDevice({ db, mas }, userId, deviceId);
  limits.deviceSignOut.check(userId);
  const target = DeviceIdParam.safeParse(c.req.param("deviceId"));
  if (!target.success) throw new ApiError("bad_request", "device_id");
  await signOutDevice(mas, db, await masIdOf(userId), userId, deviceId, target.data);
  return c.body(null, 204);
});

app.post("/v1/me/devices/sign-out-others", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  await requireOwnerDevice({ db, mas }, userId, deviceId);
  limits.deviceSignOut.check(userId);
  return c.json({ signed_out: await signOutOtherDevices(mas, db, await masIdOf(userId), userId, deviceId) });
});

app.get("/v1/web-link/place", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.webLinkPlace.check(userId);
  const ip = c.req.query("ip") ?? "";
  if (ip.length > 45) throw new ApiError("bad_request", "ip");
  c.header("cache-control", "no-store");
  return c.json(geo.place(ip));
});

app.post("/v1/me/device-first", async (c) => {
  const userId = await ownerOf(c);
  limits.credentials.check(userId);
  const { pin } = await parse(c, PinBody);
  c.header("cache-control", "no-store");
  return c.json(await moveToDeviceFirst(accounts, userId, pin));
});

app.post("/v1/me/recovery-token", async (c) => {
  const userId = await ownerOf(c);
  limits.credentials.check(userId);
  const { pin } = await parse(c, PinBody);
  await verifyPin(accounts, userId, pin, "session");
  c.header("cache-control", "no-store");
  return c.json(await rotateRecoveryToken(accounts, userId));
});

// bipe#531: an iPhone moved its keychain items into the app-group group. The device comes from the token.
app.post("/v1/me/keychain-move", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  limits.keychainMove.check(userId);
  await recordKeychainMove(db, userId, deviceId);
  return c.body(null, 204);
});

// ADR 0283 (bipe#1351): phones keep no hidden password. The device comes from the access token, never the body.
const DeviceKeyBody = z.object({ public_key: z.string().min(1).max(512) });
const PasswordOnceBody = z.object({
  device_id: z.string().min(1).max(255),
  challenge: z.string().min(1).max(128),
  signature: z.string().min(1).max(512),
});

app.post("/v1/me/device-key", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  if (!deviceId) throw new ApiError("bad_request", "device_required");
  limits.deviceKey.check(userId);
  const { public_key } = await parse(c, DeviceKeyBody);
  await registerDeviceKey(db, userId, deviceId, public_key);
  return c.body(null, 204);
});

app.post("/v1/me/password-once/challenge", async (c) => {
  const userId = await ownerOf(c);
  limits.passwordOnceChallenge.check(userId);
  c.header("cache-control", "no-store");
  return c.json({ challenge: newChallenge() });
});

app.post("/v1/me/password-once", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  if (!deviceId) throw new ApiError("bad_request", "device_required");
  // A company account: only an owner device gets the password (ADR 0251 point 11).
  await requireOwnerDevice({ db, mas }, userId, deviceId);
  limits.passwordOnce.check(userId);
  const body = await parse(c, PasswordOnceBody);
  if (body.device_id !== deviceId) throw new ApiError("bad_request", "device_id");
  c.header("cache-control", "no-store");
  return c.json(await passwordOnce(accounts, userId, deviceId, body.challenge, body.signature));
});

// bipe#628: a new device waits for approval; push a nudge to the account's other Bipe Next devices.
app.post("/v1/me/approval-nudge", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  if (!deviceId) throw new ApiError("bad_request", "device_required");
  limits.approvalNudge.check(userId);
  await pushToDevices(devicePush, userId, "device_approval", deviceId);
  return c.body(null, 204);
});

app.put("/v1/me/email", async (c) => {
  const userId = await ownerOf(c);
  limits.emailSet.check(userId);
  const { email, lang, pin } = await parse(c, EmailBody);
  await setEmail(accounts, userId, email, lang, pin);
  return c.body(null, 202);
});

app.delete("/v1/me/email", async (c) => {
  const userId = await ownerOf(c);
  const body = await parse(c, EmailRemoveBody.optional());
  await removeEmail(accounts, userId, body?.pin);
  return c.body(null, 204);
});

// Account deletion (ADR 0140): the owner check ran on the phone; the senha is checked here. 72 hours to cancel.
const DeletionBody = z.object({ pin: PinField, redact_messages: z.boolean() });
app.post("/v1/me/deletion", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  await requireOwnerDevice({ db, mas }, userId, deviceId);
  limits.deletion.check(userId);
  const { pin, redact_messages } = await parse(c, DeletionBody);
  return c.json(await requestDeletion(accounts, userId, deviceId, pin, redact_messages), 201);
});

app.post("/v1/me/deletions/:id/cancel", async (c) => {
  const userId = await ownerOf(c);
  limits.deletionCancel.check(userId);
  await cancelDeletion(accounts, userId, c.req.param("id").slice(0, 64));
  return c.body(null, 204);
});

app.post("/v1/me/recoveries/:id/cancel", async (c) => {
  const userId = await ownerOf(c);
  await cancelRecovery(accounts, userId, c.req.param("id").slice(0, 64));
  return c.body(null, 204);
});

// The confirm page on the public site posts the token from the link fragment.
app.use("/v1/email/verify", cors({ origin: config.PUBLIC_SITE_URL.replace(/\/$/, ""), allowMethods: ["POST"], allowHeaders: ["content-type"] }));

app.post("/v1/email/verify", async (c) => {
  limits.emailVerify.check(clientIp(c));
  await verifyEmail(accounts, (await parse(c, TokenBody)).token);
  return c.body(null, 204);
});

app.post("/v1/recovery/token", async (c) => {
  limits.recoveryToken.check(clientIp(c));
  limits.recoveryTokenGlobal.check("all");
  const { recovery_token, pin } = await parse(c, RedeemBody);
  c.header("cache-control", "no-store");
  return c.json(await redeemToken(accounts, recovery_token, pin));
});

app.post("/v1/recovery/email", async (c) => {
  limits.recoveryEmail.check(clientIp(c));
  const { email } = await parse(c, RecoveryEmailBody);
  limits.recoveryEmailAddress.check(secretHash(email.trim().toLowerCase()));
  await requestRecoveryEmail(accounts, email);
  return c.body(null, 202);
});

// Beta sign-in with an email (bipe#627): the Matrix ID for m.login.password. Never log the email or the password.
app.post("/v1/beta/login", async (c) => {
  limits.betaLogin.check(clientIp(c));
  const { email, password } = await parse(c, BetaLoginBody);
  limits.betaLoginAddress.check(secretHash(email.trim().toLowerCase()));
  c.header("cache-control", "no-store");
  return c.json(await betaLogin({ config, mas }, email, password));
});

app.post("/v1/recovery/email/confirm", async (c) => {
  limits.recoveryConfirm.check(clientIp(c));
  const { token, pin, new_pin } = await parse(c, ConfirmBody);
  c.header("cache-control", "no-store");
  return c.json(await confirmRecoveryEmail(accounts, token, pin, new_pin), 201);
});

app.post("/v1/recovery/:id/claim", async (c) => {
  limits.recoveryClaim.check(clientIp(c));
  const { claim_secret } = await parse(c, ClaimBody);
  c.header("cache-control", "no-store");
  return c.json(await claimRecovery(accounts, c.req.param("id").slice(0, 64), claim_secret));
});
// Linked Apple or Google account for recovery (ADR 0096, bipe#305). Never log a token, a code, a state or a handoff.
function providerParam(c: Context): Provider {
  const provider = c.req.param("provider") ?? "";
  if (!isProvider(provider)) throw new ApiError("not_found");
  return provider;
}

app.get("/v1/links/providers", (c) => c.json(linkDeps.links.providers()));

app.post("/v1/me/links/nonce", async (c) => {
  const userId = await ownerOf(c);
  limits.linkStart.check(userId);
  c.header("cache-control", "no-store");
  return c.json(await newNonce(linkDeps, "link", userId), 201);
});

app.post("/v1/me/links/:provider/web", async (c) => {
  const userId = await ownerOf(c);
  const provider = providerParam(c);
  limits.linkStart.check(userId);
  const { app_id } = await parse(c, LinkWebBody);
  c.header("cache-control", "no-store");
  return c.json(await startWebFlow(linkDeps, provider, "link", userId, app_id), 201);
});

app.put("/v1/me/links/:provider", async (c) => {
  const userId = await ownerOf(c);
  const provider = providerParam(c);
  limits.linkSet.check(userId);
  await linkAccount(linkDeps, userId, provider, await parse(c, LinkProofBody));
  return c.body(null, 204);
});

app.delete("/v1/me/links/:provider", async (c) => {
  const userId = await ownerOf(c);
  await unlinkAccount(linkDeps, userId, providerParam(c));
  return c.body(null, 204);
});

app.post("/v1/recovery/link/nonce", async (c) => {
  limits.recoveryLinkStart.check(clientIp(c));
  c.header("cache-control", "no-store");
  return c.json(await newNonce(linkDeps, "recovery", null), 201);
});

app.post("/v1/recovery/link/:provider/web", async (c) => {
  const provider = providerParam(c);
  limits.recoveryLinkStart.check(clientIp(c));
  const { app_id } = await parse(c, LinkWebBody);
  c.header("cache-control", "no-store");
  return c.json(await startWebFlow(linkDeps, provider, "recovery", null, app_id), 201);
});

app.post("/v1/recovery/link", async (c) => {
  limits.recoveryLink.check(clientIp(c));
  limits.recoveryLinkGlobal.check("all");
  const { provider, pin, ...proof } = await parse(c, RecoveryLinkBody);
  c.header("cache-control", "no-store");
  return c.json(await recoverWithLink(linkDeps, provider, proof, pin), 201);
});

// The provider sends the browser here at the end of the web flow; the answer sends it on to the app.
async function linkCallback(c: Context, provider: Provider, input: { state?: string; code?: string; idToken?: string; error?: string }) {
  limits.linkCallback.check(clientIp(c));
  const target = await finishWebFlow(linkDeps, provider, input);
  c.header("cache-control", "no-store");
  c.header("referrer-policy", "no-referrer");
  if (!target) throw new ApiError("bad_request", "state");
  return c.redirect(target, 303);
}

const field = (v: unknown) => (typeof v === "string" ? v : undefined);

app.get("/v1/links/callback/google", (c) =>
  linkCallback(c, "google", { state: c.req.query("state"), code: c.req.query("code"), error: c.req.query("error") }));

app.post("/v1/links/callback/apple", async (c) => {
  const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
  return linkCallback(c, "apple", { state: field(form.state), code: field(form.code), idToken: field(form.id_token), error: field(form.error) });
});


// The invite page on the public site reads the preview from the browser.
app.use("/v1/invites/*", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));

// The waitlist form on the public site posts from the browser.
app.use("/v1/waitlist", cors({ origin: config.PUBLIC_SITE_URL.replace(/\/$/, ""), allowMethods: ["POST"], allowHeaders: ["content-type"] }));

app.post("/v1/waitlist", async (c) => {
  limits.waitlist.check(clientIp(c));
  limits.waitlistGlobal.check("all");
  await joinWaitlist(db, await parse(c, WaitlistBody));
  return c.body(null, 202);
});

// sendBeacon from the public site: text/plain JSON, no preflight, the browser reads no response.
app.post("/v1/events", async (c) => {
  limits.events.check(clientIp(c));
  limits.eventsGlobal.check("all");
  await countEvent(db, await parse(c, ExperimentEventBody));
  return c.body(null, 204);
});

app.get("/v1/invites/:code", async (c) => {
  limits.invitePreview.check(clientIp(c));
  return c.json(await previewInvite(db, c.req.param("code")));
});

// Link-preview crawlers only: the site edge routes them here for bipe.chat/convite/<code> (bipe#459).
app.get("/v1/web/convite/:code", async (c) => {
  limits.invitePreviewHead.check(clientIp(c));
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex");
  return c.html(await invitePreviewHtml(db, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("code")));
});

// Group links (ADR 0184, bipe#744). The group link page on the public site reads the preview from the browser.
app.use("/v1/group-links/:code", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));

app.get("/v1/group-links/:code", async (c) => {
  limits.groupLinkPreview.check(clientIp(c));
  return c.json(await groupLinks.preview(c.req.param("code")));
});

app.post("/v1/group-links/:code/join", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.groupLinkJoin.check(userId);
  return c.json(await groupLinks.join(userId, c.req.param("code")));
});

// Link-preview crawlers only: the site edge routes them here for bipe.chat/g/<code>.
app.get("/v1/web/g/:code", async (c) => {
  limits.invitePreviewHead.check(clientIp(c));
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex");
  return c.html(groupLinkPreviewHtml(config.PUBLIC_SITE_URL, await groupLinks.preview(c.req.param("code"))));
});

const GroupLinkBody = z.object({ room_id: z.string().min(2).max(255) });

app.get("/v1/me/group-links", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  const roomId = c.req.query("room_id");
  if (!roomId || roomId.length > 255) throw new ApiError("bad_request", "room_id");
  return c.json(await groupLinks.list(userId, roomId));
});

app.post("/v1/me/group-links", async (c) => {
  const userId = await ownerOf(c);
  limits.groupLinkCreate.check(userId);
  return c.json(await groupLinks.create(userId, (await parse(c, GroupLinkBody)).room_id), 201);
});

app.delete("/v1/me/group-links/:id", async (c) => {
  const userId = await ownerOf(c);
  await groupLinks.revoke(userId, c.req.param("id"));
  return c.body(null, 204);
});

app.get("/v1/me/invites", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await myInvites(db, userId, invitePolicy));
});

app.post("/v1/me/invites", async (c) => {
  const userId = await ownerOf(c);
  limits.inviteCreate.check(userId);
  const invite = await createPersonalInvite(db, userId, invitePolicy, config.PUBLIC_SITE_URL);
  growth.record(userId, "invite_sent");
  return c.json(invite, 201);
});

const MessagingBody = z.object({ who_can_message: z.enum(POLICIES) });
const MayInviteBody = z.object({
  inviter: z.string().max(255),
  invitee: z.string().max(255),
  shares_room: z.boolean(),
  // Sent by bipe_messaging from bipe#845 on; an older module sends none.
  room_id: z.string().max(255).optional(),
});
const MemberChangeBody = z.object({
  room_id: z.string().min(1).max(255),
  user_id: z.string().min(1).max(255),
  membership: z.enum(["join", "leave"]),
});
const IgnoredUsersBody = z.object({
  user_id: z.string().min(1).max(255),
  ignored_users: z.array(z.string().max(255)).max(10_000),
});

app.get("/v1/me/messaging", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json({ who_can_message: await policyOf(db, userId) });
});

app.put("/v1/me/messaging", async (c) => {
  const userId = await ownerOf(c);
  limits.setMessaging.check(userId);
  const { who_can_message } = await parse(c, MessagingBody);
  await setPolicy(db, userId, who_can_message);
  return c.json({ who_can_message });
});

// Reach tier and first-contact budget (bipe#851). No score: the tier, the budget and the step that raises it.
app.get("/v1/me/reach", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.reach.check(userId);
  c.header("cache-control", "no-store");
  return c.json(await reachTiers.status(userId));
});

// Data export (LGPD art. 18, ADR 0112). The app asks for a biometric check first.
app.get("/v1/me/export", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.dataExport.check(userId);
  const now = new Date();
  const body = await exportData(db, growth, userId, now, phoneHasher);
  c.header("cache-control", "no-store");
  c.header("content-disposition", `attachment; filename="bipe-dados-${now.toISOString().slice(0, 10)}.json"`);
  return c.json(body);
});

// Problem reports (bipe#367): the rageshake form from both apps. Signed-in users only; the files stay in Brazil.
app.post(BUG_REPORT_PATH, async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.bugReport.check(userId);
  limits.bugReportGlobal.check("all");
  if (!c.req.header("content-type")?.toLowerCase().startsWith("multipart/form-data")) throw new ApiError("bad_request", "content-type");
  const form = await c.req.parseBody({ all: true }).catch(() => {
    throw new ApiError("bad_request");
  });
  return c.json(await submitBugReport(bugReports, userId, form));
});

// Push gateway in front of Sygnal (bipe#1063 point 3, ADR 0284 point 23): the edge sends Synapse's pushes for
// push.bipe.net.br here. No auth, like Sygnal: the filter only drops devices, it never adds one.
app.post(NOTIFY_PATH, async (c) =>
  relayNotify({ db, pushers: devicePush.pushers, sygnalUrl: devicePush.sygnalUrl }, await c.req.text()),
);

// Called by the Synapse module before every invite. Caddy does not route /internal/*.
app.post("/internal/v1/may-invite", async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  const { inviter, invitee, shares_room, room_id } = await parse(c, MayInviteBody);
  // The support account (ADR 0114) opens one support room per user, whatever their policy.
  // So does the news account (ADR 0117): one read-only room per user. The groups account (ADR 0184) invites only
  // people who asked with a group link.
  if (inviter === config.SUPPORT_USER_ID || inviter === config.NEWS_USER_ID || inviter === config.GROUPS_USER_ID) {
    return c.json({ allow: true, policy: await policyOf(db, invitee) });
  }
  // Interno (ADR 0284 point 8): a member identity meets only member identities of its own work account, and those
  // invites never count as first contacts. The Synapse fence refuses the rest before this call.
  if (isMemberId(inviter, config.SERVER_NAME) || isMemberId(invitee, config.SERVER_NAME)) {
    const allow = isMemberId(inviter, config.SERVER_NAME) && isMemberId(invitee, config.SERVER_NAME) && (await sameAccount(db, inviter, invitee));
    return c.json({ allow, policy: "everyone" });
  }
  // bipe#851: reason reach_limit when the inviter's first-contact budget is used; the module answers M_LIMIT_EXCEEDED.
  return c.json(await mayInvite(db, inviter, invitee, shares_room, { reach, tiers: reachTiers, roomId: room_id ?? null }));
});

// Parar de receber in a chat that exists (ADR 0237, bipe#1013), from bipe_messaging. Never log the user IDs.
const MaySendBody = z.object({
  business: z.string().min(1).max(320),
  customer: z.string().min(1).max(320),
  customer_last_ms: z.number().int().nonnegative().nullable(),
}).strict();
app.post("/internal/v1/business-stops/list", async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  return c.json({ businesses: await stoppedBusinesses(db) });
});
app.post("/internal/v1/business-stops/may-send", async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  const { business, customer, customer_last_ms } = await parse(c, MaySendBody);
  return c.json({ allow: await mayMessage(db, business, customer, customer_last_ms) });
});

// First-contact outcomes (bipe#845), from bipe_messaging: the invitee's join or own leave, and ignore-list changes.
// The module drops a failed call; it never blocks the event. Never log the user IDs.
app.post("/internal/v1/first-contacts/membership", async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  const { room_id, user_id, membership } = await parse(c, MemberChangeBody);
  await reach.membership(room_id, user_id, membership);
  // A work account that leaves a customer chat drops its record (ADR 0284).
  if (membership === "leave") await forgetChat(db, user_id, room_id);
  // A JSON body: the module's client parses every answer as JSON.
  return c.json({});
});

app.post("/internal/v1/first-contacts/ignored", async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  const { user_id, ignored_users } = await parse(c, IgnoredUsersBody);
  await reach.ignored(user_id, ignored_users);
  return c.json({});
});

// Capacity sample (ADR 0285, bipe#1312) from the probe CronJob (src/capacity-probe.ts). Machine numbers only.
app.post(CAPACITY_SAMPLE_PATH, async (c) => {
  checkInternal(c.req.header("x-bipe-internal"), config.BIPE_INTERNAL_SECRET);
  const sample = await parse(c, CapacitySample);
  const fresh = await recordSample(db, sample);
  // Alerts (bipe#1313) run after the answer: a failed send never fails the sample, and the next sample tries again.
  if (support.enabled && config.CAPACITY_ALERT_USERS.length > 0) {
    void checkAlerts(db, sample, fresh, capacityLimits, (body) => support.staffAlert(config.CAPACITY_ALERT_USERS, body))
      .catch((e) => console.error(`capacity alert failed: ${(e as Error).message}`));
  }
  return c.json({});
});

// Support DM (ADR 0114): the caller's room with the support account.
app.post("/v1/me/support", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.supportRoom.check(userId);
  return c.json({ room_id: await support.roomFor(userId) });
});

// Novidades do Bipe (ADR 0117, bipe#387): the Settings switch. GET reads it, PUT turns news on (a new room when the
// user left the old one), DELETE turns it off (the app also leaves the room).
// Work side opening hours (ADR 0138 rule 4, bipe#511). Company accounts only.
app.get("/v1/me/work-hours", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await getWorkHours(db, userId));
});

app.put("/v1/me/work-hours", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.workHours.check(userId);
  return c.json(await setWorkHours(db, userId, await parse(c, WorkHoursBody)));
});

// Join pushes (bipe-chat/bipe#967): whether the account gets invite_joined and group_link_joined.
const NotificationPrefsBody = z.object({ invite_joined: z.boolean().optional(), booking_reminders: z.boolean().optional(), work_alerts: z.boolean().optional(), work_summary: z.boolean().optional(), group_link_joined: z.boolean().optional() });

app.get("/v1/me/notification-prefs", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await getNotificationPrefs(db, userId));
});

app.put("/v1/me/notification-prefs", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.notificationPrefs.check(userId);
  return c.json(await setNotificationPrefs(db, userId, await parse(c, NotificationPrefsBody)));
});

// Voice audio expiry (ADR 0164, bipe#622). Path: the server name and media ID of the mxc URI.
const VoiceMediaBody = z.object({ transcript: z.boolean() });
const KeepBody = z.object({ reason: z.enum(["kept", "scam"]) });
const mediaPath = (c: Context) => {
  const server = c.req.param("server") ?? "";
  const mediaId = c.req.param("mediaId") ?? "";
  if (server.length > 255 || !MEDIA_ID.test(mediaId)) throw new ApiError("bad_request", "media_id");
  return { server, mediaId };
};

app.put("/v1/me/voice-media/:server/:mediaId", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.voiceMedia.check(userId);
  const { server, mediaId } = mediaPath(c);
  const { transcript } = await parse(c, VoiceMediaBody);
  await voiceMedia.register(userId, server, mediaId, transcript);
  return c.body(null, 204);
});

app.get("/v1/me/kept-media", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await voiceMedia.kept(userId));
});

app.put("/v1/me/kept-media/:server/:mediaId", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.keptMedia.check(userId);
  const { server, mediaId } = mediaPath(c);
  const { reason } = await parse(c, KeepBody);
  await voiceMedia.keep(userId, server, mediaId, reason);
  return c.body(null, 204);
});

app.delete("/v1/me/kept-media/:server/:mediaId", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.keptMedia.check(userId);
  const { server, mediaId } = mediaPath(c);
  await voiceMedia.unkeep(userId, server, mediaId);
  return c.body(null, 204);
});

app.get("/v1/me/news", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await news.state(userId));
});
app.put("/v1/me/news", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.newsSwitch.check(userId);
  return c.json(await news.subscribe(userId));
});
app.delete("/v1/me/news", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.newsSwitch.check(userId);
  await news.unsubscribe(userId);
  return c.json({ subscribed: false });
});

// A Starlings member's reply (envisioning/starlings#1176), signed with STARLINGS_APP_INTAKE_KEY.
const StarlingsReplyBody = z.object({
  message_id: z.string().min(1).max(255),
  reporter_ref: z.string().min(3).max(255).startsWith("@"),
  text: z.string().trim().min(1).max(10_000),
  author: z.object({ name: z.string().max(120) }),
});
app.post("/v1/support/starlings", async (c) => {
  if (!config.STARLINGS_APP_INTAKE_KEY) throw new ApiError("support_unavailable");
  const raw = await c.req.text();
  if (!verifyIntakeSignature(config.STARLINGS_APP_INTAKE_KEY, "reply", c.req.header("x-starlings-timestamp"), c.req.header("x-starlings-signature"), raw)) {
    throw new ApiError("unauthorized");
  }
  // After the signature (bipe-chat/bipe#1372): an unsigned request never uses the budget of signed replies.
  limits.starlingsReply.check("all");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ApiError("bad_request");
  }
  const parsed = StarlingsReplyBody.safeParse(json);
  if (!parsed.success) throw new ApiError("bad_request", parsed.error.issues[0]?.path.join("."));
  await support.reply(parsed.data);
  return c.body(null, 204);
});

app.get("/v1/me/invite-connections", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await inviteConnections(db, userId));
});

const InviteNameBody = z.object({ name: z.string().max(80) });
app.put("/v1/me/invites/:id", async (c) => {
  const userId = await ownerOf(c);
  await nameInvite(db, userId, c.req.param("id"), (await parse(c, InviteNameBody)).name);
  return c.body(null, 204);
});

app.delete("/v1/me/invites/:id", async (c) => {
  const userId = await ownerOf(c);
  await revokePersonalInvite(db, userId, c.req.param("id"));
  return c.body(null, 204);
});

app.post("/v1/contacts/lookup", async (c) => {
  const { userId, deviceId } = await coreSession(c);
  limits.contactsLookup.check(userId);
  limits.contactsLookupDevice.check(deviceKey(userId, deviceId));
  return c.json(await lookupContacts(db, phoneHasher, userId, (await parse(c, LookupBody)).phones));
});

app.get("/v1/me/phone", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await myPhone(db, phoneHasher, userId));
});

app.delete("/v1/me/phone", async (c) => {
  const userId = await ownerOf(c);
  await unlinkPhone(db, userId);
  return c.body(null, 204);
});

// bipe#469: the holder keeps the number.
app.post("/v1/me/phone/moves/:id/block", async (c) => {
  const userId = await ownerOf(c);
  await blockMove(db, userId, c.req.param("id"));
  return c.body(null, 204);
});

app.get("/v1/me/discovery", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await getDiscovery(db, userId));
});

app.put("/v1/me/discovery", async (c) => {
  const userId = await ownerOf(c);
  return c.json(await setDiscovery(db, userId, (await parse(c, DiscoveryBody)).by_phone));
});

app.get("/v1/handles/:handle/availability", async (c) => {
  limits.availability.check(clientIp(c));
  return c.json(await availability(db, c.req.param("handle")));
});

app.post("/v1/handles/resolve", async (c) => {
  const { userId, deviceId } = await coreSession(c);
  limits.resolve.check(userId);
  limits.resolveDevice.check(deviceKey(userId, deviceId));
  return c.json(await resolve(db, (await parse(c, ResolveBody)).user_ids));
});

// ADR 0066: the app sends the Matrix IDs it shares rooms with. No membership check here, like resolve.
app.post("/v1/handle-changes", async (c) => {
  const userId = await auth.coreUserId(c.req.header("authorization"), c.req.header("x-matrix-server-name"));
  limits.handleChanges.check(userId);
  const body = await parse(c, HandleChangesBody);
  return c.json(await handleChanges(db, body.user_ids, body.since ? new Date(body.since) : undefined));
});

// Theft protection (ADR 0044, ADR 0051, bipe#600, bipe#268).
app.get("/v1/me/guardians", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await theft.state(userId));
});

app.put("/v1/me/guardians", async (c) => {
  const userId = await ownerOf(c);
  limits.theftAction.check(userId);
  const body = await parse(c, GuardiansBody);
  // bipe-chat/bipe#908: a session alone cannot replace the guardians.
  await verifyPin(accounts, userId, body.pin, "session");
  return c.json(await theft.setGuardians(userId, body.user_ids));
});

app.put("/v1/me/phone", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  const body = await parse(c, PhoneBody);
  await theft.recordPhone(userId, deviceId, body.phone_id);
  return c.body(null, 204);
});

app.post("/v1/theft/:userId/mark", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.theftAction.check(userId);
  return c.json(await theft.mark(userId, c.req.param("userId")));
});

app.post("/v1/theft/:userId/clear", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.theftAction.check(userId);
  await theft.clear(userId, c.req.param("userId"));
  return c.body(null, 204);
});

app.post("/v1/theft-marks", async (c) => {
  const userId = await auth.coreUserId(c.req.header("authorization"), c.req.header("x-matrix-server-name"));
  limits.theftMarks.check(userId);
  const body = await parse(c, TheftMarksBody);
  return c.json(await theft.statements(body.user_ids));
});

// Account age and profile change dates (ADR 0049, bipe#598).
app.post("/v1/profile-facts", async (c) => {
  const userId = await auth.coreUserId(c.req.header("authorization"), c.req.header("x-matrix-server-name"));
  limits.profileFacts.check(userId);
  const body = await parse(c, ProfileFactsBody);
  return c.json(await profileFacts.facts(body.user_ids));
});

app.get("/v1/handles/:handle", async (c) => {
  const { userId, deviceId } = await coreSession(c);
  limits.lookup.check(userId);
  limits.lookupDevice.check(deviceKey(userId, deviceId));
  return c.json(await lookup(db, c.req.param("handle")));
});

// Public profiles (ADR 0041). The profile page on the public site reads them from the browser.
app.use("/v1/profiles/*", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));

app.get("/v1/profiles/:handle", async (c) => {
  limits.profile.check(clientIp(c));
  const profile = await publicProfile(db, config.PUBLIC_API_URL, c.req.param("handle"), badges);
  // Turning a profile off must hide it at once.
  c.header("cache-control", "no-store");
  return c.json(profile);
});

app.get("/v1/profiles/:handle/photo", async (c) => {
  limits.profilePhoto.check(clientIp(c));
  const photo = await publicPhoto(db, c.req.param("handle"));
  return c.body(new Uint8Array(photo), 200, {
    "content-type": "image/jpeg",
    "cache-control": "public, max-age=300",
    "x-content-type-options": "nosniff",
  });
});

// Public feed at bipe.chat/@handle (ADR 0280, ADR 0281, bipe-chat/bipe#1177). Public reads set no cookie. The edge sends
// /@handle, /@handle/p/{id} and /@handle/rss to the /v1/web/feed routes, and shows the static profile page on a 404.
const feedRooms: FeedRoomState = {
  roomState: async (roomId) => {
    if (!synapseAdmin) throw new ApiError("internal", "feed_unavailable");
    return synapseAdmin.roomState(roomId);
  },
};
const feedHeaders = (c: Context, status: FeedStatus) => {
  // Short cache, so a removed post leaves fast. A test feed is noindex (Public Canal gate closed).
  c.header("cache-control", "public, max-age=30");
  c.header("x-content-type-options", "nosniff");
  if (status === "test") c.header("x-robots-tag", "noindex, nofollow");
};

app.use("/v1/feeds/*", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));

app.get("/v1/feeds/:handle", async (c) => {
  limits.feed.check(clientIp(c));
  const view = await readFeed(db, badges, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("handle"), c.req.query("before"));
  feedHeaders(c, view.status);
  return c.json(publicFeedJson(view));
});

app.get("/v1/feeds/:handle/posts/:id", async (c) => {
  limits.feed.check(clientIp(c));
  const view = await readPost(db, badges, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("handle"), c.req.param("id"));
  feedHeaders(c, view.status);
  return c.json(view.post);
});

app.get("/v1/web/feed/:handle", async (c) => {
  limits.feed.check(clientIp(c));
  const view = await readFeed(db, badges, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("handle"), c.req.query("before"));
  feedHeaders(c, view.status);
  return c.html(feedPageHtml(config.PUBLIC_SITE_URL, view, await siteChrome.get()));
});

app.get("/v1/web/feed/:handle/p/:id", async (c) => {
  limits.feed.check(clientIp(c));
  const view = await readPost(db, badges, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("handle"), c.req.param("id"));
  feedHeaders(c, view.status);
  const report = { apiUrl: config.PUBLIC_API_URL, reported: c.req.query("denuncia") === "1" };
  return c.html(postPageHtml(config.PUBLIC_SITE_URL, view, await siteChrome.get(), report));
});

// A report from the post page (bipe#1180): a plain form post, 303 back to the post. No reporter, no address is kept.
app.post("/v1/web/feed/:handle/p/:id/report", async (c) => {
  limits.feedReport.check(clientIp(c));
  const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
  const parsed = FeedReportForm.safeParse(form);
  if (!parsed.success) throw new ApiError("bad_request", "reason");
  const report = await reportPost(db, c.req.param("handle"), c.req.param("id"), parsed.data.reason);
  if (support.enabled && config.CAPACITY_ALERT_USERS.length > 0) {
    void support.staffAlert(config.CAPACITY_ALERT_USERS, reportAlert(config.PUBLIC_SITE_URL, report))
      .catch((e) => console.error(`feed report alert failed: ${(e as Error).message}`));
  }
  return c.redirect(`${postUrl(config.PUBLIC_SITE_URL, report.handle, report.postId)}?denuncia=1`, 303);
});

app.get("/v1/web/feed/:handle/rss", async (c) => {
  limits.feed.check(clientIp(c));
  const view = await readFeed(db, badges, config.PUBLIC_SITE_URL, config.PUBLIC_API_URL, c.req.param("handle"));
  feedHeaders(c, view.status);
  return c.body(feedRss(config.PUBLIC_SITE_URL, view), 200, { "content-type": "application/rss+xml; charset=utf-8" });
});

app.get("/v1/me/feed", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await myFeed(db, config.PUBLIC_SITE_URL, userId));
});

app.put("/v1/me/feed", async (c) => {
  const userId = await ownerOf(c);
  return c.json(await setMyFeed(db, config.PUBLIC_SITE_URL, userId, (await parse(c, MyFeedBody)).enabled));
});

app.get("/v1/me/feed/rooms/:roomId", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.feed.check(userId);
  return c.json(await feedOfRoom(db, feedRooms, config.PUBLIC_SITE_URL, userId, c.req.param("roomId")));
});

app.post("/v1/me/feed/posts", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.feedPost.check(userId);
  const body = await parse(c, FeedPostBody);
  return c.json(await publish(db, feedRooms, config.PUBLIC_SITE_URL, userId, body.text), 201);
});

app.delete("/v1/me/feed/posts/:id", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  await removeOwnPost(db, feedRooms, userId, c.req.param("id"));
  return c.body(null, 204);
});

// Badges (bipe#399, ADR 0123). Public: anyone who sees a message may check the sender's seal. Apps verify the
// envelope locally and never trust the status alone.
app.use("/v1/badges/*", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));

app.get("/v1/badges/:userId", async (c) => {
  limits.badge.check(clientIp(c));
  const userId = c.req.param("userId");
  if (!/^@[^:\s]{1,255}:[^\s]{1,255}$/.test(userId)) throw new ApiError("not_found");
  const result = await badges.forUser(userId);
  // A revoke must show within minutes; the badge itself expires within lifeDays anyway.
  c.header("cache-control", "public, max-age=300");
  if (result.status === 410) return c.json({ reason: result.reason }, 410);
  if (result.status === 404) throw new ApiError("not_found");
  return c.json(result.envelope);
});

// Every proof of an account, strongest first (ADR 0275). Public like the badge. A theft mark or a revoke empties it.
app.get("/v1/badges/:userId/proofs", async (c) => {
  limits.badge.check(clientIp(c));
  const userId = c.req.param("userId");
  c.header("cache-control", "public, max-age=300");
  if (!/^@[^:\s]{1,255}:[^\s]{1,255}$/.test(userId)) return c.json({ badges: [] });
  return c.json({ badges: await badges.proofsFor(userId) });
});

// Assistants as chat members (ADR 0210, bipe#867). Public like the badge: anyone who sees the account may check it.
app.use("/v1/assistants/:userId", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));
app.post("/v1/assistants/resolve", smallBody, async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.assistantResolve.check(userId);
  const body = await parse(c, AssistantResolveBody);
  return c.json({ assistants: await assistantFacts(db, (id) => badges.verifiedBrand(id), body.user_ids) });
});
app.get("/v1/assistants/:userId", async (c) => {
  limits.assistant.check(clientIp(c));
  const facts = await oneAssistant(db, (id) => badges.verifiedBrand(id), c.req.param("userId"));
  c.header("cache-control", "public, max-age=300");
  return c.json(facts);
});

// Brand marks (ADR 0162, bipe#483). Public like the badge: customers check a reseller's marks. The apps verify each
// envelope locally and keep the answer for at most recheckMinutes.
app.use("/v1/brand-marks/:userId", cors({ origin: siteAndWeb, allowMethods: ["GET"] }));
app.get("/v1/brand-marks/:userId", async (c) => {
  limits.brandMarks.check(clientIp(c));
  const userId = c.req.param("userId");
  if (!/^@[^:\s]{1,255}:[^\s]{1,255}$/.test(userId)) return c.json({ marks: [] });
  c.header("cache-control", "public, max-age=60");
  return c.json({ marks: await badges.brandMarks(userId) });
});

app.post("/v1/me/brand-marks/invites", async (c) => {
  const userId = await ownerOf(c);
  limits.brandMarkInvite.check(userId);
  const body = BrandMarkInviteBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) throw new ApiError("bad_request");
  return c.json(await brandMarks.createInvite(userId, body.data.label), 201);
});
app.delete("/v1/me/brand-marks/invites/:inviteId", async (c) => {
  const userId = await ownerOf(c);
  await brandMarks.cancelInvite(userId, c.req.param("inviteId"));
  return c.body(null, 204);
});
app.get("/v1/me/brand-marks/granted", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await brandMarks.granted(userId));
});
app.get("/v1/me/brand-marks", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await brandMarks.held(userId));
});
app.delete("/v1/me/brand-marks/:markId", async (c) => {
  const userId = await ownerOf(c);
  await brandMarks.end(userId, c.req.param("markId"));
  return c.body(null, 204);
});
app.get("/v1/brand-marks/invites/:code", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.brandMarkCode.check(userId);
  return c.json(await brandMarks.preview(c.req.param("code")));
});
app.post("/v1/brand-marks/invites/:code/accept", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.brandMarkCode.check(userId);
  return c.json(await brandMarks.accept(userId, c.req.param("code")), 201);
});
app.post("/v1/brand-marks/invites/:code/refuse", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.brandMarkCode.check(userId);
  await brandMarks.refuse(userId, c.req.param("code"));
  return c.body(null, 204);
});

// Account type (ADR 0132): the apps draw a company avatar as a rounded square. Public, like the badge.
app.get("/v1/accounts/:userId/type", async (c) => {
  limits.accountType.check(clientIp(c));
  const userId = c.req.param("userId");
  if (!/^@[^:\s]{1,255}:[^\s]{1,255}$/.test(userId)) throw new ApiError("not_found");
  const { rows } = await db.query<{ account_type: string }>("SELECT account_type FROM signups WHERE user_id = $1", [userId]);
  if (!rows[0]) throw new ApiError("not_found");
  // The type never changes after sign-up.
  c.header("cache-control", "public, max-age=86400");
  return c.json({ account_type: rows[0].account_type === "company" ? "company" : "personal" });
});

app.get("/v1/me/profile", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await myProfile(db, config.PUBLIC_API_URL, userId));
});

app.put("/v1/me/profile", async (c) => {
  const userId = await ownerOf(c);
  limits.setProfile.check(userId);
  return c.json(await saveProfile(db, config.PUBLIC_API_URL, userId, await parse(c, ProfileBody)));
});

app.put(PHOTO_PATH, async (c) => {
  const userId = await ownerOf(c);
  limits.setProfilePhoto.check(userId);
  if (c.req.header("content-type")?.split(";")[0]?.trim() !== "image/jpeg") throw new ApiError("photo_invalid", "not_jpeg");
  const body = new Uint8Array(await c.req.arrayBuffer());
  return c.json(await setPhoto(db, config.PUBLIC_API_URL, userId, body, c.req.query("source")));
});

app.delete(PHOTO_PATH, async (c) => {
  const userId = await ownerOf(c);
  return c.json(await deletePhoto(db, config.PUBLIC_API_URL, userId));
});

app.get("/v1/me/handle", async (c) => {
  const userId = await auth.coreUserId(c.req.header("authorization"), c.req.header("x-matrix-server-name"));
  return c.json(await myHandle(db, userId));
});

app.put("/v1/me/handle", async (c) => {
  const userId = await ownerOf(c);
  limits.setHandle.check(userId);
  return c.json(await setHandle(db, userId, (await parse(c, HandleBody)).handle));
});

app.delete("/v1/me/handle", async (c) => {
  const userId = await ownerOf(c);
  limits.setHandle.check(userId);
  return c.json(await removeHandle(db, userId));
});

// ADR 0287: the personal account asks for a move code, the work account on the same phone claims it.
app.post("/v1/me/handle/move", async (c) => {
  const userId = await ownerOf(c);
  limits.setHandle.check(userId);
  return c.json(await startHandleMove(db, userId));
});

app.post("/v1/me/handle/move/claim", async (c) => {
  const userId = await ownerOf(c);
  limits.setHandle.check(userId);
  return c.json(await claimHandleMove(db, userId, (await parse(c, HandleMoveClaimBody)).code));
});

app.get("/v1/me/business", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  return c.json(await getClaim(db, userId));
});

app.post("/v1/me/business", async (c) => {
  const userId = await ownerOf(c);
  limits.businessClaim.check(userId);
  return c.json(await createClaim(db, config, userId, (await parse(c, CnpjBody)).cnpj, kickScan), 201);
});

app.delete("/v1/me/business", async (c) => {
  const userId = await ownerOf(c);
  await withdrawClaim(db, userId);
  return c.body(null, 204);
});

app.post("/v1/me/business/ecnpj", async (c) => {
  const userId = await ownerOf(c);
  limits.businessProof.check(userId);
  return c.json(await proveControl(db, userId, (await parse(c, EcnpjBody)).signature, ecnpj));
});

app.post("/v1/me/business/domains", async (c) => {
  const userId = await ownerOf(c);
  limits.businessDomain.check(userId);
  return c.json(await addDomain(db, userId, (await parse(c, DomainBody)).domain), 201);
});

app.post("/v1/me/business/domains/:domain/check", async (c) => {
  const userId = await ownerOf(c);
  limits.businessDomain.check(userId);
  return c.json(await checkDomain(db, userId, c.req.param("domain")));
});

// gov.br signed challenge, trust step 5 (bipe#543). The badge binds to the device that starts the challenge.
app.post("/v1/verifications/govbr", async (c) => {
  const { userId, deviceId } = await auth.session(c.req.header("authorization"));
  limits.govbrChallenge.check(userId);
  if (govbrRoots.length === 0) throw new ApiError("internal", "govbr_roots_missing");
  if (!deviceId) throw new ApiError("bad_request", "no_device");
  const deviceKey = await badges.deviceKey(userId, deviceId);
  if (!deviceKey) throw new ApiError("internal", "device_key_unavailable");
  return c.json(await createGovbrChallenge(db, userId, deviceKey), 201);
});

app.put("/v1/verifications/govbr/:id/document", async (c) => {
  const userId = await auth.userId(c.req.header("authorization"));
  limits.govbrDocument.check(userId);
  const pdf = Buffer.from(await c.req.arrayBuffer());
  const status = await submitGovbrDocument(
    db,
    {
      roots: govbrRoots,
      dedupeSecret: config.BIPE_CPF_HMAC_SECRET,
      badgeOf: async (id) => {
        const r = await badges.forUser(id);
        return r.status === 200 ? r.envelope : null;
      },
      masterKeyOf: (id) => badges.currentMasterKey(id),
    },
    userId,
    c.req.param("id"),
    pdf,
  );
  return c.json(status);
});

// Staff reports (ADR 0056): bipe.chat/admin/convites/ and /admin/visitas/.
app.use("/v1/admin/*", cors({ origin: config.PUBLIC_SITE_URL.replace(/\/$/, ""), allowMethods: ["GET"], allowHeaders: ["authorization"] }));
app.route("/v1/admin/research", researchRoutes(staff));

app.get("/v1/admin/inviters", async (c) => {
  await staff.userId(c.req.header("authorization"));
  const limit = z.coerce.number().int().min(1).max(1000).default(200).safeParse(c.req.query("limit"));
  if (!limit.success) throw new ApiError("bad_request");
  const rows = await inviterReport(db, limit.data, config.SERVER_NAME);
  return c.json({ inviters: rows.map((r) => ({ ...r, last_join: r.last_join?.toISOString() ?? null })) });
});

app.get("/v1/admin/visits", async (c) => {
  await staff.userId(c.req.header("authorization"));
  const days = z.coerce.number().int().min(1).max(400).default(30).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return c.json(await visits.report(days.data));
});

app.get("/v1/admin/growth", async (c) => {
  await staff.userId(c.req.header("authorization"));
  const since = z.iso.date().optional().safeParse(c.req.query("since"));
  if (!since.success) throw new ApiError("bad_request");
  // Default: the last 90 days. The sync stays on its 15-minute job; the page reads stored rows.
  const from = since.data ?? new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  return c.json(staffGrowth(await growthNumbers(db, from), from));
});

// Strategic pages at bipe.chat/proposta/ (ADR 0157, ADR 0158): any email with one shared password. The edge sends /proposta/_auth/* here, so the cookie belongs
// to bipe.chat, and asks /v1/proposta/check before each request (Caddy forward_auth).
const placeOf = (ip: string) => {
  try {
    return geo.place(ip);
  } catch {
    return {};
  }
};
app.post("/v1/proposta/login", async (c) => {
  limits.propostaLogin.check(clientIp(c));
  const body = await parse(c, PropostaLoginBody);
  const secret = await login(db, body.email, body.password);
  setCookie(c, PROPOSTA_COOKIE, secret, { path: PROPOSTA_COOKIE_PATH, httpOnly: true, secure: true, sameSite: "Lax", maxAge: SESSION_DAYS * 86_400 });
  c.header("cache-control", "no-store");
  return c.body(null, 204);
});
app.post("/v1/proposta/logout", async (c) => {
  await logout(db, getCookie(c, PROPOSTA_COOKIE));
  deleteCookie(c, PROPOSTA_COOKIE, { path: PROPOSTA_COOKIE_PATH, secure: true });
  return c.body(null, 204);
});
app.get("/v1/proposta/check", async (c) => {
  const visitor = await sessionVisitor(db, getCookie(c, PROPOSTA_COOKIE));
  if (visitor === null) throw new ApiError("unauthorized");
  const page = (c.req.header("x-forwarded-method") ?? "GET") === "GET" ? pageOf(c.req.header("x-forwarded-uri")) : null;
  if (page) {
    // A failed log write must not lock the visitor out.
    await recordVisit(db, visitor, { kind: "page", path: page.path, utm: page.utm, referrer: referrerOrigin(c.req.header("referer"), config.PUBLIC_SITE_URL), place: placeOf(clientIp(c)) })
      .catch((e) => console.error(`strategic page visit not logged: ${(e as Error).message}`));
  }
  return c.body(null, 204);
});
// The pages send the slide on screen, and a leave event when the tab is hidden or closed (sendBeacon, text/plain JSON).
app.post("/v1/proposta/beacon", async (c) => {
  limits.propostaBeacon.check(clientIp(c));
  const visitor = await sessionVisitor(db, getCookie(c, PROPOSTA_COOKIE));
  if (visitor === null) throw new ApiError("unauthorized");
  let json: unknown;
  try {
    json = JSON.parse(await c.req.text());
  } catch {
    throw new ApiError("bad_request");
  }
  const body = PropostaBeaconBody.safeParse(json);
  if (!body.success) throw new ApiError("bad_request", body.error.issues[0]?.path.join("."));
  const b = body.data;
  await recordVisit(db, visitor, { kind: b.event, path: b.path, slide: b.event === "slide" ? b.slide : undefined, title: b.event === "slide" ? b.title : undefined, place: placeOf(clientIp(c)) });
  return c.body(null, 204);
});

// Read-only staff reports (bipe#368). Each route: staff gate first, then one report.
const staffGet = (path: string, report: (c: Context) => Promise<unknown>) =>
  app.get(path, async (c) => {
    await staff.userId(c.req.header("authorization"));
    return c.json(await report(c));
  });
staffGet("/v1/admin/summary", () => staffReports.summary());
staffGet("/v1/admin/metrics", (c) => {
  const days = z.coerce.number().int().min(14).max(365).default(90).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return staffReports.metrics(days.data);
});
staffGet("/v1/admin/experiments", () => experimentsReport(db));
staffGet("/v1/admin/waitlist", () => waitlistReport(db));
staffGet("/v1/admin/business", () => businessReport(db));
staffGet("/v1/admin/retention", () => staffReports.retention());
staffGet("/v1/admin/accounts", () => accountCount(db));
staffGet("/v1/admin/capacity", (c) => {
  const days = z.coerce.number().int().min(7).max(731).default(90).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return capacityReport(db, days.data);
});
// bipe#531: share of active iOS accounts with a way back that survives the App Store transfer.
staffGet("/v1/admin/transfer-readiness", (c) => {
  const days = z.coerce.number().int().min(1).max(90).default(30).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return staffReports.transferReadiness(days.data);
});
// Problem reports (bipe#367). The Starlings intake line links to the single report.
staffGet("/v1/admin/bug-reports", () => listBugReports(db));
staffGet("/v1/admin/bug-reports/:id", (c) => getBugReport(db, c.req.param("id")!));
app.get("/v1/admin/bug-reports/:id/files/:name", async (c) => {
  await staff.userId(c.req.header("authorization"));
  const name = c.req.param("name");
  const body = await readBugReportFile(db, config.BUG_REPORTS_DIR, c.req.param("id"), name);
  c.header("cache-control", "no-store");
  c.header("content-type", "application/octet-stream");
  c.header("x-content-type-options", "nosniff");
  c.header("content-disposition", `attachment; filename="${name}"`);
  return c.body(new Uint8Array(body));
});
// Strategic pages (ADR 0158): visitors by the email they typed, and their visits.
staffGet("/v1/admin/proposta", (c) => {
  const days = z.coerce.number().int().min(1).max(365).default(30).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return propostaReport(db, days.data);
});
staffGet("/v1/admin/reports", (c) => {
  const days = z.coerce.number().int().min(1).max(400).default(90).safeParse(c.req.query("days"));
  if (!days.success) throw new ApiError("bad_request");
  return staffReports.reports(days.data);
});

// Business tools: Catálogo, Agenda, Fila virtual, Orçamento, Pedidos (ADRs 0099 to 0107).
app.route("/", businessRoutes({ db, auth, apiUrl: config.PUBLIC_API_URL, siteUrl: config.PUBLIC_SITE_URL, webOrigin: config.WEB_CLIENT_ORIGIN, clientIp, stepEvents: growth, pushes: businessPushes(db, devicePush), people: { mas, attest: (attestation) => checkAttestation(accounts, attestation), serverName: config.SERVER_NAME, synapse: synapseAdmin, sealer: new RecoverySealer(phoneKeys.current, phoneKeys.previous) } }));
setInterval(() => void refreshBusyImports(db).catch((e: Error) => console.error(`busy imports: ${e.name}`)), 15 * 60_000).unref();
setInterval(() => void runBusinessPushes(db, devicePush).catch((e: Error) => console.error(`business pushes: ${e.name}`)), 60_000).unref();

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  if (err instanceof ApiError) return c.json(err.body(), err.status);
  console.error(`unhandled: ${err.name}: ${err.message}`);
  return c.json({ error: "internal" }, 500);
});

serve({ fetch: app.fetch, port: config.PORT }, (info) => console.log(`bipe-api listening on ${info.port}`));
