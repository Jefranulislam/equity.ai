// Tops up the demo workspace ("Acme Trading Co.") of an EXISTING demo account
// on a live Supabase project — useful on static hosting, where POST /api/demo
// does not exist. Additive and idempotent: keyed documents are inserted once,
// existing ones only get their header refreshed. Touches no other workspace.
//
//   bun scripts/seed-demo.ts            # dry run: shows what the workspace has
//   bun scripts/seed-demo.ts --apply    # writes the missing demo documents + team
//
// Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env (Bun loads it).
// DEMO_EMAIL defaults to demo@equity.ai.
import { supabaseAdmin as sb } from "@/integrations/supabase/client.server";
import { seedDemoDocuments } from "@/lib/demo-documents.server";

const DEMO_EMAIL = (process.env.DEMO_EMAIL ?? "demo@equity.ai").toLowerCase();
const apply = process.argv.includes("--apply");

async function findUserId(email: string): Promise<string> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 200) break;
  }
  throw new Error(
    `No auth user ${email}. Create the demo account first (POST /api/demo or sign up).`,
  );
}

async function counts(orgId: string) {
  const out: Record<string, string> = {};
  const tables = [
    "quotes",
    "purchase_orders",
    "credit_notes",
    "bill_payments",
    "bills",
    "organization_members",
  ] as const;
  for (const t of tables) {
    const { data, error } = await sb.from(t).select("*").eq("organization_id", orgId);
    if (error) {
      out[t] = `error: ${error.message}`;
      continue;
    }
    const rows = (data ?? []) as Record<string, unknown>[];
    const byStatus = new Map<string, number>();
    for (const r of rows) {
      const k = String(r.status ?? r.role ?? r.method ?? "-");
      byStatus.set(k, (byStatus.get(k) ?? 0) + 1);
    }
    out[t] = `${rows.length}  (${[...byStatus].map(([k, v]) => `${k}:${v}`).join(", ")})`;
  }
  return out;
}

const userId = await findUserId(DEMO_EMAIL);
const { data: orgs, error } = await sb
  .from("organizations")
  .select("id,name")
  .eq("created_by", userId)
  .eq("name", "Acme Trading Co.");
if (error) throw error;
if (!orgs?.length) throw new Error(`${DEMO_EMAIL} has no "Acme Trading Co." workspace.`);
const orgId = orgs[0].id;

console.log(`Demo workspace ${orgId} (${DEMO_EMAIL})`);
console.table(await counts(orgId));

if (!apply) {
  console.log("Dry run. Re-run with --apply to add the missing demo documents and team.");
  process.exit(0);
}

await seedDemoDocuments(orgId, userId);
console.log("After top-up:");
console.table(await counts(orgId));
