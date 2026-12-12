# HowToSetup — Install Equity.AI from scratch

Three install paths are described: **A) VPS (bare metal/systemd)**, **B) Docker Compose**, and the **database setup** (Supabase) they share. A hosted **Cloudflare deploy** is included as option C, and **static hosting (Hostinger / Netlify)** as option D.

Estimated time: 20–40 minutes. You will create accounts on **[supabase.com](https://supabase.com)** (free tier works) and either run locally/VPS/Docker, or optionally deploy to Cloudflare.

**Runtime requirements**

| Tool | Version | Notes |
|---|---|---|
| [Bun](https://bun.sh) | **1.3.14** pinned (`packageManager` in `package.json`; ≥ 1.2 works) | **The only required tool** — package manager, script runner and test runner. Always install with `bun install --frozen-lockfile` so `bun.lock` is honoured exactly. Installation: [Step 0](#step-0--install-bun-windows-macos-linux). |
| Node.js | not required | Every script (`build`, `build:worker`, `db:*`) runs on Bun. Do not use npm/pnpm/yarn installs. |
| Docker (Target B only) | ≥ 24 with Compose v2 | Base image pinned to `oven/bun:1.3.14`. |

### Which deployment target should I use?

| Target | Build command | Server features (`/api/chat`, `/api/demo`, server functions) | Use it for |
|---|---|---|---|
| **D — Static SPA (Vercel / Hostinger / Netlify)** — *primary, runs the public demo* | `bun run build` → `dist/` | No — uses Supabase RPCs instead; the Freya page shows a "not available on this deployment" panel (no broken chat box) | Public demo, simplest hosting |
| A — VPS · B — Docker · C — Cloudflare | `bun run build:worker` → `dist/server/` | Yes | Full self-hosted install incl. Freya AI chat |

All targets share the **same database setup (Step 1)** and the **same config file, `Project/.env` (Step 2)**.

### Archive layout (where things live)

```
archive-root/
├─ README.md  HowToSetup.md  CHANGELOG.md  CLAUDE.md  LICENSE-NOTE.md
├─ .env.example            ← template (identical copy in Project/)
├─ docker-compose.yml      ← Target B; reads Project/.env
├─ database/               ← schema.sql, seed.sql, upgrade-1.0.7.sql (paste into Supabase)
├─ docs/
└─ Project/                ← the application; run every bun command HERE
   ├─ .env                 ← YOU create this — the one and only real config file
   ├─ .env.example
   ├─ database/            ← identical copy of ../database (used by db:schema:check / db:verify)
   ├─ supabase/migrations/ ← source of the generated database/*.sql files
   ├─ src/  tests/  scripts/  package.json  bun.lock  Dockerfile …
```

**Rule of thumb:** open a terminal in `Project/`, keep `.env` in `Project/`. Nothing reads a `.env` at the archive root.

### Quick start (clean machine, ~10 minutes)

macOS / Linux:

```bash
# 0. Bun 1.3.14 installed (Step 0)   1. database/schema.sql run in Supabase (Step 1)
cd Project
cp .env.example .env                    # fill in the 5 Supabase values (Step 2)
bun install --frozen-lockfile
bun test                                # unit tests (pure business helpers)
bun run db:verify                       # optional: proves schema/seed/upgrade SQL on a throwaway Postgres
bun run dev                             # open the URL Vite prints; sign up and create a workspace
```

Windows (PowerShell):

```powershell
cd Project
Copy-Item .env.example .env             # then edit .env in Notepad / VS Code
bun install --frozen-lockfile
bun test
bun run db:verify
bun run dev
```

---

## Step 0 — Install Bun (Windows, macOS, Linux)

The project pins **Bun 1.3.14**. Any Bun ≥ 1.2 runs it, but installing the pinned version avoids lockfile and audit differences.

### Windows 10 / 11 (64-bit) — exact procedure

1. Open **Windows PowerShell** (Start → type `powershell` → *Windows PowerShell*). Administrator rights are **not** needed; Bun installs per user into `%USERPROFILE%\.bun`.
2. Install the pinned version:

   ```powershell
   iex "& {$(irm https://bun.sh/install.ps1)} -Version 1.3.14"
   ```

   (Latest version instead: `powershell -c "irm bun.sh/install.ps1 | iex"`.)
3. **Close every terminal window and open a new one** (including VS Code's integrated terminal). The installer adds `%USERPROFILE%\.bun\bin` to your user `PATH`, which only new terminals see.
4. Verify:

   ```powershell
   bun --version        # expected: 1.3.14
   where.exe bun        # expected: C:\Users\<you>\.bun\bin\bun.exe
   ```

**If something goes wrong**

| Symptom | Fix |
|---|---|
| `running scripts is disabled on this system` | Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, answer `Y`, then repeat step 2. |
| `bun : The term 'bun' is not recognized` | You are in an old terminal: close it and open a new one. Still missing? Run `$env:Path += ";$env:USERPROFILE\.bun\bin"` for this session and re-run the installer. |
| `irm : Could not establish trust relationship` / proxy errors | Corporate network: use the winget or npm route below. |
| `bun` crashes with "Illegal instruction" (older CPU without AVX2) | Reinstall the baseline build: `iex "& {$(irm https://bun.sh/install.ps1)} -Version 1.3.14 -ForceBaseline"` |
| Windows on ARM | Bun runs through x64 emulation; the steps above work unchanged. |

**Alternatives** (any one; then do steps 3–4):

```powershell
winget install --id Oven-sh.Bun -e                      # Windows Package Manager (latest; add --version 1.3.14 if listed)
scoop install bun@1.3.14                                # Scoop
npm install -g bun@1.3.14                               # only if Node.js is already installed
```

Upgrade or pin later with `bun upgrade` (latest) or by re-running step 2.

> Git Bash / WSL users: inside **WSL** use the Linux command below; in **Git Bash** use the PowerShell installer above (Git Bash shares the Windows `PATH`).

### macOS / Linux / WSL

```bash
curl -fsSL https://bun.sh/install | bash -s "bun-v1.3.14"
exec $SHELL            # reload PATH
bun --version          # 1.3.14
```

(Homebrew: `brew install oven-sh/bun/bun`.) Linux needs `unzip` installed first (`sudo apt install unzip`).

---

## Step 1 — Create the database (Supabase)

1. Sign up at [supabase.com](https://supabase.com) and create a **new project** (any region; free plan is fine). Save the database password.
2. Wait for provisioning, then open **Project Settings → API** and copy:
   - **Project URL** (e.g. `https://abcdefgh.supabase.co`)
   - **anon / publishable key**
   - **service_role key** (secret — server only)
3. Open the **SQL Editor** in the Supabase dashboard, create a new query, paste the entire contents of **`database/schema.sql`**, and press **Run**. **Use `schema.sql` OR the migrations, never both** (see "Database setup order" below). This creates all 30+ tables, RLS policies, functions, triggers, and the attachments storage bucket from scratch. ✅ Expected result: "Success. No rows returned".
4. *(Optional, recommended for the demo)* New query → paste **`database/seed.sql`** → replace `REVIEWER_EMAIL@example.com` (appears once, near the top) with the email you will register with in Step 3 → **Run**. Register that email **before** running the seed. This creates a demo workspace ("Acme Trading Co.") with 10 months of history:
   - customers, vendors, products with multi-location stock, paid / partial / unpaid invoices and payments;
   - **quotes in every status** (draft, sent, accepted, rejected, expired, and one converted into a real invoice with the same lines);
   - **purchase orders** draft / sent / cancelled / received (the received PO is linked to the vendor bill it became);
   - **credit notes** issued and applied, each linked to an invoice of the same customer;
   - **vendor payments** for two vendors, covering fully paid and part-paid bills;
   - **team**: if users named `priya.shah@example.com`, `leo.martins@example.com` and `ana.ruiz@example.com` exist in Supabase Auth, they are added as accountant / sales / viewer (the one-tap demo at `/api/demo` creates them automatically);
   - expenses, a recurring-invoice template and a manual journal entry.

   Every report, dashboard and Freya tool then has real, consistent numbers. Running the file twice does not duplicate anything.

> **Plain Postgres note:** the schema targets Supabase-compatible Postgres (it references `auth.users`, `auth.uid()` and the `storage` schema). For a fully self-hosted Postgres you must run [Supabase's auth migrations](https://github.com/supabase/postgres/tree/main/migrations) first, or use the hosted Supabase project — the recommended path.

> **psql fallback:** if your SQL client refuses the `ALTER TYPE ... ADD VALUE` statement inside one big transaction (older psql/node clients), run the two files statement-by-statement with `psql "$DATABASE_URL" -f database/schema.sql` instead. The Supabase SQL Editor and modern psql handle both files as-is.

## Step 2 — Run the application

### Common: configure environment (all targets)

There is exactly **one** configuration file for every target: **`Project/.env`**.

```bash
cd Project
cp .env.example .env       # Windows PowerShell: Copy-Item .env.example .env
```

| Target | How it reads `Project/.env` |
|---|---|
| Local dev, D (static build) | `bun run dev` / `bun run build` run inside `Project/`; Vite loads `.env` from there |
| A — VPS | `bun run build:worker` inside `Project/`; the systemd unit's `EnvironmentFile=` points at the same file |
| B — Docker | `docker compose --env-file Project/.env up -d --build` from the archive root |
| C — Cloudflare | build inside `Project/`; runtime secrets are entered in the Cloudflare dashboard |
| Vercel / Netlify / Hostinger | the same keys are entered in the host's environment settings (no file is uploaded) |

Open `Project/.env` and fill in the **five Supabase values** from Step 1.3 (keep `VITE_*` identical to their server-side twins). Leave the AI keys empty to start; add them later (Step 4).

| Variable | Required | When it is read | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | **yes** | **build time** (baked into the browser bundle) | Browser client; RLS applies with the user's JWT |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | yes (A/B/C) | runtime | Server-side client |
| `SUPABASE_SERVICE_ROLE_KEY` | yes (A/B/C) | runtime, **server only** | Workspace provisioning, team email lookup, AI data tools |
| `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | optional | runtime | Freya AI chat (Step 4) |
| `VITE_DEMO_EMAIL`, `VITE_DEMO_PASSWORD` | optional | build time | Shows the one-tap demo button (public demo only) |
| `DEMO_ENABLED`, `DEMO_EMAIL`, `DEMO_PASSWORD`, `DEMO_SETUP_TOKEN` | optional | runtime | One-time demo seeding via `POST /api/demo` (token at least 16 chars). Leave unset in production. |
| `VITE_APP_NAME`, `VITE_APP_TAGLINE`, `VITE_APP_LOGO_URL` | optional | build time | Product name / tagline / logo (Step 5) |
| `APP_PORT` | optional | Docker only | Host port (default 8787) |

```dotenv
SUPABASE_URL=https://abcdefgh.supabase.co
SUPABASE_PUBLISHABLE_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
VITE_SUPABASE_URL=https://abcdefgh.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_anon_key
```

### Target A — VPS (bare metal / systemd)

Requirements: Bun 1.3.14 (Step 0). Copy the whole `Project/` folder to the server, e.g. `/opt/equity-ai/Project`, and create `/opt/equity-ai/Project/.env`.

```bash
cd /opt/equity-ai/Project
bun install --frozen-lockfile   # restores exactly the versions in bun.lock
bun run build:worker            # production build (Vite + Cloudflare Workers target)
```

> **Note:** the default `bun run build` produces a **static SPA** (Target D). Targets A, B and C need the Workers build, hence `build:worker`.

> **Memory tip:** on machines with <4 GB free RAM the SSR stage can fail with `JavaScript heap out of memory`. Give the build more memory once: `NODE_OPTIONS=--max-old-space-size=6144 bun run build:worker` (PowerShell: `$env:NODE_OPTIONS='--max-old-space-size=6144'; bun run build:worker`).

Run the built Workers bundle locally with workerd (the Cloudflare Vite plugin emits `dist/server/wrangler.json` — this runs the exact production worker, no Cloudflare account or login needed):

```bash
bun x wrangler dev --config dist/server/wrangler.json --port 8787
```

> The build writes runtime server secrets to `dist/server/.dev.vars` automatically; **do not commit or ship `dist/`** — it is a build artifact regenerated from your `.env`.

Keep it alive with a systemd unit (`/etc/systemd/system/equity-ai.service`):

```ini
[Unit]
Description=Equity.AI app
After=network-online.target

[Service]
WorkingDirectory=/opt/equity-ai/Project
EnvironmentFile=/opt/equity-ai/Project/.env
ExecStart=/usr/local/bin/bun x wrangler dev --config dist/server/wrangler.json --port 8787
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now equity-ai
```

Expose it behind Nginx/Caddy with TLS on 443 proxying to `127.0.0.1:8787` (standard reverse-proxy config). **Firewall note:** only ports 80/443 should be public.

### Target B — Docker Compose

Requirements: Docker ≥ 24 with Compose v2. Create and fill **`Project/.env`** first (Step 2), then run from the **archive root** (where `docker-compose.yml` is):

```bash
docker compose --env-file Project/.env up -d --build
docker compose logs -f app      # wait for "Ready on http://..."
```

`--env-file Project/.env` is required: Compose uses it for the image build arguments (`VITE_*`), and the service's `env_file:` passes the same file to the running container. The app is published on **http://localhost:8787** (override `APP_PORT` in `Project/.env`).
The compose file contains **only the application**; the database lives in your Supabase project (Step 1) so your data survives redeploys.

### Target C — Hosted deploy (Cloudflare) — good for the public demo

The Cloudflare Vite plugin emits a deployable worker config at `dist/server/wrangler.json` during the build:

```bash
bun run build:worker
bun x wrangler deploy dist/server
```

Rename the default worker name in `wrangler.jsonc` first if needed. Add the same secrets in the Cloudflare dashboard (**Workers → your worker → Settings → Variables & Secrets**): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (+ optional `AI_API_KEY`).

### Target D — Static hosting (Hostinger / Netlify) — easiest public demo

`bun run build` (the default) produces a **pure static SPA** — no server required:

- `dist/` contains `index.html`, `assets/` and an `.htaccess` that rewrites every deep link (`/login`, `/invoices/123`, …) to the SPA entry.
- Just point the host at the `dist` output directory.
- **Vercel:** the included `vercel.json` sets install `bun install --frozen-lockfile`, build `bun run build`, output `dist`, and the SPA rewrite so deep links such as `/login` and `/dashboard` do not 404. No dashboard overrides are needed.

Because no server functions run on a static host, the app uses the Supabase client and the `invite_member` RPC for everything mutating — make sure the **`VITE_*` variables are present in the hosting build environment** (they are baked into the client bundle at build time):

```dotenv
VITE_SUPABASE_URL=https://abcdefgh.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your_anon_key
```

Freya (AI chat) needs the `/api/chat` server route, which a static host does not have. The Freya page detects this on load (it calls `GET /api/chat`) and shows a **"Freya isn't available on this deployment"** panel that explains how to enable it, instead of a chat box that fails. Every other module works fully. To use Freya, deploy with Target A, B or C (Step 4).

**Migrations matter on static hosts.** Team invites and workspace creation run through Supabase RPCs (`invite_member`, `create_workspace`) instead of server functions, so the database must include them — `database/schema.sql` already does. If your database was set up earlier, see "Upgrading an existing database" below.

## Step 3 — First login & admin access

1. Open the app (`http://localhost:8787`, or your domain).
2. On the login page, use **Sign Up** with your email and a password.
3. First sign-in asks workspace name + country → you are provisioned as **owner** of your own workspace automatically (a Supabase trigger does this). An owner can then invite teammates under **Settings → Team** with any of the roles `owner / admin / accountant / sales / inventory / viewer`.
4. If you ran `seed.sql`, your **demo workspace** now belongs to your account — use the workspace switcher in the top bar to jump between it and your personal signup workspace.

**Demo account for reviewers** (live demo: <https://equity-ai-wine.vercel.app>, then **Try the demo** or sign in manually):

| Email | Password | Role |
|---|---|---|
| `demo@equity.ai` | `demo1234` | owner of the seeded "Acme Trading Co." workspace |

This is a **public, intentionally published** demo login for an isolated sample workspace, not a secret. Production installs leave all `DEMO_*` variables unset.

## Step 4 — Optional: enable Freya (AI chat)

Pick one route in `.env`:

- **Option A — OpenRouter (bring-your-own, per user)**: each user pastes their own OpenRouter key in the app (**Settings → AI**) — no server env needed. Keys are stored in Supabase auth `user_metadata` and create at [openrouter.ai/keys](https://openrouter.ai/keys). Model is user-selectable; default `google/gemini-2.5-flash`.
- **Option B — platform-wide OpenAI-compatible endpoint**:
  ```dotenv
  AI_API_KEY=sk-...                              # an OpenRouter key works here too
  AI_BASE_URL=https://openrouter.ai/api/v1       # or OpenAI/your proxy
  AI_MODEL=gpt-4o-mini
  ```

Restart the app process afterward.

**What the Freya page shows** (it checks `GET /api/chat` when it opens):

| State | When | What the user sees |
|---|---|---|
| Ready | server route present **and** (`AI_API_KEY` set **or** the user saved an OpenRouter key) | the chat |
| Not configured | server route present, no key anywhere | a panel with a **Connect your key** button to Settings → AI; the composer is disabled |
| Not available on this deployment | static hosting (Target D, e.g. the Vercel demo): `/api/chat` does not exist | a panel explaining Freya needs Target A/B/C; the composer is disabled |

## Step 5 — Branding (no code changes)

Branding works at two levels. **Neither needs code edits.**

**1. Each workspace — in the app, Settings → Branding** (owners and admins):

| Setting | Appears in |
|---|---|
| Logo upload (PNG, JPG, SVG or WebP, max 1 MB) | sidebar workspace badge, printed / PDF invoices |
| Brand colour (hex, e.g. `#2E5CF6`) | sidebar badge, invoice header and rule |
| Invoice footer (up to 500 characters: bank details, terms, registration number) | bottom of every invoice and its PDF |

Workspace name, country, currency and tax regime stay under **Settings → Workspace**. Logos are stored in the public Supabase Storage bucket `branding`, in a folder named after the workspace id; only that workspace's owners and admins can upload or delete them (database-enforced). On a database installed before 1.0.7, run `database/upgrade-1.0.7.sql` first; until then the Branding tab shows that instruction.

**2. The product itself — in `Project/.env`** (whoever deploys the app):

```dotenv
VITE_APP_NAME=Acme Books                        # browser titles, sidebar, login, landing page, CSV exports, Freya's prompt
VITE_APP_TAGLINE=Accounting for small teams     # landing/browser title
VITE_APP_LOGO_URL=https://cdn.example.com/logo.svg   # or /logo.svg after placing logo.svg in Project/public/
```

These are build-time values: rebuild after changing them (`bun run build`, `bun run build:worker`, or `docker compose --env-file Project/.env up -d --build`). On Vercel/Netlify set them in the project's environment settings and redeploy. Unset values fall back to "Equity.AI" and the default mark.

Deeper visual changes (colours of the whole UI, page layouts) are code changes: theme tokens are in `src/styles.css`, country/currency presets in `src/routes/onboarding.tsx`.

## Verification checklist (a reviewer's smoke test)

- [ ] Inside `Project/`: `bun install --frozen-lockfile && bun test && bun run db:schema:check && bun run db:verify && bun run build` all succeed with only `.env.example` values
- [ ] Seeded demo: Quotes shows six statuses incl. one "converted" with its invoice; Purchase Orders shows draft/sent/cancelled/received; Credit Notes are each linked to an invoice; Vendor Payments lists two vendors; Settings → Team shows four people
- [ ] Freya on the static demo shows "not available on this deployment"; on Target A/B/C without a key it shows "not configured"
- [ ] Settings → Branding: upload a logo and pick a colour → the sidebar badge and the invoice print view change
- [ ] Quotes, Credit Notes, Purchase Orders and Bill Payments lists load (customer/vendor names shown)
- [ ] At phone width (~390 px): the menu button opens the sidebar drawer, the search icon opens the palette, tables scroll inside their card
- [ ] "Create Invoice" appears in the top bar only on the Invoices screens
- [ ] A `viewer` sees Settings, Workspace as read-only
- [ ] App loads at `/login`; signup creates a workspace automatically
- [ ] Create a quote → convert to invoice → its line appears in Accounting and Reports
- [ ] Auto-posted invoice journal entry visible in **Accounting** (DR Accounts Receivable)
- [ ] P&L & Balance Sheet show numbers from the seed or your test data
- [ ] Team invite requires owner/admin; a `viewer` role cannot mutate data (RLS rejects)
- [ ] CSV exports download from Reports and Compliance


---

## Demo account (one-tap login)

The public demo account is only active when the build receives the two `VITE_DEMO_*` variables. Without them, the one-tap button is hidden and no demo credential is included in the browser bundle.

| Item | Value |
|---|---|
| Email | `demo@equity.ai` |
| Password | `demo1234` |
| Workspace | "Acme Trading Co." (seeded, isolated from real tenants) |

**One-time setup (optional; run only after Step 1 (database) and Step 2 (server running) are done, then turn it off):**

1. Set `DEMO_ENABLED=true`, `DEMO_EMAIL`, `DEMO_PASSWORD` (same value as `VITE_DEMO_PASSWORD`) and a random `DEMO_SETUP_TOKEN` of **at least 16 characters** (e.g. `openssl rand -hex 24`) on the server, then start the app with Target A, B or C (the static build has no server routes).
2. Call the setup route once: `POST /api/demo` with the header `x-demo-setup-token: <DEMO_SETUP_TOKEN>`. It creates the demo user and seeds the workspace. A wrong token returns 401 (compared in constant time); with `DEMO_ENABLED` unset or the token missing or too short it returns 404 (fail-closed).
3. Set `VITE_DEMO_EMAIL` and `VITE_DEMO_PASSWORD` in the frontend build environment for the demo deployment, then rebuild.
4. For production, leave all `DEMO_*` and `VITE_DEMO_*` variables unset, or delete the demo user in Supabase.

## Database setup order

There is **one authoritative path per situation**:

| Situation | Run | Do NOT run |
|---|---|---|
| **Fresh database** (recommended) | `database/schema.sql`, then optionally `database/seed.sql` (replace `REVIEWER_EMAIL@example.com` first) | the migrations (they are already inside `schema.sql`) |
| **Existing database from an earlier version** | `database/upgrade-1.0.7.sql` (one file, idempotent) | `schema.sql` (it would fail on existing objects) |
| Supabase CLI users | `supabase db push` (applies `supabase/migrations/`) | `schema.sql` |

`database/schema.sql` and `database/upgrade-<version>.sql` are **generated** from `supabase/migrations/` by `bun run db:schema` (run inside `Project/`). `bun run db:schema:check` fails if either is stale; `bun run db:verify` installs them on a throwaway in-memory Postgres (no Docker, no Supabase account) and checks that `schema.sql` + `seed.sql` produce complete demo data and that the upgrade file turns a 1.0.5 database into exactly the same shape as a fresh install. Both commands use `Project/database/`, an identical copy of the top-level `database/` folder, so they work inside `Project/` without reaching outside it.

### Upgrading an existing database to 1.0.7

Paste **`database/upgrade-1.0.7.sql`** into the Supabase SQL Editor and press Run. It is idempotent (safe to re-run) and contains these migrations:

1. `supabase/migrations/20261105000000_add_missing_sales_document_fks.sql`: foreign keys for quotes, credit notes, purchase orders, bill payments
2. `supabase/migrations/20261120000000_harden_member_self_insert.sql`: stops users from adding themselves to workspaces they do not own
3. `supabase/migrations/20261120000001_account_balances_view.sql`: server-side trial-balance aggregation
4. `supabase/migrations/20261120000002_profiles_visible_to_teammates.sql`: teammates' names visible on the Team pages
5. `supabase/migrations/20261210000000_workspace_branding.sql`: workspace logo / colour / invoice footer and the `branding` storage bucket

Then refresh the demo data (optional): re-run `database/seed.sql`, or on a Target A/B/C server call `POST /api/demo` again — both only add what is missing.

## Security model (authentication and roles)

- **Authentication:** every app route sits under `_authenticated` (session required). Server functions use `requireSupabaseAuth` (`src/integrations/supabase/auth-middleware.ts`), which verifies the Bearer JWT with Supabase. `/api/chat` verifies the JWT with `auth.getUser(token)` **and** checks `organization_members` for the requested `organizationId` (403 otherwise).
- **Tenant isolation:** every business table has `organization_id` and RLS enabled. SELECT, INSERT and UPDATE require `is_org_member(organization_id, auth.uid())`. Client queries also filter by `organization_id` as defence in depth, including deletes and updates by id.
- **Roles** (`owner, admin, accountant, sales, inventory, viewer`) are enforced **in the database** with `has_org_role(...)`, so they cannot be bypassed by calling the API directly:

| Action | Allowed roles (RLS) |
|---|---|
| Update workspace details and branding; upload/delete logos | owner, admin |
| Delete workspace | owner |
| Invite, change role, remove member | owner, admin (the `invite_member` RPC and `inviteMember` server function re-check this) |
| Add yourself as a member | only to a workspace you created (onboarding) |
| Read another user's profile (name, avatar) | only users who share a workspace with you |
| Delete customers, invoices, payments, vendors, bills, expenses, products, quotes, POs, credit notes, accounts, journal entries | owner, admin |
| Delete document lines (invoice, quote, credit-note lines) | owner, admin, accountant, sales |

The UI hides or disables controls the user's role cannot use (`src/lib/use-org-role.ts`), but RLS is the enforcement point.

## Dependency audit

`bun audit` (Bun 1.3.14, run 2026-11-20 against `bun.lock`) reports **No vulnerabilities found**. Re-run any time with `bun run audit`. Transitive fixes are pinned in `package.json` `overrides` (`minimatch`, `esbuild`, `katex`, `mermaid`, plus the earlier list).

