// SERVER ONLY — never import from browser code.
//
// Demo documents for Quotes, Purchase Orders, Credit Notes, Vendor Payments and
// the Team page. Mirrors the same section of database/seed.sql.
//
// Every document has a stable key (quotes/POs: `notes`, credit notes: `reason`,
// bills: `vendor_reference`, vendor payments: `reference`, team: email), so the
// function is IDEMPOTENT: re-running it never duplicates rows. It refreshes the
// dates and statuses of the documents it owns relative to today, so the demo
// stays consistent over time (no "sent" quote that expired weeks ago).
// It is used both for a fresh demo workspace and to top up an existing one.

import { supabaseAdmin } from "@/integrations/supabase/client.server";

/* eslint-disable @typescript-eslint/no-explicit-any */
const sb = supabaseAdmin as any;
/* eslint-enable @typescript-eslint/no-explicit-any */

type Row = Record<string, unknown>;

/** today + `days` (may be negative) as YYYY-MM-DD */
export function day(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function must<T>(p: PromiseLike<{ data: T; error: { message?: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message ?? String(error)}`);
  return data;
}

async function one(table: string, cols: string, filters: Record<string, unknown>): Promise<Row | null> {
  let b = sb.from(table).select(cols);
  for (const [k, v] of Object.entries(filters)) b = v === null ? b.is(k, null) : b.eq(k, v);
  const rows = (await must<Row[]>(b.limit(1), `select ${table}`)) ?? [];
  return rows[0] ?? null;
}

/**
 * Insert a document with its lines, or, if a row with the same key exists,
 * update its header only (dates, status, links). Lines are never duplicated.
 */
async function upsertDoc(opts: {
  table: string;
  keyCol: string;
  key: string;
  orgId: string;
  header: Row;
  linesTable: string;
  fkCol: string;
  lines: Row[];
}): Promise<string> {
  const existing = await one(opts.table, "id", { organization_id: opts.orgId, [opts.keyCol]: opts.key });
  if (existing) {
    await must(sb.from(opts.table).update(opts.header).eq("id", existing.id), `update ${opts.table}`);
    return String(existing.id);
  }
  const created = await must<Row>(
    sb
      .from(opts.table)
      .insert({ ...opts.header, organization_id: opts.orgId, [opts.keyCol]: opts.key })
      .select("id")
      .single(),
    `insert ${opts.table}`,
  );
  const id = String(created.id);
  await must(
    sb.from(opts.linesTable).insert(
      opts.lines.map((l, i) => ({ ...l, organization_id: opts.orgId, [opts.fkCol]: id, position: i + 1 })),
    ),
    `insert ${opts.linesTable}`,
  );
  return id;
}

/** Give rows created by the first demo version (generic "Demo data" notes) their stable keys. */
async function adoptLegacyRows(orgId: string) {
  const rename = async (table: string, filters: Record<string, unknown>, notes: string) => {
    const row = await one(table, "id", { organization_id: orgId, ...filters });
    if (row) await must(sb.from(table).update({ notes }).eq("id", row.id), `adopt ${table}`);
  };
  await rename("quotes", { notes: "Demo data", status: "sent" }, "Demo data · Q-sent");
  await rename("quotes", { notes: "Demo data", status: "draft" }, "Demo data · Q-draft");
  await rename("purchase_orders", { notes: "Demo data", status: "sent" }, "Demo data · PO-sent");
}

const TEAM = [
  { email: "priya.shah@example.com", name: "Priya Shah", role: "accountant" },
  { email: "leo.martins@example.com", name: "Leo Martins", role: "sales" },
  { email: "ana.ruiz@example.com", name: "Ana Ruiz", role: "viewer" },
] as const;

/** Find an auth user id by email (admin API), or create the user. */
async function ensureAuthUser(email: string, fullName: string): Promise<string> {
  const { data: created } = await sb.auth.admin.createUser({
    email,
    // Random password: teammates are display-only demo members and cannot sign in.
    password: `${crypto.randomUUID()}${crypto.randomUUID()}`,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (created?.user?.id) return String(created.user.id);
  const { data: link, error } = await sb.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.user?.id) throw new Error(`team user ${email}: ${error?.message ?? "no id"}`);
  return String(link.user.id);
}

async function ensureDemoTeam(orgId: string) {
  for (const m of TEAM) {
    const userId = await ensureAuthUser(m.email, m.name);
    // keep the display name right even if the user already existed
    await must(sb.from("profiles").update({ full_name: m.name }).eq("id", userId), "profile name");
    const member = await one("organization_members", "id", { organization_id: orgId, user_id: userId });
    if (!member) {
      await must(
        sb.from("organization_members").insert({ organization_id: orgId, user_id: userId, role: m.role }),
        "insert member",
      );
    }
  }
}

export async function seedDemoDocuments(orgId: string, userId: string): Promise<void> {
  await adoptLegacyRows(orgId);

  // ---------------------------------------------------------------- lookups
  const cust = async (prefix: string) => {
    const rows = await must<Row[]>(
      sb.from("customers").select("id").eq("organization_id", orgId).like("billing_name", `${prefix}%`).limit(1),
      "customers",
    );
    if (!rows?.[0]) throw new Error(`demo customer ${prefix} missing`);
    return String(rows[0].id);
  };
  const vend = async (name: string) => {
    const row = await one("vendors", "id", { organization_id: orgId, name });
    if (!row) throw new Error(`demo vendor ${name} missing`);
    return String(row.id);
  };
  const product = async (sku: string) => String((await one("products", "id", { organization_id: orgId, sku }))?.id ?? "");
  const northwind = await cust("Northwind");
  const braavos = await cust("Braavos");
  const globex = await vend("Globex Paper Supply");
  const stark = await vend("Stark Office Furniture");
  const [pDesk, pChair, pPaper, pInk] = await Promise.all(
    ["SKU-DESK-01", "SKU-CHAIR-1", "SKU-PAPER-1", "SKU-INK-01"].map(product),
  );
  const created_by = userId;
  const line = (description: string, quantity: number, unit_price: number, product_id?: string) => ({
    description,
    quantity,
    unit_price,
    tax_rate: 7.5,
    ...(product_id ? { product_id } : {}),
  });

  const latestInvoice = async (customerId: string, status: string) => {
    const rows = await must<Row[]>(
      sb
        .from("invoices")
        .select("id,issue_date")
        .eq("organization_id", orgId)
        .eq("customer_id", customerId)
        .eq("status", status)
        .order("issue_date", { ascending: false })
        .limit(1),
      "invoices",
    );
    return rows?.[0] ?? null;
  };
  const invoiceLines = async (invoiceId: string) =>
    (await must<Row[]>(
      sb.from("invoice_lines").select("description,quantity,unit_price,tax_rate,product_id").eq("invoice_id", invoiceId).order("position"),
      "invoice lines",
    )) ?? [];

  // ----------------------------------------------------------------- quotes
  // quote_lines has no product_id column: strip it when copying invoice lines.
  const quoteLine = (l: Row) => ({ description: l.description, quantity: l.quantity, unit_price: l.unit_price, tax_rate: l.tax_rate });
  const quote = (key: string, header: Row, lines: Row[]) =>
    upsertDoc({ table: "quotes", keyCol: "notes", key: `Demo data · ${key}`, orgId, header: { ...header, created_by }, linesTable: "quote_lines", fkCol: "quote_id", lines: lines.map(quoteLine) });

  await quote("Q-sent", { customer_id: northwind, issue_date: day(-6), expiry_date: day(14), status: "sent" }, [
    line("Office Desk 120cm (set of 4)", 4, 169),
  ]);
  await quote("Q-draft", { customer_id: braavos, issue_date: day(-2), expiry_date: day(28), status: "draft" }, [
    line("Ergonomic Office Chair (bulk)", 10, 219),
  ]);
  await quote("Q-accepted", { customer_id: northwind, issue_date: day(-12), expiry_date: day(18), status: "accepted" }, [
    line("Heavy-Duty Stapler", 6, 24.9),
    line("A4 Notebook (200 pages)", 40, 4.5),
  ]);
  await quote("Q-rejected", { customer_id: braavos, issue_date: day(-35), expiry_date: day(-5), status: "rejected" }, [
    line("Office Desk 120cm", 2, 169),
  ]);
  await quote("Q-expired", { customer_id: northwind, issue_date: day(-50), expiry_date: day(-20), status: "expired" }, [
    line("Printer Ink Cartridge", 20, 31.9),
  ]);
  // Converted: same lines as the open Braavos invoice it became.
  const openInv = await latestInvoice(braavos, "sent");
  if (openInv) {
    const issued = String(openInv.issue_date);
    await quote(
      "Q-converted",
      { customer_id: braavos, issue_date: addDays(issued, -5), expiry_date: addDays(issued, 25), status: "converted", converted_invoice_id: openInv.id },
      await invoiceLines(String(openInv.id)),
    );
  }

  // ------------------------------------------- vendor bills & payments
  // Stark furniture bill, half paid → "partial" (set by tg_recompute_bill_paid).
  const starkBillId = await upsertDoc({
    table: "bills",
    keyCol: "vendor_reference",
    key: "SOF-2207",
    orgId,
    header: { vendor_id: stark, issue_date: day(-25), due_date: day(5), notes: "Demo data", created_by },
    linesTable: "bill_lines",
    fkCol: "bill_id",
    lines: [line("Office Desk 120cm", 20, 85, pDesk), line("Ergonomic Office Chair", 5, 110, pChair)],
  });
  if (!(await one("bill_payments", "id", { organization_id: orgId, reference: "DEMO-BILLPAY-STARK" }))) {
    const bill = await one("bills", "total", { id: starkBillId });
    const half = Math.round(Number(bill?.total ?? 0) * 50) / 100;
    const pay = await must<Row>(
      sb
        .from("bill_payments")
        .insert({ organization_id: orgId, vendor_id: stark, amount: half, payment_date: day(-10), method: "card", reference: "DEMO-BILLPAY-STARK", notes: "Demo data · 50% deposit", created_by })
        .select("id")
        .single(),
      "insert bill payment",
    );
    await must(
      sb.from("bill_payment_links").insert({ organization_id: orgId, bill_payment_id: pay.id, bill_id: starkBillId, applied_amount: half }),
      "link bill payment",
    );
  }

  // -------------------------------------------------------- purchase orders
  const po = (key: string, header: Row, lines: Row[]) =>
    upsertDoc({ table: "purchase_orders", keyCol: "notes", key: `Demo data · ${key}`, orgId, header: { ...header, created_by }, linesTable: "po_lines", fkCol: "po_id", lines });

  await po("PO-sent", { vendor_id: stark, issue_date: day(-4), expected_date: day(10), status: "sent" }, [
    line("Ergonomic Office Chair", 10, 110, pChair),
  ]);
  await po("PO-draft", { vendor_id: globex, issue_date: day(-1), expected_date: day(21), status: "draft" }, [
    line("A4 Copy Paper (500 sh)", 50, 2.6, pPaper),
    line("Printer Ink Cartridge", 12, 15.2, pInk),
  ]);
  await po("PO-cancelled", { vendor_id: stark, issue_date: day(-45), expected_date: day(-30), status: "cancelled" }, [
    line("Office Desk 120cm", 5, 85, pDesk),
  ]);
  // Received: converted into Globex bill GPS-9001, with the same lines.
  const gpsBill = await one("bills", "id,issue_date", { organization_id: orgId, vendor_reference: "GPS-9001" });
  if (gpsBill) {
    const billLines =
      (await must<Row[]>(
        sb.from("bill_lines").select("description,quantity,unit_price,tax_rate,product_id").eq("bill_id", gpsBill.id).order("position"),
        "bill lines",
      )) ?? [];
    const billDate = String(gpsBill.issue_date);
    await po(
      "PO-received",
      { vendor_id: globex, issue_date: addDays(billDate, -7), expected_date: billDate, status: "received", converted_bill_id: gpsBill.id },
      billLines,
    );
  }

  // ----------------------------------------------------------- credit notes
  const creditNote = (reason: string, header: Row, lines: Row[]) =>
    upsertDoc({ table: "credit_notes", keyCol: "reason", key: reason, orgId, header: { ...header, created_by }, linesTable: "credit_note_lines", fkCol: "credit_note_id", lines: lines.map(quoteLine) });

  const nwPartial = await latestInvoice(northwind, "partial");
  await creditNote(
    "Returned 1 defective stapler (demo)",
    { customer_id: northwind, invoice_id: nwPartial?.id ?? null, issue_date: day(-9), status: "issued" },
    [line("Heavy-Duty Stapler (return)", 1, 24.9)],
  );
  const bvPaid = await latestInvoice(braavos, "paid");
  await creditNote(
    "2 packs of copy paper damaged in transit (demo)",
    {
      customer_id: braavos,
      invoice_id: bvPaid?.id ?? null,
      issue_date: bvPaid ? addDays(String(bvPaid.issue_date), 15) : day(-40),
      status: "applied",
    },
    [line("A4 Copy Paper (500 sh), damaged", 2, 5.4)],
  );

  // ------------------------------------------------------------------- team
  await ensureDemoTeam(orgId);

}
