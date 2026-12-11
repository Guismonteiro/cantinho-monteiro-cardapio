import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isBootstrapAdmin } from "@/lib/bootstrap";
import { dateTimeLocalInSaoPaulo, formatBRL, formatDateTimeBR, parseDateTimeInput, slugify } from "@/lib/format";
import {
  importOrdersWithSql,
  OrderImportFormatError,
  parseOrderImportPayload,
} from "@/lib/order-transfer.mjs";
import {
  databasePreparationSkipReason,
  shouldPrepareDatabase,
} from "../scripts/vercel-build.mjs";
import { runMigrations, splitSqlStatements } from "../scripts/_db.mjs";
import { customerOrderMessage, paymentMessage, statusMessage, whatsappUrl } from "@/lib/messages";
import { buildStandardCaption, captionForCopy, ensureStandardCaption, standardizeIdeaCaption } from "@/lib/captions";
import { seedCatalog } from "@/lib/seed";
import { ideaSchema, isValidBrazilianPhone, maskPhone, normalizePhone, orderPatchSchema, publicOrderSchema } from "@/lib/validation";
import {
  CONTENT_FORMATS, CONTENT_PHOTO_FITS, CONTENT_TEMPLATES, WEEK_CONTENT_PLAN,
  contentFormat, contentPhotoFit, contentTemplate,
} from "@/lib/content-studio";
import {
  contentArtFileName, contentArtLayout, contentArtText, contentPhotoGeometry, wrapTextLines,
} from "@/lib/content-art";
import type { Order } from "@/lib/types";
import { accountIdentity } from "@/lib/account-identity";
import { isProtectedOwner, ownerProtectionViolation } from "@/lib/member-protection";
import {
  memberAccessConfirmation,
  passwordChangedConfirmation,
  passwordResetConfirmation,
  signupConfirmation,
} from "@/lib/registration-confirmation";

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
  const catalog = seedCatalog();
  const baseOrder: Order = {
    id: "order-1", customerName: "Renata Carlos", customerPhone: "11987654321",
    channel: "cardapio", status: "confirmado", paymentStatus: "pendente",
    deliveryType: "retirada", deliveryDate: "2026-12-12", deliveryTime: "12:00",
    address: "", notes: "", totalCents: 8500, createdAt: "2026-12-11T00:00:00Z",
    deliveredAt: null, statusChangedAt: null,
    items: [{
      id: "item-1", productId: null, name: "Strogonoff de Frango", sizeLabel: "Travessa",
      quantity: 1, unitPriceCents: 8500, lineTotalCents: 8500,
    }],
  };

  it("mantém produtos de teste e pedido da cliente direto, sem blocos repetidos", () => {
    expect(catalog.products).toHaveLength(9);
    expect(catalog.products.every((p) => p.description.endsWith("Teste."))).toBe(true);
    expect(catalog.store.whatsappPhone).toBe("5511963096822");

    const message = customerOrderMessage({ ...baseOrder, notes: "Pouco sal, por favor." }, catalog.store);
    expect(message).toContain("Quero fazer uma encomenda:");
    expect(message).toContain("1× Strogonoff de Frango");
    expect(message).toContain(`*Total: ${formatBRL(8500)}*`);
    expect(message).toContain("retirada programada");
    expect(message).toContain("Observações: Pouco sal, por favor.");
    expect(message).not.toContain("🧾");
    expect(message).not.toContain("Pagamento via Pix");
    expect(whatsappUrl("11987654321", "Olá")).toContain("https://wa.me/5511987654321");
    expect(slugify("Bolo de Fubá com Goiabada")).toBe("bolo-de-fuba-com-goiabada");
  });

  it("varia o texto por status e só repete o necessário", () => {
    const messages = (["recebido", "confirmado", "preparando", "pronto", "cancelado"] as const)
      .map((status) => statusMessage({ ...baseOrder, status }, catalog.store));
    expect(new Set(messages).size).toBe(messages.length);

    const confirmadoPago = statusMessage(
      { ...baseOrder, status: "confirmado", paymentStatus: "pago" }, catalog.store,
    );
    expect(confirmadoPago).toContain("pagamento já está certinho");
    expect(confirmadoPago).not.toContain("chave Pix");
    expect(confirmadoPago).not.toContain("Strogonoff");

    const preparando = statusMessage(
      { ...baseOrder, status: "preparando", paymentStatus: "pendente" }, catalog.store,
    );
    expect(preparando).toContain("Comecei a preparar");
    expect(preparando).not.toContain("Strogonoff");
    expect(preparando).not.toContain(formatBRL(8500));
    expect(preparando).not.toContain("Pix");

    const prontoPago = statusMessage(
      { ...baseOrder, status: "pronto", paymentStatus: "pago" }, catalog.store,
    );
    expect(prontoPago).toContain("pronto para retirada");
    expect(prontoPago).not.toContain("Strogonoff");
    expect(prontoPago).not.toContain(formatBRL(8500));
    expect(prontoPago).not.toContain("Pix");

    const prontoPendente = statusMessage(
      { ...baseOrder, status: "pronto", paymentStatus: "pendente" }, catalog.store,
    );
    expect(prontoPendente).toContain("se precisar da chave Pix, é só pedir");

    const canceladoPago = statusMessage(
      { ...baseOrder, status: "cancelado", paymentStatus: "pago" }, catalog.store,
    );
    expect(canceladoPago).toContain("combinarmos a devolução");
    expect(canceladoPago).not.toContain("Strogonoff");
  });

  it("entregue usa data/hora reais, não a programada", () => {
    const entregue = statusMessage({
      ...baseOrder,
      status: "entregue",
      paymentStatus: "pago",
      deliveryDate: "2026-12-12",
      deliveryTime: "12:00",
      deliveredAt: "2026-12-11T18:30:00.000Z", // 15:30 em São Paulo
    }, catalog.store);
    expect(entregue).toContain(formatDateTimeBR("2026-12-11T18:30:00.000Z"));
    expect(entregue).toContain("15:30");
    expect(entregue).not.toContain("12 de dez");
    expect(entregue).not.toContain("Strogonoff");
    expect(entregue).not.toContain("Pix");

    const entreguePendente = statusMessage({
      ...baseOrder, status: "entregue", paymentStatus: "pendente",
      deliveredAt: "2026-12-11T18:30:00.000Z",
    }, catalog.store);
    expect(entreguePendente).toContain("Só ficou pendente");
    expect(entreguePendente).toContain("chave Pix");
  });

  it("entregue sem horário real não inventa a data programada", () => {
    const entregue = statusMessage({
      ...baseOrder, status: "entregue", paymentStatus: "pago",
      deliveredAt: null, statusChangedAt: null,
    }, catalog.store);
    expect(entregue).toContain("Pedido entregue.");
    expect(entregue).not.toContain("12 de dez");
    expect(entregue).not.toContain("12:00");
  });

  it("lembrete de pagamento é curto e referencia só o necessário", () => {
    const reminder = paymentMessage(baseOrder, catalog.store);
    expect(reminder).toContain(formatBRL(8500));
    expect(reminder).toContain("Sem pressa");
    expect(reminder).toContain("chave Pix");
    expect(reminder).not.toContain("Strogonoff");
    expect(reminder.length).toBeLessThan(380);
  });

  it("converte datetime-local como horário de São Paulo", () => {
    expect(parseDateTimeInput("2026-12-11T15:30")).toBe("2026-12-11T18:30:00.000Z");
    expect(parseDateTimeInput("2026-12-11T18:30:00.000Z")).toBe("2026-12-11T18:30:00.000Z");
    expect(parseDateTimeInput("2026-02-30T15:30")).toBeNull();
    expect(dateTimeLocalInSaoPaulo("2026-12-11T18:30:00.000Z")).toBe("2026-12-11T15:30");
    expect(orderPatchSchema.safeParse({ deliveredAt: "2026-12-11T15:30" }).success).toBe(true);
    expect(orderPatchSchema.safeParse({ deliveryDate: "2026-02-30" }).success).toBe(false);
    expect(orderPatchSchema.safeParse({ deliveryTime: "25:00" }).success).toBe(false);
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
          deliveredAt: "2026-12-11T15:30",
          statusChangedAt: "2026-12-11T18:30:00.000Z",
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
    expect(parsed.orders[0].deliveredAt).toBe("2026-12-11T18:30:00.000Z");
    expect(parsed.orders[0].statusChangedAt).toBe("2026-12-11T18:30:00.000Z");
    expect(parsed.orders[1].deliveredAt).toBeNull();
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


describe("mobile premium e backfill de entrega", () => {
  it("CSS impede overflow e usa navegação inferior no celular", () => {
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    expect(css).toContain("overflow-x: clip");
    expect(css).toContain("*, *::before, *::after");
    expect(css).toContain("min-width: 0");
    expect(css).toContain('input[type="date"]');
    expect(css).toContain('input[type="datetime-local"]');
    expect(css).toContain("font-size: 16px");
    expect(css).toContain("position: fixed");
    expect(css).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(css).toContain("env(safe-area-inset-bottom)");
  });

  it("migration preenche delivered_at sem usar a data programada", () => {
    const sql = readFileSync(
      new URL("../db/migrations/0003_backfill_delivered_at.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("COALESCE(status_changed_at, updated_at)");
    expect(sql).toContain("delivered_at IS NULL");
    expect(sql).not.toMatch(/SET delivered_at = delivery_date/);
  });
});


describe("legendas padronizadas e zoom de fotos", () => {
  const catalog = seedCatalog();
  const product = {
    ...catalog.products[0],
    name: "Teste",
    description: "Teste 1 pessoa.",
    sizeLabel: "1 pessoa",
    priceCents: 3990,
    categoryName: "À la carte",
  };

  it("padroniza legenda antiga sem duplicar teste, tamanho, preço ou WhatsApp", () => {
    const standard = standardizeIdeaCaption({
      title: "Teste — feito sob encomenda",
      caption: "Teste feito sob encomenda. Teste 1 pessoa. R$ 39,90. Trabalhamos somente mediante encomenda — peça pelo WhatsApp 11 96309-6822.",
      hashtags: "#CantinhoMonteiro #ComidaCaseira #Encomendas #SaborCaseiro",
    }, product, catalog.store);

    expect(standard.caption).toContain("✨ Teste — feito sob encomenda");
    expect(standard.caption).not.toContain("\n\nTeste.\n\n");
    expect(standard.caption).toContain("• Tamanho: 1 pessoa");
    expect(standard.caption).toContain("• Valor: R$ 39,90");
    expect(standard.caption.match(/39,90/g)).toHaveLength(1);
    expect(standard.caption.match(/96309-6822/g)).toHaveLength(1);
    expect(standard.caption.match(/1 pessoa/g)).toHaveLength(1);
    expect(standard.caption).not.toContain("Trabalhamos somente mediante encomenda");
    expect(standard.caption).toContain("— Selma | Cantinho Monteiro");
    expect(standard.hashtags).toContain("#CantinhoMonteiro");
    expect(standard.fullText.endsWith(standard.hashtags)).toBe(true);
  });

  it("gera legenda profissional a partir do produto e preserva descrição editada", () => {
    const generated = buildStandardCaption({
      store: catalog.store,
      product: catalog.products[0],
      title: `${catalog.products[0].name} — sabor caseiro`,
      theme: "sabor caseiro",
    });
    expect(generated.caption).toContain(catalog.products[0].name);
    expect(generated.caption).toContain("• Valor:");
    expect(generated.caption).toContain("📲 Encomendas pelo WhatsApp:");
    expect(generated.caption).not.toContain("Teste.");

    const edited = buildStandardCaption({
      store: catalog.store,
      product: catalog.products[0],
      title: catalog.products[0].name,
      caption: "Receita da família, com cobertura generosa. R$ 65,00. WhatsApp 11 96309-6822.",
      hashtags: "#BoloCaseiro #CantinhoMonteiro",
    });
    expect(edited.caption).toContain("Receita da família, com cobertura generosa.");
    expect(edited.caption.match(/65,00/g)).toHaveLength(1);
    expect(edited.hashtags).toContain("#BoloCaseiro");
    expect(captionForCopy(`${edited.caption}\n\n${edited.hashtags}`, edited.hashtags)
      .match(/#CantinhoMonteiro/g)).toHaveLength(1);
  });

  it("mensagens usam assinatura padronizada e negrito só nos pontos-chave", () => {
    const order: Order = {
      id: "order-caption", customerName: "Renata Carlos", customerPhone: "11987654321",
      channel: "cardapio", status: "confirmado", paymentStatus: "pendente",
      deliveryType: "retirada", deliveryDate: "2026-12-12", deliveryTime: "12:00",
      address: "", notes: "", totalCents: 8500, createdAt: "2026-12-11T00:00:00Z",
      deliveredAt: null, statusChangedAt: null,
      items: [{
        id: "item-caption", productId: null, name: "Strogonoff de Frango",
        sizeLabel: "Travessa", quantity: 1, unitPriceCents: 8500, lineTotalCents: 8500,
      }],
    };
    const confirmed = statusMessage(order, catalog.store);
    expect(confirmed).toContain("*Seu pedido está confirmado.*");
    expect(confirmed).toContain("— Selma | Cantinho Monteiro");
    expect(confirmed.match(/\*/g)).toHaveLength(2);
    expect(paymentMessage(order, catalog.store)).toContain("— Selma | Cantinho Monteiro");
  });

  it("lightbox reutilizável tem pinça, arrastar, toque duplo, botões e ESC", () => {
    const component = readFileSync(
      new URL("../src/components/PhotoLightbox.tsx", import.meta.url),
      "utf8",
    );
    const admin = readFileSync(new URL("../src/components/AdminApp.tsx", import.meta.url), "utf8");
    const publicMenu = readFileSync(new URL("../src/components/PublicMenu.tsx", import.meta.url), "utf8");
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

    expect(component).toContain("onPointerMove");
    expect(component).toContain("pointerDistance");
    expect(component).toContain("lastTapRef");
    expect(component).toContain("Aumentar zoom");
    expect(component).toContain("Diminuir zoom");
    expect(component).toContain("Resetar");
    expect(component).toContain('event.key === "Escape"');
    expect(component).toContain('document.body.style.overflow = "hidden"');
    const studio = readFileSync(new URL("../src/components/ContentStudio.tsx", import.meta.url), "utf8");
    expect(admin).toContain("Editar descrição");
    expect(studio).toContain("Padronizar legenda");
    expect(studio).toContain("ZoomablePhoto");
    expect(admin).not.toContain('>Ver foto</a>');
    expect(publicMenu).toContain("<PhotoLightbox");
    expect(css).toContain("touch-action: none");
    expect(css).toContain("env(safe-area-inset-bottom)");
  });
});


describe("estúdio de conteúdo Story/Post/WhatsApp", () => {
  const catalog = seedCatalog();

  it("formatos têm dimensões de publicação corretas", () => {
    expect(contentFormat("story-instagram")).toMatchObject({ width: 1080, height: 1920 });
    expect(contentFormat("post-instagram")).toMatchObject({ width: 1080, height: 1350 });
    expect(contentFormat("status-whatsapp")).toMatchObject({ width: 1080, height: 1920 });
    expect(contentFormat("mensagem-whatsapp")).toMatchObject({ width: 1080, height: 1080 });
    expect(CONTENT_FORMATS).toHaveLength(4);
    expect(CONTENT_TEMPLATES.map((template) => template.id)).toEqual([
      "classico-verde", "claro-premium", "destaque-terracota",
    ]);
    // Valores desconhecidos/legados caem nos defaults.
    expect(contentFormat("antigo").id).toBe("post-instagram");
    expect(contentTemplate(undefined).id).toBe("classico-verde");
  });

  it("API aceita conteúdo antigo sem os campos novos e valida os novos", () => {
    const legacy = ideaSchema.parse({ title: "Bolo da semana" });
    expect(legacy).toMatchObject({
      format: "post-instagram",
      template: "classico-verde",
      headline: "",
      cta: "Encomende pelo WhatsApp",
      scheduledTime: "",
      status: "ideia",
      photoFit: "automatico",
      photoZoom: 100,
      photoPositionX: 50,
      photoPositionY: 50,
    });
    expect(ideaSchema.safeParse({
      title: "Story", format: "story-instagram", template: "claro-premium",
      scheduledTime: "18:30", headline: "Fresquinho", cta: "Peça pelo WhatsApp",
      photoFit: "inteira", photoZoom: 125, photoPositionX: 35, photoPositionY: 65,
    }).success).toBe(true);
    expect(ideaSchema.safeParse({ title: "Story", format: "reels" }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", scheduledTime: "25:99" }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", photoFit: "cortar" }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", photoZoom: 99 }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", photoZoom: 201 }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", photoPositionX: -1 }).success).toBe(false);
    expect(ideaSchema.safeParse({ title: "Story", photoPositionY: 101 }).success).toBe(false);
  });

  it("gerar semana mistura Story, Post, Status e Mensagem", () => {
    const formats = WEEK_CONTENT_PLAN.map((plan) => plan.format);
    expect(new Set(formats)).toEqual(new Set([
      "story-instagram", "post-instagram", "status-whatsapp", "mensagem-whatsapp",
    ]));
    expect(WEEK_CONTENT_PLAN.every((plan) => /^\d{2}:\d{2}$/.test(plan.scheduledTime))).toBe(true);
    const repository = readFileSync(new URL("../src/lib/repository.ts", import.meta.url), "utf8");
    expect(repository).toContain("WEEK_CONTENT_PLAN");
  });

  it("migration 0004 é idempotente e dá defaults a conteúdos antigos", () => {
    const sql = readFileSync(
      new URL("../db/migrations/0004_content_studio.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS format");
    expect(sql).toContain("DEFAULT 'post-instagram'");
    expect(sql).toContain("DEFAULT 'classico-verde'");
    expect(sql).toContain("content_ideas_format_check");
    expect(sql).toContain("scheduled_time");
    // Sem DO/dollar-quoting: o build de produção quebrou com
    // "unterminated dollar-quoted string" ao dividir a migration.
    expect(sql).not.toContain("$$");
    expect(sql).not.toMatch(/^\s*DO\b/m);
    for (const constraint of [
      "content_ideas_format_check",
      "content_ideas_template_check",
      "content_ideas_scheduled_time_check",
    ]) {
      expect(sql).toContain(`DROP CONSTRAINT IF EXISTS ${constraint}`);
      expect(sql).toContain(`ADD CONSTRAINT ${constraint}`);
    }
  });

  it("texto da arte é curto, sem repetir preço/WhatsApp da legenda", () => {
    const product = catalog.products[0];
    const input = {
      idea: {
        title: `${product.name} — sabor caseiro`,
        caption: `✨ ${product.name}\n\nReceita da família, cobertura generosa.\n\n• Valor: R$ 65,00\n\n📲 Encomendas pelo WhatsApp: 11 96309-6822\n\n— Selma | Cantinho Monteiro`,
        format: "story-instagram" as const,
        template: "classico-verde" as const,
        headline: "",
        cta: "Encomende pelo WhatsApp",
        photoUrl: product.photoUrl,
      },
      product,
      store: catalog.store,
    };
    const text = contentArtText(input);
    expect(text.headline).toBe(product.name);
    expect(text.description).toBe("Receita da família, cobertura generosa.");
    expect(text.priceLabel).toContain("65,00");
    expect(contentArtFileName(input)).toContain("1620x2880.jpg");
  });

  it("quebra de texto da arte respeita largura e limite de linhas", () => {
    const measure = (value: string) => value.length * 10;
    const lines = wrapTextLines(
      "Bolo de cenoura com chocolate feito sob encomenda para compartilhar",
      220, measure, 2,
    );
    expect(lines).toHaveLength(2);
    expect(lines.every((line) => measure(line) <= 220)).toBe(true);
    expect(lines[1].endsWith("…")).toBe(true);
  });

  it("estúdio compartilha/baixa arte e não promete publicação automática", () => {
    const studio = readFileSync(new URL("../src/components/ContentStudio.tsx", import.meta.url), "utf8");
    const art = readFileSync(new URL("../src/lib/content-art.ts", import.meta.url), "utf8");
    expect(studio).toContain("Compartilhar arte");
    expect(studio).toContain("Baixar imagem");
    expect(studio).toContain("Copiar foto + legenda");
    expect(studio).toContain("Abrir WhatsApp");
    expect(studio).toContain("navigator.canShare");
    expect(studio).toContain("Marcar como publicado");
    expect(studio).not.toContain("publicar automaticamente");
    expect(art).toContain("canvas.width = layout.exportWidth");
    expect(art).toContain("drawCover");
    expect(art).toContain("image/jpeg");
    expect(art).toContain("imageSmoothingQuality = \"high\"");
    expect(studio).toContain("prepareCaption");
    expect(studio).toContain("ensureStandardCaption");
  });
  it("arte edge-to-edge aproveita o espaço como a referência quadrada", () => {
    for (const format of CONTENT_FORMATS) {
      const layout = contentArtLayout(format.id, { imageWidth: 1200, imageHeight: 800 });
      // Margens mínimas e foto larga quase de ponta a ponta.
      expect(layout.panelInsetX).toBeLessThanOrEqual(24);
      expect(layout.photoFrame.width).toBeGreaterThanOrEqual(1032);
      expect(layout.photoFrame.y).toBeLessThanOrEqual(64);
      // Foto + painel preenchem o canvas, sem faixa morta entre eles.
      expect(layout.panelY - (layout.photoFrame.y + layout.photoFrame.height)).toBeLessThanOrEqual(20);
      expect(layout.panelY + layout.panelHeight + layout.panelBottom).toBe(format.height);
      expect(layout.logoSize / layout.width).toBeLessThanOrEqual(0.07);
      expect(layout.exportWidth).toBe(1620);
      expect(layout.exportHeight).toBe(Math.round(format.height * 1.5));
      // Foto horizontal inteira e larga, sem banda desfocada grande.
      const geometry = contentPhotoGeometry({
        imageWidth: 1200, imageHeight: 800, frame: layout.photoFrame,
      });
      expect(geometry.wholePhotoVisible).toBe(true);
      expect(geometry.width).toBeCloseTo(layout.photoFrame.width, 6);
      expect(layout.photoFrame.height - geometry.height).toBeLessThanOrEqual(48);
    }
    // Nos verticais, quem cresce é o painel editorial.
    expect(contentArtLayout("story-instagram", { imageWidth: 1200, imageHeight: 800 }).panelHeight)
      .toBeGreaterThan(1000);
    expect(contentArtLayout("post-instagram", { imageWidth: 1200, imageHeight: 800 }).panelHeight)
      .toBeGreaterThan(500);
    const studio = readFileSync(new URL("../src/components/ContentStudio.tsx", import.meta.url), "utf8");
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    expect(studio).toContain("studio-preview-logo");
    expect(studio).not.toContain("studio-preview-brand\"");
    expect(studio).toContain("studio-preview-blurred");
    expect(studio).toContain("studio-preview-main-photo");
    expect(css).toContain("blur(22px)");
    expect(css).toContain("studio-preview-panel");
    expect(css).toContain("--art-panel-scale");
    expect(studio).not.toContain("studio-preview-frame-outline");
  });

  it("foto horizontal aparece inteira no automático em todos os formatos", () => {
    expect(CONTENT_PHOTO_FITS.map((fit) => fit.id)).toEqual([
      "automatico", "inteira", "preencher",
    ]);
    expect(contentPhotoFit("antigo")).toBe("automatico");

    for (const format of CONTENT_FORMATS) {
      const layout = contentArtLayout(format.id, { imageWidth: 1200, imageHeight: 800 });
      const geometry = contentPhotoGeometry({
        imageWidth: 1200,
        imageHeight: 800,
        frame: layout.photoFrame,
      });
      expect(geometry.requestedFit).toBe("automatico");
      expect(geometry.wholePhotoVisible).toBe(true);
      expect(geometry.width / geometry.height).toBeCloseTo(1.5, 8);
      expect(geometry.x).toBeGreaterThanOrEqual(layout.photoFrame.x - 0.5);
      expect(geometry.y).toBeGreaterThanOrEqual(layout.photoFrame.y - 0.5);
      expect(geometry.x + geometry.width)
        .toBeLessThanOrEqual(layout.photoFrame.x + layout.photoFrame.width + 0.5);
      expect(geometry.y + geometry.height)
        .toBeLessThanOrEqual(layout.photoFrame.y + layout.photoFrame.height + 0.5);
      // Sem upscale além da largura da moldura para a foto horizontal padrão.
      expect(geometry.width).toBeLessThanOrEqual(layout.photoFrame.width + 0.5);
    }

    const status = contentArtLayout("status-whatsapp", { imageWidth: 1200, imageHeight: 800 });
    const statusGeometry = contentPhotoGeometry({
      imageWidth: 1200,
      imageHeight: 800,
      frame: status.photoFrame,
    });
    // Moldura na proporção exata da foto: preenche sem cortar nada.
    expect(statusGeometry.resolvedFit).toBe("preencher");
    expect(statusGeometry.wholePhotoVisible).toBe(true);
    expect(statusGeometry.width).toBeCloseTo(status.photoFrame.width, 6);
    expect(statusGeometry.height).toBeCloseTo(status.photoFrame.width / 1.5, 6);
  });

  it("automático preenche proporção próxima e respeita zoom/posição", () => {
    const squareLayout = contentArtLayout("mensagem-whatsapp", { imageWidth: 1200, imageHeight: 800 });
    const close = contentPhotoGeometry({
      imageWidth: 1200,
      imageHeight: 800,
      frame: squareLayout.photoFrame,
    });
    expect(close.resolvedFit).toBe("preencher");
    expect(close.wholePhotoVisible).toBe(true);

    const verticalLayout = contentArtLayout("story-instagram", {
      imageWidth: 800, imageHeight: 1200,
    });
    const vertical = contentPhotoGeometry({
      imageWidth: 800,
      imageHeight: 1200,
      frame: verticalLayout.photoFrame,
    });
    expect(vertical.resolvedFit).toBe("inteira");
    expect(vertical.wholePhotoVisible).toBe(true);
    expect(vertical.height).toBeCloseTo(verticalLayout.photoFrame.height, 6);

    const frame = contentArtLayout("status-whatsapp", {
      imageWidth: 1200, imageHeight: 800, fit: "preencher",
    }).photoFrame;
    const filled = contentPhotoGeometry({
      imageWidth: 1200,
      imageHeight: 800,
      frame,
      fit: "preencher",
      zoom: 125,
      positionX: 0,
      positionY: 100,
    });
    expect(filled.resolvedFit).toBe("preencher");
    expect(filled.wholePhotoVisible).toBe(false);
    expect(filled.x).toBeCloseTo(frame.x, 6);
    expect(filled.y + filled.height).toBeCloseTo(frame.y + frame.height, 6);
    expect(filled.width).toBeGreaterThan(frame.width);
    expect(filled.height).toBeGreaterThan(frame.height);

    const zoomedWhole = contentPhotoGeometry({
      imageWidth: 1200,
      imageHeight: 800,
      frame,
      fit: "inteira",
      zoom: 150,
      positionX: 50,
      positionY: 50,
    });
    expect(zoomedWhole.width).toBeCloseTo(frame.width * 1.5, 6);
    expect(zoomedWhole.wholePhotoVisible).toBe(false);
  });

  it("migration 0005 persiste enquadramento sem dollar-quoting", () => {
    const sql = readFileSync(
      new URL("../db/migrations/0005_content_photo_fit.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS photo_fit");
    expect(sql).toContain("DEFAULT 'automatico'");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS photo_zoom");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS photo_position_x");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS photo_position_y");
    expect(sql).not.toContain("$$");
    expect(sql).not.toMatch(/^\s*DO\b/m);
    for (const constraint of [
      "content_ideas_photo_fit_check",
      "content_ideas_photo_zoom_check",
      "content_ideas_photo_position_x_check",
      "content_ideas_photo_position_y_check",
    ]) {
      expect(sql).toContain(`DROP CONSTRAINT IF EXISTS ${constraint}`);
      expect(sql).toContain(`ADD CONSTRAINT ${constraint}`);
    }
    const repository = readFileSync(new URL("../src/lib/repository.ts", import.meta.url), "utf8");
    expect(repository).toContain("photo_fit = ${photoFit}");
    expect(repository).toContain("photo_position_y = ${photoPositionY}");
  });

  it("controles de foto e CTA completo estão na prévia e no canvas", () => {
    const studio = readFileSync(new URL("../src/components/ContentStudio.tsx", import.meta.url), "utf8");
    const art = readFileSync(new URL("../src/lib/content-art.ts", import.meta.url), "utf8");
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    expect(studio).toContain("Enquadramento da foto");
    expect(CONTENT_PHOTO_FITS.map((fit) => fit.label)).toContain("Mostrar inteira");
    expect(studio).toContain("Zoom da foto");
    expect(studio).toContain("Posição horizontal");
    expect(studio).toContain("Posição vertical");
    expect(studio).toContain("Centralizar");
    expect(studio).toContain("contentPhotoGeometry");
    expect(art).toContain("drawBlurredCover");
    expect(art).toContain("drawFramedPhoto");
    expect(art).not.toContain("truncateToWidth(ctx, text.cta");
    expect(art).not.toContain("truncateToWidth(ctx, text.sizeLabel");
    expect(css).toContain(".photo-fit-selector");
    expect(css).toContain(".photo-range-control input[type=\"range\"]");
    expect(css).not.toMatch(/\.studio-preview-cta strong \{[^}]*text-overflow: ellipsis/s);
    expect(css).toContain("white-space: normal; text-wrap: balance");
  });

  it("legenda antiga do WhatsApp é padronizada e edição manual padronizada é preservada", () => {
    const product = catalog.products[0];
    const old = ensureStandardCaption({
      store: catalog.store,
      product,
      title: `${product.name} para compartilhar`,
      caption: "Bolo de Cenoura com Chocolate para compartilhar. Bolo de cenoura fofinho com cobertura de chocolate. 1 kg — serve 10 fatias. R$ 65,00. Trabalhamos somente mediante encomenda — peça pelo WhatsApp 11 96309-6822.",
      hashtags: "#CantinhoMonteiro #ComidaCaseira #Encomendas #SaborCaseiro",
    });
    expect(old.changed).toBe(true);
    expect(old.caption).toContain("✨ Bolo de Cenoura com Chocolate");
    expect(old.caption).toContain("Bolo de cenoura fofinho com cobertura de chocolate.");
    expect(old.caption).not.toContain("para compartilhar");
    expect(old.caption).not.toContain("Teste.");
    expect(old.caption.match(/65,00/g)).toHaveLength(1);
    expect(old.caption.match(/96309-6822/g)).toHaveLength(1);
    expect(old.fullText).toContain("— Selma | Cantinho Monteiro");

    const manual = ensureStandardCaption({
      store: catalog.store,
      product,
      title: product.name,
      caption: "✨ Bolo de Cenoura com Chocolate\n\nReceita da família, cobertura generosa e cheirinho de casa.\n\n• Tamanho: 1 kg — serve 10 fatias\n• Valor: R$ 65,00\n\n📲 Encomendas pelo WhatsApp: 11 96309-6822\n\n“Sabor caseiro, com muito amor!”\n— Selma | Cantinho Monteiro",
      hashtags: "#CantinhoMonteiro #ComidaCaseira #Encomendas #SaborCaseiro",
    });
    expect(manual.changed).toBe(false);
    expect(manual.caption).toContain("Receita da família, cobertura generosa e cheirinho de casa.");
  });

  it("descrição da arte remove Teste mesmo vindo do produto", () => {
    const product = catalog.products[0];
    const text = contentArtText({
      idea: {
        title: product.name,
        caption: "Bolo de Cenoura com Chocolate para compartilhar. Bolo de cenoura fofinho com cobertura de chocolate. Teste.",
        format: "mensagem-whatsapp",
        template: "destaque-terracota",
        headline: "",
        cta: "Encomende pelo WhatsApp",
        photoUrl: product.photoUrl,
      },
      product,
      store: catalog.store,
    });
    expect(text.description).toBe("Bolo de cenoura fofinho com cobertura de chocolate.");
  });

});

describe("splitter de migrations (Neon)", () => {
  it("mantém bloco DO $$ inteiro mesmo com ; internos", () => {
    const statements = splitSqlStatements(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'x') THEN
          ALTER TABLE t ADD CONSTRAINT x CHECK (a IN ('um;dois'));
        END IF;
        UPDATE t SET a = 'fim;';
      END $$;
      SELECT 1;
    `);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toContain("DO $$");
    expect(statements[0]).toContain("END $$");
    expect(statements[0]).toContain("UPDATE t SET a = 'fim;'");
    expect(statements[1]).toBe("SELECT 1");
  });

  it("respeita $tag$...$tag$, strings, comentários e parâmetros $1", () => {
    const statements = splitSqlStatements(`
      -- comentário com ; e 'aspas
      CREATE FUNCTION f() RETURNS void AS $func$
      BEGIN
        RAISE NOTICE 'a;$$b';
      END;
      $func$ LANGUAGE plpgsql;
      /* bloco ; com ' e $$ */
      UPDATE t SET nome = 'd''água; fim', obs = E'linha\\';outra' WHERE id = $1;
      SELECT "col;una" FROM t WHERE id = $2;
    `);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toContain("$func$");
    expect(statements[0]).toContain("LANGUAGE plpgsql");
    expect(statements[1]).toContain("'d''água; fim'");
    expect(statements[1]).toContain("$1");
    expect(statements[2]).toContain('"col;una"');
  });

  it("rejeita dollar-quoting e string não terminados", () => {
    expect(() => splitSqlStatements("DO $$ BEGIN SELECT 1;")).toThrow(/não terminado/);
    expect(() => splitSqlStatements("SELECT 'sem fim;")).toThrow(/não terminada/);
  });

  it("migration 0004 gera comandos completos, sem fragmentos de DO $$", () => {
    const sql = readFileSync(
      new URL("../db/migrations/0004_content_studio.sql", import.meta.url),
      "utf8",
    );
    const statements = splitSqlStatements(sql);
    expect(statements.length).toBeGreaterThan(10);
    for (const statement of statements) {
      expect(statement).not.toContain("$$");
      expect(statement).not.toMatch(/^END\b/);
    }
    const adds = statements.filter((s) => s.includes("ADD CONSTRAINT"));
    expect(adds).toHaveLength(3);
    for (const add of adds) {
      expect(add).toMatch(/CHECK \([\s\S]*\)$/);
    }
    const drops = statements.filter((s) => s.includes("DROP CONSTRAINT IF EXISTS"));
    expect(drops).toHaveLength(3);
    expect(statements.some((s) => s.includes("CREATE INDEX IF NOT EXISTS"))).toBe(true);
  });

  it("runMigrations envia cada comando completo ao sql (fake)", async () => {
    const captured: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await runMigrations({
        query: async (statement: string) => {
          captured.push(statement);
        },
      });
    } finally {
      log.mockRestore();
    }
    expect(captured.length).toBeGreaterThan(20);
    // Nenhum fragmento quebrado de dollar-quoting chega ao banco.
    for (const statement of captured) {
      expect(statement).not.toContain("$$");
    }
    const studio = captured.filter((s) => s.includes("content_ideas"));
    expect(studio.some((s) => s.includes("ADD COLUMN IF NOT EXISTS format"))).toBe(true);
    expect(studio.some((s) => s.includes("ADD COLUMN IF NOT EXISTS photo_fit"))).toBe(true);
    expect(
      studio.filter((s) => s.includes("DROP CONSTRAINT IF EXISTS")),
    ).toHaveLength(7);
    expect(studio.filter((s) => s.includes("ADD CONSTRAINT"))).toHaveLength(7);
    expect(
      studio.some((s) => s.includes("content_ideas_store_format_status_idx")),
    ).toBe(true);
  });
});

describe("identidade da conta logada", () => {
  it("usa nome e iniciais com acentos", () => {
    expect(accountIdentity({ name: "Selma Monteiro", email: "selma@example.com" })).toEqual({
      displayName: "Selma Monteiro",
      initials: "SM",
      email: "selma@example.com",
    });
    expect(accountIdentity({ name: "Ágata Íris", email: "agata@example.com" }).initials).toBe("ÁÍ");
  });

  it("usa o email quando o nome está vazio", () => {
    expect(accountIdentity({ name: " ", email: "guilherme.silva@example.com" })).toEqual({
      displayName: "Guilherme Silva",
      initials: "GS",
      email: "guilherme.silva@example.com",
    });
    expect(accountIdentity({ name: "", email: "" }).displayName).toBe("Conta");
  });
});

describe("proprietário protegido", () => {
  const owner = { email: "selma@example.com", role: "owner" as const, active: true };

  it("ninguém pode rebaixar, desativar ou trocar email de owner", () => {
    expect(ownerProtectionViolation(owner, { ...owner, role: "admin" })).toContain("Proprietário protegido");
    expect(ownerProtectionViolation(owner, { ...owner, role: "staff" })).toContain("Proprietário protegido");
    expect(ownerProtectionViolation(owner, { ...owner, active: false })).toContain("Proprietário protegido");
    expect(ownerProtectionViolation(owner, { ...owner, email: "outra@example.com" })).toContain("Proprietário protegido");
    expect(isProtectedOwner(owner)).toBe(true);
  });

  it("permite manter owner e promover membro comum", () => {
    expect(ownerProtectionViolation(owner, { ...owner, email: "SELMA@example.com" })).toBeNull();
    expect(ownerProtectionViolation(
      { email: "gui@example.com", role: "admin", active: true },
      { email: "gui@example.com", role: "owner", active: true },
    )).toBeNull();
  });

  it("migration 0006 bloqueia delete/update destrutivo sem impedir bootstrap", () => {
    const sql = readFileSync(
      new URL("../db/migrations/0006_protect_owner.sql", import.meta.url),
      "utf8",
    );
    const statements = splitSqlStatements(sql);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toContain("CREATE OR REPLACE FUNCTION protect_store_owner()");
    expect(statements[0]).toContain("TG_OP = 'DELETE'");
    expect(statements[0]).toContain("NEW.role <> 'owner'");
    expect(statements[0]).toContain("NEW.active = false");
    expect(statements[0]).toContain("lower(NEW.email) <> lower(OLD.email)");
    expect(statements[1]).toContain("DROP TRIGGER IF EXISTS");
    expect(statements[2]).toContain("BEFORE DELETE OR UPDATE OF role, active, email");
  });
});

describe("confirmações de cadastro", () => {
  it("confirma conta criada e explica autorização pendente", () => {
    const pending = signupConfirmation("Selma Monteiro", "SELMA@example.com", false);
    expect(pending.title).toBe("Cadastro realizado com sucesso");
    expect(pending.summary).toContain("Selma Monteiro");
    expect(pending.summary).toContain("selma@example.com");
    expect(pending.nextStep).toContain("conta já existe");
    expect(pending.nextStep).toContain("adicionar este mesmo email");
    expect(signupConfirmation("Selma", "selma@example.com").nextStep).toContain("Entrar agora");
  });

  it("confirma acesso da equipe com email, papel e próximo passo", () => {
    const confirmation = memberAccessConfirmation("FAMILIA@example.com", "admin");
    expect(confirmation.title).toBe("Acesso cadastrado");
    expect(confirmation.summary).toContain("familia@example.com");
    expect(confirmation.summary).toContain("Administrador");
    expect(confirmation.nextStep).toContain("exatamente este email");
  });

  it("recuperação não revela se o email existe", () => {
    const confirmation = passwordResetConfirmation();
    expect(confirmation.summary).toContain("Se houver uma conta");
    expect(confirmation.nextStep).toContain("não confirmamos se um email específico está cadastrado");
    expect(passwordChangedConfirmation().title).toBe("Senha alterada com sucesso");
  });
});
