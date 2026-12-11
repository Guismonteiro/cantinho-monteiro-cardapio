import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isBootstrapAdmin } from "@/lib/bootstrap";
import { formatBRL, slugify } from "@/lib/format";
import {
  importOrdersWithSql,
  OrderImportFormatError,
  parseOrderImportPayload,
} from "@/lib/order-transfer.mjs";
import {
  databasePreparationSkipReason,
  shouldPrepareDatabase,
} from "../scripts/vercel-build.mjs";
import { paymentMessage, statusMessage, whatsappUrl } from "@/lib/messages";
import { seedCatalog } from "@/lib/seed";
import { isValidBrazilianPhone, maskPhone, normalizePhone, publicOrderSchema } from "@/lib/validation";
import type { Order } from "@/lib/types";

describe("telefone brasileiro", () => {
  it("normaliza e mascara WhatsApp", () => {
    expect(normalizePhone("+55 (11) 98765-4321")).toBe("11987654321");
    expect(maskPhone("11987654321")).toBe("(11) 98765-4321");
    expect(isValidBrazilianPhone("(11) 98765-4321")).toBe(true);
    expect(isValidBrazilianPhone("(11) 8765-4321")).toBe(true);
    expect(isValidBrazilianPhone("123")).toBe(false);
  });
});

describe("pedido público", () => {
  it("exige endereço para entrega e rejeita itens duplicados", () => {
    const base = {
      customerName: "Cliente Teste",
      customerPhone: "(11) 98765-4321",
      deliveryDate: "2026-12-20",
      deliveryTime: "12:00",
      deliveryType: "entrega" as const,
      address: "",
      notes: "",
      items: [{ productId: "00000000-0000-4000-8000-000000000001", quantity: 1 }],
    };
    expect(publicOrderSchema.safeParse(base).success).toBe(false);
    expect(publicOrderSchema.safeParse({
      ...base,
      address: "Rua Exemplo, 123",
      items: [...base.items, ...base.items],
    }).success).toBe(false);
  });
});

describe("mensagens e seed", () => {
  it("mantém produtos de teste e mensagens profissionais sem chave Pix inventada", () => {
    const catalog = seedCatalog();
    expect(catalog.products).toHaveLength(9);
    expect(catalog.products.every((p) => p.description.endsWith("Teste."))).toBe(true);
    expect(catalog.store.whatsappPhone).toBe("5511963096822");

    const order: Order = {
      id: "order-1", customerName: "Renata Carlos", customerPhone: "11987654321",
      channel: "cardapio", status: "confirmado", paymentStatus: "pendente",
      deliveryType: "retirada", deliveryDate: "2026-12-20", deliveryTime: "12:00",
      address: "", notes: "", totalCents: 8500, createdAt: "2026-12-11T00:00:00Z",
      items: [{
        id: "item-1", productId: null, name: "Strogonoff de Frango", sizeLabel: "Travessa",
        quantity: 1, unitPriceCents: 8500, lineTotalCents: 8500,
      }],
    };
    const status = statusMessage(order, catalog.store);
    expect(status).toContain("*Seu pedido está confirmado!*");
    expect(status).toContain(`*Total: ${formatBRL(8500)}*`);
    expect(status).toContain("Se precisar da chave Pix, é só pedir.");
    expect(paymentMessage(order, catalog.store)).toContain("sem pressa");
    expect(whatsappUrl("11987654321", "Olá")).toContain("https://wa.me/5511987654321");
    expect(slugify("Bolo de Fubá com Goiabada")).toBe("bolo-de-fuba-com-goiabada");
  });
});

describe("seed e build de produção", () => {
  it("seed só cria loja/categorias/produtos ausentes e preserva existentes", () => {
    const seed = readFileSync(new URL("../scripts/seed.mjs", import.meta.url), "utf8");
    expect(seed).toContain("ON CONFLICT (slug) DO NOTHING");
    expect(seed).toContain("ON CONFLICT (store_id, name) DO NOTHING");
    expect(seed).toContain("ON CONFLICT (store_id, slug) DO NOTHING");
    expect(seed).not.toContain("price_cents = EXCLUDED.price_cents");
    expect(seed).not.toContain("photo_url = EXCLUDED.photo_url");
    expect(seed).not.toContain("name = EXCLUDED.name");
    // A única atualização em conflito é o bootstrap de owner.
    expect(seed.match(/DO UPDATE/g)).toHaveLength(1);
    expect(seed).toContain("ON CONFLICT (store_id, email) DO UPDATE SET role = 'owner'");
  });

  it("só prepara banco em production com DATABASE_URL", () => {
    expect(shouldPrepareDatabase({ DATABASE_URL: "postgres://example", VERCEL_ENV: "production" })).toBe(true);
    expect(shouldPrepareDatabase({ VERCEL_ENV: "production" })).toBe(false);
    expect(shouldPrepareDatabase({ DATABASE_URL: "postgres://example", VERCEL_ENV: "preview" })).toBe(false);
    expect(shouldPrepareDatabase({ DATABASE_URL: "postgres://example" })).toBe(false);
    expect(databasePreparationSkipReason({ VERCEL_ENV: "production" })).toContain("DATABASE_URL ausente");
    expect(databasePreparationSkipReason({ DATABASE_URL: "postgres://example", VERCEL_ENV: "preview" })).toContain("preview");
  });

  it("reconhece email bootstrap sem diferenciar maiúsculas", () => {
    expect(isBootstrapAdmin(" Admin@Example.com ", "admin@example.com, outra@example.com")).toBe(true);
    expect(isBootstrapAdmin("outra@example.com", "admin@example.com")).toBe(false);
    expect(isBootstrapAdmin("admin@example.com", "")).toBe(false);
  });
});

describe("importação e exportação de pedidos", () => {
  it("aceita formato atual e formato antigo, normalizando os campos", () => {
    const parsed = parseOrderImportPayload({
      orders: [
        {
          id: "externo-1",
          customerName: "Cliente Teste",
          customerPhone: "+55 (11) 98765-4321",
          deliveryDate: "2026-12-20",
          deliveryTime: "12:00",
          deliveryType: "retirada",
          totalCents: 6500,
          items: [{ name: "Bolo Teste", quantity: 1, unitPriceCents: 6500 }],
        },
        {
          source_file: "externo-2.json",
          nome: "Outra Cliente Teste",
          telefone: "11987654321",
          data: "2026-12-21",
          horario: "13:30",
          tipo: "entrega",
          endereco: "Rua Exemplo, 123",
          itens: [{ nome: "Doce Teste", quantidade: 2, preco: 1000 }],
        },
      ],
    });
    expect(parsed.errors).toEqual([]);
    expect(parsed.orders).toHaveLength(2);
    expect(parsed.orders[0].customerPhone).toBe("11987654321");
    expect(parsed.orders[1].sourceExternalId).toBe("externo-2.json");
    expect(parsed.orders[1].totalCents).toBe(2000);
  });

  it("retorna erros por pedido sem descartar os válidos", () => {
    const parsed = parseOrderImportPayload([
      {
        id: "valido",
        deliveryDate: "2026-12-20",
        items: [{ name: "Item Teste", quantity: 1, unitPriceCents: 100 }],
      },
      {
        deliveryDate: "2026-02-30",
        items: [{ name: "Item Teste", quantity: 1, unitPriceCents: 100 }],
      },
      {
        id: "total-errado",
        deliveryDate: "2026-12-20",
        totalCents: 999,
        items: [{ name: "Item Teste", quantity: 1, unitPriceCents: 100 }],
      },
    ]);
    expect(parsed.orders).toHaveLength(1);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.total).toBe(3);
    expect(() => parseOrderImportPayload({ pedidos: [] })).toThrow(OrderImportFormatError);
  });

  it("importa de forma idempotente por source_external_id/id exportado", async () => {
    const seen = new Set<string>();
    const queries: string[] = [];
    const sql = {
      query: async (query: string, params: unknown[] = []) => {
        queries.push(query);
        if (query.includes("SELECT id FROM products")) return [];
        const externalId = String(params[12]);
        if (seen.has(externalId)) return [];
        seen.add(externalId);
        return [{ id: `order-${seen.size}` }];
      },
    };
    const payload = [{
      id: "backup-1",
      customerName: "Cliente Teste",
      deliveryDate: "2026-12-20",
      items: [{ name: "Item Teste", quantity: 1, unitPriceCents: 100 }],
    }];

    await expect(importOrdersWithSql(sql, "store-1", payload)).resolves.toMatchObject({
      imported: 1, skipped: 0, errors: [], total: 1,
    });
    await expect(importOrdersWithSql(sql, "store-1", payload)).resolves.toMatchObject({
      imported: 0, skipped: 1, errors: [], total: 1,
    });
    expect(queries.join("\n")).toContain("existing.source_external_id = $13");
    expect(queries.join("\n")).toContain("existing.id::text = $13");
  });
});
