-- =============================================================================
-- Equity.AI - Upgrade an EXISTING database to 1.0.7
-- =============================================================================
-- GENERATED FILE - do not edit by hand. Regenerate with:  bun run db:schema
--
-- For databases installed from release 1.0.5 or earlier: paste this whole file
-- into the Supabase SQL Editor and press Run. Every statement is idempotent, so
-- running it twice, or on a partly upgraded database, is safe.
-- A FRESH database needs schema.sql instead (it already contains all of this).
--
-- Contains 5 migration(s):
--   20261105000000_add_missing_sales_document_fks.sql
--   20261120000000_harden_member_self_insert.sql
--   20261120000001_account_balances_view.sql
--   20261120000002_profiles_visible_to_teammates.sql
--   20261210000000_workspace_branding.sql
-- =============================================================================


-- =============================================================================
-- Migration: 20261105000000_add_missing_sales_document_fks.sql
-- =============================================================================

-- Root-cause fix for the broken embedded selects.
--
-- The sales/purchasing documents created in
-- 20260519201059_5c70fc10-4cc0-49fe-9237-fa42c3713787.sql were declared
-- WITHOUT foreign keys, so PostgREST cannot resolve relationships such as
-- `quotes -> customers`. Requests like
--
--   GET /rest/v1/quotes?select=id,customer:customers(billing_name)
--
-- fail with PGRST200 "Could not find a relationship between 'quotes' and
-- 'customers' in the schema cache", which surfaced as "Failed to load quotes"
-- in the UI.
--
-- Add the missing constraints. Any orphan references are nulled first so the
-- constraint can always be applied to an existing database.

DO $$
BEGIN
  -- ================= quotes =================
  UPDATE public.quotes q SET customer_id = NULL
    WHERE customer_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.customers c WHERE c.id = q.customer_id);
  UPDATE public.quotes q SET converted_invoice_id = NULL
    WHERE converted_invoice_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = q.converted_invoice_id);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_customer_id_fkey'
  ) THEN
    ALTER TABLE public.quotes
      ADD CONSTRAINT quotes_customer_id_fkey FOREIGN KEY (customer_id)
      REFERENCES public.customers (id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.quotes'::regclass AND conname = 'quotes_converted_invoice_id_fkey'
  ) THEN
    ALTER TABLE public.quotes
      ADD CONSTRAINT quotes_converted_invoice_id_fkey FOREIGN KEY (converted_invoice_id)
      REFERENCES public.invoices (id) ON DELETE SET NULL;
  END IF;

  -- ================= credit_notes =================
  UPDATE public.credit_notes cn SET customer_id = NULL
    WHERE customer_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.customers c WHERE c.id = cn.customer_id);
  UPDATE public.credit_notes cn SET invoice_id = NULL
    WHERE invoice_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = cn.invoice_id);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.credit_notes'::regclass AND conname = 'credit_notes_customer_id_fkey'
  ) THEN
    ALTER TABLE public.credit_notes
      ADD CONSTRAINT credit_notes_customer_id_fkey FOREIGN KEY (customer_id)
      REFERENCES public.customers (id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.credit_notes'::regclass AND conname = 'credit_notes_invoice_id_fkey'
  ) THEN
    ALTER TABLE public.credit_notes
      ADD CONSTRAINT credit_notes_invoice_id_fkey FOREIGN KEY (invoice_id)
      REFERENCES public.invoices (id) ON DELETE SET NULL;
  END IF;

  -- ================= purchase_orders =================
  UPDATE public.purchase_orders po SET vendor_id = NULL
    WHERE vendor_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = po.vendor_id);
  UPDATE public.purchase_orders po SET converted_bill_id = NULL
    WHERE converted_bill_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.bills b WHERE b.id = po.converted_bill_id);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.purchase_orders'::regclass AND conname = 'purchase_orders_vendor_id_fkey'
  ) THEN
    ALTER TABLE public.purchase_orders
      ADD CONSTRAINT purchase_orders_vendor_id_fkey FOREIGN KEY (vendor_id)
      REFERENCES public.vendors (id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.purchase_orders'::regclass AND conname = 'purchase_orders_converted_bill_id_fkey'
  ) THEN
    ALTER TABLE public.purchase_orders
      ADD CONSTRAINT purchase_orders_converted_bill_id_fkey FOREIGN KEY (converted_bill_id)
      REFERENCES public.bills (id) ON DELETE SET NULL;
  END IF;

  -- ================= bill_payments =================
  UPDATE public.bill_payments bp SET vendor_id = NULL
    WHERE vendor_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = bp.vendor_id);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bill_payments'::regclass AND conname = 'bill_payments_vendor_id_fkey'
  ) THEN
    ALTER TABLE public.bill_payments
      ADD CONSTRAINT bill_payments_vendor_id_fkey FOREIGN KEY (vendor_id)
      REFERENCES public.vendors (id) ON DELETE SET NULL;
  END IF;
END $$;


-- =============================================================================
-- Migration: 20261120000000_harden_member_self_insert.sql
-- =============================================================================

-- Security fix: close a privilege-escalation path on organization_members.
--
-- The original policy "members_insert_admins_or_self" allowed
--     user_id = auth.uid() OR has_org_role(... owner/admin)
-- so ANY signed-in user could insert a membership row for THEMSELVES into ANY
-- workspace (with any role, including 'owner') if they knew its UUID.
--
-- New rule:
--   * owners/admins of the workspace may add members (invite flow), or
--   * a user may add themselves only to a workspace they created
--     (organizations.created_by = auth.uid()) - the self-service onboarding
--     path used on static deployments.
--
-- The creator check uses a SECURITY DEFINER helper because the organizations
-- SELECT policy hides the new org from its creator until the membership row
-- exists.

CREATE OR REPLACE FUNCTION public.is_org_creator(_org UUID, _user UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organizations WHERE id = _org AND created_by = _user
  );
$$;

REVOKE ALL ON FUNCTION public.is_org_creator(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_org_creator(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS "members_insert_admins_or_self" ON public.organization_members;
DROP POLICY IF EXISTS "members_insert_admins_or_creator" ON public.organization_members;

CREATE POLICY "members_insert_admins_or_creator" ON public.organization_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin']::public.org_role[])
    OR (user_id = auth.uid() AND public.is_org_creator(organization_id, auth.uid()))
  );


-- =============================================================================
-- Migration: 20261120000001_account_balances_view.sql
-- =============================================================================

-- Server-side ledger aggregation.
--
-- The Accounting page previously downloaded every journal line of the
-- workspace to compute the trial balance and P&L in the browser. This view
-- aggregates POSTED lines per account in SQL, so the page only fetches one row
-- per account plus a bounded page of recent journal entries.
--
-- security_invoker = true makes the view run with the caller's privileges, so
-- the existing RLS policies on journal_lines / journal_entries (is_org_member)
-- still decide which rows are visible. No tenant can read another's balances.

CREATE OR REPLACE VIEW public.account_balances
WITH (security_invoker = true) AS
SELECT
  jl.organization_id,
  jl.account_id,
  COALESCE(SUM(jl.debit), 0)::numeric(18,2)  AS debit,
  COALESCE(SUM(jl.credit), 0)::numeric(18,2) AS credit
FROM public.journal_lines jl
JOIN public.journal_entries je ON je.id = jl.entry_id
WHERE je.is_posted = true
GROUP BY jl.organization_id, jl.account_id;

GRANT SELECT ON public.account_balances TO authenticated;
REVOKE ALL ON public.account_balances FROM anon;


-- =============================================================================
-- Migration: 20261120000002_profiles_visible_to_teammates.sql
-- =============================================================================

-- Team pages could not show teammates' names.
--
-- 1. organization_members has no foreign key to profiles (both reference
--    auth.users), so the PostgREST embed `profile:profiles(full_name)` failed
--    with PGRST200. The app now fetches profiles separately and joins them.
-- 2. profiles were readable only by their owner ("profiles_select_self"), so
--    even a separate query returned nobody else's name.
--
-- Fix: a member may read the profile (name, avatar) of anyone who shares at
-- least one workspace with them. Users still update/insert only their own row.

CREATE OR REPLACE FUNCTION public.shares_org_with(_other UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members me
    JOIN public.organization_members them
      ON them.organization_id = me.organization_id
    WHERE me.user_id = auth.uid() AND them.user_id = _other
  );
$$;

REVOKE ALL ON FUNCTION public.shares_org_with(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.shares_org_with(UUID) TO authenticated;

DROP POLICY IF EXISTS "profiles_select_teammates" ON public.profiles;
CREATE POLICY "profiles_select_teammates" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.shares_org_with(id));


-- =============================================================================
-- Migration: 20261210000000_workspace_branding.sql
-- =============================================================================

-- Workspace branding: no-code logo, accent colour and invoice footer per workspace.
-- Edited in-app under Settings → Branding (owners/admins only, enforced by the
-- existing org_update_admins policy on public.organizations).

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS brand_color TEXT,
  ADD COLUMN IF NOT EXISTS invoice_footer TEXT;

ALTER TABLE public.organizations DROP CONSTRAINT IF EXISTS organizations_brand_color_hex;
ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_brand_color_hex
  CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9A-Fa-f]{6}$');

ALTER TABLE public.organizations DROP CONSTRAINT IF EXISTS organizations_invoice_footer_len;
ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_invoice_footer_len
  CHECK (invoice_footer IS NULL OR char_length(invoice_footer) <= 500);

-- Public-read bucket for logos (logos appear on invoices sent to customers).
-- Objects are stored as <organization_id>/<file>; only owners/admins of that
-- workspace may write or delete them.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('branding', 'branding', true, 1048576,
        ARRAY['image/png','image/jpeg','image/svg+xml','image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS branding_storage_select ON storage.objects;
CREATE POLICY branding_storage_select ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'branding');

DROP POLICY IF EXISTS branding_storage_insert ON storage.objects;
CREATE POLICY branding_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'branding'
  AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  AND public.has_org_role(((storage.foldername(name))[1])::uuid, auth.uid(), ARRAY['owner','admin']::public.org_role[])
);

DROP POLICY IF EXISTS branding_storage_update ON storage.objects;
CREATE POLICY branding_storage_update ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'branding'
  AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  AND public.has_org_role(((storage.foldername(name))[1])::uuid, auth.uid(), ARRAY['owner','admin']::public.org_role[])
);

DROP POLICY IF EXISTS branding_storage_delete ON storage.objects;
CREATE POLICY branding_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'branding'
  AND (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  AND public.has_org_role(((storage.foldername(name))[1])::uuid, auth.uid(), ARRAY['owner','admin']::public.org_role[])
);
