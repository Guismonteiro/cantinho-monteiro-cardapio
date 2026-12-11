import { randomUUID } from "node:crypto";

// Lógica compartilhada entre a API da gestão e scripts/import-orders.mjs.
// Não coloque dados pessoais reais neste arquivo nem em testes/fixtures.

export const MAX_ORDER_IMPORT_BYTES = 2_000_000;
export const MAX_ORDER_IMPORT_ORDERS = 1_000;
export const MAX_ORDER_IMPORT_ITEMS = 50;

const statuses = new Set(["recebido", "confirmado", "preparando", "pronto", "entregue", "cancelado"]);
const payments = new Set(["pendente", "sinal", "pago"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class OrderImportFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = "OrderImportFormatError";
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function firstValue(record, keys) {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null && record[key] !== "") return record[key];
  }
  return undefined;
}

function stringField(record, keys, { label, max, required = false, fallback = "" }) {
  const value = firstValue(record, keys);
  if (value === undefined) {
    if (required) throw new Error(`${label} é obrigatório.`);
    return fallback;
  }
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`${label} deve ser texto.`);
  }
  const text = String(value).trim();
  if (required && !text) throw new Error(`${label} é obrigatório.`);
  if (text.length > max) throw new Error(`${label} excede ${max} caracteres.`);
  return text;
}

function integerField(value, { label, min, max }) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label} deve ser um número inteiro entre ${min} e ${max}.`);
  }
  return number;
}

function normalizePhone(value) {
  if (value === undefined) return "";
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error("WhatsApp da cliente deve ser texto.");
  }
  let digits = String(value).replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    digits = digits.slice(2);
  }
  if (!digits) return "";
  const ddd = Number(digits.slice(0, 2));
  if (!/^\d{10,11}$/.test(digits) || ddd < 11 || ddd > 99 || (digits.length === 11 && digits[2] !== "9")) {
    throw new Error("WhatsApp da cliente é inválido; informe DDD + número.");
  }
  return digits;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function optionalDateTime(record, keys, label) {
  const value = firstValue(record, keys);
  if (value === undefined) return null;
  if (typeof value !== "string") {
    throw new Error(`${label} deve ser uma data/hora válida.`);
  }
  const text = value.trim();
  const local = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  let parsed;
  if (local) {
    const [, year, month, day, hour, minute, second = "00"] = local;
    const check = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)));
    if (
      check.getUTCFullYear() !== Number(year) || check.getUTCMonth() !== Number(month) - 1
      || check.getUTCDate() !== Number(day) || check.getUTCHours() !== Number(hour)
      || check.getUTCMinutes() !== Number(minute)
    ) throw new Error(`${label} deve ser uma data/hora válida.`);
    // Sem fuso no arquivo = horário de São Paulo exibido na gestão.
    parsed = new Date(`${text}${second === "00" && text.length === 16 ? ":00" : ""}-03:00`);
  } else if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    parsed = new Date(text);
  } else {
    throw new Error(`${label} deve ser uma data/hora válida.`);
  }
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${label} deve ser uma data/hora válida.`);
  }
  return parsed.toISOString();
}

function normalizeItem(raw, index) {
  if (!isRecord(raw)) throw new Error(`Item ${index + 1} deve ser um objeto.`);
  const name = stringField(raw, ["name", "nome"], {
    label: `Nome do item ${index + 1}`,
    max: 160,
    required: true,
  });
  const sizeLabel = stringField(raw, ["sizeLabel", "tamanho"], {
    label: `Tamanho do item ${index + 1}`,
    max: 120,
  });
  const quantity = integerField(firstValue(raw, ["quantity", "qty", "quantidade"]) ?? 1, {
    label: `Quantidade do item ${index + 1}`,
    min: 1,
    max: 99,
  });
  const unitPriceCents = integerField(
    firstValue(raw, ["unitPriceCents", "preco", "priceCents"]) ?? 0,
    {
      label: `Preço do item ${index + 1}`,
      min: 0,
      max: 10_000_000,
    },
  );
  const productIdValue = firstValue(raw, ["productId", "product_id"]);
  let productId = null;
  if (productIdValue !== undefined) {
    if (typeof productIdValue !== "string" || !uuidPattern.test(productIdValue)) {
      throw new Error(`productId do item ${index + 1} é inválido.`);
    }
    productId = productIdValue;
  }
  return {
    productId,
    name,
    sizeLabel,
    quantity,
    unitPriceCents,
    lineTotalCents: quantity * unitPriceCents,
  };
}

function normalizeOrder(raw) {
  if (!isRecord(raw)) throw new Error("Cada pedido deve ser um objeto.");

  const sourceExternalId = stringField(
    raw,
    ["sourceExternalId", "source_external_id", "source_file", "id"],
    { label: "Identificador externo do pedido", max: 200, required: true },
  );
  const customerName = stringField(raw, ["customerName", "nome"], {
    label: "Nome da cliente",
    max: 100,
    fallback: "Cliente importado",
  }) || "Cliente importado";
  const customerPhone = normalizePhone(firstValue(raw, ["customerPhone", "telefone"]));
  const channel = stringField(raw, ["channel", "canal"], {
    label: "Canal do pedido",
    max: 50,
    fallback: "importacao",
  }) || "importacao";

  const status = stringField(raw, ["status"], {
    label: "Status do pedido",
    max: 30,
    fallback: "recebido",
  });
  if (!statuses.has(status)) throw new Error("Status do pedido é inválido.");

  const paymentStatus = stringField(raw, ["paymentStatus", "pagamento"], {
    label: "Status de pagamento",
    max: 30,
    fallback: "pendente",
  });
  if (!payments.has(paymentStatus)) throw new Error("Status de pagamento é inválido.");

  const deliveryType = stringField(raw, ["deliveryType", "tipo"], {
    label: "Tipo de entrega",
    max: 30,
    fallback: "retirada",
  });
  if (deliveryType !== "entrega" && deliveryType !== "retirada") {
    throw new Error("Tipo de entrega deve ser entrega ou retirada.");
  }

  const deliveryDate = stringField(raw, ["deliveryDate", "data"], {
    label: "Data de entrega/retirada",
    max: 10,
    required: true,
  }).slice(0, 10);
  if (!validDate(deliveryDate)) throw new Error("Data de entrega/retirada é inválida; use AAAA-MM-DD.");

  const deliveryTime = stringField(raw, ["deliveryTime", "horario"], {
    label: "Horário de entrega/retirada",
    max: 5,
  }).slice(0, 5);
  if (deliveryTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(deliveryTime)) {
    throw new Error("Horário de entrega/retirada é inválido; use HH:MM.");
  }

  const address = stringField(raw, ["address", "endereco"], {
    label: "Endereço",
    max: 300,
  });
  const notes = stringField(raw, ["notes", "observacoes"], {
    label: "Observações",
    max: 1000,
  });

  const rawItems = raw.items ?? raw.itens;
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > MAX_ORDER_IMPORT_ITEMS) {
    throw new Error(`Pedido deve ter entre 1 e ${MAX_ORDER_IMPORT_ITEMS} itens.`);
  }
  const items = rawItems.map(normalizeItem);
  const totalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const declaredTotal = firstValue(raw, ["totalCents", "total_cents"]);
  if (declaredTotal !== undefined) {
    const parsedTotal = integerField(declaredTotal, {
      label: "Total do pedido",
      min: 0,
      max: 1_000_000_000,
    });
    if (parsedTotal !== totalCents) {
      throw new Error("Total do pedido não confere com a soma dos itens.");
    }
  }

  return {
    sourceExternalId,
    customerName,
    customerPhone,
    channel,
    status,
    paymentStatus,
    deliveryType,
    deliveryDate,
    deliveryTime,
    address,
    notes,
    totalCents,
    createdAt: optionalDateTime(raw, ["createdAt", "created_at"], "Data de criação"),
    deliveredAt: optionalDateTime(raw, ["deliveredAt", "delivered_at"], "Data/hora real da entrega"),
    statusChangedAt: optionalDateTime(raw, ["statusChangedAt", "status_changed_at"], "Data da mudança de status"),
    updatedAt: optionalDateTime(raw, ["updatedAt", "updated_at"], "Data de atualização"),
    items,
  };
}

export function parseOrderImportPayload(payload) {
  const rawOrders = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.orders)
      ? payload.orders
      : null;
  if (!rawOrders) {
    throw new OrderImportFormatError("JSON inválido: esperado um array de pedidos ou um objeto com orders[].");
  }
  if (rawOrders.length > MAX_ORDER_IMPORT_ORDERS) {
    throw new OrderImportFormatError(
      `Arquivo tem pedidos demais; o limite por importação é ${MAX_ORDER_IMPORT_ORDERS}.`,
    );
  }

  const orders = [];
  const errors = [];
  rawOrders.forEach((raw, index) => {
    try {
      orders.push(normalizeOrder(raw));
    } catch (error) {
      const externalId = isRecord(raw)
        ? firstValue(raw, ["sourceExternalId", "source_external_id", "source_file", "id"])
        : undefined;
      errors.push({
        index,
        externalId: typeof externalId === "string" || typeof externalId === "number"
          ? String(externalId).slice(0, 200)
          : null,
        message: error instanceof Error ? error.message : "Pedido inválido.",
      });
    }
  });

  return { orders, errors, total: rawOrders.length };
}

async function existingProductIds(sql, storeId, orders) {
  const requested = [...new Set(
    orders.flatMap((order) => order.items.map((item) => item.productId).filter(Boolean)),
  )];
  if (!requested.length) return new Set();
  const placeholders = requested.map((_, index) => `$${index + 2}::uuid`).join(", ");
  const rows = await sql.query(
    `SELECT id FROM products WHERE store_id = $1 AND id IN (${placeholders})`,
    [storeId, ...requested],
  );
  return new Set(rows.map((row) => String(row.id)));
}

export async function importOrdersWithSql(sql, storeId, payload) {
  const parsed = parseOrderImportPayload(payload);
  const productIds = await existingProductIds(sql, storeId, parsed.orders);
  const errors = [...parsed.errors];
  let imported = 0;
  let skipped = 0;

  for (const order of parsed.orders) {
    const items = order.items.map((item) => ({
      id: randomUUID(),
      // Só mantém o vínculo se o produto pertencer a esta loja. O snapshot
      // de nome/preço é preservado mesmo quando o produto não existe mais.
      product_id: item.productId && productIds.has(item.productId) ? item.productId : null,
      name: item.name,
      size_label: item.sizeLabel,
      quantity: item.quantity,
      unit_price_cents: item.unitPriceCents,
      line_total_cents: item.lineTotalCents,
    }));

    try {
      const rows = await sql.query(
        `WITH new_order AS (
           INSERT INTO orders (
             store_id, customer_name, customer_phone, channel, status, payment_status,
             delivery_type, delivery_date, delivery_time, address, notes, total_cents,
             source_external_id, created_at, updated_at, delivered_at, status_changed_at
           )
           SELECT $1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12, $13,
                  COALESCE($14::timestamptz, now()), COALESCE($15::timestamptz, now()),
                  $16::timestamptz, $17::timestamptz
           WHERE NOT EXISTS (
             SELECT 1 FROM orders existing
             WHERE existing.store_id = $1
               AND (existing.source_external_id = $13 OR existing.id::text = $13)
           )
           ON CONFLICT (store_id, source_external_id)
             WHERE source_external_id IS NOT NULL DO NOTHING
           RETURNING id
         ), new_items AS (
           INSERT INTO order_items (
             id, order_id, product_id, name_snapshot, size_label_snapshot,
             quantity, unit_price_cents, line_total_cents
           )
           SELECT item.id, new_order.id, item.product_id, item.name, item.size_label,
                  item.quantity, item.unit_price_cents, item.line_total_cents
           FROM new_order
           CROSS JOIN jsonb_to_recordset($18::jsonb) AS item(
             id uuid, product_id uuid, name text, size_label text,
             quantity integer, unit_price_cents integer, line_total_cents integer
           )
           RETURNING id
         )
         SELECT id FROM new_order`,
        [
          storeId,
          order.customerName,
          order.customerPhone,
          order.channel,
          order.status,
          order.paymentStatus,
          order.deliveryType,
          order.deliveryDate,
          order.deliveryTime,
          order.address,
          order.notes,
          order.totalCents,
          order.sourceExternalId,
          order.createdAt,
          order.updatedAt,
          order.deliveredAt,
          order.statusChangedAt,
          JSON.stringify(items),
        ],
      );
      if (rows[0]) imported += 1;
      else skipped += 1;
    } catch {
      errors.push({
        index: null,
        externalId: order.sourceExternalId,
        message: "Não foi possível importar este pedido no banco de dados.",
      });
    }
  }

  return {
    imported,
    skipped,
    errors,
    total: parsed.total,
  };
}
