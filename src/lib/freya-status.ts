/**
 * Decides whether Freya (AI chat) can run on the current deployment.
 *
 *  - "unavailable":    no /api/chat server route (static SPA hosting such as
 *                      Vercel static / Hostinger / Netlify). Needs Target A–C.
 *  - "not-configured": the server route exists, but there is no AI key, neither
 *                      the platform-wide AI_API_KEY nor the user's own
 *                      OpenRouter key (Settings → AI).
 *  - "ready":          chat can be used.
 */
export type FreyaStatus = "checking" | "ready" | "not-configured" | "unavailable";

export interface FreyaProbe {
  /** HTTP status of GET /api/chat, or 0 when the request failed. */
  httpStatus: number;
  /** Parsed JSON body of GET /api/chat, or null when it was not JSON (e.g. index.html). */
  body: { ok?: boolean; platformKey?: boolean } | null;
  /** Whether the signed-in user saved their own OpenRouter key. */
  userKey: boolean;
}

export function resolveFreyaStatus(p: FreyaProbe): Exclude<FreyaStatus, "checking"> {
  if (p.httpStatus < 200 || p.httpStatus >= 300 || !p.body || p.body.ok !== true) {
    return "unavailable";
  }
  return p.body.platformKey || p.userKey ? "ready" : "not-configured";
}

/** Probes GET /api/chat. Never throws. */
export async function probeFreya(userKey: boolean): Promise<Exclude<FreyaStatus, "checking">> {
  try {
    const res = await fetch("/api/chat", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
    const body = isJson ? ((await res.json()) as FreyaProbe["body"]) : null;
    return resolveFreyaStatus({ httpStatus: res.status, body, userKey });
  } catch {
    return "unavailable";
  }
}
