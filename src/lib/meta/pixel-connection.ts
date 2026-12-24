/** Read-only connection check. Never posts events, changes settings or exposes tokens. */
export type PixelConnectionStatus =
  | "readable"
  | "invalid_id"
  | "missing_token"
  | "auth_rejected"
  | "access_unconfirmed"
  | "rate_limited"
  | "unavailable";

export type PixelConnectionResult = {
  pixelId: string;
  status: PixelConnectionStatus;
  httpStatus?: number;
  metaCode?: number;
};

export async function checkPixelConnection(
  pixelId: string,
  token: string | null,
  request: typeof fetch = fetch,
): Promise<PixelConnectionResult> {
  const id = pixelId.trim();
  if (!/^\d{5,32}$/.test(id)) return { pixelId: id, status: "invalid_id" };
  if (!token?.trim()) return { pixelId: id, status: "missing_token" };

  // GET only: a successful read is not proof of permission to POST /events.
  // The credential is confined to the authorization header on the official host.
  try {
    const response = await request(
      `https://graph.facebook.com/v21.0/${id}?fields=id`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${token.trim()}`, Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    );
    const payload: unknown = await response.json().catch(() => null);
    const obj = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
    const error = obj.error && typeof obj.error === "object"
      ? obj.error as Record<string, unknown>
      : {};
    const metaCode = typeof error.code === "number" ? error.code : undefined;
    const details = { pixelId: id, httpStatus: response.status, ...(metaCode !== undefined ? { metaCode } : {}) };

    if (response.ok && !obj.error && String(obj.id ?? "") === id) {
      return { ...details, status: "readable" };
    }
    if (response.status === 429 || [4, 17, 32, 613].includes(metaCode ?? -1)) {
      return { ...details, status: "rate_limited" };
    }
    if (response.status === 401 || metaCode === 190 || metaCode === 102) {
      return { ...details, status: "auth_rejected" };
    }
    if (response.status >= 500 || (response.ok && !obj.error)) {
      return { ...details, status: "unavailable" };
    }
    // A write-only CAPI token may lack Ads Pixel read access. Do not call it invalid.
    return { ...details, status: "access_unconfirmed" };
  } catch {
    return { pixelId: id, status: "unavailable" };
  }
}
