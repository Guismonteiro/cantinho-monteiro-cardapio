import { createHash, randomUUID } from "node:crypto";
import { seedCatalog } from "./seed";
import { AppError, defaultStoreSlug, getSql, isDatabaseConfigured } from "./db";
import { getSessionUser, type SessionUser } from "./auth";
import { isBootstrapAdmin } from "./bootstrap";
import {
  importOrdersWithSql,
  OrderImportFormatError,
  type OrderImportResult,
} from "./order-transfer.mjs";
import { addDays, dateInSaoPaulo, parseDateTimeInput, slugify, todayInSaoPaulo } from "./format";
import { normalizePhone } from "./validation";
import { buildStandardCaption } from "./captions";
import { isProtectedOwner, ownerProtectionViolation } from "./member-protection";
import {
  DEFAULT_CONTENT_CTA,
  WEEK_CONTENT_PLAN,
  contentFormat,
  contentPhotoFit,
  contentTemplate,
  normalizeContentPhotoPosition,
  normalizeContentPhotoZoom,
} from "./content-studio";
import type {
  Catalog, Category, ContentIdea, Member, Order, Product, Role, Store,
} from "./types";

type Row = Record<string, unknown>;

function text(value: unknown): string {
  return value == null ? "" : String(value);
}
function nullableText(value: unknown): string | null {
  return value == null || value === "" ? null : String(value);
}
function number(value: unknown): number {
  return Number(value || 0);
}
function dateText(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return text(value).slice(0, 10);
}
function dateTimeText(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return text(value);
}

function mapStore(row: Row): Store {
  return {
    id: text(row.id), slug: text(row.slug), name: text(row.name), tagline: text(row.tagline),
    slogan: text(row.slogan), ownerName: text(row.owner_name), whatsappPhone: text(row.whatsapp_phone),
    whatsappDisplay: text(row.whatsapp_display), instagram: text(row.instagram), notice: text(row.notice),
    paymentMethod: text(row.payment_method), logoUrl: nullableText(row.logo_url),
  };
}
function mapCategory(row: Row): Category {
  return { id: text(row.id), name: text(row.name), sortOrder: number(row.sort_order) };
}
function mapProduct(row: Row): Product {
  return {
    id: text(row.id), categoryId: text(row.category_id), categoryName: text(row.category_name),
    slug: text(row.slug), name: text(row.name), description: text(row.description),
    sizeLabel: text(row.size_label), priceCents: number(row.price_cents),
    photoUrl: nullableText(row.photo_url), active: Boolean(row.active), sortOrder: number(row.sort_order),
  };
}
function mapOrder(row: Row): Order {
  const rawItems = Array.isArray(row.items) ? row.items as Row[] : [];
  return {
    id: text(row.id), customerName: text(row.customer_name), customerPhone: text(row.customer_phone),
    channel: text(row.channel), status: text(row.status) as Order["status"],
    paymentStatus: text(row.payment_status) as Order["paymentStatus"],
    deliveryType: text(row.delivery_type) as Order["deliveryType"],
    deliveryDate: dateText(row.delivery_date), deliveryTime: text(row.delivery_time).slice(0, 5),
    address: text(row.address), notes: text(row.notes), totalCents: number(row.total_cents),
    createdAt: dateTimeText(row.created_at),
    deliveredAt: row.delivered_at ? dateTimeText(row.delivered_at) : null,
    statusChangedAt: row.status_changed_at ? dateTimeText(row.status_changed_at) : null,
    items: rawItems.filter(Boolean).map((item) => ({
      id: text(item.id), productId: nullableText(item.product_id), name: text(item.name),
      sizeLabel: text(item.size_label), quantity: number(item.quantity),
      unitPriceCents: number(item.unit_price_cents), lineTotalCents: number(item.line_total_cents),
    })),
  };
}
function mapMember(row: Row): Member {
  return {
    id: text(row.id), email: text(row.email), authUserId: nullableText(row.auth_user_id),
    role: text(row.role) as Role, active: Boolean(row.active), createdAt: dateTimeText(row.created_at),
  };
}
function mapIdea(row: Row): ContentIdea {
  return {
    id: text(row.id), productId: nullableText(row.product_id), productName: nullableText(row.product_name),
    photoUrl: nullableText(row.photo_url), title: text(row.title), caption: text(row.caption),
    hashtags: text(row.hashtags), status: text(row.status) as ContentIdea["status"],
    scheduledFor: row.scheduled_for ? dateText(row.scheduled_for) : null,
    scheduledTime: text(row.scheduled_time).slice(0, 5),
    // Registros antigos (antes da migration 0004) caem nos defaults.
    format: contentFormat(text(row.format) || undefined).id,
    template: contentTemplate(text(row.template) || undefined).id,
    headline: text(row.headline),
    cta: text(row.cta) || DEFAULT_CONTENT_CTA,
    // Registros antigos (antes da migration 0005) usam automático centralizado.
    photoFit: contentPhotoFit(text(row.photo_fit) || undefined),
    photoZoom: normalizeContentPhotoZoom(row.photo_zoom),
    photoPositionX: normalizeContentPhotoPosition(row.photo_position_x),
    photoPositionY: normalizeContentPhotoPosition(row.photo_position_y),
    createdAt: dateTimeText(row.created_at),
  };
}

async function getStoreBySlug(slug = defaultStoreSlug()): Promise<Store> {
  const sql = getSql();
  const rows = await sql`SELECT * FROM stores WHERE slug = ${slug} LIMIT 1` as Row[];
  if (!rows[0]) {
    throw new AppError("Loja ainda não cadastrada no banco. Rode as migrations e o seed.", 503, "store_not_seeded");
  }
  return mapStore(rows[0]);
}

export async function getCatalog(): Promise<Catalog> {
  if (!isDatabaseConfigured()) return seedCatalog();
  const sql = getSql();
  const store = await getStoreBySlug();
  const [categoryRows, productRows] = await Promise.all([
    sql`SELECT * FROM categories WHERE store_id = ${store.id} AND active = true ORDER BY sort_order, name` as Promise<Row[]>,
    sql`
      SELECT p.*, c.name AS category_name
      FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ${store.id} AND p.active = true AND p.deleted_at IS NULL AND c.active = true
      ORDER BY c.sort_order, p.sort_order, p.name` as Promise<Row[]>,
  ]);
  return {
    store,
    categories: categoryRows.map(mapCategory),
    products: productRows.map(mapProduct),
    source: "database",
  };
}

export interface AuthorizedContext {
  user: SessionUser;
  member: Member;
  store: Store;
}

const roleRank: Record<Role, number> = { staff: 1, admin: 2, owner: 3 };

export async function requireMember(minimumRole: Role = "staff"): Promise<AuthorizedContext> {
  const user = await getSessionUser();
  if (!user) throw new AppError("Faça login para acessar a gestão.", 401, "unauthorized");
  const sql = getSql();
  const store = await getStoreBySlug();

  // Primeiro login bootstrap: mesmo que o seed de build não tenha criado o
  // membro (ou que ele ainda não tenha auth_user_id), o email configurado em
  // BOOTSTRAP_ADMIN_EMAILS é criado/vinculado como owner antes da consulta.
  // A loja precisa existir; em produção o build roda migrations+seed antes.
  if (isBootstrapAdmin(user.email)) {
    await sql`
      INSERT INTO store_members (store_id, email, auth_user_id, role, active)
      VALUES (${store.id}, ${user.email}, ${user.id}, 'owner', true)
      ON CONFLICT (store_id, email) DO UPDATE SET
        auth_user_id = EXCLUDED.auth_user_id, role = 'owner', active = true, updated_at = now()`;
  }

  const rows = await sql`
    SELECT * FROM store_members
    WHERE store_id = ${store.id} AND active = true
      AND (auth_user_id = ${user.id} OR email = ${user.email})
    ORDER BY CASE WHEN email = ${user.email} THEN 0 ELSE 1 END
    LIMIT 1` as Row[];
  if (!rows[0]) {
    throw new AppError(
      "Sua conta foi criada, mas ainda não foi autorizada nesta loja. Peça para a proprietária ou um administrador adicionar seu email na equipe.",
      403,
      "not_a_member",
    );
  }
  const member = mapMember(rows[0]);
  if (!member.authUserId) {
    await sql`UPDATE store_members SET auth_user_id = ${user.id}, updated_at = now() WHERE id = ${member.id}`;
    member.authUserId = user.id;
  }
  if (roleRank[member.role] < roleRank[minimumRole]) {
    throw new AppError("Seu papel na equipe não permite esta ação.", 403, "insufficient_role");
  }
  return { user, member, store };
}

export async function audit(
  context: AuthorizedContext,
  action: string,
  entityType: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO audit_logs (store_id, actor_email, actor_user_id, action, entity_type, entity_id, metadata)
    VALUES (${context.store.id}, ${context.user.email}, ${context.user.id}, ${action}, ${entityType}, ${entityId}, ${JSON.stringify(metadata)}::jsonb)`;
}

const orderSelect = `
  SELECT o.*,
    COALESCE(json_agg(
      CASE WHEN i.id IS NULL THEN NULL ELSE json_build_object(
        'id', i.id, 'product_id', i.product_id, 'name', i.name_snapshot,
        'size_label', i.size_label_snapshot, 'quantity', i.quantity,
        'unit_price_cents', i.unit_price_cents, 'line_total_cents', i.line_total_cents
      ) END ORDER BY i.created_at
    ) FILTER (WHERE i.id IS NOT NULL), '[]'::json) AS items
  FROM orders o LEFT JOIN order_items i ON i.order_id = o.id
`;

export async function listOrders(storeId: string, limit = 300): Promise<Order[]> {
  const sql = getSql();
  const rows = await sql.query(
    `${orderSelect} WHERE o.store_id = $1 AND o.deleted_at IS NULL
     GROUP BY o.id ORDER BY o.delivery_date DESC, o.created_at DESC LIMIT $2`,
    [storeId, limit],
  ) as Row[];
  return rows.map(mapOrder);
}

export async function getOrder(storeId: string, orderId: string): Promise<Order | null> {
  const sql = getSql();
  const rows = await sql.query(
    `${orderSelect} WHERE o.store_id = $1 AND o.id = $2 AND o.deleted_at IS NULL GROUP BY o.id LIMIT 1`,
    [storeId, orderId],
  ) as Row[];
  return rows[0] ? mapOrder(rows[0]) : null;
}

export async function importOrders(
  context: AuthorizedContext,
  payload: unknown,
): Promise<OrderImportResult> {
  let result: OrderImportResult;
  try {
    result = await importOrdersWithSql(getSql(), context.store.id, payload);
  } catch (error) {
    if (error instanceof OrderImportFormatError) {
      throw new AppError(error.message, 400, "invalid_order_import");
    }
    throw error;
  }
  await audit(context, "order.import", "order", null, {
    imported: result.imported,
    skipped: result.skipped,
    errors: result.errors.length,
    total: result.total,
  });
  return result;
}

const MAX_ORDER_EXPORT_ORDERS = 10_000;

export async function exportOrders(context: AuthorizedContext) {
  const sql = getSql();
  const rows = await sql.query(
    `${orderSelect} WHERE o.store_id = $1 AND o.deleted_at IS NULL
     GROUP BY o.id ORDER BY o.delivery_date ASC, o.created_at ASC LIMIT $2`,
    [context.store.id, MAX_ORDER_EXPORT_ORDERS + 1],
  ) as Row[];
  const truncated = rows.length > MAX_ORDER_EXPORT_ORDERS;
  const orders = rows.slice(0, MAX_ORDER_EXPORT_ORDERS).map((row) => {
    const order = mapOrder(row);
    const sourceExternalId = text(row.source_external_id) || order.id;
    return {
      id: sourceExternalId,
      sourceExternalId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      channel: order.channel,
      status: order.status,
      paymentStatus: order.paymentStatus,
      deliveryType: order.deliveryType,
      deliveryDate: order.deliveryDate,
      deliveryTime: order.deliveryTime,
      address: order.address,
      notes: order.notes,
      totalCents: order.totalCents,
      createdAt: order.createdAt,
      deliveredAt: order.deliveredAt,
      statusChangedAt: order.statusChangedAt,
      updatedAt: dateTimeText(row.updated_at),
      items: order.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        sizeLabel: item.sizeLabel,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        lineTotalCents: item.lineTotalCents,
      })),
    };
  });

  await audit(context, "order.export", "order", null, {
    count: orders.length,
    truncated,
  });

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    store: { slug: context.store.slug, name: context.store.name },
    count: orders.length,
    truncated,
    orders,
  };
}

export async function getAdminData(context: AuthorizedContext) {
  const sql = getSql();
  const storeId = context.store.id;
  const [categoryRows, productRows, memberRows, ideaRows, orders] = await Promise.all([
    sql`SELECT * FROM categories WHERE store_id = ${storeId} ORDER BY sort_order, name` as Promise<Row[]>,
    sql`
      SELECT p.*, c.name AS category_name FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ${storeId} AND p.deleted_at IS NULL
      ORDER BY c.sort_order, p.sort_order, p.name` as Promise<Row[]>,
    sql`SELECT * FROM store_members WHERE store_id = ${storeId} ORDER BY role, email` as Promise<Row[]>,
    sql`
      SELECT i.*, p.name AS product_name, p.photo_url
      FROM content_ideas i LEFT JOIN products p ON p.id = i.product_id
      WHERE i.store_id = ${storeId} AND i.deleted_at IS NULL
      ORDER BY COALESCE(i.scheduled_for, i.created_at::date), NULLIF(i.scheduled_time, ''), i.created_at DESC LIMIT 200` as Promise<Row[]>,
    listOrders(storeId),
  ]);

  const today = todayInSaoPaulo();
  const [year, month, day] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const weekStart = addDays(today, -((weekday + 6) % 7));
  const monthStart = `${today.slice(0, 8)}01`;
  const delivered = orders.filter((order) => order.status === "entregue");
  const deliveredDate = (order: Order) => order.deliveredAt ? dateInSaoPaulo(order.deliveredAt) : order.deliveryDate;
  const finance = {
    weekRevenueCents: delivered.filter((o) => deliveredDate(o) >= weekStart).reduce((s, o) => s + o.totalCents, 0),
    monthRevenueCents: delivered.filter((o) => deliveredDate(o) >= monthStart).reduce((s, o) => s + o.totalCents, 0),
    pendingCents: orders.filter((o) => o.status !== "cancelado" && o.paymentStatus !== "pago").reduce((s, o) => s + o.totalCents, 0),
    pendingCount: orders.filter((o) => o.status !== "cancelado" && o.paymentStatus !== "pago").length,
    openCount: orders.filter((o) => !["entregue", "cancelado"].includes(o.status)).length,
    deliveredCount: delivered.length,
    averageTicketCents: delivered.length ? Math.round(delivered.reduce((s, o) => s + o.totalCents, 0) / delivered.length) : 0,
  };

  return {
    user: context.user,
    member: context.member,
    store: context.store,
    categories: categoryRows.map(mapCategory),
    products: productRows.map(mapProduct),
    members: memberRows.map(mapMember),
    ideas: ideaRows.map(mapIdea),
    orders,
    finance,
    today,
  };
}

async function checkRateLimit(storeId: string, ip: string): Promise<void> {
  const sql = getSql();
  const bucket = createHash("sha256").update(`${storeId}:${ip}`).digest("hex");
  const rows = await sql`
    INSERT INTO public_rate_limits (bucket_key, window_start, request_count)
    VALUES (${bucket}, now(), 1)
    ON CONFLICT (bucket_key) DO UPDATE SET
      window_start = CASE WHEN public_rate_limits.window_start < now() - interval '1 hour'
        THEN now() ELSE public_rate_limits.window_start END,
      request_count = CASE WHEN public_rate_limits.window_start < now() - interval '1 hour'
        THEN 1 ELSE public_rate_limits.request_count + 1 END,
      updated_at = now()
    RETURNING request_count` as Row[];
  if (number(rows[0]?.request_count) > 20) {
    throw new AppError("Muitos pedidos em pouco tempo. Aguarde um pouco e tente novamente.", 429, "rate_limited");
  }
}

export interface PublicOrderInput {
  customerName: string;
  customerPhone: string;
  deliveryDate: string;
  deliveryTime: string;
  deliveryType: "retirada" | "entrega";
  address: string;
  notes: string;
  items: { productId: string; quantity: number }[];
}

export async function createPublicOrder(input: PublicOrderInput, idempotencyKey: string, ip: string) {
  const sql = getSql();
  const store = await getStoreBySlug();
  await checkRateLimit(store.id, ip);

  const existing = await sql`
    SELECT id FROM orders WHERE store_id = ${store.id} AND idempotency_key = ${idempotencyKey} LIMIT 1` as Row[];
  if (existing[0]) {
    return { store, order: await getOrder(store.id, text(existing[0].id)), duplicate: true };
  }

  const productIds = input.items.map((item) => item.productId);
  const productRows = await sql.query(
    `SELECT * FROM products WHERE store_id = $1 AND id = ANY($2::uuid[]) AND active = true AND deleted_at IS NULL`,
    [store.id, productIds],
  ) as Row[];
  if (productRows.length !== productIds.length) {
    throw new AppError("Um item do pedido não está mais disponível. Atualize o cardápio e tente novamente.", 409, "product_unavailable");
  }
  const productById = new Map(productRows.map((row) => [text(row.id), row]));
  const items = input.items.map((item) => {
    const product = productById.get(item.productId)!;
    const unitPriceCents = number(product.price_cents);
    return {
      id: randomUUID(), productId: item.productId, name: text(product.name),
      sizeLabel: text(product.size_label), quantity: item.quantity,
      unitPriceCents, lineTotalCents: unitPriceCents * item.quantity,
    };
  });
  const totalCents = items.reduce((sum, item) => sum + item.lineTotalCents, 0);
  const phone = normalizePhone(input.customerPhone);
  const orderId = randomUUID();

  const rows = await sql.query(
    `WITH customer AS (
       INSERT INTO customers (id, store_id, name, phone)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (store_id, phone) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
       RETURNING id
     ), new_order AS (
       INSERT INTO orders (
         id, store_id, customer_id, customer_name, customer_phone, channel, status,
         payment_status, delivery_type, delivery_date, delivery_time, address, notes,
         total_cents, idempotency_key, status_changed_at
       )
       SELECT $5, $2, customer.id, $3, $4, 'cardapio', 'recebido', 'pendente',
              $6, $7, $8, $9, $10, $11, $12, now()
       FROM customer
       ON CONFLICT (store_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id
     ), inserted_items AS (
       INSERT INTO order_items (
         id, order_id, product_id, name_snapshot, size_label_snapshot,
         quantity, unit_price_cents, line_total_cents
       )
       SELECT item.id, new_order.id, item.product_id, item.name, item.size_label,
              item.quantity, item.unit_price_cents, item.line_total_cents
       FROM new_order
       CROSS JOIN jsonb_to_recordset($13::jsonb) AS item(
         id uuid, product_id uuid, name text, size_label text,
         quantity integer, unit_price_cents integer, line_total_cents integer
       )
       RETURNING id
     )
     SELECT id FROM new_order`,
    [
      randomUUID(), store.id, input.customerName, phone, orderId,
      input.deliveryType, input.deliveryDate, input.deliveryTime, input.address,
      input.notes, totalCents, idempotencyKey,
      JSON.stringify(items.map((item) => ({
        id: item.id, product_id: item.productId, name: item.name,
        size_label: item.sizeLabel, quantity: item.quantity,
        unit_price_cents: item.unitPriceCents, line_total_cents: item.lineTotalCents,
      }))),
    ],
  ) as Row[];

  if (!rows[0]) {
    const duplicate = await sql`
      SELECT id FROM orders WHERE store_id = ${store.id} AND idempotency_key = ${idempotencyKey} LIMIT 1` as Row[];
    return { store, order: duplicate[0] ? await getOrder(store.id, text(duplicate[0].id)) : null, duplicate: true };
  }
  return { store, order: await getOrder(store.id, text(rows[0].id)), duplicate: false };
}

export async function createManualOrder(context: AuthorizedContext, input: {
  customerName: string; customerPhone: string; channel: string; deliveryDate: string;
  deliveryTime: string; deliveryType: "retirada" | "entrega"; address: string; notes: string;
  status: Order["status"]; paymentStatus: Order["paymentStatus"];
  items: { productId?: string | null; name: string; sizeLabel: string; quantity: number; unitPriceCents: number }[];
}) {
  const sql = getSql();
  const totalCents = input.items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0);
  const [order] = await sql`
    INSERT INTO orders (
      store_id, customer_name, customer_phone, channel, status, payment_status,
      delivery_type, delivery_date, delivery_time, address, notes, total_cents,
      delivered_at, status_changed_at
    ) VALUES (
      ${context.store.id}, ${input.customerName}, ${normalizePhone(input.customerPhone)},
      ${input.channel}, ${input.status}, ${input.paymentStatus}, ${input.deliveryType},
      ${input.deliveryDate}, ${input.deliveryTime}, ${input.address}, ${input.notes}, ${totalCents},
      CASE WHEN ${input.status} = 'entregue' THEN now() ELSE NULL END, now()
    ) RETURNING id` as Row[];
  for (const item of input.items) {
    await sql`
      INSERT INTO order_items (order_id, product_id, name_snapshot, size_label_snapshot, quantity, unit_price_cents, line_total_cents)
      VALUES (${order.id}, ${item.productId || null}, ${item.name}, ${item.sizeLabel}, ${item.quantity}, ${item.unitPriceCents}, ${item.quantity * item.unitPriceCents})`;
  }
  await audit(context, "order.create", "order", text(order.id), { channel: input.channel, totalCents });
  return getOrder(context.store.id, text(order.id));
}

export async function updateOrder(context: AuthorizedContext, orderId: string, patch: {
  status?: Order["status"];
  paymentStatus?: Order["paymentStatus"];
  notes?: string;
  deliveryDate?: string;
  deliveryTime?: string;
  deliveryType?: Order["deliveryType"];
  address?: string;
  deliveredAt?: string | null;
}) {
  const current = await getOrder(context.store.id, orderId);
  if (!current) throw new AppError("Pedido não encontrado.", 404, "order_not_found");

  const nextStatus = patch.status || current.status;
  const statusChanged = nextStatus !== current.status;
  const now = new Date().toISOString();
  let deliveredAt: string | null;

  if (patch.deliveredAt !== undefined) {
    if (patch.deliveredAt === null) {
      deliveredAt = nextStatus === "entregue" ? (current.deliveredAt || now) : null;
    } else {
      deliveredAt = parseDateTimeInput(patch.deliveredAt);
      if (!deliveredAt) {
        throw new AppError("Data/hora real da entrega é inválida.", 400, "invalid_delivered_at");
      }
      if (nextStatus !== "entregue") {
        throw new AppError("Só é possível informar a entrega real em pedido entregue.", 400, "delivered_at_requires_delivered_status");
      }
    }
  } else if (nextStatus === "entregue" && current.status !== "entregue") {
    deliveredAt = now;
  } else if (nextStatus !== "entregue") {
    deliveredAt = null;
  } else {
    deliveredAt = current.deliveredAt || now;
  }

  const statusChangedAt = statusChanged ? now : current.statusChangedAt;
  const sql = getSql();
  await sql`
    UPDATE orders SET
      status = ${nextStatus},
      payment_status = ${patch.paymentStatus || current.paymentStatus},
      notes = ${patch.notes ?? current.notes},
      delivery_date = ${patch.deliveryDate || current.deliveryDate},
      delivery_time = ${patch.deliveryTime ?? current.deliveryTime},
      delivery_type = ${patch.deliveryType || current.deliveryType},
      address = ${patch.address ?? current.address},
      delivered_at = ${deliveredAt}::timestamptz,
      status_changed_at = ${statusChangedAt}::timestamptz,
      updated_at = now()
    WHERE id = ${orderId} AND store_id = ${context.store.id}`;
  await audit(context, "order.update", "order", orderId, { ...patch, deliveredAt });
  return getOrder(context.store.id, orderId);
}

async function uniqueProductSlug(storeId: string, name: string, excludeId?: string): Promise<string> {
  const sql = getSql();
  const base = slugify(name);
  const rows = await sql`
    SELECT slug FROM products WHERE store_id = ${storeId} AND slug LIKE ${`${base}%`}
      AND (${excludeId || null}::uuid IS NULL OR id <> ${excludeId || null}::uuid)` as Row[];
  const taken = new Set(rows.map((row) => text(row.slug)));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export async function saveProduct(context: AuthorizedContext, input: {
  categoryId: string; name: string; description: string; sizeLabel: string;
  priceCents: number; photoUrl?: string | null; active: boolean; sortOrder: number;
}, productId?: string) {
  const sql = getSql();
  const categories = await sql`
    SELECT id FROM categories WHERE id = ${input.categoryId} AND store_id = ${context.store.id}` as Row[];
  if (!categories[0]) throw new AppError("Categoria não encontrada.", 400, "category_not_found");
  const slug = await uniqueProductSlug(context.store.id, input.name, productId);
  let id = productId;
  if (productId) {
    const rows = await sql`
      UPDATE products SET category_id = ${input.categoryId}, slug = ${slug}, name = ${input.name},
        description = ${input.description}, size_label = ${input.sizeLabel},
        price_cents = ${input.priceCents}, photo_url = ${input.photoUrl || null},
        active = ${input.active}, sort_order = ${input.sortOrder}, updated_at = now()
      WHERE id = ${productId} AND store_id = ${context.store.id} AND deleted_at IS NULL
      RETURNING id` as Row[];
    if (!rows[0]) throw new AppError("Produto não encontrado.", 404, "product_not_found");
  } else {
    const rows = await sql`
      INSERT INTO products (store_id, category_id, slug, name, description, size_label, price_cents, photo_url, active, sort_order)
      VALUES (${context.store.id}, ${input.categoryId}, ${slug}, ${input.name}, ${input.description},
              ${input.sizeLabel}, ${input.priceCents}, ${input.photoUrl || null}, ${input.active}, ${input.sortOrder})
      RETURNING id` as Row[];
    id = text(rows[0].id);
  }
  await audit(context, productId ? "product.update" : "product.create", "product", id || null, { name: input.name });
  return id;
}

export async function deleteProduct(context: AuthorizedContext, productId: string) {
  const sql = getSql();
  const rows = await sql`
    UPDATE products SET deleted_at = now(), active = false, updated_at = now()
    WHERE id = ${productId} AND store_id = ${context.store.id} AND deleted_at IS NULL RETURNING id` as Row[];
  if (!rows[0]) throw new AppError("Produto não encontrado.", 404, "product_not_found");
  await audit(context, "product.delete", "product", productId);
}

export async function updateStore(context: AuthorizedContext, input: {
  name: string; tagline: string; slogan: string; ownerName: string; whatsappPhone: string;
  whatsappDisplay: string; instagram: string; notice: string; paymentMethod: string; logoUrl?: string | null;
}) {
  const sql = getSql();
  const phone = normalizePhone(input.whatsappPhone);
  await sql`
    UPDATE stores SET name = ${input.name}, tagline = ${input.tagline}, slogan = ${input.slogan},
      owner_name = ${input.ownerName}, whatsapp_phone = ${`55${phone}`},
      whatsapp_display = ${input.whatsappDisplay}, instagram = ${input.instagram},
      notice = ${input.notice}, payment_method = ${input.paymentMethod},
      logo_url = ${input.logoUrl || null}, updated_at = now()
    WHERE id = ${context.store.id}`;
  await audit(context, "store.update", "store", context.store.id);
}

export async function saveMember(context: AuthorizedContext, input: { email: string; role: Role; active: boolean }, memberId?: string) {
  if (input.role === "owner" && context.member.role !== "owner") {
    throw new AppError("Somente a proprietária pode conceder papel de proprietária.", 403, "owner_required");
  }
  const sql = getSql();
  const email = input.email.trim().toLowerCase();
  const normalizedInput = { ...input, email };
  let id = memberId;

  // Localiza tanto o alvo por id quanto qualquer membro com o email de
  // destino. Assim o upsert por email e a troca de email não contornam a
  // proteção de um proprietário existente.
  const related = await sql`
    SELECT * FROM store_members
    WHERE store_id = ${context.store.id}
      AND (id = ${memberId || null}::uuid OR lower(email) = ${email})` as Row[];
  const existing = memberId ? related.find((row) => text(row.id) === memberId) : related[0];
  if (memberId && !existing) throw new AppError("Membro não encontrado.", 404, "member_not_found");

  for (const row of related) {
    const current = {
      email: text(row.email),
      role: text(row.role) as Role,
      active: Boolean(row.active),
    };
    const violation = ownerProtectionViolation(current, normalizedInput);
    if (violation) throw new AppError(violation, 403, "owner_protected");
    if (memberId && text(row.id) !== memberId && isProtectedOwner(current)) {
      throw new AppError(
        "Proprietário protegido: ninguém pode excluir, desativar, rebaixar ou trocar o email de um proprietário.",
        403,
        "owner_protected",
      );
    }
  }

  if (memberId) {
    await sql`
      UPDATE store_members SET email = ${email}, role = ${input.role}, active = ${input.active}, updated_at = now()
      WHERE id = ${memberId} AND store_id = ${context.store.id}`;
  } else {
    const rows = await sql`
      INSERT INTO store_members (store_id, email, role, active)
      VALUES (${context.store.id}, ${email}, ${input.role}, ${input.active})
      ON CONFLICT (store_id, email) DO UPDATE SET role = EXCLUDED.role, active = EXCLUDED.active, updated_at = now()
      RETURNING id` as Row[];
    id = text(rows[0].id);
  }
  await audit(context, memberId ? "member.update" : "member.invite", "store_member", id || null, { role: input.role });
  return id;
}

export async function deleteMember(context: AuthorizedContext, memberId: string) {
  const sql = getSql();
  const rows = await sql`
    SELECT * FROM store_members WHERE id = ${memberId} AND store_id = ${context.store.id}` as Row[];
  if (!rows[0]) throw new AppError("Membro não encontrado.", 404, "member_not_found");
  if (isProtectedOwner({ role: text(rows[0].role) as Role })) {
    throw new AppError(
      "Proprietário protegido: ninguém pode excluir, desativar, rebaixar ou trocar o email de um proprietário.",
      403,
      "owner_protected",
    );
  }
  if (memberId === context.member.id) throw new AppError("Você não pode remover seu próprio acesso.", 400, "cannot_remove_self");
  await sql`
    UPDATE store_members SET active = false, updated_at = now()
    WHERE id = ${memberId} AND store_id = ${context.store.id} AND role <> 'owner'`;
  await audit(context, "member.deactivate", "store_member", memberId);
}

export async function saveIdea(context: AuthorizedContext, input: {
  productId?: string | null; title: string; caption: string; hashtags: string;
  status: ContentIdea["status"]; scheduledFor?: string | null;
  scheduledTime?: string; format?: ContentIdea["format"];
  template?: ContentIdea["template"]; headline?: string; cta?: string;
  photoFit?: ContentIdea["photoFit"]; photoZoom?: number;
  photoPositionX?: number; photoPositionY?: number;
}, ideaId?: string) {
  const format = contentFormat(input.format).id;
  const template = contentTemplate(input.template).id;
  const headline = (input.headline || "").trim();
  const cta = (input.cta || "").trim() || DEFAULT_CONTENT_CTA;
  const scheduledTime = input.scheduledTime || "";
  const photoFit = contentPhotoFit(input.photoFit);
  const photoZoom = normalizeContentPhotoZoom(input.photoZoom);
  const photoPositionX = normalizeContentPhotoPosition(input.photoPositionX);
  const photoPositionY = normalizeContentPhotoPosition(input.photoPositionY);
  const sql = getSql();
  let id = ideaId;
  if (ideaId) {
    const rows = await sql`
      UPDATE content_ideas SET product_id = ${input.productId || null}, title = ${input.title},
        caption = ${input.caption}, hashtags = ${input.hashtags}, status = ${input.status},
        scheduled_for = ${input.scheduledFor || null}, scheduled_time = ${scheduledTime},
        format = ${format}, template = ${template}, headline = ${headline}, cta = ${cta},
        photo_fit = ${photoFit}, photo_zoom = ${photoZoom},
        photo_position_x = ${photoPositionX}, photo_position_y = ${photoPositionY},
        updated_at = now()
      WHERE id = ${ideaId} AND store_id = ${context.store.id} AND deleted_at IS NULL RETURNING id` as Row[];
    if (!rows[0]) throw new AppError("Ideia não encontrada.", 404, "idea_not_found");
  } else {
    const rows = await sql`
      INSERT INTO content_ideas (
        store_id, product_id, title, caption, hashtags, status, scheduled_for,
        scheduled_time, format, template, headline, cta,
        photo_fit, photo_zoom, photo_position_x, photo_position_y
      )
      VALUES (${context.store.id}, ${input.productId || null}, ${input.title}, ${input.caption},
              ${input.hashtags}, ${input.status}, ${input.scheduledFor || null},
              ${scheduledTime}, ${format}, ${template}, ${headline}, ${cta},
              ${photoFit}, ${photoZoom}, ${photoPositionX}, ${photoPositionY})
      RETURNING id` as Row[];
    id = text(rows[0].id);
  }
  await audit(context, ideaId ? "content.update" : "content.create", "content_idea", id || null);
  return id;
}

export async function deleteIdea(context: AuthorizedContext, ideaId: string) {
  const sql = getSql();
  const rows = await sql`
    UPDATE content_ideas SET deleted_at = now(), updated_at = now()
    WHERE id = ${ideaId} AND store_id = ${context.store.id} AND deleted_at IS NULL RETURNING id` as Row[];
  if (!rows[0]) throw new AppError("Ideia não encontrada.", 404, "idea_not_found");
  await audit(context, "content.delete", "content_idea", ideaId);
}

export async function generateWeekIdeas(context: AuthorizedContext) {
  const sql = getSql();
  const products = await sql`
    SELECT p.*, c.name AS category_name
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.store_id = ${context.store.id} AND p.active = true AND p.deleted_at IS NULL
    ORDER BY p.sort_order, p.name LIMIT 7` as Row[];
  if (!products.length) throw new AppError("Cadastre produtos ativos antes de gerar conteúdo.", 400, "no_products");
  const today = todayInSaoPaulo();
  const themes = [
    "feito sob encomenda", "sabor caseiro", "para compartilhar", "detalhe que faz diferença",
    "encomende com antecedência", "favorito da casa", "fim de semana especial",
  ];
  let created = 0;
  for (let index = 0; index < 7; index += 1) {
    const product = products[index % products.length];
    const scheduledFor = addDays(today, index);
    const title = `${text(product.name)} — ${themes[index]}`;
    const existing = await sql`
      SELECT id FROM content_ideas WHERE store_id = ${context.store.id}
        AND scheduled_for = ${scheduledFor} AND title = ${title} AND deleted_at IS NULL LIMIT 1` as Row[];
    if (existing[0]) continue;
    const standard = buildStandardCaption({
      store: context.store,
      product: mapProduct(product),
      title,
      theme: themes[index],
    });
    const plan = WEEK_CONTENT_PLAN[index % WEEK_CONTENT_PLAN.length];
    await sql`
      INSERT INTO content_ideas (
        store_id, product_id, title, caption, hashtags, status, scheduled_for,
        scheduled_time, format, template, headline, cta,
        photo_fit, photo_zoom, photo_position_x, photo_position_y
      )
      VALUES (${context.store.id}, ${product.id}, ${title}, ${standard.caption},
              ${standard.hashtags}, 'agendado', ${scheduledFor},
              ${plan.scheduledTime}, ${plan.format}, ${plan.template},
              ${text(product.name)}, ${DEFAULT_CONTENT_CTA},
              'automatico', 100, 50, 50)`;
    created += 1;
  }
  await audit(context, "content.generate_week", "content_idea", null, { created });
  return created;
}
