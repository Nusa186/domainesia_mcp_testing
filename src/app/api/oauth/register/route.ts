import { NextResponse } from "next/server";
import { DEFAULT_CLIENT_ID, OAUTH_CORS_HEADERS } from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: OAUTH_CORS_HEADERS,
  });
}

export async function POST(req: Request) {
  let body: { redirect_uris?: unknown; client_name?: unknown } = {};
  try {
    body = (await req.json()) as {
      redirect_uris?: unknown;
      client_name?: unknown;
    };
  } catch {
    body = {};
  }

  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.filter((uri): uri is string => typeof uri === "string")
    : [];

  return NextResponse.json(
    {
      client_id: DEFAULT_CLIENT_ID,
      client_name:
        typeof body.client_name === "string" && body.client_name.trim()
          ? body.client_name.trim()
          : "Finance Reporting MCP Client",
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    {
      status: 201,
      headers: OAUTH_CORS_HEADERS,
    },
  );
}
