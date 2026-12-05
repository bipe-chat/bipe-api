import pg from "pg";

export type Db = pg.Pool;

export function openDb(url: string): Db {
  return new pg.Pool({ connectionString: url, max: 10 });
}

// Forward-only migrations, applied in order at startup. Exported for tests only.
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE invites (
     id bigserial PRIMARY KEY,
     code_hash text NOT NULL UNIQUE,
     uses_left integer NOT NULL CHECK (uses_left >= 0),
     expires_at timestamptz NOT NULL,
     note text,
     created_at timestamptz NOT NULL DEFAULT now(),
     revoked_at timestamptz
   );
   CREATE TABLE signups (
     user_id text PRIMARY KEY,
     invite_id bigint NOT NULL REFERENCES invites(id),
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE handles (
     user_id text PRIMARY KEY,
     handle text NOT NULL UNIQUE,
     skeleton text NOT NULL UNIQUE,
     set_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE handle_holds (
     skeleton text PRIMARY KEY,
     user_id text NOT NULL,
     hold_until timestamptz NOT NULL
   );`,
  `ALTER TABLE signups ALTER COLUMN invite_id DROP NOT NULL;`,
  // Personal invites ("Throttle" in the Growth document in Starlings): created_by is NULL for admin invites.
  `ALTER TABLE invites ADD COLUMN created_by text;
   CREATE INDEX invites_created_by ON invites (created_by) WHERE created_by IS NOT NULL;
   CREATE TABLE invite_grants (
     user_id text PRIMARY KEY,
     extra integer NOT NULL CHECK (extra >= 0)
   );`,
  // Waitlist (ADR 0025): one row per address and platform, deleted after the launch email.
  `CREATE TABLE waitlist (
     email text NOT NULL,
     platform text NOT NULL CHECK (platform IN ('android', 'ios', 'other')),
     lang text NOT NULL CHECK (lang IN ('pt', 'en')),
     source text,
     created_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (email, platform)
   );`,
  // Experiment counters (ADR 0032): aggregate numbers only.
  `CREATE TABLE experiment_counts (
     experiment text NOT NULL,
     arm text NOT NULL,
     event text NOT NULL CHECK (event IN ('assign', 'install_click')),
     day date NOT NULL,
     n integer NOT NULL CHECK (n >= 0),
     PRIMARY KEY (experiment, arm, event, day)
   );`,
  // Phone-number discovery, phase 0 (bipe/docs/phone-link.md). Numbers only as HMAC.
  `CREATE TABLE phone_links (
     user_id text PRIMARY KEY,
     phone_hmac text NOT NULL UNIQUE,
     method text NOT NULL CHECK (method IN ('admin', 'pix', 'sms')),
     linked_at timestamptz NOT NULL DEFAULT now(),
     confirmed_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE discovery_settings (
     user_id text PRIMARY KEY,
     by_phone boolean NOT NULL
   );`,
  // Who can message me (docs/usernames.md "First contact"). No row means "everyone".
  `CREATE TABLE messaging_policies (
     user_id text PRIMARY KEY,
     policy text NOT NULL CHECK (policy IN ('everyone', 'verified', 'contacts')),
     updated_at timestamptz NOT NULL DEFAULT now()
   );`,
  // CNPJ verification (ADR 0042). One claim per account; one verified account per CNPJ.
  `CREATE TABLE business_claims (
     user_id text PRIMARY KEY,
     cnpj text NOT NULL,
     status text NOT NULL CHECK (status IN ('registry_pending', 'awaiting_proof', 'verified', 'rejected', 'revoked')),
     reason text,
     challenge text NOT NULL,
     method text CHECK (method IN ('ecnpj', 'partner', 'staff')),
     created_at timestamptz NOT NULL DEFAULT now(),
     verified_at timestamptz,
     ended_at timestamptz
   );
   CREATE UNIQUE INDEX business_claims_one_verified ON business_claims (cnpj) WHERE status = 'verified';
   CREATE INDEX business_claims_cnpj ON business_claims (cnpj);
   CREATE TABLE business_domains (
     user_id text NOT NULL REFERENCES business_claims(user_id) ON DELETE CASCADE,
     domain text NOT NULL,
     token text NOT NULL,
     verified_at timestamptz,
     last_checked_at timestamptz,
     PRIMARY KEY (user_id, domain)
   );
   -- Rows copied from the Receita release for claimed CNPJs only. Public open data.
   CREATE TABLE cnpj_registry (
     cnpj text PRIMARY KEY,
     active boolean NOT NULL,
     status_code integer,
     legal_name text,
     trade_name text,
     release_month text NOT NULL,
     checked_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE cnpj_partners (
     root text NOT NULL,
     kind integer NOT NULL,
     name text NOT NULL,
     doc text NOT NULL,
     qualification integer,
     release_month text NOT NULL
   );
   CREATE INDEX cnpj_partners_root ON cnpj_partners (root);`,
  // Public profiles (ADR 0041): opt-in, separate from the Matrix profile. Photo without metadata.
  `CREATE TABLE public_profiles (
     user_id text PRIMARY KEY,
     enabled boolean NOT NULL DEFAULT false,
     name text NOT NULL DEFAULT '',
     bio text NOT NULL DEFAULT '',
     photo bytea,
     photo_version text,
     updated_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Device-first accounts (ADR 0057, ADR 0059). No password and no PIN in clear: the hidden MAS password is
  // never stored; the PIN is a peppered scrypt hash; tokens, links and claim secrets are SHA-256 hashes.
  // Beta accounts have no row until they set a PIN or move (device_first false).
  `CREATE TABLE account_secrets (
     user_id text PRIMARY KEY,
     device_first boolean NOT NULL DEFAULT false,
     pin_hash text,
     pin_wrong_tries integer NOT NULL DEFAULT 0 CHECK (pin_wrong_tries >= 0),
     pin_blocked_at timestamptz,
     pin_set_at timestamptz,
     token_hash text UNIQUE,
     token_set_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   -- Recovery fallback, not a login. email is the verified address; pending_* waits for its link.
   CREATE TABLE recovery_emails (
     user_id text PRIMARY KEY,
     email text UNIQUE,
     verified_at timestamptz,
     pending_email text,
     pending_hash text UNIQUE,
     pending_expires_at timestamptz,
     lang text NOT NULL DEFAULT 'pt' CHECK (lang IN ('pt', 'en'))
   );
   -- link_sent: email link out, factor not passed yet (old devices do not see it).
   -- waiting: factor and PIN passed, delay running. completed, cancelled: ended.
   CREATE TABLE recoveries (
     id text PRIMARY KEY,
     user_id text NOT NULL,
     method text NOT NULL CHECK (method IN ('token', 'email', 'guardian', 'cpf')),
     purpose text CHECK (purpose IN ('access', 'pin_reset')),
     state text NOT NULL CHECK (state IN ('link_sent', 'waiting', 'completed', 'cancelled')),
     link_hash text UNIQUE,
     link_expires_at timestamptz,
     claim_hash text,
     new_pin_hash text,
     created_at timestamptz NOT NULL DEFAULT now(),
     started_at timestamptz,
     ready_at timestamptz,
     ended_at timestamptz,
     ended_by text
   );
   CREATE INDEX recoveries_user ON recoveries (user_id, created_at DESC);`,
  // Handle change history (ADR 0066). old_handle NULL: first set. new_handle NULL: removal.
  // old_set_at: when the old handle was set, so a removal does not reset the change cooldown.
  `CREATE TABLE handle_changes (
     id bigserial PRIMARY KEY,
     user_id text NOT NULL,
     old_handle text,
     new_handle text,
     old_set_at timestamptz,
     source text NOT NULL CHECK (source IN ('user', 'staff')),
     changed_at timestamptz NOT NULL DEFAULT now(),
     CHECK (old_handle IS NOT NULL OR new_handle IS NOT NULL)
   );
   CREATE INDEX handle_changes_user ON handle_changes (user_id, changed_at);`,
  // Partner requests from the site (ADR 0067, bipe#177). Deleted after PARTNER_KEEP_DAYS.
  `CREATE TABLE partner_requests (
     id bigserial PRIMARY KEY,
     organisation text NOT NULL,
     name text NOT NULL,
     email text NOT NULL,
     kind text NOT NULL,
     message text,
     lang text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Waitlist release (ADR 0089): the invite an entry got. The entry goes when that invite is used, expires or is revoked.
  `ALTER TABLE waitlist ADD COLUMN invite_id bigint REFERENCES invites(id), ADD COLUMN invited_at timestamptz;`,
  // Sign-up retry (ADR 0094): credentials sealed under a key only the phone has. Gone on first account read or after 7 days.
  `CREATE TABLE signup_replays (
     key_hash text PRIMARY KEY,
     user_id text NOT NULL,
     sealed bytea NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX signup_replays_user ON signup_replays (user_id);`,
  // Growth events (ADR 0098, bipe#67): uid is HMAC-SHA256 of the Matrix ID, never the ID. No content.
  // growth_sync: how far each Synapse source was read, and per-user counts that Synapse keeps no time for.
  `CREATE TABLE growth_events (
     uid text NOT NULL,
     event text NOT NULL,
     day date NOT NULL,
     n integer NOT NULL CHECK (n > 0),
     PRIMARY KEY (uid, event, day)
   );
   CREATE INDEX growth_events_event_day ON growth_events (event, day);
   CREATE TABLE growth_sync (
     source text PRIMARY KEY,
     position bigint NOT NULL
   );`,
  // Clickwrap terms (ADR 0113): one row per account and accepted legalVersion. No IP and no device data.
  `CREATE TABLE terms_acceptances (
     user_id text NOT NULL,
     version text NOT NULL,
     source text NOT NULL CHECK (source IN ('signup', 'app')),
     accepted_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, version)
   );`,
  // Company mode (ADR 0087, bipe#269): a company account is a second account of its owner's phone.
  `ALTER TABLE signups ADD COLUMN account_type text NOT NULL DEFAULT 'personal' CHECK (account_type IN ('personal', 'company'));`,
  // Organisation form (ADR 0126, bipe#410): the partner table becomes the organisation table, with the
  // questions on how many customers an organisation talks to and what it pays today. No email notice.
  `ALTER TABLE partner_requests RENAME TO organisation_requests;
   ALTER TABLE organisation_requests
     ADD COLUMN role text,
     ADD COLUMN cnpj text,
     ADD COLUMN customers_band text,
     ADD COLUMN channels text[] NOT NULL DEFAULT '{}',
     ADD COLUMN spend_band text,
     ADD COLUMN spend_note text;`,
  // Problem reports (bipe#367): files on disk under BUG_REPORTS_DIR/<id>/, 90 days. The outbox holds a Starlings
  // intake line only until Starlings takes it.
  `CREATE TABLE bug_reports (
     id uuid PRIMARY KEY,
     user_id text NOT NULL,
     text text NOT NULL,
     platform text NOT NULL CHECK (platform IN ('ios', 'android', 'other')),
     app_version text,
     build integer,
     os text,
     labels text[] NOT NULL DEFAULT '{}',
     files text[] NOT NULL DEFAULT '{}',
     intake_id text,
     relayed_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX bug_reports_user ON bug_reports (user_id);
   CREATE INDEX bug_reports_created ON bug_reports (created_at);
   CREATE TABLE intake_outbox (
     message_id text PRIMARY KEY,
     body jsonb NOT NULL,
     tries integer NOT NULL DEFAULT 0,
     next_at timestamptz NOT NULL DEFAULT now(),
     created_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Support DM (ADR 0114, ADR 0115): one room per user, the bot's sync position, and member replies already sent.
  // User texts go to Starlings through intake_outbox.
  `CREATE TABLE support_rooms (
     user_id text PRIMARY KEY,
     room_id text NOT NULL UNIQUE,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE support_sync (
     id integer PRIMARY KEY CHECK (id = 1),
     since text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE support_replies (
     message_id text PRIMARY KEY,
     created_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Remote critical banner (ADR 0117, bipe#386): at most one row.
  `CREATE TABLE remote_banner (
     singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
     body jsonb NOT NULL,
     set_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Organisation requests moved to the Bipe workspace on Starlings (bipe#273). The table was empty
  // when this was written (19 October 2026, after the one test row was deleted).
  `DROP TABLE IF EXISTS organisation_requests;`,
  // The name a user gives a personal invite, so it survives a new phone or a reinstall (bipe-shared openapi).
  `ALTER TABLE invites ADD COLUMN name text;`,
  // Person verification, trust step 5 (bipe#543). A challenge is single use and bound to one device key.
  // The result keeps the verified name and a keyed CPF hash, never the CPF, the PDF or the certificate.
  `CREATE TABLE govbr_challenges (
     id uuid PRIMARY KEY,
     user_id text NOT NULL,
     device_key text NOT NULL,
     code text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL,
     used_at timestamptz
   );
   CREATE INDEX govbr_challenges_user ON govbr_challenges (user_id);
   CREATE TABLE person_verifications (
     user_id text PRIMARY KEY,
     level text NOT NULL CHECK (level IN ('pix', 'govbr')),
     verified_name text NOT NULL,
     cpf_hash text NOT NULL UNIQUE,
     device_key text NOT NULL,
     verified_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Recovery that survives the App Store transfer (bipe#531): an iPhone moved its keychain items into the
  // app-group keychain group. One row per device; the device comes from the access token.
  `CREATE TABLE keychain_moves (
     user_id text NOT NULL,
     device_id text NOT NULL,
     moved_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, device_id)
   );`,
  // Novidades do Bipe (ADR 0117, bipe#383): one read-only room per user, news items, the delivery log, the bot's sync
  // position and the backfill request. opted_out: the user left the room or turned news off in Settings.
  `CREATE TABLE news_rooms (
     user_id text PRIMARY KEY,
     room_id text NOT NULL UNIQUE,
     opted_out boolean NOT NULL DEFAULT false,
     left_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE news_items (
     id text PRIMARY KEY,
     body text NOT NULL,
     link text,
     importance text NOT NULL CHECK (importance IN ('normal', 'important')),
     created_at timestamptz NOT NULL DEFAULT now(),
     done_at timestamptz
   );
   CREATE TABLE news_deliveries (
     item_id text NOT NULL REFERENCES news_items(id),
     user_id text NOT NULL,
     failed boolean NOT NULL DEFAULT false,
     sent_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (item_id, user_id)
   );
   CREATE INDEX news_deliveries_user ON news_deliveries (user_id);
   CREATE TABLE news_sync (
     id integer PRIMARY KEY CHECK (id = 1),
     since text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE news_state (
     id integer PRIMARY KEY CHECK (id = 1),
     backfill_requested_at timestamptz,
     backfill_done_at timestamptz
   );
   INSERT INTO news_state (id) VALUES (1);`,
  // Catálogo (ADR 0104) and Agenda (ADRs 0099 to 0103, docs/scheduling.md). One item table holds products and
  // services; a service has scheduling fields only when the Agenda uses it. Bookings keep no customer text (ADR 0102).
  // No two active bookings of one agenda overlap, buffers included: the exclusion constraint uses the agenda's
  // bigint key as a one-point range, so it needs no btree_gist extension.
  `CREATE TABLE catalog_items (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     kind text NOT NULL CHECK (kind IN ('service', 'product')),
     name text NOT NULL,
     price jsonb NOT NULL,
     description text,
     category text,
     active boolean NOT NULL,
     sort integer NOT NULL CHECK (sort >= 0),
     sold_out_on date,
     duration_minutes integer CHECK (duration_minutes >= 1),
     buffer_before_minutes integer CHECK (buffer_before_minutes >= 0),
     buffer_after_minutes integer CHECK (buffer_after_minutes >= 0),
     agenda_ids text[],
     photo bytea,
     photo_version text,
     archived_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX catalog_items_business ON catalog_items (business_id, sort, id) WHERE archived_at IS NULL;
   CREATE TABLE agenda_settings (
     business_id text PRIMARY KEY,
     published boolean NOT NULL DEFAULT false,
     time_zone text NOT NULL,
     min_notice_minutes integer NOT NULL,
     horizon_days integer NOT NULL,
     slot_step_minutes integer NOT NULL,
     cancel_window_minutes integer NOT NULL,
     confirm_mode text NOT NULL CHECK (confirm_mode IN ('auto', 'request')),
     max_open_bookings integer NOT NULL,
     reminder_minutes integer[] NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE agendas (
     id text PRIMARY KEY,
     seq bigserial UNIQUE,
     business_id text NOT NULL,
     name text NOT NULL,
     photo text,
     active boolean NOT NULL,
     sort integer NOT NULL CHECK (sort >= 0),
     availability jsonb NOT NULL DEFAULT '[]',
     deleted_at timestamptz
   );
   CREATE INDEX agendas_business ON agendas (business_id);
   CREATE TABLE agenda_overrides (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     agenda_id text NOT NULL REFERENCES agendas(id),
     date_from date NOT NULL,
     date_to date NOT NULL CHECK (date_to >= date_from),
     closed boolean NOT NULL,
     ranges jsonb NOT NULL
   );
   CREATE INDEX agenda_overrides_agenda ON agenda_overrides (agenda_id, date_from);
   CREATE TABLE bookings (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     service_id text NOT NULL REFERENCES catalog_items(id),
     agenda_id text NOT NULL REFERENCES agendas(id),
     agenda_seq bigint NOT NULL,
     start_at timestamptz NOT NULL,
     end_at timestamptz NOT NULL CHECK (end_at > start_at),
     busy_start timestamptz NOT NULL,
     busy_end timestamptz NOT NULL CHECK (busy_end > busy_start),
     buffer_before_minutes integer NOT NULL,
     buffer_after_minutes integer NOT NULL,
     status text NOT NULL CHECK (status IN ('held', 'requested', 'confirmed', 'done', 'cancelled', 'no_show')),
     customer_id text,
     customer_name text,
     CHECK ((customer_id IS NULL) <> (customer_name IS NULL)),
     source text NOT NULL CHECK (source IN ('customer', 'owner')),
     hold_expires_at timestamptz,
     ended_reason text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     EXCLUDE USING gist (int8range(agenda_seq, agenda_seq, '[]') WITH =, tstzrange(busy_start, busy_end) WITH &&)
       WHERE (status IN ('held', 'requested', 'confirmed'))
   );
   CREATE INDEX bookings_business ON bookings (business_id, start_at);
   CREATE INDEX bookings_customer ON bookings (customer_id, start_at) WHERE customer_id IS NOT NULL;`,
  // Fila virtual (ADR 0107), Orçamento (ADR 0106), Pedidos (ADR 0105). Records hold IDs, items, amounts, times and
  // status, never customer text. One active queue place and one open order per customer per business.
  `CREATE TABLE queue_settings (
     business_id text PRIMARY KEY,
     no_show_after_minutes integer NOT NULL CHECK (no_show_after_minutes >= 1)
   );
   CREATE TABLE queues (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     day date NOT NULL,
     time_zone text NOT NULL,
     open boolean NOT NULL,
     UNIQUE (business_id, day)
   );
   CREATE TABLE queue_places (
     id text PRIMARY KEY,
     queue_id text NOT NULL REFERENCES queues(id) ON DELETE CASCADE,
     business_id text NOT NULL,
     customer_id text,
     customer_name text,
     CHECK ((customer_id IS NULL) <> (customer_name IS NULL)),
     source text NOT NULL CHECK (source IN ('customer', 'owner')),
     service_id text,
     status text NOT NULL CHECK (status IN ('waiting', 'called', 'served', 'no_show', 'left')),
     joined_at timestamptz NOT NULL DEFAULT now(),
     called_at timestamptz,
     served_at timestamptz
   );
   CREATE INDEX queue_places_queue ON queue_places (queue_id, joined_at);
   CREATE UNIQUE INDEX queue_places_one_active ON queue_places (business_id, customer_id)
     WHERE customer_id IS NOT NULL AND status IN ('waiting', 'called');
   CREATE TABLE quote_requests (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     customer_id text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX quote_requests_business ON quote_requests (business_id, created_at);
   CREATE TABLE quotes (
     id text PRIMARY KEY,
     request_id text NOT NULL UNIQUE REFERENCES quote_requests(id),
     business_id text NOT NULL,
     customer_id text NOT NULL,
     status text NOT NULL CHECK (status IN ('offered', 'accepted', 'refused')),
     current_version integer NOT NULL,
     booking_id text,
     order_id text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX quotes_business ON quotes (business_id, updated_at);
   CREATE INDEX quotes_customer ON quotes (customer_id, updated_at);
   CREATE TABLE quote_versions (
     quote_id text NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
     version integer NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     valid_until timestamptz NOT NULL,
     lines jsonb NOT NULL,
     total_amount_cents bigint NOT NULL,
     visit_service_id text,
     PRIMARY KEY (quote_id, version)
   );
   CREATE TABLE order_settings (
     business_id text PRIMARY KEY,
     time_zone text NOT NULL,
     weekdays integer[] NOT NULL,
     cutoff text NOT NULL
   );
   CREATE TABLE orders (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     customer_id text,
     customer_name text,
     CHECK ((customer_id IS NULL) <> (customer_name IS NULL)),
     source text NOT NULL CHECK (source IN ('customer', 'owner')),
     lines jsonb NOT NULL,
     total_amount_cents bigint NOT NULL,
     fulfilment text NOT NULL CHECK (fulfilment IN ('pickup', 'delivery')),
     payment text NOT NULL CHECK (payment IN ('in_person', 'pix')),
     status text NOT NULL CHECK (status IN ('sent', 'accepted', 'refused', 'ready', 'done', 'cancelled')),
     refuse_reason text,
     quote_id text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX orders_business ON orders (business_id, created_at);
   CREATE INDEX orders_customer ON orders (customer_id, created_at) WHERE customer_id IS NOT NULL;
   CREATE UNIQUE INDEX orders_one_open ON orders (business_id, customer_id)
     WHERE customer_id IS NOT NULL AND status IN ('sent', 'accepted', 'ready');`,
  // CVM register check (ADR 0077, bipe#237): CVM's open register of investment service providers and its stop
  // orders, refreshed daily as a whole. Company data, no personal data. cnae_*: from the Receita scan, for the
  // financial CNAE rule.
  `CREATE TABLE cvm_registrations (
     cnpj text NOT NULL,
     source text NOT NULL,
     category text NOT NULL,
     status text NOT NULL CHECK (status IN ('active', 'cancelled', 'other')),
     registered_on date,
     cancelled_on date
   );
   CREATE INDEX cvm_registrations_cnpj ON cvm_registrations (cnpj);
   CREATE TABLE cvm_stop_orders (
     cnpj text NOT NULL,
     act text NOT NULL,
     act_on date NOT NULL,
     PRIMARY KEY (cnpj, act, act_on)
   );
   CREATE TABLE cvm_state (
     id integer PRIMARY KEY CHECK (id = 1),
     refreshed_at timestamptz,
     last_error text,
     last_error_at timestamptz
   );
   INSERT INTO cvm_state (id) VALUES (1);
   ALTER TABLE cnpj_registry ADD COLUMN cnae_main text, ADD COLUMN cnae_secondary text[];`,
  // Strategic pages at bipe.chat/proposta/ (ADR 0157, ADR 0158): one shared password (scrypt hash, one row), the
  // visitors by the email they typed, their sessions (SHA-256 of the secret) and the visit log. Visits keep no IP
  // and no user agent; they go after 365 days, and with the visitor (proposta forget).
  `CREATE TABLE proposta_password (
     id integer PRIMARY KEY CHECK (id = 1),
     password_hash text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE proposta_visitors (
     id serial PRIMARY KEY,
     email text NOT NULL UNIQUE,
     created_at timestamptz NOT NULL DEFAULT now(),
     last_seen_at timestamptz
   );
   CREATE TABLE proposta_sessions (
     token_hash text PRIMARY KEY,
     visitor_id integer NOT NULL REFERENCES proposta_visitors (id) ON DELETE CASCADE,
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL
   );
   CREATE INDEX proposta_sessions_visitor ON proposta_sessions (visitor_id);
   CREATE TABLE proposta_visits (
     id bigserial PRIMARY KEY,
     visitor_id integer NOT NULL REFERENCES proposta_visitors (id) ON DELETE CASCADE,
     at timestamptz NOT NULL DEFAULT now(),
     kind text NOT NULL CHECK (kind IN ('page', 'slide')),
     path text NOT NULL,
     slide integer,
     referrer text,
     utm jsonb NOT NULL DEFAULT '{}',
     city text,
     region text,
     country text
   );
   CREATE INDEX proposta_visits_at ON proposta_visits (at);
   CREATE INDEX proposta_visits_visitor ON proposta_visits (visitor_id, at);`,
  // Linked Apple or Google account for recovery (ADR 0096, bipe#305). subject_hash: HMAC-SHA256(pepper, issuer + sub);
  // no email, name or provider token. Nonces, states and handoffs are kept as SHA-256 hashes. link_events: 7 days.
  `CREATE TABLE account_links (
     user_id text NOT NULL,
     provider text NOT NULL CHECK (provider IN ('apple', 'google')),
     subject_hash text NOT NULL,
     linked_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, provider),
     UNIQUE (provider, subject_hash)
   );
   CREATE TABLE link_events (
     id text PRIMARY KEY,
     user_id text NOT NULL,
     provider text NOT NULL CHECK (provider IN ('apple', 'google')),
     change text NOT NULL CHECK (change IN ('linked', 'unlinked')),
     at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX link_events_user ON link_events (user_id, at DESC);
   CREATE TABLE link_nonces (
     nonce_hash text PRIMARY KEY,
     purpose text NOT NULL CHECK (purpose IN ('link', 'recovery')),
     user_id text,
     expires_at timestamptz NOT NULL
   );
   CREATE TABLE link_flows (
     id text PRIMARY KEY,
     provider text NOT NULL CHECK (provider IN ('apple', 'google')),
     purpose text NOT NULL CHECK (purpose IN ('link', 'recovery')),
     user_id text,
     app_id text NOT NULL,
     state_hash text UNIQUE,
     nonce_hash text NOT NULL,
     verifier text,
     subject_hash text,
     handoff_hash text UNIQUE,
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL,
     done_at timestamptz,
     used_at timestamptz
   );
   ALTER TABLE recoveries DROP CONSTRAINT recoveries_method_check;
   ALTER TABLE recoveries ADD CONSTRAINT recoveries_method_check CHECK (method IN ('token', 'email', 'guardian', 'cpf', 'apple', 'google'));`,
  // Work side opening hours (ADR 0138 rule 4, bipe#511): one row per company account; days as the contract's WorkDay list.
  `CREATE TABLE work_hours (
     user_id text PRIMARY KEY,
     enabled boolean NOT NULL,
     time_zone text NOT NULL,
     days jsonb NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Brand marks for resellers (ADR 0162, bipe#483). Invite codes only as SHA-256. Events: who did what, by account ID.
  `CREATE TABLE brand_mark_invites (
     id uuid PRIMARY KEY,
     brand_user_id text NOT NULL,
     label text NOT NULL,
     code_hash text NOT NULL UNIQUE,
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL,
     ended_at timestamptz,
     outcome text CHECK (outcome IN ('accepted', 'refused', 'cancelled'))
   );
   CREATE INDEX brand_mark_invites_brand ON brand_mark_invites (brand_user_id) WHERE ended_at IS NULL;
   CREATE TABLE brand_marks (
     id uuid PRIMARY KEY,
     brand_user_id text NOT NULL,
     reseller_user_id text NOT NULL,
     label text NOT NULL,
     invite_id uuid NOT NULL,
     granted_at timestamptz NOT NULL DEFAULT now(),
     ended_at timestamptz,
     ended_by text
   );
   CREATE UNIQUE INDEX brand_marks_active_pair ON brand_marks (brand_user_id, reseller_user_id) WHERE ended_at IS NULL;
   CREATE INDEX brand_marks_reseller ON brand_marks (reseller_user_id) WHERE ended_at IS NULL;
   CREATE TABLE brand_mark_events (
     id bigserial PRIMARY KEY,
     mark_id uuid,
     invite_id uuid,
     action text NOT NULL CHECK (action IN ('invite_created', 'invite_cancelled', 'accepted', 'refused', 'ended')),
     actor_user_id text NOT NULL,
     at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX brand_mark_events_actor ON brand_mark_events (actor_user_id, at);`,
  // Profile change facts (ADR 0049, bipe#598): dates only. The snapshot keeps HMAC digests of the current Synapse display
  // name and avatar URL to notice a change; never the name, the URL or an image.
  `CREATE TABLE profile_changes (
     id bigserial PRIMARY KEY,
     user_id text NOT NULL,
     kind text NOT NULL CHECK (kind IN ('name', 'photo')),
     source text NOT NULL CHECK (source IN ('matrix', 'public')),
     changed_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX profile_changes_user ON profile_changes (user_id, changed_at);
   CREATE TABLE profile_snapshots (
     user_id text PRIMARY KEY,
     name_digest text NOT NULL,
     photo_digest text NOT NULL,
     seen_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Account deletion (ADR 0140, bipe#528): one open request per account, the 72-hour wait and the job's progress.
  // waiting: cancellable until due_at. running: the job started (step = last finished step). done: the account is gone;
  // the row keeps only user_id and the times, for the verification-record retention. A cancel deletes the row.
  // last_error holds a step name and an HTTP status, never a body.
  `CREATE TABLE account_deletions (
     id text PRIMARY KEY,
     user_id text NOT NULL,
     device_id text,
     redact_messages boolean NOT NULL,
     state text NOT NULL CHECK (state IN ('waiting', 'running', 'done')),
     created_at timestamptz NOT NULL DEFAULT now(),
     due_at timestamptz NOT NULL,
     step text,
     redact_id text,
     tries integer NOT NULL DEFAULT 0,
     next_try_at timestamptz,
     last_error text,
     done_at timestamptz
   );
   CREATE UNIQUE INDEX account_deletions_one_open ON account_deletions (user_id) WHERE state IN ('waiting', 'running');
   CREATE INDEX account_deletions_due ON account_deletions (due_at) WHERE state IN ('waiting', 'running');`,
  // Theft protection (ADR 0044, ADR 0051, bipe#600, bipe#268): guardians, marks, and the phone of each account device.
  `CREATE TABLE guardians (
     owner_id text NOT NULL,
     guardian_id text NOT NULL,
     added_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (owner_id, guardian_id)
   );
   CREATE INDEX guardians_guardian ON guardians (guardian_id);
   CREATE TABLE theft_marks (
     id bigserial PRIMARY KEY,
     user_id text NOT NULL,
     stolen_at timestamptz NOT NULL DEFAULT now(),
     marked_by text NOT NULL,
     root_id bigint REFERENCES theft_marks (id),
     cleared_at timestamptz,
     cleared_by text
   );
   CREATE UNIQUE INDEX theft_marks_open ON theft_marks (user_id) WHERE cleared_at IS NULL;
   CREATE TABLE account_phones (
     user_id text NOT NULL,
     device_id text NOT NULL,
     phone_id text NOT NULL,
     seen_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, device_id)
   );
   CREATE INDEX account_phones_phone ON account_phones (phone_id);`,
  // Strategic pages (ADR 0160): slide titles, leave events (end the time on the last slide), and one summary email
  // per sitting. A proposta_summaries row is written before the send, so a sitting gets at most one email.
  `ALTER TABLE proposta_visits ADD COLUMN title text;
   ALTER TABLE proposta_visits DROP CONSTRAINT proposta_visits_kind_check;
   ALTER TABLE proposta_visits ADD CONSTRAINT proposta_visits_kind_check CHECK (kind IN ('page', 'slide', 'leave'));
   CREATE TABLE proposta_summaries (
     visitor_id integer NOT NULL REFERENCES proposta_visitors (id) ON DELETE CASCADE,
     started_at timestamptz NOT NULL,
     ended_at timestamptz NOT NULL,
     sent_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (visitor_id, started_at)
   );`,
  // Voice audio expiry (ADR 0164, bipe#622). voice_media: the uploads the apps registered, deleted when the file goes.
  // user_id is NULL after the account is deleted, so the purge still deletes its files. kept_media: per account.
  `CREATE TABLE voice_media (
     media_id text PRIMARY KEY,
     user_id text,
     transcript boolean NOT NULL,
     uploaded_at timestamptz NOT NULL,
     expires_at timestamptz NOT NULL,
     registered_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX voice_media_due ON voice_media (expires_at);
   CREATE INDEX voice_media_user ON voice_media (user_id);
   CREATE TABLE kept_media (
     user_id text NOT NULL,
     media_id text NOT NULL,
     reason text NOT NULL CHECK (reason IN ('kept', 'scam')),
     kept_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, media_id)
   );
   CREATE INDEX kept_media_media ON kept_media (media_id);`,
  // The owner's own linked number, encrypted (ADR 0191, bipe#787). NULL for links made before. Goes with the row.
  `ALTER TABLE phone_links ADD COLUMN number_enc bytea;`,
  // Assistants as chat members (ADR 0210, bipe#867): which accounts are AI assistants, their operator and model
  // location. Staff write it; ended rows stay for the history until the assistant or the operator is deleted.
  `CREATE TABLE assistant_accounts (
     user_id text PRIMARY KEY,
     operator_user_id text NOT NULL,
     model_location text NOT NULL CHECK (model_location IN ('brasil', 'fora', 'desconhecido')),
     registered_at timestamptz NOT NULL DEFAULT now(),
     ended_at timestamptz
   );
   CREATE INDEX assistant_accounts_operator ON assistant_accounts (operator_user_id);`,
  // Group links (ADR 0184, bipe#744): one link per admin and group, the code as a SHA-256 hash, the people it brought in.
  // created_by goes to NULL when the creator's account is deleted. Rows go 365 days after the link ends.
  `CREATE TABLE group_links (
     id bigserial PRIMARY KEY,
     code_hash text NOT NULL UNIQUE,
     room_id text NOT NULL,
     created_by text,
     signs_up boolean NOT NULL,
     signups integer NOT NULL DEFAULT 0 CHECK (signups >= 0),
     created_at timestamptz NOT NULL DEFAULT now(),
     expires_at timestamptz NOT NULL,
     revoked_at timestamptz
   );
   CREATE INDEX group_links_room ON group_links (room_id) WHERE revoked_at IS NULL;
   CREATE INDEX group_links_created_by ON group_links (created_by) WHERE created_by IS NOT NULL;
   CREATE TABLE group_link_joins (
     link_id bigint NOT NULL REFERENCES group_links(id) ON DELETE CASCADE,
     user_id text NOT NULL,
     signed_up boolean NOT NULL DEFAULT false,
     joined_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (link_id, user_id)
   );
   CREATE INDEX group_link_joins_user ON group_link_joins (user_id);
   ALTER TABLE signups ADD COLUMN group_link_id bigint REFERENCES group_links(id) ON DELETE SET NULL;`,
  // The groups service account left the room after its last link ended (ADR 0184).
  `ALTER TABLE group_links ADD COLUMN service_left boolean NOT NULL DEFAULT false;`,
  // When a code was last taken. A company sign-up takes its owner's invite but keeps no signups link (bipe#513),
  // so used_at, not the signups row, says that a personal invite is used. Earlier uses: the join, else the creation.
  `ALTER TABLE invites ADD COLUMN used_at timestamptz;
   UPDATE invites i SET used_at = coalesce((SELECT max(s.created_at) FROM signups s WHERE s.invite_id = i.id), i.created_at)
   WHERE i.uses_left = 0 OR EXISTS (SELECT 1 FROM signups s WHERE s.invite_id = i.id);`,
  // Personal invites last 7 days, not 30 (MZ, 2 Nov 2026). Unused ones made earlier get the same 7 days from their
  // creation, so those older than 7 days expire now and leave the invite list.
  `UPDATE invites SET expires_at = created_at + interval '7 days'
   WHERE created_by IS NOT NULL AND used_at IS NULL AND revoked_at IS NULL AND expires_at > created_at + interval '7 days';`,
  // The public photo is a copy of the Matrix avatar (ADR 0041, amended 2 Nov 2026): the mxc URI it copies.
  `ALTER TABLE public_profiles ADD COLUMN photo_source text;`,
  // Join pushes (bipe-chat/bipe#967): no row means both on.
  `CREATE TABLE notification_prefs (
     user_id text PRIMARY KEY,
     invite_joined boolean NOT NULL DEFAULT true,
     group_link_joined boolean NOT NULL DEFAULT true,
     updated_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Web sessions a phone approved (bipe#398): signing that phone out of a company account, or the theft mark, ends them.
  `CREATE TABLE web_links (
     user_id text NOT NULL,
     web_device_id text NOT NULL,
     approver_device_id text NOT NULL,
     linked_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, web_device_id)
   );
   CREATE INDEX web_links_approver ON web_links (user_id, approver_device_id);`,
  // Age signals (ADR 0229, bipe-chat/bipe#994): one band per account from the OS age range. No range, no date of birth.
  `CREATE TABLE age_signals (
     user_id text PRIMARY KEY,
     band text NOT NULL CHECK (band IN ('unknown', 'under_13', '13_15', '16_17', '18_plus')),
     source text NOT NULL CHECK (source IN ('apple', 'play', 'none')),
     method text,
     checked_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Social handles on the public profile (ADR 0228): { <registries/profiles.json socials id>: handle }.
  `ALTER TABLE public_profiles ADD COLUMN socials jsonb NOT NULL DEFAULT '{}'::jsonb;`,
  // User numbers (MZ, 3 Nov 2026): 1, 2, 3 in sign-up order, never reused, never changed. One counter row gives
  // them in the transaction of the signups row: a concurrent sign-up waits on the row lock, and a failed one rolls
  // the counter back, so there is no gap (a sequence leaves one). Deleted accounts keep their number unused, so
  // last minus the signups rows is the count of numbered accounts deleted. Earlier accounts: sign-up order.
  // The trigger fires before the conflict check: never INSERT INTO signups ... ON CONFLICT, it uses a number.
  `ALTER TABLE signups ADD COLUMN user_number bigint;
   UPDATE signups s SET user_number = o.n
     FROM (SELECT user_id, row_number() OVER (ORDER BY created_at, user_id) AS n FROM signups) o
    WHERE s.user_id = o.user_id;
   ALTER TABLE signups ALTER COLUMN user_number SET NOT NULL;
   ALTER TABLE signups ADD CONSTRAINT signups_user_number_key UNIQUE (user_number);
   CREATE TABLE user_number_counter (
     id boolean PRIMARY KEY DEFAULT true CHECK (id),
     last bigint NOT NULL CHECK (last >= 0)
   );
   INSERT INTO user_number_counter (last) SELECT count(*) FROM signups;
   CREATE FUNCTION signups_user_number() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'INSERT' THEN
       UPDATE user_number_counter SET last = last + 1 RETURNING last INTO NEW.user_number;
     ELSIF NEW.user_number IS DISTINCT FROM OLD.user_number THEN
       RAISE EXCEPTION 'signups.user_number never changes';
     END IF;
     RETURN NEW;
   END $$;
   CREATE TRIGGER signups_user_number BEFORE INSERT OR UPDATE OF user_number ON signups
     FOR EACH ROW EXECUTE FUNCTION signups_user_number();`,
  // Tool state, sector and steps of a work account (ADR 0194, bipe#799). The Agenda keeps agenda_settings as its
  // one record; tool_off marks a turned-off Agenda. Backfill: a tool with at least one record is live.
  `ALTER TABLE agenda_settings ADD COLUMN tool_off boolean NOT NULL DEFAULT false;
   CREATE TABLE business_tool_states (
     business_id text NOT NULL,
     tool text NOT NULL CHECK (tool IN ('catalog', 'orders', 'quotes', 'queue')),
     state text NOT NULL CHECK (state IN ('off', 'setup', 'live')),
     updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (business_id, tool)
   );
   CREATE TABLE business_work_settings (
     business_id text PRIMARY KEY,
     sector text,
     link_opened_at timestamptz,
     steps_done text[]
   );
   CREATE TABLE business_suggestion_dismissals (
     business_id text NOT NULL,
     suggestion text NOT NULL,
     dismissed_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (business_id, suggestion)
   );
   INSERT INTO business_tool_states (business_id, tool, state)
     SELECT DISTINCT business_id, 'catalog', 'live' FROM catalog_items WHERE archived_at IS NULL
     UNION SELECT DISTINCT business_id, 'orders', 'live' FROM orders
     UNION SELECT DISTINCT business_id, 'quotes', 'live' FROM quote_requests
     UNION SELECT DISTINCT business_id, 'queue', 'live' FROM queue_places;`,
  // First-contact outcomes (security.md rule 11, bipe#845, registries/reach.json). first_contacts: one row per
  // allowed first contact, the invitee only as a keyed hash, for recipientDays. reach_daily: per-sender counts per
  // day in Brazil, for dailyCountDays. reach_state: the read position in Synapse event_reports.
  `CREATE TABLE first_contacts (
     id bigserial PRIMARY KEY,
     inviter text NOT NULL,
     invitee_hash text NOT NULL,
     room_id text,
     sent_at timestamptz NOT NULL DEFAULT now(),
     outcome text CHECK (outcome IN ('accepted', 'declined')),
     outcome_at timestamptz,
     blocked_at timestamptz
   );
   CREATE INDEX first_contacts_inviter ON first_contacts (inviter, sent_at);
   CREATE INDEX first_contacts_invitee ON first_contacts (invitee_hash, inviter);
   CREATE INDEX first_contacts_room ON first_contacts (room_id, invitee_hash);
   CREATE INDEX first_contacts_sent ON first_contacts (sent_at);
   CREATE TABLE reach_daily (
     user_id text NOT NULL,
     day date NOT NULL,
     sent integer NOT NULL DEFAULT 0,
     accepted integer NOT NULL DEFAULT 0,
     declined integer NOT NULL DEFAULT 0,
     ignored integer NOT NULL DEFAULT 0,
     blocked integer NOT NULL DEFAULT 0,
     reported integer NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, day)
   );
   CREATE INDEX reach_daily_day ON reach_daily (day);
   CREATE TABLE reach_state (
     id integer PRIMARY KEY CHECK (id = 1),
     reports_cursor bigint NOT NULL
   );`,
  // Reach tiers (bipe#851): whether the sign-up's device was attested (ADR 0043). NULL for sign-ups before this column.
  `ALTER TABLE signups ADD COLUMN attested boolean;`,
  // The shop on the web (ADR 0195, bipe#804). A shop token is stored hashed; a claimed token stops working.
  `CREATE TABLE shop_tokens (
     token_hash text PRIMARY KEY,
     business_id text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     claimed_at timestamptz
   );
   ALTER TABLE bookings ADD COLUMN web boolean NOT NULL DEFAULT false, ADD COLUMN shop_token_hash text;
   ALTER TABLE orders ADD COLUMN web boolean NOT NULL DEFAULT false, ADD COLUMN shop_token_hash text;
   CREATE INDEX bookings_shop_token ON bookings (business_id, shop_token_hash) WHERE shop_token_hash IS NOT NULL;
   CREATE INDEX orders_shop_token ON orders (business_id, shop_token_hash) WHERE shop_token_hash IS NOT NULL;
   ALTER TABLE business_work_settings ADD COLUMN web_booking boolean NOT NULL DEFAULT true, ADD COLUMN web_orders boolean NOT NULL DEFAULT true;`,
  // Web places in the queue (ADR 0185, bipe#753), with the shop token of the shop on the web.
  `ALTER TABLE queue_places ADD COLUMN web boolean NOT NULL DEFAULT false, ADD COLUMN shop_token_hash text;
   CREATE INDEX queue_places_shop_token ON queue_places (business_id, shop_token_hash) WHERE shop_token_hash IS NOT NULL;
   ALTER TABLE business_work_settings ADD COLUMN web_queue boolean NOT NULL DEFAULT true;`,
  // Business pushes (ADR 0102, bipe#320): the switches, and one row per sent reminder or summary, kept 30 days.
  `ALTER TABLE notification_prefs ADD COLUMN booking_reminders boolean NOT NULL DEFAULT true,
     ADD COLUMN work_alerts boolean NOT NULL DEFAULT true, ADD COLUMN work_summary boolean NOT NULL DEFAULT true;
   CREATE TABLE business_pushes_sent (
     key text PRIMARY KEY,
     sent_at timestamptz NOT NULL DEFAULT now()
   );`,
  // bipe-chat/bipe#915: a signed-in session has its own count of wrong PINs, so it cannot block the PIN for recovery.
  `ALTER TABLE account_secrets ADD COLUMN pin_session_wrong_tries integer NOT NULL DEFAULT 0 CHECK (pin_session_wrong_tries >= 0),
     ADD COLUMN pin_session_blocked_at timestamptz;`,
  // A quote shared as a link (ADR 0185, bipe#754): a typed name and no request. The link is stored hashed.
  `ALTER TABLE quotes ALTER COLUMN request_id DROP NOT NULL, ALTER COLUMN customer_id DROP NOT NULL,
     ADD COLUMN customer_name text, ADD COLUMN link_hash text;
   ALTER TABLE quotes ADD CONSTRAINT quotes_one_customer CHECK ((customer_id IS NULL) <> (customer_name IS NULL));
   CREATE UNIQUE INDEX quotes_link ON quotes (link_hash) WHERE link_hash IS NOT NULL;`,
  // Parar de receber (ADR 0237, bipe#1013).
  `CREATE TABLE business_stops (
     customer_id text NOT NULL,
     business_id text NOT NULL,
     stopped_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (customer_id, business_id)
   );`,
  // Regions (ADR 0197): the region whose terms the account accepted. Every earlier row is Brazil.
  `ALTER TABLE terms_acceptances ADD COLUMN region text NOT NULL DEFAULT 'br';`,
  // Moves of a number between accounts (bipe#469). alerted_at: the holder got the notice; the 7 days count from then.
  `CREATE TABLE phone_moves (
     id text PRIMARY KEY,
     phone_hmac text NOT NULL,
     number_enc bytea NOT NULL,
     from_user text NOT NULL,
     to_user text NOT NULL,
     method text NOT NULL CHECK (method IN ('admin', 'pix', 'sms')),
     started_at timestamptz NOT NULL DEFAULT now(),
     ends_at timestamptz NOT NULL,
     alerted_at timestamptz,
     state text NOT NULL CHECK (state IN ('waiting', 'blocked', 'done')),
     ended_at timestamptz,
     notified_at timestamptz
   );
   CREATE UNIQUE INDEX phone_moves_one_waiting ON phone_moves (phone_hmac) WHERE state = 'waiting';
   CREATE INDEX phone_moves_from_user ON phone_moves (from_user);
   CREATE INDEX phone_moves_to_user ON phone_moves (to_user);`,
  // Number moves as profile facts (bipe#161): dates only, for windowDays.
  `ALTER TABLE profile_changes DROP CONSTRAINT profile_changes_kind_check, DROP CONSTRAINT profile_changes_source_check,
     ADD CONSTRAINT profile_changes_kind_check CHECK (kind IN ('name', 'photo', 'number_out', 'number_in')),
     ADD CONSTRAINT profile_changes_source_check CHECK (source IN ('matrix', 'public', 'phone'));`,
  // External calendars of an agenda (ADR 0101, bipe#319). The feed token only as a hash; busy blocks hold start and end.
  `CREATE TABLE agenda_feeds (
     agenda_id text PRIMARY KEY REFERENCES agendas(id) ON DELETE CASCADE,
     business_id text NOT NULL,
     token_hash text NOT NULL UNIQUE,
     include_first_name boolean NOT NULL DEFAULT false
   );
   CREATE TABLE busy_imports (
     id text PRIMARY KEY,
     business_id text NOT NULL,
     agenda_id text NOT NULL REFERENCES agendas(id) ON DELETE CASCADE,
     url text NOT NULL,
     last_checked_at timestamptz,
     failures integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX busy_imports_agenda ON busy_imports (agenda_id);
   CREATE TABLE busy_blocks (
     import_id text NOT NULL REFERENCES busy_imports(id) ON DELETE CASCADE,
     agenda_id text NOT NULL,
     start_at timestamptz NOT NULL,
     end_at timestamptz NOT NULL
   );
   CREATE INDEX busy_blocks_agenda ON busy_blocks (agenda_id, start_at);`,
  // People on a work account (ADR 0251, ADR 0252, bipe#1055). Each company account that exists gets its owner seat here:
  // a device whose session is older than the seat joins it on the first look, so no owner loses rights at deploy.
  `CREATE TABLE business_seats (
     id uuid PRIMARY KEY,
     business_id text NOT NULL,
     name text NOT NULL,
     role text NOT NULL CHECK (role IN ('owner', 'attendant')),
     status text NOT NULL CHECK (status IN ('waiting', 'active')),
     window_expires_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE UNIQUE INDEX business_seats_owner ON business_seats (business_id) WHERE role = 'owner';
   CREATE INDEX business_seats_business ON business_seats (business_id);
   CREATE TABLE business_seat_devices (
     business_id text NOT NULL,
     device_id text NOT NULL,
     seat_id uuid NOT NULL REFERENCES business_seats (id) ON DELETE CASCADE,
     kind text NOT NULL CHECK (kind IN ('phone', 'web')),
     added_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (business_id, device_id)
   );
   CREATE INDEX business_seat_devices_seat ON business_seat_devices (seat_id);
   CREATE TABLE business_seat_events (
     business_id text NOT NULL,
     action text NOT NULL,
     seat_id uuid,
     at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX business_seat_events_business ON business_seat_events (business_id, at);
   ALTER TABLE business_work_settings
     ADD COLUMN backup_rotation_pending boolean NOT NULL DEFAULT false,
     ADD COLUMN second_seat_skipped boolean NOT NULL DEFAULT false;
   INSERT INTO business_seats (id, business_id, name, role, status)
     SELECT gen_random_uuid(), user_id, 'Responsável', 'owner', 'active' FROM signups WHERE account_type = 'company';`,
  // Every proof of an account (ADR 0275, bipe#1239). person_identities keeps the rule one CPF, one account, because one
  // account now has a row per level. A proof binds to a master key (ADR 0239). A row with no master key signs no badge:
  // no pix or govbr badge has reached a person, so nobody loses a seal and the person verifies again.
  `CREATE TABLE person_identities (
     user_id text PRIMARY KEY,
     cpf_hash text NOT NULL UNIQUE
   );
   INSERT INTO person_identities (user_id, cpf_hash) SELECT user_id, cpf_hash FROM person_verifications;
   ALTER TABLE person_verifications
     DROP CONSTRAINT person_verifications_pkey,
     DROP COLUMN cpf_hash,
     DROP COLUMN device_key,
     ADD COLUMN master_key text NOT NULL DEFAULT '',
     ADD PRIMARY KEY (user_id, level);
   ALTER TABLE person_verifications ALTER COLUMN master_key DROP DEFAULT;`,
  // Who has each customer chat of a work account (ADR 0284 phase A, bipe#1292). Removing a seat puts its chats back in
  // the pool (ON DELETE SET NULL). No content.
  `CREATE TABLE business_chats (
     business_id text NOT NULL,
     room_id text NOT NULL,
     assignee_seat_id uuid REFERENCES business_seats (id) ON DELETE SET NULL,
     status text NOT NULL CHECK (status IN ('open', 'waiting', 'solved')),
     opened_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (business_id, room_id)
   );`,
  // Member identities for Interno (ADR 0284 phase B, bipe#1294). No foreign key to the seat: when the seat goes, the row
  // stays until retireMembers() has deactivated the Matrix user. The deletion sets retire.
  `CREATE TABLE business_members (
     seat_id uuid PRIMARY KEY,
     business_id text NOT NULL,
     user_id text NOT NULL UNIQUE,
     retire boolean NOT NULL DEFAULT false,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE INDEX business_members_business ON business_members (business_id);
   ALTER TABLE business_work_settings ADD COLUMN geral_room_id text;`,
  // Capacity of the node (ADR 0285, bipe#1312). Machine numbers and an account count only, no personal data. Raw samples
  // stay 7 days, one row per Brazil day stays 2 years (pruneCapacity). capacity_ooms keeps each OOM kill once, so a kill
  // that shows in many samples counts once.
  `CREATE TABLE capacity_samples (
     id bigserial PRIMARY KEY,
     taken_at timestamptz NOT NULL DEFAULT now(),
     accounts integer NOT NULL,
     sample jsonb NOT NULL
   );
   CREATE INDEX capacity_samples_taken_at ON capacity_samples (taken_at);
   CREATE TABLE capacity_days (
     day date PRIMARY KEY,
     samples integer NOT NULL,
     accounts_max integer NOT NULL,
     cpu_used_max bigint NOT NULL,
     cpu_allocatable bigint NOT NULL,
     memory_used_max bigint NOT NULL,
     memory_allocatable bigint NOT NULL,
     fs_used_max bigint NOT NULL,
     fs_capacity bigint NOT NULL,
     volume_ratio_max real NOT NULL,
     oom_kills integer NOT NULL
   );
   CREATE TABLE capacity_ooms (
     namespace text NOT NULL,
     pod text NOT NULL,
     container text NOT NULL,
     finished_at timestamptz NOT NULL,
     seen_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (namespace, pod, container, finished_at)
   );`,
  // Capacity alerts (ADR 0285, bipe#1313): one row per condition that holds now, and the one staff room of the support bot.
  `CREATE TABLE capacity_alerts (
     condition text PRIMARY KEY,
     since timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE capacity_alert_room (
     id integer PRIMARY KEY CHECK (id = 1),
     room_id text NOT NULL
   );`,
  // Signed lists (bipe-chat/bipe#1242): versions that came in through POST /v1/{typ} after the image was built. Public
  // data signed by the list signers, no personal data, kept for good as the public log (docs/signed-lists.md).
  `CREATE TABLE signed_lists (
     typ text NOT NULL,
     version bigint NOT NULL,
     envelope text NOT NULL,
     received_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (typ, version)
   );`,
  // Interno recovery key (ADR 0284 point 34, bipe#1294): the member identity's matrix-sdk recovery key, sealed with
  // RecoverySealer. It goes with the row when retireMembers() deletes it.
  `ALTER TABLE business_members ADD COLUMN recovery_enc bytea;`,
  // Public feed at bipe.chat/@handle (ADR 0280, bipe-chat/bipe#1177): one feed per handle owner, linked to one group.
  // Posts are the plain copies that a group admin's app sends. author_id is the admin who posted, never shown.
  `CREATE TABLE public_feeds (
     user_id text PRIMARY KEY,
     room_id text NOT NULL,
     status text NOT NULL DEFAULT 'test' CHECK (status IN ('test', 'live')),
     enabled boolean NOT NULL DEFAULT true,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE public_feed_posts (
     id text PRIMARY KEY,
     user_id text NOT NULL,
     author_id text,
     body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
     created_at timestamptz NOT NULL DEFAULT now(),
     removed_at timestamptz,
     removed_by text CHECK (removed_by IN ('owner', 'staff'))
   );
   CREATE INDEX public_feed_posts_page ON public_feed_posts (user_id, created_at DESC) WHERE removed_at IS NULL;
   CREATE INDEX public_feed_posts_author ON public_feed_posts (author_id);`,
  // ADR 0287: a one-time code to move a personal account's handle to a work account. Only the hash, for 10 minutes.
  `CREATE TABLE handle_moves (
     from_user text PRIMARY KEY,
     code_hash text NOT NULL UNIQUE,
     expires_at timestamptz NOT NULL
   );`,
  // bipe#402 (mz, 9 November 2026): Bipe keeps no records of company partners, who are not Bipe users.
  `DROP TABLE IF EXISTS cnpj_partners;`,
  // Verification schemes (ADR 0272, bipe-chat/bipe#1194): a claim and a dedupe key name their scheme. Every existing row is
  // Brazilian. One verified account per organisation and one account per person stay, now inside one scheme. The
  // existing CPF hashes stay valid: br.govbr keeps BIPE_CPF_HMAC_SECRET as its dedupe secret.
  `ALTER TABLE business_claims RENAME COLUMN cnpj TO org_id;
   ALTER TABLE business_claims ADD COLUMN scheme text NOT NULL DEFAULT 'br.cnpj';
   ALTER TABLE business_claims ALTER COLUMN scheme DROP DEFAULT;
   DROP INDEX business_claims_one_verified;
   CREATE UNIQUE INDEX business_claims_one_verified ON business_claims (scheme, org_id) WHERE status = 'verified';
   DROP INDEX business_claims_cnpj;
   CREATE INDEX business_claims_org ON business_claims (scheme, org_id);
   ALTER TABLE person_identities RENAME COLUMN cpf_hash TO dedupe_hash;
   ALTER TABLE person_identities ADD COLUMN scheme text NOT NULL DEFAULT 'br.govbr';
   ALTER TABLE person_identities ALTER COLUMN scheme DROP DEFAULT;
   ALTER TABLE person_identities DROP CONSTRAINT person_identities_cpf_hash_key, ADD UNIQUE (scheme, dedupe_hash);
   ALTER TABLE person_identities DROP CONSTRAINT person_identities_pkey, ADD PRIMARY KEY (user_id, scheme);`,
  // ADR 0283 rule 13 (bipe#1350): a signed-in phone resets a forgotten PIN, method device.
  `ALTER TABLE recoveries DROP CONSTRAINT recoveries_method_check;
   ALTER TABLE recoveries ADD CONSTRAINT recoveries_method_check CHECK (method IN ('token', 'email', 'guardian', 'cpf', 'apple', 'google', 'device'));`,
  // Indexes for two hot lookups: the push filter reads business_chats by room on every push
  // (push-filter.ts), and the invite reports and the invites foreign key read signups by invite.
  `CREATE INDEX business_chats_room ON business_chats (room_id) WHERE assignee_seat_id IS NOT NULL;
   CREATE INDEX signups_invite ON signups (invite_id) WHERE invite_id IS NOT NULL;`,
  // A person proof of any scheme (ADR 0272, bipe-chat/bipe#1195). The Brazilian levels pix and govbr name their scheme
  // and keep scheme NULL; level person stores its scheme. One row per level and scheme.
  `ALTER TABLE person_verifications ADD COLUMN scheme text;
   ALTER TABLE person_verifications DROP CONSTRAINT person_verifications_level_check;
   ALTER TABLE person_verifications ADD CONSTRAINT person_verifications_level_check CHECK (level IN ('pix', 'govbr', 'person'));
   ALTER TABLE person_verifications ADD CONSTRAINT person_verifications_scheme_check CHECK ((level = 'person') = (scheme IS NOT NULL));
   ALTER TABLE person_verifications DROP CONSTRAINT person_verifications_pkey;
   CREATE UNIQUE INDEX person_verifications_proof ON person_verifications (user_id, level, (coalesce(scheme, '')));`,
  // Reports and takedown on the public feed (bipe#1180). A report keeps no reporter; actions feed the transparency report.
  `CREATE TABLE public_feed_reports (
     id text PRIMARY KEY,
     post_id text NOT NULL,
     reason text NOT NULL CHECK (reason IN ('scam', 'illegal', 'hate', 'privacy', 'other')),
     state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'removed', 'kept')),
     created_at timestamptz NOT NULL DEFAULT now(),
     decided_at timestamptz
   );
   CREATE INDEX public_feed_reports_open ON public_feed_reports (state, created_at);
   CREATE INDEX public_feed_reports_post ON public_feed_reports (post_id);
   CREATE TABLE public_feed_actions (
     id bigserial PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     action text NOT NULL CHECK (action IN ('remove_post', 'restore_post', 'feed_off', 'feed_on', 'report_kept')),
     owner_id text,
     handle text,
     post_id text,
     report_id text,
     note text CHECK (length(note) <= 500)
   );
   CREATE INDEX public_feed_actions_at ON public_feed_actions (at);
   CREATE INDEX public_feed_actions_owner ON public_feed_actions (owner_id);`,
  // ADR 0298, bipe#1567: the language of server text per user (no row: pt), and the English text of a news item.
  `CREATE TABLE user_languages (
     user_id text PRIMARY KEY,
     lang text NOT NULL CHECK (lang IN ('pt', 'en')),
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   ALTER TABLE news_items ADD COLUMN body_en text;`,
  // ADR 0283, bipe#1351: the hardware key of each phone (P-256 SubjectPublicKeyInfo DER), which asks for a one-time
  // password. One key per Matrix device; the first key stays.
  `CREATE TABLE device_keys (
     user_id text NOT NULL,
     device_id text NOT NULL,
     public_key bytea NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     last_used_at timestamptz,
     uses integer NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, device_id)
   );`,
];

/** Applies the migrations up to `until` (tests stop before one to check its backfill). */
export async function migrate(db: Db, until = MIGRATIONS.length): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock(7140101)");
    await client.query("CREATE TABLE IF NOT EXISTS schema_version (version integer NOT NULL)");
    const { rows } = await client.query<{ version: number }>("SELECT version FROM schema_version");
    let version = rows[0]?.version ?? 0;
    if (rows.length === 0) await client.query("INSERT INTO schema_version VALUES (0)");
    for (; version < until; version++) {
      await client.query("BEGIN");
      await client.query(MIGRATIONS[version]!);
      await client.query("UPDATE schema_version SET version = $1", [version + 1]);
      await client.query("COMMIT");
    }
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.query("SELECT pg_advisory_unlock(7140101)").catch(() => {});
    client.release();
  }
}
