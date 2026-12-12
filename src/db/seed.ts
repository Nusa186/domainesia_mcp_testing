import "./load-env";
import bcrypt from "bcryptjs";
import { createId } from "@paralleldrive/cuid2";
import { eq, sql } from "drizzle-orm";
import { db, financialReports, users } from "./index";

async function main() {
  console.log("🌱 Seeding finance-app...");

  const email = "admin@kodingkeliling.com";
  const hashedPassword = await bcrypt.hash("Password123%", 10);

  const existing = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  let adminId: string;

  if (existing) {
    adminId = existing.id;
    await db
      .update(users)
      .set({
        password: hashedPassword,
        name: "Admin Koding Keliling",
        role: "ADMIN",
      })
      .where(eq(users.id, existing.id));
    console.log(`  ✓ Admin diperbarui: ${email}`);
  } else {
    adminId = createId();
    await db.insert(users).values({
      id: adminId,
      email,
      name: "Admin Koding Keliling",
      password: hashedPassword,
      role: "ADMIN",
    });
    console.log(`  ✓ Admin dibuat: ${email}`);
  }

  const [{ count: existingReportsCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(financialReports)
    .where(eq(financialReports.userId, adminId));

  if (existingReportsCount === 0) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();

    const sampleReports = [
      {
        id: createId(),
        title: "Pendapatan Proyek Web Enterprise Q4",
        description: "Pembayaran termin akhir pengembangan sistem ERP klien.",
        type: "INCOME" as const,
        amount: 45000000,
        date: new Date(Date.UTC(year, month, 5)),
        status: "APPROVED" as const,
        category: "INVESTASI" as const,
        userId: adminId,
        notes: "Transfer bank masuk terverifikasi",
      },
      {
        id: createId(),
        title: "Langganan Cloud & Server Hosting Tahunan",
        description: "Perpanjangan server produksi, database, dan SSL.",
        type: "EXPENSE" as const,
        amount: 6500000,
        date: new Date(Date.UTC(year, month, 8)),
        status: "APPROVED" as const,
        category: "INFRASTRUKTUR" as const,
        userId: adminId,
        notes: "Invoice infrastruktur bulanan/tahunan",
      },
      {
        id: createId(),
        title: "Gaji & Tunjangan Tim Engineering",
        description: "Payroll bulanan tim developer dan QA.",
        type: "EXPENSE" as const,
        amount: 22000000,
        date: new Date(Date.UTC(year, month, 10)),
        status: "SUBMITTED" as const,
        category: "GAJI_TUNJANGAN" as const,
        userId: adminId,
        notes: "Menunggu persetujuan final",
      },
      {
        id: createId(),
        title: "Kampanye Iklan Digital Produk SaaS",
        description: "Anggaran promosi sosial media dan search ads.",
        type: "EXPENSE" as const,
        amount: 3800000,
        date: new Date(Date.UTC(year, Math.max(0, month - 1), 18)),
        status: "APPROVED" as const,
        category: "MARKETING" as const,
        userId: adminId,
        notes: "Campaign kuartal berjalan",
      },
      {
        id: createId(),
        title: "Pendapatan Jasa Konsultasi AI & Integrasi",
        description: "Retainer konsultasi integrasi otomasi workflow.",
        type: "INCOME" as const,
        amount: 18500000,
        date: new Date(Date.UTC(year, Math.max(0, month - 1), 22)),
        status: "APPROVED" as const,
        category: "OPERASIONAL" as const,
        userId: adminId,
        notes: "Retainer bulanan klien",
      },
    ];

    await db.insert(financialReports).values(sampleReports);
    console.log(`  ✓ ${sampleReports.length} contoh FinancialReport dibuat untuk admin`);
  } else {
    console.log(`  ✓ ${existingReportsCount} FinancialReport admin sudah ada`);
  }

  console.log(
    "  ✓ Kategori: GAJI_TUNJANGAN, OPERASIONAL, MARKETING, INFRASTRUKTUR, PAJAK, INVESTASI, LAIN_LAIN",
  );
  console.log("✅ Seeding selesai!");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
