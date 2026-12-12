// Verifies the database scripts on a clean, in-memory Postgres (PGlite, no
// Docker or Supabase account needed):
//
//   bun run db:verify
//
// 1. creates minimal stand-ins for the Supabase `auth` and `storage` schemas,
// 2. runs database/schema.sql exactly as a buyer would (one transaction, like
//    the Supabase SQL Editor),
// 3. runs database/seed.sql twice (the second run must be a no-op),
// 4. asserts the demo data for every module is complete and consistent,
// 5. applies database/upgrade-<version>.sql to a 1.0.5-era database (twice) and
//    checks it ends up identical to a fresh install.
// Exits non-zero on the first failure.
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";

const DB_DIR = "database"; // run from the project folder (Project/ in the archive ships Project/database/)
const db = new PGlite();
let failures = 0;

const STUBS = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text, created_at timestamptz DEFAULT now(),
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb
);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean DEFAULT false,
  file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT string_to_array(name, '/') $$;
`;

async function run(name: string, sql: string) {
  try {
    await db.exec(sql);
    console.log(`  ok    ${name}`);
  } catch (e) {
    console.error(`  FAIL  ${name}: ${(e as Error).message}`);
    process.exit(1);
  }
}

async function expect(
  name: string,
  sql: string,
  check: (rows: Record<string, unknown>[]) => boolean,
) {
  const { rows } = await db.query<Record<string, unknown>>(sql);
  if (check(rows)) {
    console.log(`  ok    ${name}`);
  } else {
    failures++;
    console.error(`  FAIL  ${name}\n        got: ${JSON.stringify(rows)}`);
  }
}
const n = (rows: Record<string, unknown>[], key = "n") => Number(rows[0]?.[key] ?? -1);

console.log(`Verifying ${DB_DIR}/schema.sql and ${DB_DIR}/seed.sql on a clean Postgres…`);
await run("Supabase auth/storage stand-ins", STUBS);
await run("schema.sql", readFileSync(`${DB_DIR}/schema.sql`, "utf8"));
await run(
  "demo users (owner + 3 teammates)",
  `INSERT INTO auth.users (email, raw_user_meta_data) VALUES
     ('owner@verify.test', '{"full_name":"Demo Owner"}'),
     ('priya.shah@example.com', '{}'), ('leo.martins@example.com', '{}'), ('ana.ruiz@example.com', '{}');`,
);
const seed = readFileSync(`${DB_DIR}/seed.sql`, "utf8").replaceAll(
  "REVIEWER_EMAIL@example.com",
  "owner@verify.test",
);
await run("seed.sql", seed);
await run("seed.sql again (must skip, not duplicate)", seed);

await expect("one demo workspace", `SELECT count(*) n FROM organizations`, (r) => n(r) === 1);
await expect(
  "16 invoices with paid/partial/sent statuses",
  `SELECT count(*) n, count(DISTINCT status) s FROM invoices`,
  (r) => n(r) === 16 && n(r, "s") === 3,
);
await expect(
  "quotes: one per status",
  `SELECT string_agg(status::text, ',' ORDER BY status::text) s FROM quotes`,
  (r) => r[0]?.s === "accepted,converted,draft,expired,rejected,sent",
);
await expect(
  "converted quote = its invoice (same total)",
  `SELECT count(*) n FROM quotes q JOIN invoices i ON i.id = q.converted_invoice_id WHERE q.status = 'converted' AND q.total = i.total`,
  (r) => n(r) === 1,
);
await expect(
  "purchase orders: draft/sent/cancelled/received",
  `SELECT string_agg(status::text, ',' ORDER BY status::text) s FROM purchase_orders`,
  (r) => r[0]?.s === "cancelled,draft,received,sent",
);
await expect(
  "received PO = its bill (same total)",
  `SELECT count(*) n FROM purchase_orders p JOIN bills b ON b.id = p.converted_bill_id WHERE p.status = 'received' AND p.total = b.total`,
  (r) => n(r) === 1,
);
await expect(
  "every credit note is linked to an invoice of the same customer",
  `SELECT count(*) n FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id AND i.customer_id = cn.customer_id`,
  (r) => n(r) === 2,
);
await expect(
  "vendor payments: 3 payments, 2 vendors, bills paid and partial",
  `SELECT count(*) n, count(DISTINCT bp.vendor_id) v, string_agg(DISTINCT b.status::text, ',') s
     FROM bill_payments bp JOIN bill_payment_links l ON l.bill_payment_id = bp.id JOIN bills b ON b.id = l.bill_id`,
  (r) => n(r) === 3 && n(r, "v") === 2 && r[0]?.s === "paid,partial",
);
await expect(
  "team: owner + accountant + sales + viewer, all with names",
  `SELECT count(*) n FROM organization_members m JOIN profiles p ON p.id = m.user_id WHERE p.full_name IS NOT NULL`,
  (r) => n(r) === 4,
);
await expect(
  "all customer/vendor references resolve (no orphans)",
  `SELECT (SELECT count(*) FROM quotes WHERE customer_id IS NULL)
        + (SELECT count(*) FROM purchase_orders WHERE vendor_id IS NULL)
        + (SELECT count(*) FROM credit_notes WHERE customer_id IS NULL)
        + (SELECT count(*) FROM bill_payments WHERE vendor_id IS NULL) AS n`,
  (r) => n(r) === 0,
);
await expect(
  "every posted journal entry is balanced",
  `SELECT count(*) n FROM (SELECT entry_id FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
     WHERE e.is_posted GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x`,
  (r) => n(r) === 0,
);
await expect(
  "account_balances view returns balances",
  `SELECT count(*) n FROM account_balances`,
  (r) => n(r) > 0,
);
await expect(
  "workspace branding: columns, public 'branding' bucket, 4 storage policies",
  `SELECT (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='organizations'
             AND column_name IN ('logo_url','brand_color','invoice_footer')) AS cols,
          (SELECT count(*) FROM storage.buckets WHERE id='branding' AND public) AS bucket,
          (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND policyname LIKE 'branding_storage_%') AS pol`,
  (r) => n(r, "cols") === 3 && n(r, "bucket") === 1 && n(r, "pol") === 4,
);
{
  let rejected = false;
  try {
    await db.query(`UPDATE public.organizations SET brand_color = 'red'`);
  } catch {
    rejected = true;
  }
  if (rejected) console.log("  ok    brand_color rejects non-hex values");
  else {
    failures++;
    console.error("  FAIL  brand_color accepted 'red'");
  }
}

// --- upgrade path: a 1.0.5 database + upgrade-<version>.sql (run twice) must
// end up with the same columns, policies and foreign keys as a fresh install.
{
  const version = JSON.parse(readFileSync("package.json", "utf8")).version;
  const upgradePath = `${DB_DIR}/upgrade-${version}.sql`;
  const schemaSql = readFileSync(`${DB_DIR}/schema.sql`, "utf8");
  const cut = schemaSql.indexOf("-- Migration: 20261105000000");
  if (!existsSync(upgradePath) || cut < 0) {
    failures++;
    console.error(`  FAIL  ${upgradePath} missing, or schema.sql has no 1.0.5 boundary`);
  } else {
    const old = new PGlite();
    const shape = async (d: PGlite) =>
      JSON.stringify(
        (
          await d.query<{ k: string }>(
            `SELECT 'col:' || table_name || '.' || column_name AS k FROM information_schema.columns WHERE table_schema = 'public'
             UNION ALL SELECT 'pol:' || schemaname || '.' || tablename || '.' || policyname FROM pg_policies
             UNION ALL SELECT 'fk:' || conname FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace
             ORDER BY 1`,
          )
        ).rows.map((r) => r.k),
      );
    try {
      await old.exec(STUBS);
      await old.exec(schemaSql.slice(0, cut));
      const up = readFileSync(upgradePath, "utf8");
      await old.exec(up);
      await old.exec(up);
      console.log(`  ok    ${upgradePath} applies to a 1.0.5 database (and again, idempotent)`);
      if ((await shape(old)) === (await shape(db)))
        console.log("  ok    upgraded database matches a fresh schema.sql install");
      else {
        failures++;
        console.error("  FAIL  upgraded database differs from a fresh schema.sql install");
      }
    } catch (e) {
      failures++;
      console.error(`  FAIL  ${upgradePath}: ${(e as Error).message}`);
    }
  }
}

if (failures) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log(
  "\nDatabase scripts verified: schema.sql installs cleanly and seed.sql produces complete demo data.",
);
