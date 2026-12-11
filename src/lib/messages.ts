import { formatBRL, formatDateBR } from "./format";
import type { Order, Store } from "./types";

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "cliente";
}

function orderBlock(order: Pick<Order, "items" | "totalCents">): string {
  const lines = order.items.map(
    (item) => `• ${item.quantity}× ${item.name}${item.sizeLabel ? ` (${item.sizeLabel})` : ""} — ${formatBRL(item.lineTotalCents)}`,
  );
  return ["🧾 *Pedido*", ...lines, `*Total: ${formatBRL(order.totalCents)}*`].join("\n");
}

function deliveryBlock(order: Pick<Order, "deliveryType" | "deliveryDate" | "deliveryTime" | "address">): string {
  const icon = order.deliveryType === "entrega" ? "🛵" : "📦";
  const title = order.deliveryType === "entrega" ? "Entrega" : "Retirada";
  const lines = [`${icon} *${title}*`, `${formatDateBR(order.deliveryDate)}${order.deliveryTime ? ` às ${order.deliveryTime}` : ""}`];
  if (order.deliveryType === "entrega" && order.address) lines.push(order.address);
  return lines.join("\n");
}

function signature(store: Pick<Store, "ownerName" | "name">): string {
  return `Obrigada! — ${store.ownerName || store.name}`;
}

export function customerOrderMessage(order: Order, store: Store): string {
  return [
    `Olá, ${store.ownerName || store.name}! *Quero fazer uma encomenda.*`,
    orderBlock(order),
    deliveryBlock(order),
    order.notes ? `📝 *Observações*\n${order.notes}` : "",
    `Meu nome é ${order.customerName}.\nMeu WhatsApp: ${order.customerPhone}`,
  ].filter(Boolean).join("\n\n");
}

export function statusMessage(order: Order, store: Store): string {
  const headlines: Record<Order["status"], string> = {
    recebido: "Seu pedido foi recebido!",
    confirmado: "Seu pedido está confirmado!",
    preparando: "Seu pedido está sendo preparado!",
    pronto: order.deliveryType === "entrega" ? "Seu pedido está pronto para entrega!" : "Seu pedido está pronto para retirada!",
    entregue: "Seu pedido foi entregue!",
    cancelado: "Seu pedido foi cancelado.",
  };
  const payment = order.paymentStatus === "pago"
    ? "Pagamento via Pix confirmado. Obrigada!"
    : order.paymentStatus === "sinal"
      ? "Sinal via Pix recebido. O restante combinamos na entrega/retirada."
      : "Estamos aguardando o pagamento via Pix. Se precisar da chave Pix, é só pedir.";
  return [
    `Olá, ${firstName(order.customerName)}! *${headlines[order.status]}*`,
    orderBlock(order),
    `💰 *Pagamento via Pix*\n${payment}`,
    deliveryBlock(order),
    signature(store),
  ].join("\n\n");
}

export function paymentMessage(order: Order, store: Store): string {
  return [
    `Olá, ${firstName(order.customerName)}! *Passando para lembrar do pagamento do seu pedido.*`,
    orderBlock(order),
    "💰 *Pagamento via Pix*\nEstamos aguardando o pagamento via Pix, sem pressa. Se precisar da chave Pix, é só pedir.",
    deliveryBlock(order),
    signature(store),
  ].join("\n\n");
}

export function whatsappUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, "");
  const international = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}
