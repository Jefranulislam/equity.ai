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
