export type Role = "owner" | "admin" | "staff";
export type OrderStatus = "recebido" | "confirmado" | "preparando" | "pronto" | "entregue" | "cancelado";
export type PaymentStatus = "pendente" | "sinal" | "pago";
export type DeliveryType = "retirada" | "entrega";

export interface Store {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  slogan: string;
  ownerName: string;
  whatsappPhone: string;
  whatsappDisplay: string;
  instagram: string;
  notice: string;
  paymentMethod: string;
  logoUrl: string | null;
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
}

export interface Product {
  id: string;
  categoryId: string;
  categoryName: string;
  slug: string;
  name: string;
  description: string;
  sizeLabel: string;
  priceCents: number;
  photoUrl: string | null;
  active: boolean;
  sortOrder: number;
}

export interface OrderItem {
  id: string;
  productId: string | null;
  name: string;
  sizeLabel: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface Order {
  id: string;
  customerName: string;
  customerPhone: string;
  channel: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryType: DeliveryType;
  deliveryDate: string;
  deliveryTime: string;
  address: string;
  notes: string;
  totalCents: number;
  createdAt: string;
  deliveredAt: string | null;
  statusChangedAt: string | null;
  items: OrderItem[];
}

export interface Member {
  id: string;
  email: string;
  authUserId: string | null;
  role: Role;
  active: boolean;
  createdAt: string;
}

export type ContentFormat =
  | "story-instagram"
  | "post-instagram"
  | "status-whatsapp"
  | "mensagem-whatsapp";
export type ContentTemplate = "classico-verde" | "claro-premium" | "destaque-terracota";
export type ContentPhotoFit = "automatico" | "inteira" | "preencher";
export type ContentStatus = "ideia" | "agendado" | "postado";

export interface ContentIdea {
  id: string;
  productId: string | null;
  productName: string | null;
  photoUrl: string | null;
  title: string;
  caption: string;
  hashtags: string;
  status: ContentStatus;
  scheduledFor: string | null;
  scheduledTime: string;
  format: ContentFormat;
  template: ContentTemplate;
  headline: string;
  cta: string;
  photoFit: ContentPhotoFit;
  photoZoom: number;
  photoPositionX: number;
  photoPositionY: number;
  createdAt: string;
}

export interface Catalog {
  store: Store;
  categories: Category[];
  products: Product[];
  source: "database" | "seed-fallback";
}
