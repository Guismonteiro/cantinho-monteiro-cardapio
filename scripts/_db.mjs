import { neon } from "@neondatabase/serverless";

export function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL não configurada. Copie .env.example para .env.local e preencha a conexão do projeto Neon separado.");
  }
  return neon(process.env.DATABASE_URL);
}

export async function runMigrations(sql) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const text = await fs.readFile(path.join(dir, file), "utf8");
    // O driver HTTP aceita um comando por vez em sql.query; as migrations
    // deste projeto são escritas sem funções/triggers com ponto e vírgula interno.
    const statements = text
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await sql.query(statement);
    }
    console.log(`migration aplicada: ${file}`);
  }
}
