import crypto from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db, mcpOAuthTokens, users, type Role } from "@/db";

export const DEFAULT_CLIENT_ID = "mcp-default-client";
export const AUTH_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SESSION_COOKIE_NAME = "finance_mcp_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthenticatedMcpUser {
  id: string;
  email: string;
  name: string | null;
  role: Role;
}

export const OAUTH_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

/**
 * Generate an OAuth authorization code (24 random bytes hex, 10 min expiry).
 */
export function generateAuthCode(): { code: string; expiresAt: Date } {
  return {
    code: crypto.randomBytes(24).toString("hex"),
    expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS),
  };
}

/**
 * Generate an OAuth access & refresh token pair (32 random bytes hex, 30 day expiry).
 */
export function generateTokenPair(): {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
} {
  return {
    accessToken: crypto.randomBytes(32).toString("hex"),
    refreshToken: crypto.randomBytes(32).toString("hex"),
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
  };
}

/**
 * Verify a PKCE S256 code_verifier against a stored code_challenge.
 */
export function verifyPkceS256(
  codeVerifier: string,
  codeChallenge: string,
): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  const computed = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(codeChallenge, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Extract Bearer token from the Authorization header.
 */
export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Resolve an authenticated user from an Authorization: Bearer <token> header.
 * Returns null if the header is missing, unknown, or expired.
 */
export async function resolveUserFromBearer(
  req: Request,
): Promise<AuthenticatedMcpUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const row = await db.query.mcpOAuthTokens.findFirst({
    where: and(
      eq(mcpOAuthTokens.accessToken, token),
      gt(mcpOAuthTokens.expiresAt, new Date()),
    ),
    with: {
      user: {
        columns: {
          id: true,
          email: true,
          name: true,
          role: true,
        },
      },
    },
  });

  if (!row?.user) return null;
  return row.user;
}

function getSessionSecret(): Buffer {
  const raw =
    process.env.MCP_SESSION_SECRET ||
    process.env.DATABASE_URL ||
    "finance-reporting-local-session-secret";
  return crypto.createHash("sha256").update(raw).digest();
}

/**
 * Create a signed HttpOnly session cookie value for browser OAuth consent.
 */
export function createSessionCookieValue(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, exp: Date.now() + SESSION_TTL_MS }),
    "utf8",
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

/**
 * Verify and decode a signed session cookie value.
 */
export function verifySessionCookieValue(
  cookieValue: string | undefined,
): { userId: string } | null {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { userId?: string; exp?: number };
    if (!parsed.userId || !parsed.exp || parsed.exp <= Date.now()) {
      return null;
    }
    return { userId: parsed.userId };
  } catch {
    return null;
  }
}

/**
 * Parse a specific cookie value from a Request's Cookie header.
 */
export function parseCookieFromRequest(
  req: Request,
  name: string,
): string | undefined {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

/**
 * Resolve the currently logged-in browser user from the signed session cookie.
 */
export async function resolveUserFromSessionCookie(
  req: Request,
): Promise<AuthenticatedMcpUser | null> {
  const raw = parseCookieFromRequest(req, SESSION_COOKIE_NAME);
  const verified = verifySessionCookieValue(raw);
  if (!verified) return null;

  const user = await db.query.users.findFirst({
    where: eq(users.id, verified.userId),
    columns: {
      id: true,
      email: true,
      name: true,
      role: true,
    },
  });

  return user ?? null;
}

/**
 * Build standard Cookie attributes for Set-Cookie.
 */
export function buildSessionCookieHeader(userId: string, req?: Request): string {
  const value = encodeURIComponent(createSessionCookieValue(userId));
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const isHttps =
    process.env.NEXT_PUBLIC_APP_URL?.startsWith("https://") ||
    req?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
