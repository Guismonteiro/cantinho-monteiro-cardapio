import { z } from "zod";
import { parseDateTimeInput } from "./format";

export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    return digits.slice(2);
  }
  return digits;
}

export function isValidBrazilianPhone(value: string): boolean {
  const phone = normalizePhone(value);
  if (!/^\d{10,11}$/.test(phone)) return false;
  const ddd = Number(phone.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  if (phone.length === 11 && phone[2] !== "9") return false;
  return true;
}

export function maskPhone(value: string): string {
  const phone = normalizePhone(value).slice(0, 11);
  if (phone.length <= 2) return phone;
  if (phone.length <= 6) return `(${phone.slice(0, 2)}) ${phone.slice(2)}`;
  if (phone.length <= 10) return `(${phone.slice(0, 2)}) ${phone.slice(2, 6)}-${phone.slice(6)}`;
  return `(${phone.slice(0, 2)}) ${phone.slice(2, 7)}-${phone.slice(7)}`;
}

export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").refine((value) => {
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}, "Data inválida");

export const publicOrderSchema = z.object({
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim().refine(isValidBrazilianPhone, "Informe um WhatsApp válido com DDD"),
  deliveryDate: dateSchema,
  deliveryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido"),
  deliveryType: z.enum(["retirada", "entrega"]),
  address: z.string().trim().max(300).default(""),
  notes: z.string().trim().max(1000).default(""),
  items: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(99),
  })).min(1).max(50),
}).superRefine((value, ctx) => {
  if (value.deliveryType === "entrega" && value.address.length < 8) {
    ctx.addIssue({ code: "custom", path: ["address"], message: "Informe o endereço completo para entrega" });
  }
  const ids = new Set(value.items.map((item) => item.productId));
  if (ids.size !== value.items.length) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "Itens duplicados no pedido" });
  }
});

export const manualOrderSchema = z.object({
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim().max(20).default("").refine(
    (value) => value === "" || isValidBrazilianPhone(value),
    "Informe um WhatsApp válido com DDD",
  ),
  channel: z.enum(["whatsapp", "instagram", "cardapio", "presencial", "outro"]).default("whatsapp"),
  deliveryDate: dateSchema,
  deliveryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).or(z.literal("")).default(""),
  deliveryType: z.enum(["retirada", "entrega"]),
  address: z.string().trim().max(300).default(""),
  notes: z.string().trim().max(1000).default(""),
  status: z.enum(["recebido", "confirmado", "preparando", "pronto", "entregue", "cancelado"]).default("recebido"),
  paymentStatus: z.enum(["pendente", "sinal", "pago"]).default("pendente"),
  items: z.array(z.object({
    productId: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1).max(160),
    sizeLabel: z.string().trim().max(120).default(""),
    quantity: z.number().int().min(1).max(99),
    unitPriceCents: z.number().int().min(0).max(10_000_000),
  })).min(1).max(50),
});

export const productSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(""),
  sizeLabel: z.string().trim().max(120).default(""),
  priceCents: z.number().int().min(0).max(10_000_000),
  photoUrl: z.string().trim().max(1000).nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10000).default(0),
});

export const storeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(120),
  slogan: z.string().trim().max(200),
  ownerName: z.string().trim().max(100),
  whatsappPhone: z.string().trim().max(20).refine(isValidBrazilianPhone, "WhatsApp da loja inválido"),
  whatsappDisplay: z.string().trim().max(30),
  instagram: z.string().trim().max(100),
  notice: z.string().trim().max(300),
  paymentMethod: z.string().trim().min(2).max(50),
  logoUrl: z.string().trim().max(1000).nullable().optional(),
});

export const memberSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(["owner", "admin", "staff"]),
  active: z.boolean().default(true),
});

export const ideaSchema = z.object({
  productId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(180),
  caption: z.string().trim().max(3000).default(""),
  hashtags: z.string().trim().max(1000).default(""),
  status: z.enum(["ideia", "agendado", "postado"]).default("ideia"),
  scheduledFor: dateSchema.nullable().optional(),
  scheduledTime: z.string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido")
    .or(z.literal(""))
    .default(""),
  format: z.enum([
    "story-instagram", "post-instagram", "status-whatsapp", "mensagem-whatsapp",
  ]).default("post-instagram"),
  template: z.enum([
    "classico-verde", "claro-premium", "destaque-terracota",
  ]).default("classico-verde"),
  headline: z.string().trim().max(120).default(""),
  cta: z.string().trim().min(2).max(80).default("Encomende pelo WhatsApp"),
  photoFit: z.enum(["automatico", "inteira", "preencher"]).default("automatico"),
  photoZoom: z.number().int().min(100).max(200).default(100),
  photoPositionX: z.number().int().min(0).max(100).default(50),
  photoPositionY: z.number().int().min(0).max(100).default(50),
});


export const orderPatchSchema = z.object({
  status: z.enum(["recebido", "confirmado", "preparando", "pronto", "entregue", "cancelado"]).optional(),
  paymentStatus: z.enum(["pendente", "sinal", "pago"]).optional(),
  notes: z.string().trim().max(1000).optional(),
  deliveryDate: dateSchema.optional(),
  deliveryTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido").or(z.literal("")).optional(),
  deliveryType: z.enum(["retirada", "entrega"]).optional(),
  address: z.string().trim().max(300).optional(),
  deliveredAt: z.string().trim().max(40).refine(
    (value) => parseDateTimeInput(value) !== null,
    "Data/hora real da entrega é inválida",
  ).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, "Nada para atualizar");
