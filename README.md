# CafLife

A caffeine journal with interactive estimates, a drink planner, history summaries,
saved drinks, and optional Google sign-in with Supabase synchronization.

Built with Next.js, React, TypeScript, Tailwind CSS, Recharts, and Supabase.

## Run locally

Install Node.js 24 LTS, then open this folder in VS Code and run:

```sh
npm ci
npm run dev
```

Open http://localhost:3100. Choose **Try sample** to try the app without
setting up an account or database. Sample changes last only for that preview;
they are not saved across reloads.

## Enable accounts and saved data

1. Create or use your Supabase project.
2. On both new and legacy databases, run `supabase/migrations/001_caffeine.sql`
   followed by `supabase/migrations/002_owned_sync.sql` and
   `supabase/migrations/003_clock_tolerance.sql` before deploying the app.
   All three scripts can be reapplied in order. Early databases can have a working read path
   and still lack the receipt table required for saves. If you already ran 002
   on such a database, run all three scripts in order. Existing journal rows stay
   intact. Older clients can still use the original functions.
3. Enable Google under Supabase Authentication providers and configure its
   Google OAuth credentials. Use the callback URL shown by Supabase in Google.
4. Add `http://localhost:3100/` to Supabase Authentication's allowed redirect URLs.
5. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and
   **publishable key** (the legacy **anon** key also works). Restart the app.

These two values are sent to the browser. Never enter a Supabase secret or
service-role key here. Database row-level security enforces account isolation.
`.env.local` is ignored by Git.

Signed-in data is cached in IndexedDB and synchronized with Supabase. The service
worker supports cached offline use in production on HTTPS; it is disabled during
local development. Offline use requires an initial online visit.

## Check and build

```sh
npm run check   # Lint, TypeScript, and automated tests
npm run build   # Production build
npm run test:browser  # Chrome regression suite against the production build
npm start      # Serve the production build locally
```

Tests cover caffeine calculations, timezone behavior, browser storage, backups,
and database permissions and synchronization using an in-memory PostgreSQL engine.
They do not require live Supabase credentials.

## GitHub and Vercel

Commit the source files and `package-lock.json`. The `.gitignore` excludes installed
packages, generated output, local environment files, and deployment state.

Import the GitHub repository into Vercel and select the Next.js framework preset.
Use Node.js 24 and the default build/output settings. To enable accounts, set
`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Vercel's environment settings,
redeploy, and add the site's final HTTPS URL to Supabase's allowed redirect URLs.
Set the Supabase Site URL to your production URL. Only allow preview URLs you trust
if you also want Google sign-in on preview deployments.

CafLife production uses `https://caf-life-flax.vercel.app/` for both Site URL
and the exact Supabase redirect URL. Use the public domain from the beginning
of sign-in. Google should redirect to the Supabase provider callback. Avoid
using team-protected deployment addresses as the Site URL. Test cancellation
and successful consent in a browser without a Vercel session.

The app only opens onboarding once the initial sync confirms the profile is missing.
Pending and rejected edits are retained locally by account across sign-out.
Synced copies are cleared on sign-out. Settings offers a recovery export for
records rejected by the database. Backups and recovery exports contain personal
data and should be stored privately.

The v2 RPC checks the journal owner and stores receipt metadata for retry
detection. New deletions retain the row ID, type and revision for offline clients
and clear the row payload. Historical v1 receipts and tombstones are left intact.
Do not prune revisions without a full resync strategy for offline devices.

Legacy installations may contain several active profile rows for one account.
The upgrade preserves those rows and checks for an existing profile under the
per-account write lock. The app and backup export use the latest pending profile
edit, otherwise the highest saved revision. The unique index is created only on
databases without duplicate active profiles.

If a save fails, keep the site's browser storage intact. Open the same journal
and choose **Retry sync**. Pending edits reuse their original IDs. While the app
is open it retries failed saves after 15 seconds and again after another minute.
For a missing table or RPC, verify the migrations above, then retry. The status
**All changes saved** means the queue is empty and the server pull succeeded.

The database allows up to five minutes of device clock drift for caffeine and
energy timestamps. The app still prevents future logs. Previously rejected
valid logs retry once automatically after the upgrade. **Retry sync** resends
remaining rejected changes with their original IDs and revision checks.

The modeled peak of a single dose equals its label amount for every configured
half-life. Version 1 profiles retain the legacy peakTime field for compatibility.
Actual peak times on the planner are estimated from the drink timeline.

Code deployments do not apply database migrations. Manage database changes
separately from website builds.

## Project map

- `app/`: page, layout, global styles, and public configuration endpoint.
- `components/`: tracker, chart, forms, and the six UI components the app uses.
- `hooks/use-tracker.ts`: authentication, local changes, and synchronization.
- `lib/`: caffeine model, storage, validation, and styling helper.
- `public/`: app icons, install manifest, and service worker.
- `supabase/migrations/`: database schema, access policies, and functions.
- `tests/`: automated regression tests.

Caffeine levels are estimates, not medical measurements.

## Appearance

Settings → Appearance offers White coffee and Dark espresso. Choose **New theme** to start from the current palette. Changing modes in the editor keeps a separate draft for each mode until you close it. **Save & apply** saves the visible mode. Select a custom palette to edit, export or delete it.

Custom themes and the current override stay in this browser, scoped to the signed-in account. Guest and sample mode share a separate local library. **Use profile default** restores the synced light, dark or device preference. Export custom themes before clearing browser storage. Journal backups do not include them.

Use **Export JSON** to get a starter file. **Import JSON** opens a preview and disambiguates duplicate names. Files use the [LearnHarness theme structure](https://github.com/amosblomqvist/learnharness/blob/main/docs/themes.md) and can be up to 32 KiB. Include a name of 1–48 characters, a mode of `light` or `dark`, and a `colors` object with all twelve keys. Colors accept `#RGB` or `#RRGGBB`. CafLife uses `bold` for numeric values, `italic` for the curve and `code` for the chart marker. The other keys are `background`, `surface`, `border`, `text`, `textMuted`, `accent`, `error`, `success` and `warning`. Low-contrast drafts require correction before saving. **Improve contrast** offers an adjustment where possible.
