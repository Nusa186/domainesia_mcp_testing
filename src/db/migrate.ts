import "./load-env";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

async function main() {
  const connectionString = process.env.DATABASE_URL?.trim();

  if (!connectionString) {
    console.error(
      "❌ DATABASE_URL belum diset. Isi DATABASE_URL di file .env atau environment variables.",
    );
    process.exit(1);
  }

  if (
    connectionString.includes("DB_USER:DB_PASSWORD") ||
    connectionString.endsWith("/DB_NAME")
  ) {
    console.error(
      "❌ DATABASE_URL di .env masih berisi placeholder (.env.example). Ubah dengan kredensial PostgreSQL yang valid.",
    );
    process.exit(1);
  }

  console.log("🔄 Menjalankan migrasi Drizzle...");
  const client = postgres(connectionString, { max: 1 });

  try {
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("✅ Migrasi database berhasil diterapkan!");
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error("❌ Migrasi database gagal:");
  if (err && typeof err === "object") {
    const e = err as { code?: string; message?: string; cause?: unknown };
    if (e.code) console.error("  Code:", e.code);
    if (e.message) console.error("  Message:", e.message);
    if (e.cause) console.error("  Cause:", e.cause);
  } else {
    console.error(err);
  }
  process.exit(1);
});
