import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getBaseUrl } from "@/lib/env";
import { resolveUserFromBearer } from "@/lib/mcp-auth";
import { createMcpServer, isProtectedTool } from "@/lib/mcp-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, mcp-session-id, Last-Event-ID, mcp-protocol-version",
  "Access-Control-Expose-Headers":
    "mcp-session-id, mcp-protocol-version, WWW-Authenticate, Link",
};

function applyMcpHeaders(
  res: Response,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers(res.headers);
  headers.set("X-Accel-Buffering", "no");
  headers.set("Cache-Control", "no-cache, no-transform");
  for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) {
    headers.set(k, v);
  }
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

interface JsonRpcLike {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: { name?: unknown };
}

function findProtectedToolCall(body: unknown): JsonRpcLike | null {
  const items = Array.isArray(body) ? body : [body];
  for (const item of items) {
    if (
      item &&
      typeof item === "object" &&
      (item as JsonRpcLike).method === "tools/call" &&
      isProtectedTool((item as JsonRpcLike).params?.name)
    ) {
      return item as JsonRpcLike;
    }
  }
  return null;
}

function normalizePostAcceptHeader(req: Request): Request {
  const accept = req.headers.get("accept")?.trim();
  if (!accept || accept === "*/*") {
    const headers = new Headers(req.headers);
    headers.set("accept", "application/json, text/event-stream");
    return new Request(req.url, {
      method: req.method,
      headers,
    });
  }
  return req;
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: MCP_CORS_HEADERS,
  });
}

export async function GET(req: Request) {
  const baseUrl = getBaseUrl(req);
  const accept = req.headers.get("accept") || "";

  if (!accept.includes("text/event-stream")) {
    return new NextResponse("Finance Reporting MCP Server (Stateless) is active.", {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Accel-Buffering": "no",
        "Cache-Control": "no-cache, no-transform",
        ...MCP_CORS_HEADERS,
      },
    });
  }

  const user = await resolveUserFromBearer(req);
  const server = createMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);
  const response = await transport.handleRequest(req);

  return applyMcpHeaders(response, {
    Link: `<${baseUrl}/.well-known/oauth-protected-resource>; rel="oauth-protected-resource"`,
  });
}

export async function POST(req: Request) {
  const baseUrl = getBaseUrl(req);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: "Parse error: Invalid JSON",
        },
      },
      {
        status: 400,
        headers: {
          "X-Accel-Buffering": "no",
          "Cache-Control": "no-cache, no-transform",
          ...MCP_CORS_HEADERS,
        },
      },
    );
  }

  const user = await resolveUserFromBearer(req);
  const protectedCall = findProtectedToolCall(body);

  if (protectedCall && !user) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: protectedCall.id ?? null,
        error: {
          code: -32001,
          message:
            "Authentication required. Please authorize via OAuth to call this tool.",
          data: {
            login_url: `${baseUrl}/oauth/authorize`,
            oauth_metadata: {
              issuer: `${baseUrl}/`,
              authorization_endpoint: `${baseUrl}/oauth/authorize`,
              token_endpoint: `${baseUrl}/api/oauth/token`,
              registration_endpoint: `${baseUrl}/api/oauth/register`,
            },
          },
        },
      },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer realm="Finance Reporting", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
          "X-Accel-Buffering": "no",
          "Cache-Control": "no-cache, no-transform",
          ...MCP_CORS_HEADERS,
        },
      },
    );
  }

  const normalizedReq = normalizePostAcceptHeader(req);
  const server = createMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  await server.connect(transport);
  const response = await transport.handleRequest(normalizedReq, {
    parsedBody: body,
  });

  return applyMcpHeaders(response);
}

export async function DELETE(req: Request) {
  const server = createMcpServer(null);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);
  const response = await transport.handleRequest(req);
  return applyMcpHeaders(response);
}
