import { NextResponse } from "next/server";
import { and, eq, gt } from "drizzle-orm";
import { db, mcpOAuthTokens } from "@/db";
import {
  generateTokenPair,
  OAUTH_CORS_HEADERS,
  TOKEN_TTL_SECONDS,
  verifyPkceS256,
} from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function tokenError(
  error: string,
  description: string,
  status = 400,
) {
  return NextResponse.json(
    {
      error,
      error_description: description,
    },
    {
      status,
      headers: {
        ...OAUTH_CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    },
  );
}

async function parseTokenRequestBody(
  req: Request,
): Promise<Record<string, string>> {
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = (await req.json()) as Record<string, unknown>;
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === "string") result[k] = v;
    }
    return result;
  }

  const text = await req.text();
  const params = new URLSearchParams(text);
  const result: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    result[k] = v;
  }
  return result;
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: OAUTH_CORS_HEADERS,
  });
}

export async function POST(req: Request) {
  try {
    const params = await parseTokenRequestBody(req);
    const grantType = params.grant_type;

    if (grantType === "authorization_code") {
      const code = params.code;
      const redirectUri = params.redirect_uri;
      const codeVerifier = params.code_verifier;
      const clientId = params.client_id;

      if (!code || !redirectUri || !codeVerifier) {
        return tokenError(
          "invalid_request",
          "code, redirect_uri, dan code_verifier wajib diisi.",
        );
      }

      const tokenRow = await db.query.mcpOAuthTokens.findFirst({
        where: and(
          eq(mcpOAuthTokens.code, code),
          gt(mcpOAuthTokens.expiresAt, new Date()),
        ),
      });

      if (!tokenRow) {
        return tokenError(
          "invalid_grant",
          "Authorization code tidak valid atau sudah kedaluwarsa.",
        );
      }

      if (tokenRow.redirectUri !== redirectUri) {
        return tokenError(
          "invalid_grant",
          "redirect_uri tidak cocok dengan permintaan otorisasi.",
        );
      }

      if (clientId && tokenRow.clientId && clientId !== tokenRow.clientId) {
        return tokenError(
          "invalid_client",
          "client_id tidak cocok dengan permintaan otorisasi.",
          401,
        );
      }

      if (
        !tokenRow.codeChallenge ||
        !verifyPkceS256(codeVerifier, tokenRow.codeChallenge)
      ) {
        return tokenError(
          "invalid_grant",
          "Verifikasi PKCE S256 (code_verifier) gagal.",
        );
      }

      const { accessToken, refreshToken, expiresAt } = generateTokenPair();

      await db
        .update(mcpOAuthTokens)
        .set({
          code: null,
          codeChallenge: null,
          codeChallengeMethod: null,
          accessToken,
          refreshToken,
          expiresAt,
        })
        .where(eq(mcpOAuthTokens.id, tokenRow.id));

      return NextResponse.json(
        {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: TOKEN_TTL_SECONDS,
          refresh_token: refreshToken,
          scope: "mcp:tools",
        },
        {
          status: 200,
          headers: {
            ...OAUTH_CORS_HEADERS,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    if (grantType === "refresh_token") {
      const refreshTokenInput = params.refresh_token;
      if (!refreshTokenInput) {
        return tokenError("invalid_request", "refresh_token wajib diisi.");
      }

      const tokenRow = await db.query.mcpOAuthTokens.findFirst({
        where: eq(mcpOAuthTokens.refreshToken, refreshTokenInput),
      });

      if (!tokenRow) {
        return tokenError(
          "invalid_grant",
          "refresh_token tidak valid atau sudah dicabut.",
        );
      }

      const { accessToken, refreshToken, expiresAt } = generateTokenPair();

      await db
        .update(mcpOAuthTokens)
        .set({
          accessToken,
          refreshToken,
          expiresAt,
        })
        .where(eq(mcpOAuthTokens.id, tokenRow.id));

      return NextResponse.json(
        {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: TOKEN_TTL_SECONDS,
          refresh_token: refreshToken,
          scope: "mcp:tools",
        },
        {
          status: 200,
          headers: {
            ...OAUTH_CORS_HEADERS,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    return tokenError(
      "unsupported_grant_type",
      "grant_type harus 'authorization_code' atau 'refresh_token'.",
    );
  } catch (error) {
    console.error("OAuth token error:", error);
    return tokenError("server_error", "Terjadi kesalahan pada server token.", 500);
  }
}
