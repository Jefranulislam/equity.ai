// Unit tests for helpers added in 1.0.7. Run with: bun test
import { describe, expect, test } from "bun:test";
import { resolveFreyaStatus } from "../src/lib/freya-status";
import { canConvertPo, canConvertQuote, effectiveQuoteStatus } from "../src/lib/status-styles";
import { isHexColor, normaliseBranding, validateLogoFile } from "../src/lib/brand";

describe("resolveFreyaStatus", () => {
  test("static hosting (no /api route → HTML or 404) is 'unavailable'", () => {
    expect(resolveFreyaStatus({ httpStatus: 404, body: null, userKey: true })).toBe("unavailable");
    expect(resolveFreyaStatus({ httpStatus: 200, body: null, userKey: true })).toBe("unavailable");
    expect(resolveFreyaStatus({ httpStatus: 0, body: null, userKey: false })).toBe("unavailable");
  });
  test("server route without any key is 'not-configured'", () => {
    expect(
      resolveFreyaStatus({
        httpStatus: 200,
        body: { ok: true, platformKey: false },
        userKey: false,
      }),
    ).toBe("not-configured");
  });
  test("platform key or the user's own key makes it 'ready'", () => {
    expect(
      resolveFreyaStatus({
        httpStatus: 200,
        body: { ok: true, platformKey: true },
        userKey: false,
      }),
    ).toBe("ready");
    expect(
      resolveFreyaStatus({
        httpStatus: 200,
        body: { ok: true, platformKey: false },
        userKey: true,
      }),
    ).toBe("ready");
  });
});

describe("quote / PO status helpers", () => {
  test("open quotes past expiry show as expired", () => {
    expect(effectiveQuoteStatus("sent", "2026-01-01", "2026-02-01")).toBe("expired");
    expect(effectiveQuoteStatus("draft", "2026-01-01", "2026-02-01")).toBe("expired");
    expect(effectiveQuoteStatus("sent", "2026-03-01", "2026-02-01")).toBe("sent");
    expect(effectiveQuoteStatus("accepted", "2026-01-01", "2026-02-01")).toBe("accepted");
    expect(effectiveQuoteStatus("sent", null, "2026-02-01")).toBe("sent");
  });
  test("only open quotes can be converted", () => {
    expect(canConvertQuote("sent")).toBe(true);
    expect(canConvertQuote("accepted")).toBe(true);
    expect(canConvertQuote("converted")).toBe(false);
    expect(canConvertQuote("rejected")).toBe(false);
  });
  test("a PO converts once, and never when cancelled", () => {
    expect(canConvertPo("sent", null)).toBe(true);
    expect(canConvertPo("sent", "bill-1")).toBe(false);
    expect(canConvertPo("cancelled", null)).toBe(false);
  });
});

describe("workspace branding", () => {
  test("hex colour matches the DB constraint", () => {
    expect(isHexColor("#2E5CF6")).toBe(true);
    expect(isHexColor("#2e5cf6")).toBe(true);
    expect(isHexColor("red")).toBe(false);
    expect(isHexColor("#FFF")).toBe(false);
  });
  test("logo file validation", () => {
    expect(validateLogoFile({ type: "image/png", size: 10_000 })).toBeNull();
    expect(validateLogoFile({ type: "application/pdf", size: 10 })).not.toBeNull();
    expect(validateLogoFile({ type: "image/png", size: 2 * 1024 * 1024 })).not.toBeNull();
  });
  test("normalise: blanks become null, colour upper-cased, footer capped", () => {
    expect(normaliseBranding({ logo_url: " ", brand_color: "", invoice_footer: "  " })).toEqual({
      logo_url: null,
      brand_color: null,
      invoice_footer: null,
    });
    const n = normaliseBranding({
      logo_url: "https://x/l.png",
      brand_color: "#abcdef",
      invoice_footer: "x".repeat(600),
    });
    expect(n.brand_color).toBe("#ABCDEF");
    expect(n.invoice_footer?.length).toBe(500);
  });
});
