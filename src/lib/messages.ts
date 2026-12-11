import { dateInSaoPaulo, formatBRL, formatDateBR, formatDateTimeBR, todayInSaoPaulo } from "./format";
import type { Order, Store } from "./types";

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "cliente";
}

function scheduledWhen(order: Pick<Order, "deliveryDate" | "deliveryTime">): string {
  return `${formatDateBR(order.deliveryDate)}${order.deliveryTime ? ` às ${order.deliveryTime}` : ""}`;
}

function scheduledPhrase(order: Pick<Order, "deliveryType" | "deliveryDate" | "deliveryTime" | "address">): string {
  const action = order.deliveryType === "entrega" ? "entrega" : "retirada";
  const address = order.deliveryType === "entrega" && order.address ? ` no endereço ${order.address}` : "";
  return `${action} programada para ${scheduledWhen(order)}${address}`;
}

function itemsSummary(order: Pick<Order, "items">): string {
  return order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ");
}

function pendingPaymentPhrase(order: Pick<Order, "totalCents">): string {
  return `O pagamento de ${formatBRL(order.totalCents)} fica pelo Pix; se precisar da chave Pix, é só pedir.`;
}

function signature(store: Pick<Store, "ownerName" | "name">): string {
  return store.ownerName ? `— ${store.ownerName} | ${store.name}` : `— ${store.name}`;
}

export function customerOrderMessage(order: Order, store: Store): string {
  const itemLines = order.items.map(
    (item) => `• ${item.quantity}× ${item.name}${item.sizeLabel ? ` (${item.sizeLabel})` : ""} — ${formatBRL(item.lineTotalCents)}`,
  );
  const blocks = [
    `Olá, ${store.ownerName || store.name}! Quero fazer uma encomenda:`,
    [...itemLines, `*Total: ${formatBRL(order.totalCents)}*`].join("\n"),
    `Para ${scheduledPhrase(order)}.`,
  ];
  if (order.notes) blocks.push(`Observações: ${order.notes}`);
  blocks.push(`Sou ${order.customerName}. Meu WhatsApp é ${order.customerPhone}.`);
  return blocks.join("\n\n");
}

export function statusMessage(order: Order, store: Store): string {
  const name = firstName(order.customerName);

  switch (order.status) {
    case "recebido":
      return [
        `Olá, ${name}! *Recebi seu pedido.*\n${itemsSummary(order)} — ${formatBRL(order.totalCents)}.`,
        `Vou conferir tudo e já te confirmo por aqui. A ${scheduledPhrase(order)}.`,
        signature(store),
      ].join("\n\n");

    case "confirmado": {
      const payment = order.paymentStatus === "pago"
        ? "O pagamento já está certinho."
        : order.paymentStatus === "sinal"
          ? "Recebi o sinal pelo Pix; o restante combinamos na entrega ou retirada."
          : pendingPaymentPhrase(order);
      return [
        `Olá, ${name}! *Seu pedido está confirmado.*\n${order.deliveryType === "entrega" ? "Entrega" : "Retirada"}: ${scheduledWhen(order)}.`,
        payment,
        signature(store),
      ].join("\n\n");
    }

    case "preparando":
      return [
        `Oi, ${name}! *Comecei a preparar seu pedido.*`,
        `A previsão continua sendo ${scheduledPhrase(order)}. Te aviso quando estiver pronto.`,
        signature(store),
      ].join("\n\n");

    case "pronto": {
      const ready = order.deliveryType === "entrega"
        ? `Oi, ${name}! *Seu pedido está pronto para entrega.*${order.address ? `\nEndereço: ${order.address}.` : ""}`
        : `Oi, ${name}! *Seu pedido está pronto para retirada.*`;
      const lines = [ready, `Horário programado: ${scheduledWhen(order)}.`];
      if (order.paymentStatus === "pendente") lines.push(pendingPaymentPhrase(order));
      if (order.paymentStatus === "sinal") {
        lines.push("O restante do pagamento combinamos na entrega ou retirada.");
      }
      lines.push(signature(store));
      return lines.join("\n\n");
    }

    case "entregue": {
      const actual = order.deliveredAt || order.statusChangedAt;
      const when = actual
        ? dateInSaoPaulo(actual) === todayInSaoPaulo()
          ? ` hoje, ${formatDateTimeBR(actual)}`
          : ` em ${formatDateTimeBR(actual)}`
        : "";
      const lines = [`Oi, ${name}! *Pedido entregue${when}.*\nMuito obrigada pela confiança! 💛`];
      if (order.paymentStatus === "pendente") {
        lines.push(`Só ficou pendente o pagamento de ${formatBRL(order.totalCents)} pelo Pix; se precisar da chave Pix, é só pedir.`);
      } else if (order.paymentStatus === "sinal") {
        lines.push("Só ficou o restante do pagamento para combinarmos pelo Pix; se precisar da chave Pix, é só pedir.");
      }
      lines.push(signature(store));
      return lines.join("\n\n");
    }

    case "cancelado": {
      const lines = [`Oi, ${name}. *Seu pedido foi cancelado.*`];
      if (order.paymentStatus === "pago" || order.paymentStatus === "sinal") {
        lines.push("Sobre o pagamento que já foi feito, vou te chamar por aqui para combinarmos a devolução.");
      } else {
        lines.push("Quando quiser fazer outra encomenda, é só me chamar.");
      }
      lines.push(signature(store));
      return lines.join("\n\n");
    }
  }
}

export function paymentMessage(order: Order, store: Store): string {
  const name = firstName(order.customerName);
  const reference = order.status === "entregue"
    ? "do pedido já entregue"
    : `do pedido com ${scheduledPhrase(order)}`;
  const amount = order.paymentStatus === "sinal"
    ? "do restante do pagamento"
    : `de ${formatBRL(order.totalCents)}`;
  return [
    `Oi, ${name}! Passando só para lembrar do *Pix ${amount}* ${reference}.`,
    "Sem pressa: se precisar da chave Pix, é só pedir que eu envio.",
    signature(store),
  ].join("\n\n");
}

export function whatsappUrl(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, "");
  const international = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}
