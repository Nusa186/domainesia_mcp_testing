import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createId } from "@paralleldrive/cuid2";
import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  financialReports,
  reportCategoryEnum,
  reportStatusEnum,
  reportTypeEnum,
} from "@/db";
import type { AuthenticatedMcpUser } from "./mcp-auth";

export const PROTECTED_TOOLS = [
  "list_reports",
  "get_financial_summary",
  "create_report",
] as const;

export type ProtectedToolName = (typeof PROTECTED_TOOLS)[number];

export function isProtectedTool(name: unknown): name is ProtectedToolName {
  return (
    typeof name === "string" &&
    (PROTECTED_TOOLS as readonly string[]).includes(name)
  );
}

function buildPeriodConditions(year?: number, month?: number): SQL[] {
  const conditions: SQL[] = [];
  if (year === undefined && month === undefined) {
    return conditions;
  }

  const targetYear = year ?? new Date().getUTCFullYear();
  if (month !== undefined) {
    const start = new Date(Date.UTC(targetYear, month - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(targetYear, month, 1, 0, 0, 0, 0));
    conditions.push(gte(financialReports.date, start));
    conditions.push(lt(financialReports.date, end));
  } else {
    const start = new Date(Date.UTC(targetYear, 0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(targetYear + 1, 0, 1, 0, 0, 0, 0));
    conditions.push(gte(financialReports.date, start));
    conditions.push(lt(financialReports.date, end));
  }
  return conditions;
}

function buildUserScopeConditions(user: AuthenticatedMcpUser): SQL[] {
  if (user.role === "ADMIN") {
    return [];
  }
  return [eq(financialReports.userId, user.id)];
}

function jsonContent(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function unauthenticatedError() {
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: "Unauthorized: Bearer token OAuth yang valid diperlukan untuk mengakses tool ini.",
      },
    ],
  };
}

/**
 * Create a fresh stateless McpServer instance per request, scoped to the
 * authenticated user (or null for unauthenticated public/discovery requests).
 */
export function createMcpServer(user: AuthenticatedMcpUser | null): McpServer {
  const server = new McpServer({
    name: "finance-reporting-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "get_app_info",
    {
      title: "Info Platform Finance Reporting",
      description:
        'Menampilkan informasi singkat platform Finance Reporting, peran pengguna, tipe/status/kategori laporan yang didukung, dan daftar tool MCP yang tersedia. Gunakan tool ini saat pengguna bertanya "aplikasi ini bisa apa" atau ingin mengetahui fitur platform.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      return jsonContent({
        platform: "Finance Reporting (Koding Keliling)",
        description:
          "Platform pelaporan keuangan untuk mencatat, memantau, dan merangkum pemasukan (INCOME) serta pengeluaran (EXPENSE) berdasarkan periode dan kategori.",
        roles: ["ADMIN", "USER"],
        supportedTypes: reportTypeEnum.enumValues,
        supportedStatuses: reportStatusEnum.enumValues,
        supportedCategories: reportCategoryEnum.enumValues,
        authentication: {
          authenticated: Boolean(user),
          user: user
            ? {
                id: user.id,
                email: user.email,
                name: user.name,
                role: user.role,
              }
            : null,
        },
        tools: [
          {
            name: "get_app_info",
            access: "public",
            description:
              "Informasi singkat platform Finance Reporting dan daftar tool.",
          },
          {
            name: "list_reports",
            access: "protected",
            description:
              "Daftar laporan keuangan dengan filter opsional periode (tahun/bulan), tipe, status, kategori, dan limit.",
          },
          {
            name: "get_financial_summary",
            access: "protected",
            description:
              "Ringkasan total pendapatan, pengeluaran, saldo bersih (laba/rugi), serta rincian status dan kategori.",
          },
          {
            name: "create_report",
            access: "protected",
            description: "Membuat laporan keuangan baru untuk user yang login.",
          },
        ],
      });
    },
  );

  server.registerTool(
    "list_reports",
    {
      title: "Daftar Laporan Keuangan",
      description:
        "Mengambil daftar laporan keuangan dari database dengan filter opsional periode (tahun/bulan), tipe (INCOME/EXPENSE), status, kategori, dan batas jumlah data (limit). Data otomatis difilter milik user yang login, sedangkan ADMIN dapat melihat semua laporan. Gunakan tool ini saat pengguna meminta melihat atau mencari daftar laporan keuangan.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(2000)
          .max(2100)
          .optional()
          .describe("Filter tahun periode laporan (contoh: 2026)"),
        month: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe("Filter bulan periode laporan 1-12 (contoh: 12)"),
        type: z
          .enum(reportTypeEnum.enumValues)
          .optional()
          .describe("Filter tipe transaksi: INCOME atau EXPENSE"),
        status: z
          .enum(reportStatusEnum.enumValues)
          .optional()
          .describe(
            "Filter status laporan: DRAFT, SUBMITTED, APPROVED, atau REJECTED",
          ),
        category: z
          .enum(reportCategoryEnum.enumValues)
          .optional()
          .describe("Filter kategori laporan"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Batas jumlah laporan yang diambil (default 20, maks 100)"),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ year, month, type, status, category, limit }) => {
      if (!user) return unauthenticatedError();

      const conditions: SQL[] = [
        ...buildUserScopeConditions(user),
        ...buildPeriodConditions(year, month),
      ];
      if (type) conditions.push(eq(financialReports.type, type));
      if (status) conditions.push(eq(financialReports.status, status));
      if (category) conditions.push(eq(financialReports.category, category));

      const whereClause = conditions.length ? and(...conditions) : undefined;

      const reports = await db.query.financialReports.findMany({
        where: whereClause,
        with: {
          user: {
            columns: { id: true, name: true, email: true },
          },
        },
        orderBy: desc(financialReports.date),
        limit,
      });

      return jsonContent({
        scope: user.role === "ADMIN" ? "ALL_USERS" : "OWN_REPORTS",
        filters: { year, month, type, status, category, limit },
        count: reports.length,
        reports: reports.map((r) => ({
          id: r.id,
          title: r.title,
          description: r.description,
          type: r.type,
          amount: r.amount,
          date: r.date.toISOString(),
          status: r.status,
          category: r.category,
          notes: r.notes,
          userId: r.userId,
          user: r.user ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    },
  );

  server.registerTool(
    "get_financial_summary",
    {
      title: "Ringkasan Keuangan",
      description:
        "Menghitung ringkasan total pendapatan (INCOME), total pengeluaran (EXPENSE), saldo bersih / laba-rugi (netBalance), jumlah laporan, serta rincian per status dan kategori untuk satu periode (tahun/bulan opsional) atau keseluruhan. Data otomatis difilter milik user yang login, sedangkan ADMIN melihat agregat semua user. Gunakan saat pengguna menanyakan total pemasukan, pengeluaran, laba/rugi, atau performa keuangan.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(2000)
          .max(2100)
          .optional()
          .describe("Tahun periode ringkasan (opsional, contoh: 2026)"),
        month: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe("Bulan periode ringkasan 1-12 (opsional)"),
      },
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ year, month }) => {
      if (!user) return unauthenticatedError();

      const conditions: SQL[] = [
        ...buildUserScopeConditions(user),
        ...buildPeriodConditions(year, month),
      ];
      const whereClause = conditions.length ? and(...conditions) : undefined;

      const [countRows, typeSums, statusCounts, categoryBreakdown] =
        await Promise.all([
          db
            .select({ count: sql<number>`count(*)::int` })
            .from(financialReports)
            .where(whereClause),
          db
            .select({
              type: financialReports.type,
              sum: sql<number>`coalesce(sum(${financialReports.amount}), 0)`,
            })
            .from(financialReports)
            .where(whereClause)
            .groupBy(financialReports.type),
          db
            .select({
              status: financialReports.status,
              count: sql<number>`count(*)::int`,
            })
            .from(financialReports)
            .where(whereClause)
            .groupBy(financialReports.status),
          db
            .select({
              category: financialReports.category,
              sum: sql<number>`coalesce(sum(${financialReports.amount}), 0)`,
              count: sql<number>`count(*)::int`,
            })
            .from(financialReports)
            .where(whereClause)
            .groupBy(financialReports.category),
        ]);

      const totalReports = Number(countRows[0]?.count ?? 0);
      const totalIncome = Number(
        typeSums.find((row) => row.type === "INCOME")?.sum ?? 0,
      );
      const totalExpense = Number(
        typeSums.find((row) => row.type === "EXPENSE")?.sum ?? 0,
      );
      const netBalance = totalIncome - totalExpense;

      return jsonContent({
        scope: user.role === "ADMIN" ? "ALL_USERS" : "OWN_REPORTS",
        period: {
          year: year ?? (month !== undefined ? new Date().getUTCFullYear() : null),
          month: month ?? null,
        },
        summary: {
          totalReports,
          totalIncome,
          totalExpense,
          netBalance,
          profitOrLossStatus:
            netBalance > 0 ? "SURPLUS" : netBalance < 0 ? "DEFICIT" : "BREAK_EVEN",
        },
        byStatus: statusCounts.map((row) => ({
          status: row.status,
          count: Number(row.count),
        })),
        byCategory: categoryBreakdown.map((row) => ({
          category: row.category ?? "UNCATEGORIZED",
          totalAmount: Number(row.sum ?? 0),
          count: Number(row.count),
        })),
      });
    },
  );

  server.registerTool(
    "create_report",
    {
      title: "Buat Laporan Keuangan",
      description:
        "Membuat laporan keuangan baru (pemasukan INCOME atau pengeluaran EXPENSE) dan menyimpannya ke database untuk pengguna yang sedang login. Gunakan tool ini saat pengguna meminta mencatat transaksi atau membuat laporan keuangan baru.",
      inputSchema: {
        title: z
          .string()
          .min(1)
          .max(200)
          .describe("Judul laporan keuangan"),
        type: z
          .enum(reportTypeEnum.enumValues)
          .describe("Tipe laporan: INCOME atau EXPENSE"),
        amount: z
          .number()
          .positive()
          .describe("Nominal jumlah transaksi (angka positif)"),
        date: z
          .string()
          .min(1)
          .describe("Tanggal laporan (format YYYY-MM-DD atau ISO 8601)"),
        description: z
          .string()
          .optional()
          .describe("Deskripsi detail laporan (opsional)"),
        category: z
          .enum(reportCategoryEnum.enumValues)
          .optional()
          .describe("Kategori laporan (opsional)"),
        status: z
          .enum(reportStatusEnum.enumValues)
          .optional()
          .describe("Status laporan (opsional, default DRAFT)"),
        notes: z
          .string()
          .optional()
          .describe("Catatan tambahan (opsional)"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
      },
    },
    async ({ title, type, amount, date, description, category, status, notes }) => {
      if (!user) return unauthenticatedError();

      const parsedDate = new Date(date);
      if (Number.isNaN(parsedDate.getTime())) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Format tanggal tidak valid: "${date}". Gunakan format YYYY-MM-DD atau ISO 8601.`,
            },
          ],
        };
      }

      const [created] = await db
        .insert(financialReports)
        .values({
          id: createId(),
          title: title.trim(),
          description: description?.trim() || null,
          type,
          amount,
          date: parsedDate,
          status: status ?? "DRAFT",
          category: category ?? null,
          userId: user.id,
          notes: notes?.trim() || null,
        })
        .returning();

      return jsonContent({
        message: "Laporan keuangan berhasil dibuat.",
        report: {
          id: created.id,
          title: created.title,
          description: created.description,
          type: created.type,
          amount: created.amount,
          date: created.date.toISOString(),
          status: created.status,
          category: created.category,
          notes: created.notes,
          userId: created.userId,
          createdAt: created.createdAt.toISOString(),
        },
      });
    },
  );

  return server;
}
