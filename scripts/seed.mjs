import seed from "../src/lib/seed-data.json" with { type: "json" };
import { getSql, runMigrations } from "./_db.mjs";

// Seed de bootstrap, seguro para rodar em todo deploy de produção:
// loja, categorias e produtos só são criados quando ainda não existem.
// Registros existentes nunca têm nome, preço, foto, ordem, ativação ou
// configuração sobrescritos pelos dados de teste deste arquivo.
const sql = getSql();
await runMigrations(sql);

const s = seed.store;
const [createdStore] = await sql`
  INSERT INTO stores (slug, name, tagline, slogan, owner_name, whatsapp_phone, whatsapp_display, instagram, notice, payment_method, logo_url)
  VALUES (${s.slug}, ${s.name}, ${s.tagline}, ${s.slogan}, ${s.ownerName}, ${s.whatsappPhone}, ${s.whatsappDisplay}, ${s.instagram}, ${s.notice}, ${s.paymentMethod}, ${s.logoUrl})
  ON CONFLICT (slug) DO NOTHING
  RETURNING id`;
const [store] = createdStore
  ? [createdStore]
  : await sql`SELECT id FROM stores WHERE slug = ${s.slug}`;
if (!store) throw new Error(`Não foi possível criar ou localizar a loja ${s.slug}.`);

let createdCategories = 0;
const categoryIds = new Map();
for (const [index, name] of seed.categories.entries()) {
  const [createdCategory] = await sql`
    INSERT INTO categories (store_id, name, sort_order)
    VALUES (${store.id}, ${name}, ${(index + 1) * 10})
    ON CONFLICT (store_id, name) DO NOTHING
    RETURNING id`;
  const [category] = createdCategory
    ? [createdCategory]
    : await sql`
        SELECT id FROM categories
        WHERE store_id = ${store.id} AND name = ${name}`;
  if (!category) throw new Error(`Não foi possível criar ou localizar a categoria ${name}.`);
  if (createdCategory) createdCategories += 1;
  categoryIds.set(name, category.id);
}

let createdProducts = 0;
for (const p of seed.products) {
  const [createdProduct] = await sql`
    INSERT INTO products (store_id, category_id, slug, name, description, size_label, price_cents, photo_url, sort_order, active)
    VALUES (${store.id}, ${categoryIds.get(p.category)}, ${p.slug}, ${p.name}, ${p.description}, ${p.sizeLabel}, ${p.priceCents}, ${p.photoUrl}, ${p.sortOrder}, true)
    ON CONFLICT (store_id, slug) DO NOTHING
    RETURNING id`;
  if (createdProduct) createdProducts += 1;
}

// Bootstrap de acesso: continua idempotente e garante que os emails
// configurados no ambiente sejam owners ativos. Isso não altera dados
// comerciais da loja/produtos e permite o primeiro login após o seed.
const bootstrapEmails = (process.env.BOOTSTRAP_ADMIN_EMAILS || "")
  .split(",")
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
for (const email of bootstrapEmails) {
  await sql`
    INSERT INTO store_members (store_id, email, role, active)
    VALUES (${store.id}, ${email}, 'owner', true)
    ON CONFLICT (store_id, email) DO UPDATE SET role = 'owner', active = true, updated_at = now()`;
}

console.log(
  `Seed concluído para ${s.slug}: loja ${createdStore ? "criada" : "preservada"}, ` +
  `${createdCategories} categoria(s) criada(s), ${createdProducts} produto(s) criado(s), ` +
  `${bootstrapEmails.length} owner(s) bootstrap garantido(s). Registros existentes foram preservados.`,
);
