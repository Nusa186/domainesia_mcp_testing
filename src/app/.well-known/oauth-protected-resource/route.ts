import { NextResponse } from "next/server";
import { getBaseUrl } from "@/lib/env";
import { OAUTH_CORS_HEADERS } from "@/lib/mcp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: OAUTH_CORS_HEADERS,
  });
}

export async function GET(req: Request) {
  const baseUrl = getBaseUrl(req);

  return NextResponse.json(
    {
      resource: baseUrl,
      authorization_servers: [baseUrl],
      resource_name: "Finance Reporting MCP",
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:tools"],
    },
    {
      status: 200,
      headers: OAUTH_CORS_HEADERS,
    },
  );
}
