import { NextResponse } from "next/server";
import { db, mcpOAuthTokens } from "@/db";
import {
  DEFAULT_CLIENT_ID,
  generateAuthCode,
  resolveUserFromSessionCookie,
} from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const user = await resolveUserFromSessionCookie(req);
  if (!user) {
    return NextResponse.json({ authenticated: false, user: null });
  }
  return NextResponse.json({ authenticated: true, user });
}

export async function POST(req: Request) {
  try {
    const user = await resolveUserFromSessionCookie(req);
    if (!user) {
      return NextResponse.json(
        { error: "Sesi login tidak ditemukan. Silakan login ulang." },
        { status: 401 },
      );
    }

    const body = (await req.json()) as {
      client_id?: string;
      redirect_uri?: string;
      response_type?: string;
      code_challenge?: string;
      code_challenge_method?: string;
      state?: string;
    };

    const redirectUri = body.redirect_uri?.trim();
    const responseType = body.response_type?.trim() || "code";
    const codeChallenge = body.code_challenge?.trim();
    const codeChallengeMethod =
      body.code_challenge_method?.trim() || "S256";
    const clientId = body.client_id?.trim() || DEFAULT_CLIENT_ID;
    const state = body.state;

    if (!redirectUri || !isValidHttpUrl(redirectUri)) {
      return NextResponse.json(
        { error: "Parameter redirect_uri tidak valid." },
        { status: 400 },
      );
    }

    if (responseType !== "code") {
      return NextResponse.json(
        { error: "response_type harus bernilai 'code'." },
        { status: 400 },
      );
    }

    if (!codeChallenge) {
      return NextResponse.json(
        { error: "Parameter code_challenge (PKCE) wajib diisi." },
        { status: 400 },
      );
    }

    if (codeChallengeMethod !== "S256") {
      return NextResponse.json(
        { error: "code_challenge_method harus 'S256'." },
        { status: 400 },
      );
    }

    const { code, expiresAt } = generateAuthCode();

    await db.insert(mcpOAuthTokens).values({
      userId: user.id,
      code,
      codeChallenge,
      codeChallengeMethod: "S256",
      clientId,
      redirectUri,
      expiresAt,
    });

    const redirectUrl = new URL(redirectUri);
    redirectUrl.searchParams.set("code", code);
    if (state) {
      redirectUrl.searchParams.set("state", state);
    }

    return NextResponse.json({
      redirectTo: redirectUrl.toString(),
    });
  } catch (error) {
    console.error("OAuth authorize error:", error);
    return NextResponse.json(
      { error: "Gagal memproses otorisasi OAuth." },
      { status: 500 },
    );
  }
}
