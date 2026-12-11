export const MAX_ORDER_IMPORT_BYTES: number;
export const MAX_ORDER_IMPORT_ORDERS: number;
export const MAX_ORDER_IMPORT_ITEMS: number;

export class OrderImportFormatError extends Error {}

export interface OrderImportError {
  index: number | null;
  externalId: string | null;
  message: string;
}

export interface NormalizedImportOrder {
  sourceExternalId: string;
  customerName: string;
  customerPhone: string;
  channel: string;
  status: string;
  paymentStatus: string;
  deliveryType: string;
  deliveryDate: string;
  deliveryTime: string;
  address: string;
  notes: string;
  totalCents: number;
  createdAt: string | null;
  deliveredAt: string | null;
  statusChangedAt: string | null;
  updatedAt: string | null;
  items: Array<{
    productId: string | null;
    name: string;
    sizeLabel: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
  }>;
}

export interface ParsedOrderImport {
  orders: NormalizedImportOrder[];
  errors: OrderImportError[];
  total: number;
}

export interface OrderImportResult {
  imported: number;
  skipped: number;
  errors: OrderImportError[];
  total: number;
}

export function parseOrderImportPayload(payload: unknown): ParsedOrderImport;

export function importOrdersWithSql(
  sql: {
    query: (query: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>;
  },
  storeId: string,
  payload: unknown,
): Promise<OrderImportResult>;
