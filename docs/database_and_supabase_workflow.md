# Database and Supabase workflow

Spelio's authoritative branch is `main`. The repository has a tracked `dev`
branch, but it is behind `main` and is not the migration source of truth.

The checked-out Supabase CLI link identifies DEVELOPMENT as project
`xxzugbaupdxqpkmwcuem` (`Spelio App Dev`). The production project is not
explicitly labelled in configuration; committed production content exports use
the project ref `pybyqcmzattdmdxuhrtl`. Confirm environment identity out of band
before any remote command. Never infer a safe deployment target from the active
CLI link alone.

## Migration workflow

- Treat committed files in `supabase/migrations/` as immutable once applied.
  Correct or normalize database state with a new additive migration.
- Never delete a migration file after it has been applied to any shared
  environment. The file is part of the audit trail and is required to rebuild a
  fresh database consistently.
- Make DEVELOPMENT and PRODUCTION schema and reference-content changes through
  committed migrations. Do not use the SQL editor or application/admin tooling
  to bypass migration history for changes that belong in the database baseline.
- Before any database deployment, compare the complete local migration sequence
  with `supabase migration list --linked` and run `supabase db push --linked
  --dry-run`. Stop on remote-only versions, unexplained local-only versions, or
  name/version mismatches.
- Migration-history repair is an audit operation, not a way to unblock a push.
  Mark a version applied only after direct schema/catalog/data evidence proves
  its complete effect exists, or after a documented later migration has
  deliberately superseded its intermediate state. Preserve the evidence and
  reconcile genuine missing or divergent state before repairing the ledger.
- Reconstruct locally with `supabase db reset` when the existing local Supabase
  stack is available. Do not install Docker solely to run this check.
- Run application checks with `npm test` and `npm run build` as appropriate.
- Do not push migrations to DEVELOPMENT or PRODUCTION without explicit review
  and authorization. Validate on DEVELOPMENT before considering production.

## Data API privileges

Supabase is removing historical automatic Data API grants for newly created
objects in `public`; the change reaches existing projects on 30 October 2026.
Spelio opts in explicitly. Migration `202609230001_explicit_data_api_privileges.sql`
normalizes existing table and function access and revokes automatic privileges
for future tables, sequences, and functions created by `postgres`.

References: [Supabase breaking-change notice](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)
and [Securing your API](https://supabase.com/docs/guides/api/securing-your-api).

PostgreSQL grants and RLS are separate layers. A grant makes an operation
reachable through PostgREST/GraphQL; an RLS policy then decides which rows that
operation may affect. A policy does not replace a grant, and a grant must not be
broader merely because RLS is enabled.

Every future `CREATE TABLE public...` migration must, in the same file:

1. enable RLS and add the required policies when the table is Data API-facing;
2. revoke inherited or legacy access explicitly:

   ```sql
   revoke all on table public.example from public, anon, authenticated, service_role;
   ```

3. grant only the evidenced operations to the roles that need them; a private
   table needs no subsequent grant;
4. explicitly address a sequence if the table uses `serial` or identity; and
5. explicitly revoke and regrant callable functions, especially SECURITY
   DEFINER functions.

Run the deterministic repository guard before committing:

```bash
npm run verify:supabase-privileges
```

The guard inventories all public table creation migrations, verifies that the
historical tables have a durable boundary, and rejects a new public table unless
its creating migration includes the four-role revoke above. The focused database
regression is `supabase/tests/data_api_privileges.sql`; `supabase test db` runs it
against a reset local Supabase database and the script rolls back.

## Learner analytics rollout

1. Review the bilingual Privacy notice, processors, logs and objection mechanism before enabling collection. Document the UK GDPR lawful basis and assess PECR, including safeguards for younger learners. First-party operation alone does not establish an exemption. The [ICO statistical purposes guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) limits visitor tracking. Avoid cross-visit identifiers. See [the assessment below](#analytics-privacy-assessment) and [Play Console settings](../android/README.md#google-play-data-safety-review) before enabling collection.
2. Follow the migration workflow above for each verified project, development first. Check pg_cron availability and migration privileges. After reviewing the dry run and obtaining deployment approval, use `supabase db push --linked` with only the expected pending migrations including `202612160001_learner_analytics.sql`. Verify the [daily aggregation job](#daily-analytics-retention) after all four analytics migrations. Run `tests/learnerAnalytics.sql` only on disposable databases with the migration installed. It truncates inside a rolled-back transaction.
3. For each authorised Supabase Auth administrator, merge boolean `learning_admin: true` into server-controlled `app_metadata` via the trusted Admin API. Preserve other metadata. Sign in again for a fresh JWT. Remove the claim to withdraw access and account for outstanding token lifetimes. Ordinary signed-in accounts cannot query the report. Use the existing `VITE_ADMIN_REPOSITORY=supabase`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Verify /admin/analytics with and without access.
4. Configure production Vercel with the matching `SUPABASE_URL` (defaults to the public project URL) and server-only `SUPABASE_SERVICE_ROLE_KEY`. Never prefix secrets with VITE_. Set `LEARNER_ANALYTICS=enabled` only in production and `VITE_LEARNER_ANALYTICS=enabled` only for approved production client builds. Rebuild and deploy web after review. Leave flags unset in development, preview, automated and internal builds. Removing the server flag and redeploying stops ingestion. Missing migrations produce an unavailable report and failed writes without interrupting practice.
5. This rollout covers the website and Android TWA only. Leave bundled iOS builds unchanged. Test the hosted preference on Android before enabling learner analytics. For internal testing use Do Not Track or the Privacy exclusion before practice. Supabase sign-in alone excludes learner and typo reports but does not suppress Vercel page views.

Only the production host accepts reports. A per-instance limit of 240 submissions per address per minute can undercount shared networks and cannot stop distributed abuse. No address is written to the analytics table. Review infrastructure logs separately. Each launch sends a start, cumulative counts and a finish with at most one retry per submission. Missed starts, offline use and suspended apps can undercount. No replay on restart. See section 17 of the MVP specification for reporting conventions.

### Review recall upgrade for existing installations

After the checks and approval above, apply `202612160002_review_recall.sql` in development first. Verify both RPC paths and admin reports, then repeat the history check, dry run and approval for production. Apply the migration before deploying the API and hosted client. Keep existing collection flags unchanged. No new native build or backfill.

Cached clients keep using `record_learning`. Measured reviews use `record_review_learning` with two cumulative counts on the same launch. Only completed positions with prior local spelling errors qualify, including standalone “Revisit a few words” practice and excluding injected quick recaps. The report sums counts over the same UTC start window and divides totals. NULL means no measurements, zero attempts means no rate. Both counts roll up with their UTC start day. No word IDs or additional events.

### Engagement milestones

1. Review the new cross-visit local storage under PECR and UK GDPR before enabling it, including the statistical-purpose conditions, objection, younger users and whether prior consent is necessary. A lack of server-side identity does not settle this. Confirm the bilingual notice and [Google Play answers](../android/README.md#google-play-data-safety-review). If prior consent is needed, leave milestone measurement disabled pending an approved mechanism.
2. Follow the approved migration workflow above, development first. Apply `202612160003_engagement_milestones.sql` before releasing the app. Apply the daily aggregation upgrade below and check admin access. Run `tests/engagement.sql` on a disposable database only. No change to existing RPCs, client payloads or collection flags.
3. Keep the new flags unset until approved. For production web and Android TWA only, set server `ENGAGEMENT_MILESTONES=enabled` and build with `VITE_ENGAGEMENT_MILESTONES=enabled` alongside the existing learner analytics flags. Deploy the API before or with the matching client. A client enabled too early can consume milestones without delivering them. No iOS update.

The existing all-session local total includes earlier and excluded practice and lacks distinct dates. Use only new, eligible finish callbacks, once per launch. Count journey, library and review classifications (including standalone Revisit), excluding separately classified shared, custom, support and other practice. An injected recap is part of its parent. Under an exclusive Web Lock, `spelio-engagement-v1` stores a session count capped at 50 and up to nine distinct UTC dates from the device clock, replaced by a completion flag at ten. No identifier or queued submissions persist. Reset progress leaves this separate analytics state intact. Opt-out, Do Not Track and signed-in use pause measurement without catch-up. Blocked storage or missing Web Locks skips measurement.

Each newly reached threshold gets a separate random code including the UTC submission day and its own request, without a session ID, date history or content. Persist progress first. One in-memory retry on network or server failure reuses that UUID. Only ten lifetime counters and their first dates remain beyond the 90-day reporting window. Period totals use server receipt dates including today, not the session start date. The first report marks observed coverage, not a common cohort start.

Storage clearing, profile changes and reinstallations can restart measurement. People sharing a profile count together and multiple devices can count separately. Missed reports, interrupted requests, clock errors, old clients, opt-outs and abuse can skew totals. Later thresholds may exceed earlier ones, especially in a short period. Do not derive conversion, retention percentages or per-person averages.

### Daily analytics retention

Apply `202612160004_daily_learning_totals.sql` after 0001–0003 as one transaction, development first. Use the existing cron owner. Deploy the compatible API before the new hosted client and publish the revised notice only once retention is verified. Keep both milestone flags off. No native update. The old two 00:05 purges kept individual records for 90 UTC dates because the reports queried them directly. The upgrade replaces those jobs and immediately folds all closed dates still in range into daily sums. It leaves lifetime counters and first dates intact. Previously deleted records cannot be recovered. Closing a day is irreversible, so compare all three report windows before and after on a disposable copy. Apply `202612160005_restore_word_list_reporting.sql` next to include low-volume lists in the admin report. No backfill is needed. Run `tests/learnerAnalytics.sql`, `tests/engagement.sql` and `tests/dailyLearning.sql` only on a disposable seeded database.

- The `close-learning-days` job runs hourly at minute 10, normally closing dates at 00:10 UTC. Check cron timezone, ownership, both old jobs absent, successful run history and oldest raw dates. Alert on missed closures. After fixing a failure the owner can rerun `select public.close_learning_days();` safely. A scheduler outage extends physical retention. The reports combine open rows with closed totals in one snapshot. The job briefly locks writers and moves records and deletes originals atomically. Lifetime counts advance only on new receipts.
- Sessions have 1–11 words and no durable retry queue. Keep the start day and next UTC day (normally 24–48 hours plus ten minutes) for overnight or suspended practice. A late completion updates the original day until closure. Later progress and completion cannot recreate a row. Milestones need only one day of batching, with five minutes of midnight grace for two normally five-second requests separated by two seconds. Delete at the next closure (normally within 24 hours and ten minutes).
- UUIDv8 uses a UTC day prefix and 90 random bits. The server rejects expired or future codes even after deletion. Clock errors, suspended requests and sessions resumed after closure can undercount. The server receipt date remains authoritative. Cached UUIDv4 clients have no issuance day. Keep only SHA-256 of those random IDs and expiry after closure, through the third UTC date from receipt, covering one extra daily cycle for a suspended retry. Remove that compatibility path when old clients retire. After digest expiry an undated replay is indistinguishable from a new submission. Unbounded protection would require rejecting old clients or retaining identifiers indefinitely. Neither code format authenticates events.
- Retain today and the previous 89 UTC dates of totals. Sum counts before dividing. Keep review counts only at day level and separate practice, platform and public-list breakdowns. Rank public lists by starts descending, then catalogue name and ID. Show up to ten, including lists with a single start. No new drill-downs or cross-tabulations.

## Analytics privacy assessment

**Decision pending for the website and Android TWA.** Review the current services as well as the proposed learner counts. A first-party endpoint, a cookieless SDK or an opt-out does not settle UK GDPR or PECR. No new consent mechanism is implemented.

| Purpose | Data minimisation and remaining checks |
| --- | --- |
| Improve navigation | Vercel counts sanitised public paths, visits and referrals, with a short-lived visitor hash, broad geography and browser/device information. Confirm live SDK storage/access, referrers, hash inputs, provider retention and any secondary use. Keep bot protection separate. |
| Improve spelling materials and completion | Supabase matches cumulative word counts and completion to a random, in-memory launch code. Only the start day, type, platform, eligible public list, totals (including eligible review attempts and successful recalls) and completion flag accompany it. No typed answers, custom identifiers, IP column or cross-launch key. Check whether sparse combinations and infrastructure logs could still single someone out. |
| Evaluate mobile typing help | Supabase increments aggregate counters by outcome, platform, practice context and strict mode. No typed characters, word IDs or session key. No scheduled expiry for these totals. Review continued need and small counts. |

**Choice and boundaries.** The Privacy page preserves the original local objection flag until changed or site data is cleared. Other profiles need their own choice. This flag only remembers a requested preference. Document the strictly necessary rationale for that storage. Do Not Track takes precedence. Unreadable storage suppresses reporting. A failed write blocks reports on the current page and displays a warning. Objection cancels queued work and signals active Spelio requests to abort. It cannot recall received data or control requests already sent by the Vercel SDK. Verify live browser traffic, including across tabs. Test the choice on shared school devices. Security rate limits, list creation, feedback and local learning progress have separate purposes.

**PECR.** Map each client storage/access operation, including temporary memory, SDK and device signals. Where regulation 6 applies, establish an exception or obtain prior consent. Under the [ICO statistical purposes guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/), verify sole service improvement, anonymous aggregate results, no individual tracking or decisions, only necessary processing before aggregation, and processors acting solely on instructions. Check that information and a free, easy objection are sufficiently prominent before collection. Check this on the first page view, when the privacy page is accessible through the main menu. If these tests fail, withhold the affected collection pending a valid alternative or approved consent flow.

**Retention and scope.** [Daily aggregation](#daily-analytics-retention) shortens matching. It does not establish compliance. Recheck whether faster aggregation is practical and whether any individual records, including temporary replay digests, remain necessary. Review milestone storage across visits before activation. Single-start lists, broad daily totals, rare milestones and differences between reports can reveal activity in a small school or alongside logs. Restrict admin access, avoid joins or exports and review identifiability in context before relying on anonymous outputs. Assess each non-UK jurisdiction separately, including any prior consent requirement. Verify actual request, IP, payload, backup, WAL and provider log access and expiry independently of database cleanup.

**UK GDPR and younger learners.** Treat linkable request data and pseudonymous rows as potentially personal. For improvement statistics where PECR permits, assess [legitimate interests](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/legitimate-interests/what-is-the-legitimate-interests-basis/). The benefit is identifying confusing materials and input problems. Test whether aggregate counts alone suffice and weigh unexpected measurement, shared devices and re-identification against no profiling, limited fields and objection. Record the decision per purpose. Where consent is required, do not substitute legitimate interests. Assess security processing separately.

Confirm the controller, contact handling via Feedback, processors, contracts, international transfers, actual retention/deletion of feedback, shared lists/audio and logs, rights procedures and any missing notice details including the chosen lawful bases. List expiry ends access and does not prove immediate deletion. Verify whether the [Children’s Code](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/children-and-the-uk-gdpr/what-should-our-general-approach-be-to-handling-children-s-personal-information/) applies. Assess best interests, plain-language explanations, high-privacy defaults including whether analytics should start off, and school use. Complete a DPIA where required before processing, including likely high-risk use. Seek specialist review where uncertain.
