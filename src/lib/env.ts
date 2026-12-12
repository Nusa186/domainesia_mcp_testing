/**
 * Centralized environment variables configuration.
 */

export const env = {
  NEXT_PUBLIC_APP_URL:
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
};

/**
 * Resolve the public base URL dynamically from NEXT_PUBLIC_APP_URL,
 * falling back to forwarded request headers (x-forwarded-proto + host).
 */
export function getBaseUrl(req?: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  if (req) {
    const forwardedProto = req.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();
    const forwardedHost = req.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim();
    const host = forwardedHost || req.headers.get("host")?.trim();

    if (host) {
      let proto = forwardedProto;
      if (!proto) {
        try {
          proto = new URL(req.url).protocol.replace(":", "");
        } catch {
          proto =
            host.startsWith("localhost") || host.startsWith("127.0.0.1")
              ? "http"
              : "https";
        }
      }
      return `${proto}://${host}`.replace(/\/+$/, "");
    }

    try {
      const url = new URL(req.url);
      return `${url.protocol}//${url.host}`.replace(/\/+$/, "");
    } catch {
      // ignore invalid URL
    }
  }

  const port = process.env.PORT || "3000";
  return `http://localhost:${port}`;
}
