/**
 * Product branding, configurable WITHOUT code changes.
 *
 * Set these in .env (build time; Vite bakes them into the bundle) and rebuild:
 *
 *   VITE_APP_NAME=Acme Books           # product name: titles, sidebar, login, landing, CSV exports, AI prompt
 *   VITE_APP_TAGLINE=Accounting for small teams
 *   VITE_APP_LOGO_URL=/brand/logo.svg  # optional; any URL or a file placed in public/
 *
 * Unset values fall back to the Equity.AI defaults. Per-company branding (each
 * workspace's logo, colour and invoice footer) is separate and lives in the app
 * under Settings → Branding.
 */
const env = (typeof import.meta !== "undefined" ? import.meta.env : undefined) ?? {};
const read = (key: string): string => {
  const v = (env as Record<string, unknown>)[key];
  return typeof v === "string" ? v.trim() : "";
};

export const APP_NAME: string = read("VITE_APP_NAME") || "Equity.AI";
export const APP_TAGLINE: string =
  read("VITE_APP_TAGLINE") || "AI-powered ERP & accounting for SMBs";
export const APP_LOGO_URL: string = read("VITE_APP_LOGO_URL");

/** "Page — Product" document title. */
export const pageTitle = (page: string) => `${page} — ${APP_NAME}`;

/* ───── Per-workspace branding (Settings → Branding) ───── */

export interface OrgBranding {
  logo_url: string | null;
  brand_color: string | null;
  invoice_footer: string | null;
}

export const EMPTY_BRANDING: OrgBranding = {
  logo_url: null,
  brand_color: null,
  invoice_footer: null,
};

/** Same rule as the DB check constraint organizations_brand_color_hex. */
export const isHexColor = (v: string) => /^#[0-9A-Fa-f]{6}$/.test(v);

export const BRANDING_LOGO_TYPES = [
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "image/webp",
] as const;
export const BRANDING_LOGO_MAX_BYTES = 1024 * 1024;

/** Returns an error message, or null when the logo file is acceptable. */
export function validateLogoFile(file: { type: string; size: number }): string | null {
  if (!(BRANDING_LOGO_TYPES as readonly string[]).includes(file.type))
    return "Use a PNG, JPG, SVG or WebP image.";
  if (file.size > BRANDING_LOGO_MAX_BYTES) return "Logo must be 1 MB or smaller.";
  return null;
}

/** Normalises form input into the DB shape (empty → null, colour upper-cased). */
export function normaliseBranding(input: {
  logo_url: string;
  brand_color: string;
  invoice_footer: string;
}): OrgBranding {
  const color = input.brand_color.trim();
  const footer = input.invoice_footer.trim();
  return {
    logo_url: input.logo_url.trim() || null,
    brand_color: color ? color.toUpperCase() : null,
    invoice_footer: footer ? footer.slice(0, 500) : null,
  };
}
