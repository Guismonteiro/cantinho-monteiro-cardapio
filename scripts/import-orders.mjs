import fs from "node:fs/promises";
import {
  MAX_ORDER_IMPORT_BYTES,
  importOrdersWithSql,
} from "../src/lib/order-transfer.mjs";
import { getSql, runMigrations } from "./_db.mjs";

// Uso: npm run db:import-orders -- data/import/pedidos.json
// O arquivo deve ficar fora do Git (data/import/ já está no .gitignore).
// Formatos aceitos: [pedido, ...] ou { "orders": [pedido, ...] }.
// Campos por pedido: id/sourceExternalId/source_file, customerName|nome,
// customerPhone|telefone, deliveryDate|data (YYYY-MM-DD),
// deliveryTime|horario, deliveryType|tipo, address|endereco,
// notes|observacoes, status, paymentStatus|pagamento,
// items|itens: [{ name|nome, quantity|qty|quantidade, unitPriceCents|preco }]
// A mesma validação/importação idempotente é usada pela gestão web.

const file = process.argv[2];
if (!file) throw new Error("Informe o arquivo JSON: npm run db:import-orders -- data/import/pedidos.json");

const stat = await fs.stat(file);
if (stat.size > MAX_ORDER_IMPORT_BYTES) {
  throw new Error(`Arquivo grande demais; o limite é ${MAX_ORDER_IMPORT_BYTES} bytes.`);
}
let parsed;
try {
  parsed = JSON.parse(await fs.readFile(file, "utf8"));
} catch {
  throw new Error("Arquivo não contém JSON válido.");
}

const sql = getSql();
await runMigrations(sql);
const slug = process.env.DEFAULT_STORE_SLUG || "cantinho-monteiro";
const [store] = await sql`SELECT id FROM stores WHERE slug = ${slug}`;
if (!store) throw new Error(`Loja ${slug} não encontrada. Rode npm run db:seed antes.`);

const result = await importOrdersWithSql(sql, store.id, parsed);
console.log(
  `Importação concluída: ${result.imported} importado(s), ` +
  `${result.skipped} ignorado(s)/duplicado(s), ${result.errors.length} erro(s), ` +
  `${result.total} no arquivo.`,
);
for (const error of result.errors) {
  const location = error.index === null ? "banco" : `pedido ${error.index + 1}`;
  console.error(`- ${location}: ${error.message}`);
}
if (result.errors.length) process.exitCode = 1;
