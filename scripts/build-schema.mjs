// Regenerates the generated SQL files in database/ from supabase/migrations/*.sql.
//
//   bun run db:schema          -> rewrite database/schema.sql + database/upgrade-<version>.sql
//   bun run db:schema:check    -> exit 1 if either file is out of date (CI / packaging)
//
// Run it from the project folder (the one holding package.json, supabase/ and
// database/). In the submission archive that folder is Project/, which ships
// its own Project/database/ copy, so the check never reaches outside it.
//
// schema.sql is the concatenation of every migration in filename (timestamp)
// order, so the "fresh install" path and the "migrations" path can never drift.
// upgrade-<version>.sql bundles only the migrations added since UPGRADE_FROM,
// for databases installed from an earlier release (all of them are idempotent).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = "supabase/migrations";
const DB_DIR = "database";
if (!existsSync(MIGRATIONS) || !existsSync(DB_DIR)) {
  console.error(
    `[db:schema] run this from the project folder (it needs ./${MIGRATIONS} and ./${DB_DIR}); current folder: ${process.cwd()}`,
  );
  process.exit(1);
}

const VERSION = JSON.parse(readFileSync("package.json", "utf8")).version;
// First migration that is NOT part of release 1.0.5 (the last public install).
const UPGRADE_FROM = "20261105000000";

const SCHEMA_OUT = `${DB_DIR}/schema.sql`;
const UPGRADE_OUT = `${DB_DIR}/upgrade-${VERSION}.sql`;

const SCHEMA_HEADER = `-- =============================================================================
-- Equity.AI - Database schema (creates the database from scratch)
-- =============================================================================
-- GENERATED FILE - do not edit by hand. Source: supabase/migrations/*.sql in
-- filename order. Regenerate with:  bun run db:schema
--
-- HOW TO RUN:
--   Supabase:      Open the SQL Editor and paste this whole file, then run it.
--   Plain psql:    psql "$DATABASE_URL" -f database/schema.sql
--                  (requires a Supabase-compatible Postgres: the schema
--                  references auth.users, auth.uid() and the storage schema,
--                  which exist in every Supabase project.)
--
-- Use this file for a FRESH database only. To upgrade an existing database,
-- run database/upgrade-${VERSION}.sql instead (see HowToSetup.md).
-- After this script, optionally run database/seed.sql to create demo data.
-- =============================================================================
`;

const files = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const upgradeFiles = files.filter((f) => f >= UPGRADE_FROM);

const read = (f) =>
  readFileSync(join(MIGRATIONS, f), "utf8")
    .replace(/^﻿/, "") // strip the UTF-8 BOM some editors add
    .replace(/\r\n/g, "\n")
    .trimEnd();

function section(f) {
  const sql = read(f);
  let s = `\n\n-- =============================================================================\n-- Migration: ${f}\n-- =============================================================================\n\n${sql}\n`;
  // Postgres refuses to USE an enum value added in the same transaction, and the
  // Supabase SQL Editor runs a whole file as one transaction. Commit right after
  // any migration that adds enum values. (Outside a transaction, e.g. psql
  // autocommit, COMMIT only prints a harmless WARNING.)
  if (/ADD VALUE/i.test(sql)) {
    s += `\n-- Commit the new enum value(s) before later statements use them.\nCOMMIT;\n`;
  }
  return s;
}

const schema = SCHEMA_HEADER + files.map(section).join("");

const upgrade =
  `-- =============================================================================
-- Equity.AI - Upgrade an EXISTING database to ${VERSION}
-- =============================================================================
-- GENERATED FILE - do not edit by hand. Regenerate with:  bun run db:schema
--
-- For databases installed from release 1.0.5 or earlier: paste this whole file
-- into the Supabase SQL Editor and press Run. Every statement is idempotent, so
-- running it twice, or on a partly upgraded database, is safe.
-- A FRESH database needs schema.sql instead (it already contains all of this).
--
-- Contains ${upgradeFiles.length} migration(s):
${upgradeFiles.map((f) => `--   ${f}`).join("\n")}
-- =============================================================================
` + upgradeFiles.map(section).join("");

const outputs = [
  [SCHEMA_OUT, schema],
  [UPGRADE_OUT, upgrade],
];

if (process.argv.includes("--check")) {
  let stale = 0;
  for (const [path, content] of outputs) {
    const current = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== content) {
      console.error(`[db:schema] ${path} is out of date. Run: bun run db:schema`);
      stale++;
    }
  }
  if (stale) process.exit(1);
  console.log(
    `[db:schema] ${SCHEMA_OUT} (${files.length} migrations) and ${UPGRADE_OUT} (${upgradeFiles.length}) are up to date.`,
  );
} else {
  for (const [path, content] of outputs) writeFileSync(path, content);
  console.log(`[db:schema] wrote ${SCHEMA_OUT} (${files.length} migrations) and ${UPGRADE_OUT} (${upgradeFiles.length}).`);
}
