"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { addDays, dateTimeLocalInSaoPaulo, formatBRL, formatDateBR, formatDateTimeBR, todayInSaoPaulo } from "@/lib/format";
import { paymentMessage, statusMessage, whatsappUrl } from "@/lib/messages";
import { buildStandardCaption, captionForCopy, standardizeIdeaCaption } from "@/lib/captions";
import {
  PhotoLightbox,
  RichTextPreview,
  ZoomablePhoto,
  type LightboxPhoto,
} from "@/components/PhotoLightbox";
import { maskPhone } from "@/lib/validation";
import type { Category, ContentIdea, Member, Order, Product, Role, Store } from "@/lib/types";

interface AdminData {
  user: { id: string; email: string; name: string };
  member: Member;
  store: Store;
  categories: Category[];
  products: Product[];
  members: Member[];
  ideas: ContentIdea[];
  orders: Order[];
  finance: {
    weekRevenueCents: number; monthRevenueCents: number; pendingCents: number;
    pendingCount: number; openCount: number; deliveredCount: number; averageTicketCents: number;
  };
  today: string;
}

type Tab = "pedidos" | "cardapio" | "financas" | "conteudo" | "loja";
const statusLabels: Record<Order["status"], string> = {
  recebido: "Recebido", confirmado: "Confirmado", preparando: "Preparando",
  pronto: "Pronto", entregue: "Entregue", cancelado: "Cancelado",
};
const paymentLabels: Record<Order["paymentStatus"], string> = {
  pendente: "Aguardando Pix", sinal: "Sinal recebido", pago: "Pago via Pix",
};
const roleLabels: Record<Role, string> = { owner: "Proprietária", admin: "Administrador", staff: "Equipe" };
const tabItems: { value: Tab; label: string; shortLabel: string; icon: string }[] = [
  { value: "pedidos", label: "Pedidos", shortLabel: "Pedidos", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6M9 12h6" },
  { value: "cardapio", label: "Cardápio", shortLabel: "Cardápio", icon: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" },
  { value: "financas", label: "Finanças", shortLabel: "Finanças", icon: "M4 19V9m6 10V5m6 14v-8m4 8H2" },
  { value: "conteudo", label: "Conteúdo", shortLabel: "Conteúdo", icon: "M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M8.5 9h.01" },
  { value: "loja", label: "Loja e equipe", shortLabel: "Loja", icon: "M4 10v10h16V10M3 6l1.5-3h15L21 6c0 2-1.5 3.5-3.5 3.5S14 8 14 6c0 2-1.5 3.5-3.5 3.5S7 8 7 6c0 2-1.5 3.5-3.5 3.5S0 8 3 6Z" },
];

function TabIcon({ path }: { path: string }) {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || "Não foi possível concluir.") as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = payload.error;
    throw error;
  }
  return payload as T;
}

function centsFromReais(value: string): number {
  const normalized = value.replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, "");
  return Math.round(Number(normalized || 0) * 100);
}
function reaisInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export default function AdminApp() {
  const [data, setData] = useState<AdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ message: string; status?: number; code?: string } | null>(null);
  const [tab, setTab] = useState<Tab>("pedidos");
  const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await api<{ data: AdminData }>("/api/admin/bootstrap");
      setData(payload.data);
      setLoadError(null);
    } catch (err) {
      const e = err as Error & { status?: number; code?: string };
      setData(null);
      setLoadError({ message: e.message, status: e.status, code: e.code });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  async function run(action: () => Promise<void>, success: string) {
    setError("");
    setNotice("");
    try {
      await action();
      await load();
      setNotice(success);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível concluir.");
    }
  }

  if (loading) {
    return <main className="auth-wrap"><div className="auth-card"><p>Carregando gestão...</p></div></main>;
  }
  if (!data) {
    return <AuthScreen error={loadError} onAuthenticated={load} />;
  }

  const canAdmin = data.member.role === "owner" || data.member.role === "admin";

  return (
    <main className="admin-shell">
      <header className="admin-head">
        <div className="brand-with-logo">
          <ZoomablePhoto
            className="logo-photo-button"
            badge={false}
            photo={{
              src: data.store.logoUrl || "/assets/logo.jpg",
              alt: `Logo ${data.store.name}`,
              title: data.store.name,
              subtitle: data.store.slogan,
            }}
            onOpen={setLightbox}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.store.logoUrl || "/assets/logo.jpg"} alt="" />
          </ZoomablePhoto>
          <Link className="brand-mini" href="/">
            <span className="brand-mini-text">
              <span>{data.store.name}</span>
              <small>Gestão</small>
            </span>
          </Link>
        </div>
        <div className="admin-head-actions">
          <span className="admin-user" title={data.user.email}>{data.user.email} · {roleLabels[data.member.role]}</span>
          <Link className="btn-secondary" href="/" target="_blank" rel="noreferrer">Cardápio</Link>
          <button className="btn-ghost" type="button" onClick={async () => { await authClient.signOut(); await load(); }}>Sair</button>
        </div>
      </header>

      <nav className="tabs" aria-label="Áreas da gestão">
        {tabItems.map((item) => (
          <button key={item.value} type="button" className={tab === item.value ? "active" : ""}
            aria-current={tab === item.value ? "page" : undefined}
            onClick={() => setTab(item.value)}>
            <TabIcon path={item.icon} />
            <span className="tab-label-full">{item.label}</span>
            <span className="tab-label-short">{item.shortLabel}</span>
          </button>
        ))}
      </nav>

      {notice && <div className="success-box" role="status">{notice}</div>}
      {error && <div className="error-box" role="alert">{error}</div>}

      {tab === "pedidos" && <OrdersTab data={data} run={run} />}
      {tab === "cardapio" && <ProductsTab data={data} canAdmin={canAdmin} run={run} onOpenPhoto={setLightbox} />}
      {tab === "financas" && <FinanceTab data={data} />}
      {tab === "conteudo" && <ContentTab data={data} run={run} onOpenPhoto={setLightbox} />}
      {tab === "loja" && <StoreTab data={data} canAdmin={canAdmin} run={run} onOpenPhoto={setLightbox} />}
      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </main>
  );
}

function AuthScreen({
  error, onAuthenticated,
}: {
  error: { message: string; status?: number; code?: string } | null;
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "signup" | "reset" | "new-password">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (token) queueMicrotask(() => setMode("new-password"));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "login") {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw new Error(result.error.message || "Email ou senha inválidos.");
        await onAuthenticated();
      } else if (mode === "signup") {
        const result = await authClient.signUp.email({ name, email, password });
        if (result.error) throw new Error(result.error.message || "Não foi possível criar a conta.");
        setMessage("Conta criada. Se o email já tiver sido autorizado na equipe, toque em Entrar. Caso contrário, peça para adicionarem seu email na gestão.");
        setMode("login");
      } else if (mode === "reset") {
        const result = await authClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/gestao`,
        });
        if (result.error) throw new Error(result.error.message || "Não foi possível enviar o email de recuperação.");
        setMessage("Se existir uma conta com esse email, você receberá um link para criar uma nova senha.");
      } else {
        const token = new URLSearchParams(window.location.search).get("token") || "";
        const result = await authClient.resetPassword({ token, newPassword: password });
        if (result.error) throw new Error(result.error.message || "Link inválido ou expirado.");
        window.history.replaceState({}, "", "/gestao");
        setMessage("Senha alterada. Agora entre com a nova senha.");
        setMode("login");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível concluir.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <ZoomablePhoto
          className="auth-logo-button"
          badge={false}
          photo={{ src: "/assets/logo.jpg", alt: "Logo Cantinho Monteiro", title: "Cantinho Monteiro", subtitle: "Sabor caseiro, com muito amor!" }}
          onOpen={setLightbox}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/logo.jpg" alt="" />
        </ZoomablePhoto>
        <h1>Gestão Cantinho Monteiro</h1>
        <p className="muted">Cada pessoa entra com seu próprio login. Criar conta não libera acesso sozinho: o email precisa estar na equipe da loja.</p>
        {error && error.status !== 401 && <div className="error-box">{error.message}</div>}
        {message && <div className="success-box">{message}</div>}
        <form onSubmit={submit}>
          {mode === "signup" && (
            <div className="field">
              <label htmlFor="auth-name">Nome</label>
              <input id="auth-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
          )}
          {mode !== "new-password" && (
            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
          )}
          {mode !== "reset" && (
            <div className="field">
              <label htmlFor="auth-password">{mode === "new-password" ? "Nova senha" : "Senha"}</label>
              <input id="auth-password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          )}
          <button className="btn btn-wide" type="submit" disabled={busy}>
            {busy ? "Aguarde..." : mode === "login" ? "Entrar" : mode === "signup" ? "Criar minha conta" : mode === "reset" ? "Enviar link de recuperação" : "Salvar nova senha"}
          </button>
        </form>
        <div className="link-row">
          {mode !== "login" && <button className="btn-ghost" type="button" onClick={() => setMode("login")}>Já tenho conta</button>}
          {mode === "login" && <button className="btn-ghost" type="button" onClick={() => setMode("signup")}>Criar conta</button>}
          {mode === "login" && <button className="btn-ghost" type="button" onClick={() => setMode("reset")}>Esqueci minha senha</button>}
          {error?.code === "not_a_member" && (
            <button className="btn-ghost" type="button" onClick={async () => { await authClient.signOut(); window.location.reload(); }}>Sair desta conta</button>
          )}
        </div>
        <p><Link href="/">Voltar ao cardápio</Link></p>
      </section>
      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </main>
  );
}

function OrdersTab({ data, run }: { data: AdminData; run: (action: () => Promise<void>, success: string) => Promise<void> }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("todos");
  const [showForm, setShowForm] = useState(false);
  const today = data.today || todayInSaoPaulo();
  const tomorrow = addDays(today, 1);
  const reminders = {
    today: data.orders.filter((o) => o.deliveryDate === today && !["entregue", "cancelado"].includes(o.status)),
    tomorrow: data.orders.filter((o) => o.deliveryDate === tomorrow && !["entregue", "cancelado"].includes(o.status)),
    overdue: data.orders.filter((o) => o.deliveryDate < today && !["entregue", "cancelado"].includes(o.status)),
    pending: data.orders.filter((o) => o.paymentStatus !== "pago" && o.status !== "cancelado"),
  };
  const filtered = data.orders.filter((order) => {
    const matchesStatus = status === "todos" || order.status === status;
    const haystack = `${order.customerName} ${order.customerPhone} ${order.items.map((i) => i.name).join(" ")}`.toLowerCase();
    return matchesStatus && haystack.includes(search.toLowerCase());
  });

  async function patch(
    order: Order,
    patch: Partial<Pick<Order, "status" | "paymentStatus" | "deliveryDate" | "deliveryTime" | "deliveryType" | "address">>
      & { deliveredAt?: string | null },
    success = "Pedido atualizado.",
  ) {
    await run(async () => {
      await api(`/api/admin/orders/${order.id}`, { method: "PATCH", body: JSON.stringify(patch) });
    }, success);
  }

  return (
    <section>
      <h2 className="section-title">Pedidos</h2>
      <p className="section-subtitle">Acompanhe, prepare e avise cada cliente pelo WhatsApp.</p>
      <div className="stats-grid">
        <div className="stat"><strong>{reminders.today.length}</strong><span>para hoje</span></div>
        <div className="stat"><strong>{reminders.tomorrow.length}</strong><span>para amanhã</span></div>
        <div className="stat"><strong>{reminders.overdue.length}</strong><span>abertos anteriores</span></div>
        <div className="stat"><strong>{reminders.pending.length}</strong><span>aguardando Pix</span></div>
      </div>

      <div className="toolbar">
        <input className="search-input" placeholder="Buscar cliente, WhatsApp ou item" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por status">
          <option value="todos">Todos os status</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button className="btn" type="button" onClick={() => setShowForm(!showForm)}>{showForm ? "Fechar" : "Novo pedido"}</button>
      </div>

      {showForm && <ManualOrderForm data={data} run={run} onDone={() => setShowForm(false)} />}

      <div className="card-list">
        {!filtered.length && <div className="panel">Nenhum pedido encontrado.</div>}
        {filtered.map((order) => (
          <article className="order-card" key={order.id}>
            <div className="order-head">
              <div>
                <h3 className="order-customer">{order.customerName}</h3>
                <p className="order-contact">
                  {order.customerPhone ? maskPhone(order.customerPhone) : "Sem WhatsApp"} · {order.channel}
                </p>
              </div>
              <div className="badge-row">
                <span className="badge">{statusLabels[order.status]}</span>
                <span className={`badge ${order.paymentStatus === "pago" ? "" : "warn"}`}>{paymentLabels[order.paymentStatus]}</span>
              </div>
            </div>

            <dl className="order-schedule">
              <div className="schedule-row">
                <dt>Programado</dt>
                <dd>{order.deliveryType === "entrega" ? "Entrega" : "Retirada"} · {formatDateBR(order.deliveryDate)}{order.deliveryTime ? ` às ${order.deliveryTime}` : ""}</dd>
              </div>
              {order.status === "entregue" && (
                <div className="schedule-row actual">
                  <dt>Entregue</dt>
                  <dd>{order.deliveredAt
                    ? formatDateTimeBR(order.deliveredAt)
                    : <span className="schedule-missing">Horário real não registrado</span>}</dd>
                </div>
              )}
            </dl>

            <div className="order-items">
              {order.items.map((item) => (
                <div className="order-item-line" key={item.id}>
                  <span>{item.quantity}× {item.name}{item.sizeLabel ? ` (${item.sizeLabel})` : ""}</span>
                  <strong>{formatBRL(item.lineTotalCents)}</strong>
                </div>
              ))}
            </div>
            <div className="total-line"><span>Total</span><span>{formatBRL(order.totalCents)}</span></div>
            {order.address && <p className="order-note"><strong>Endereço:</strong> {order.address}</p>}
            {order.notes && <p className="order-note"><strong>Observações:</strong> {order.notes}</p>}

            <div className="order-controls">
              <div className="field">
                <label htmlFor={`order-status-${order.id}`}>Status</label>
                <select id={`order-status-${order.id}`} value={order.status}
                  onChange={(e) => void patch(order, { status: e.target.value as Order["status"] })}>
                  {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`order-payment-${order.id}`}>Pagamento</label>
                <select id={`order-payment-${order.id}`} value={order.paymentStatus}
                  onChange={(e) => void patch(order, { paymentStatus: e.target.value as Order["paymentStatus"] })}>
                  {Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
            </div>

            {order.customerPhone && (
              <div className="order-actions">
                <a className="btn-whatsapp" target="_blank" rel="noreferrer"
                  href={whatsappUrl(order.customerPhone, statusMessage(order, data.store))}>
                  Avisar no WhatsApp
                </a>
                {order.paymentStatus !== "pago" && (
                  <a className="btn-secondary" target="_blank" rel="noreferrer"
                    href={whatsappUrl(order.customerPhone, paymentMessage(order, data.store))}>
                    Lembrar pagamento Pix
                  </a>
                )}
              </div>
            )}

            <OrderScheduleEditor key={`${order.id}-${order.status}-${order.deliveryDate}-${order.deliveryTime}-${order.deliveryType}-${order.address}-${order.deliveredAt || ""}`} order={order} patch={patch} />

            <details className="message-details">
              <summary>Ver mensagens prontas</summary>
              <div className="message-details-body">
                <RichTextPreview className="message-preview-rich" text={statusMessage(order, data.store)} />
                {order.paymentStatus !== "pago" && <RichTextPreview className="message-preview-rich" text={paymentMessage(order, data.store)} />}
              </div>
            </details>
          </article>
        ))}
      </div>
    </section>
  );
}

function OrderScheduleEditor({ order, patch }: {
  order: Order;
  patch: (
    order: Order,
    patch: Partial<Pick<Order, "status" | "paymentStatus" | "deliveryDate" | "deliveryTime" | "deliveryType" | "address">>
      & { deliveredAt?: string | null },
    success?: string,
  ) => Promise<void>;
}) {
  const [deliveryDate, setDeliveryDate] = useState(order.deliveryDate);
  const [deliveryTime, setDeliveryTime] = useState(order.deliveryTime);
  const [deliveryType, setDeliveryType] = useState<Order["deliveryType"]>(order.deliveryType);
  const [address, setAddress] = useState(order.address);
  const initialActual = dateTimeLocalInSaoPaulo(order.deliveredAt)
    || dateTimeLocalInSaoPaulo(new Date());
  const [actualDate, setActualDate] = useState(initialActual.slice(0, 10));
  const [actualTime, setActualTime] = useState(initialActual.slice(11, 16));

  const scheduleChanged = deliveryDate !== order.deliveryDate
    || deliveryTime !== order.deliveryTime
    || deliveryType !== order.deliveryType
    || address !== order.address;
  const actualValue = actualDate && actualTime ? `${actualDate}T${actualTime}` : "";
  const actualChanged = !order.deliveredAt
    || actualValue !== dateTimeLocalInSaoPaulo(order.deliveredAt);
  const scheduleInvalid = !deliveryDate || (deliveryType === "entrega" && address.trim().length < 8);

  function registerNow() {
    const now = dateTimeLocalInSaoPaulo(new Date());
    setActualDate(now.slice(0, 10));
    setActualTime(now.slice(11, 16));
    void patch(order, { deliveredAt: now }, "Entrega registrada agora.");
  }

  return (
    <details className="schedule-details">
      <summary>
        <span className="schedule-summary-copy">
          <span>Ajustar data e horário</span>
          <small>Programação e entrega real</small>
        </span>
      </summary>
      <div className="schedule-editor">
        <div className="schedule-editor-head">
          <strong>Programação</strong>
          <span>É a previsão combinada com a cliente.</span>
        </div>
        <div className="schedule-grid">
          <div className="field">
            <label htmlFor={`scheduled-date-${order.id}`}>Data</label>
            <input id={`scheduled-date-${order.id}`} type="date" value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`scheduled-time-${order.id}`}>Horário</label>
            <input id={`scheduled-time-${order.id}`} type="time" value={deliveryTime}
              onChange={(e) => setDeliveryTime(e.target.value)} />
          </div>
          <div className="field full">
            <label>Retirada ou entrega</label>
            <div className="segmented" role="group" aria-label="Tipo do pedido">
              <button type="button" className={deliveryType === "retirada" ? "active" : ""}
                aria-pressed={deliveryType === "retirada"}
                onClick={() => setDeliveryType("retirada")}>Retirada</button>
              <button type="button" className={deliveryType === "entrega" ? "active" : ""}
                aria-pressed={deliveryType === "entrega"}
                onClick={() => setDeliveryType("entrega")}>Entrega</button>
            </div>
          </div>
          {deliveryType === "entrega" && (
            <div className="field full">
              <label htmlFor={`delivery-address-${order.id}`}>Endereço</label>
              <input id={`delivery-address-${order.id}`} value={address}
                onChange={(e) => setAddress(e.target.value)} placeholder="Endereço completo" />
            </div>
          )}
        </div>
        {scheduleChanged && (
          <button className="btn schedule-save" type="button" disabled={scheduleInvalid}
            onClick={() => void patch(order, { deliveryDate, deliveryTime, deliveryType, address }, "Programação atualizada.")}>
            Salvar programação
          </button>
        )}

        {order.status === "entregue" && (
          <div className="actual-delivery-editor">
            <div className="actual-delivery-head">
              <strong>Entrega real</strong>
              <span>{order.deliveredAt
                ? "Data e hora em que a entrega aconteceu de verdade."
                : "Este pedido antigo ainda não tem o horário real. Registre agora ou ajuste abaixo."}</span>
            </div>
            <div className="actual-delivery-grid">
              <div className="field">
                <label htmlFor={`delivered-date-${order.id}`}>Data real</label>
                <input id={`delivered-date-${order.id}`} type="date" value={actualDate}
                  onChange={(e) => setActualDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor={`delivered-time-${order.id}`}>Hora real</label>
                <input id={`delivered-time-${order.id}`} type="time" value={actualTime}
                  onChange={(e) => setActualTime(e.target.value)} />
              </div>
            </div>
            <div className="actual-delivery-actions">
              {!order.deliveredAt && (
                <button className="btn" type="button" onClick={registerNow}>
                  Registrar entrega agora
                </button>
              )}
              {actualChanged && (
                <button className={order.deliveredAt ? "btn" : "btn-secondary"} type="button"
                  disabled={!actualValue}
                  onClick={() => void patch(order, { deliveredAt: actualValue }, "Data real da entrega atualizada.")}>
                  Salvar data e hora reais
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

function ManualOrderForm({ data, run, onDone }: {
  data: AdminData;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onDone: () => void;
}) {
  const activeProducts = data.products.filter((p) => p.active);
  const [form, setForm] = useState({
    customerName: "", customerPhone: "", channel: "whatsapp", deliveryDate: todayInSaoPaulo(),
    deliveryTime: "12:00", deliveryType: "retirada", address: "", notes: "",
    status: "recebido", paymentStatus: "pendente",
  });
  const [productId, setProductId] = useState(activeProducts[0]?.id || "");
  const [quantity, setQuantity] = useState(1);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [lines, setLines] = useState<{ productId: string | null; name: string; sizeLabel: string; quantity: number; unitPriceCents: number }[]>([]);

  function addLine() {
    if (customName.trim()) {
      setLines([...lines, { productId: null, name: customName.trim(), sizeLabel: "", quantity, unitPriceCents: centsFromReais(customPrice) }]);
      setCustomName(""); setCustomPrice("");
      return;
    }
    const product = activeProducts.find((p) => p.id === productId);
    if (!product) return;
    setLines([...lines, { productId: product.id, name: product.name, sizeLabel: product.sizeLabel, quantity, unitPriceCents: product.priceCents }]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!lines.length) return;
    await run(async () => {
      await api("/api/admin/orders", { method: "POST", body: JSON.stringify({ ...form, items: lines }) });
      onDone();
    }, "Pedido manual registrado.");
  }

  return (
    <form className="panel" onSubmit={submit} style={{ marginBottom: "1rem" }}>
      <h2>Novo pedido manual</h2>
      <div className="form-grid">
        <div className="field full"><label>Nome da cliente *</label><input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} required /></div>
        <div className="field full"><label>WhatsApp da cliente</label><input value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: maskPhone(e.target.value) })} placeholder="(11) 99999-9999" /></div>
        <div className="field"><label>Canal</label>
          <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
            <option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option>
            <option value="presencial">Presencial</option><option value="outro">Outro</option>
          </select>
        </div>
        <div className="field"><label>Data *</label><input type="date" value={form.deliveryDate} onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })} required /></div>
        <div className="field"><label>Horário</label><input type="time" value={form.deliveryTime} onChange={(e) => setForm({ ...form, deliveryTime: e.target.value })} /></div>
        <div className="field"><label>Tipo</label>
          <select value={form.deliveryType} onChange={(e) => setForm({ ...form, deliveryType: e.target.value })}>
            <option value="retirada">Retirada</option><option value="entrega">Entrega</option>
          </select>
        </div>
        {form.deliveryType === "entrega" && (
          <div className="field full"><label>Endereço</label><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
        )}
        <div className="field full"><label>Produto do cardápio</label>
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            {activeProducts.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatBRL(p.priceCents)}</option>)}
          </select>
        </div>
        <div className="field"><label>Quantidade</label>
          <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className="field full"><label>Ou item avulso</label><input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Nome do item" /></div>
        <div className="field"><label>Preço do item avulso (R$)</label><input inputMode="decimal" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} placeholder="0,00" /></div>
        <div className="field full"><label>Observações</label><textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
      </div>
      <div className="actions">
        <button className="btn-secondary" type="button" onClick={addLine}>Adicionar item</button>
      </div>
      {lines.map((line, index) => (
        <div className="cart-line" key={`${line.name}-${index}`}>
          <span>{line.quantity}× {line.name}</span>
          <span><strong>{formatBRL(line.quantity * line.unitPriceCents)}</strong>{" "}
            <button className="btn-ghost" type="button" onClick={() => setLines(lines.filter((_, i) => i !== index))}>remover</button></span>
        </div>
      ))}
      <button className="btn btn-wide" type="submit" disabled={!lines.length} style={{ marginTop: "1rem" }}>Salvar pedido</button>
    </form>
  );
}

function ProductsTab({ data, canAdmin, run, onOpenPhoto }: {
  data: AdminData; canAdmin: boolean;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [descriptionEditingId, setDescriptionEditingId] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState("");

  async function saveDescription(product: Product) {
    await run(async () => {
      await api(`/api/admin/products/${product.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          categoryId: product.categoryId,
          name: product.name,
          description: descriptionDraft.trim(),
          sizeLabel: product.sizeLabel,
          priceCents: product.priceCents,
          photoUrl: product.photoUrl,
          active: product.active,
          sortOrder: product.sortOrder,
        }),
      });
      setDescriptionEditingId(null);
    }, "Descrição atualizada.");
  }

  return (
    <section>
      <div className="toolbar-heading">
        <h2 className="section-title">Cardápio</h2>
        {canAdmin && <button className="btn" type="button" onClick={() => { setEditing(null); setShowForm(!showForm); }}>
          {showForm ? "Fechar" : "Novo produto"}</button>}
      </div>
      {!canAdmin && <p className="muted">Seu papel permite consultar o cardápio. Alterações exigem administrador ou proprietária.</p>}
      {showForm && canAdmin && (
        <ProductForm
          data={data}
          product={editing}
          run={run}
          onOpenPhoto={onOpenPhoto}
          onDone={() => { setShowForm(false); setEditing(null); }}
        />
      )}
      <div className="admin-grid">
        {data.products.map((product) => (
          <article className="product-card mini-product" key={product.id}>
            {product.photoUrl ? (
              <ZoomablePhoto
                className="mini-photo-button"
                badge={false}
                photo={{
                  src: product.photoUrl,
                  alt: product.name,
                  title: product.name,
                  subtitle: `${product.categoryName} · ${product.sizeLabel} · ${formatBRL(product.priceCents)}`,
                }}
                onOpen={onOpenPhoto}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={product.photoUrl} alt="" />
                <span className="zoom-badge compact" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                    strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8M11 8v6M8 11h6" />
                  </svg>
                  Ampliar
                </span>
              </ZoomablePhoto>
            ) : <div className="mini-placeholder">CM</div>}
            <div className="mini-product-content">
              <h3>{product.name}</h3>
              <p className="muted">{product.categoryName} · {product.sizeLabel} · {formatBRL(product.priceCents)}</p>
              <span className={`badge ${product.active ? "" : "warn"}`}>{product.active ? "Ativo" : "Inativo"}</span>

              <div className="description-block">
                <div className="description-label">
                  <span>Descrição</span>
                  {canAdmin && descriptionEditingId !== product.id && (
                    <button
                      className="btn-ghost"
                      type="button"
                      onClick={() => {
                        setDescriptionEditingId(product.id);
                        setDescriptionDraft(product.description);
                      }}
                    >
                      Editar descrição
                    </button>
                  )}
                </div>
                {descriptionEditingId === product.id ? (
                  <div className="inline-editor product-description-editor">
                    <div className="inline-editor-head">
                      <strong>Editar descrição</strong>
                      <span>{descriptionDraft.length}/1000</span>
                    </div>
                    <div className="field">
                      <label htmlFor={`product-description-${product.id}`}>Texto que aparece no cardápio</label>
                      <textarea
                        id={`product-description-${product.id}`}
                        value={descriptionDraft}
                        maxLength={1000}
                        autoFocus
                        onChange={(event) => setDescriptionDraft(event.target.value)}
                        placeholder="Descreva o sabor, os ingredientes principais e para quem serve."
                      />
                    </div>
                    <RichTextPreview text={descriptionDraft.trim() || "A prévia da descrição aparece aqui."} />
                    <div className="editor-actions">
                      <button className="btn-secondary" type="button" onClick={() => setDescriptionEditingId(null)}>
                        Cancelar
                      </button>
                      <button className="btn" type="button" onClick={() => void saveDescription(product)}>
                        Salvar descrição
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="description-text">{product.description || "Sem descrição cadastrada."}</p>
                )}
              </div>

              {canAdmin && (
                <div className="actions">
                  <button className="btn-secondary" type="button" onClick={() => { setEditing(product); setShowForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar produto</button>
                  <button className="btn-danger" type="button" onClick={() => {
                    if (confirm(`Excluir ${product.name}?`)) {
                      void run(async () => { await api(`/api/admin/products/${product.id}`, { method: "DELETE" }); }, "Produto excluído.");
                    }
                  }}>Excluir</button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ProductForm({ data, product, run, onDone, onOpenPhoto }: {
  data: AdminData; product: Product | null;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onDone: () => void;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const [form, setForm] = useState({
    categoryId: product?.categoryId || data.categories[0]?.id || "",
    name: product?.name || "", description: product?.description || "",
    sizeLabel: product?.sizeLabel || "", price: product ? reaisInput(product.priceCents) : "",
    photoUrl: product?.photoUrl || "", active: product?.active ?? true,
    sortOrder: product?.sortOrder || 0,
  });
  const [file, setFile] = useState<File | null>(null);
  const filePreviewPhoto = useMemo(
    () => (file ? URL.createObjectURL(file) : ""),
    [file],
  );
  useEffect(() => {
    return () => {
      if (filePreviewPhoto) URL.revokeObjectURL(filePreviewPhoto);
    };
  }, [filePreviewPhoto]);
  const previewPhoto = filePreviewPhoto || form.photoUrl.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      let photoUrl = form.photoUrl.trim() || null;
      if (file) {
        const body = new FormData();
        body.append("file", file);
        body.append("productName", form.name);
        const response = await fetch("/api/admin/upload-photo", { method: "POST", body });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || "Não foi possível enviar a foto.");
        photoUrl = payload.url;
      }
      const payload = {
        categoryId: form.categoryId, name: form.name, description: form.description,
        sizeLabel: form.sizeLabel, priceCents: centsFromReais(form.price),
        photoUrl, active: form.active, sortOrder: Number(form.sortOrder),
      };
      await api(product ? `/api/admin/products/${product.id}` : "/api/admin/products", {
        method: product ? "PATCH" : "POST", body: JSON.stringify(payload),
      });
      onDone();
    }, product ? "Produto atualizado." : "Produto criado.");
  }

  return (
    <form className="panel" onSubmit={submit} style={{ marginBottom: "1rem" }}>
      <h2>{product ? "Editar produto" : "Novo produto"}</h2>
      <div className="form-grid">
        <div className="field"><label>Nome *</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
        <div className="field"><label>Categoria *</label>
          <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field"><label>Tamanho / serve</label><input value={form.sizeLabel} onChange={(e) => setForm({ ...form, sizeLabel: e.target.value })} /></div>
        <div className="field"><label>Preço (R$) *</label><input inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></div>
        <div className="field full">
          <label htmlFor="product-form-description">Descrição do produto</label>
          <textarea
            id="product-form-description"
            value={form.description}
            maxLength={1000}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Descreva o sabor, os ingredientes principais e para quem serve."
          />
          <span className="char-count">{form.description.length}/1000</span>
        </div>
        <div className="field"><label>URL da foto</label><input value={form.photoUrl} onChange={(e) => setForm({ ...form, photoUrl: e.target.value })} placeholder="https://... ou /assets/..." /></div>
        <div className="field"><label>Ou enviar foto (JPG/PNG/WebP, até 5 MB)</label>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </div>
        <div className="field"><label>Ordem</label><input type="number" min="0" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} /></div>
        <div className="field"><label>Visibilidade</label>
          <select value={form.active ? "ativo" : "inativo"} onChange={(e) => setForm({ ...form, active: e.target.value === "ativo" })}>
            <option value="ativo">Ativo no cardápio</option><option value="inativo">Inativo</option>
          </select>
        </div>
      </div>

      <div className="product-form-preview">
        <div className="description-label"><span>Prévia</span><span>Toque na foto para ampliar</span></div>
        {previewPhoto && (
          <ZoomablePhoto
            className="product-photo-preview"
            photo={{
              src: previewPhoto,
              alt: form.name || "Foto do produto",
              title: form.name || "Novo produto",
              subtitle: form.sizeLabel,
            }}
            onOpen={onOpenPhoto}
          />
        )}
        <RichTextPreview
          className="caption-preview"
          text={[
            `✨ ${form.name || "Nome do produto"}`,
            form.description.trim() || "A descrição do produto aparece aqui.",
            [form.sizeLabel, form.price ? `R$ ${form.price}` : ""].filter(Boolean).join(" · "),
          ].filter(Boolean).join("\n\n")}
        />
      </div>

      <button className="btn btn-wide" type="submit" style={{ marginTop: "1rem" }}>Salvar produto</button>
    </form>
  );
}

function FinanceTab({ data }: { data: AdminData }) {
  const top = useMemo(() => {
    const counts = new Map<string, { quantity: number; totalCents: number }>();
    for (const order of data.orders.filter((o) => o.status !== "cancelado")) {
      for (const item of order.items) {
        const current = counts.get(item.name) || { quantity: 0, totalCents: 0 };
        current.quantity += item.quantity;
        current.totalCents += item.lineTotalCents;
        counts.set(item.name, current);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1].quantity - a[1].quantity).slice(0, 8);
  }, [data.orders]);

  return (
    <section>
      <h2 className="section-title">Finanças</h2>
      <p className="section-subtitle">Resumo simples do que entrou e do que falta receber.</p>
      <div className="stats-grid">
        <div className="stat"><strong>{formatBRL(data.finance.weekRevenueCents)}</strong><span>receita entregue na semana</span></div>
        <div className="stat"><strong>{formatBRL(data.finance.monthRevenueCents)}</strong><span>receita entregue no mês</span></div>
        <div className="stat"><strong>{formatBRL(data.finance.pendingCents)}</strong><span>{data.finance.pendingCount} pedido(s) aguardando pagamento</span></div>
        <div className="stat"><strong>{formatBRL(data.finance.averageTicketCents)}</strong><span>ticket médio entregue</span></div>
        <div className="stat"><strong>{data.finance.openCount}</strong><span>pedidos abertos</span></div>
        <div className="stat"><strong>{data.finance.deliveredCount}</strong><span>pedidos entregues</span></div>
      </div>
      <div className="panel">
        <h3>Itens mais pedidos</h3>
        {!top.length && <p className="muted">Ainda não há itens em pedidos.</p>}
        {top.map(([name, value]) => (
          <div className="cart-line" key={name}>
            <span>{name} · {value.quantity} un.</span><strong>{formatBRL(value.totalCents)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function ContentTab({ data, run, onOpenPhoto }: {
  data: AdminData;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const [editing, setEditing] = useState<ContentIdea | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [captionEditingId, setCaptionEditingId] = useState<string | null>(null);
  const [captionDraft, setCaptionDraft] = useState("");
  const [hashtagsDraft, setHashtagsDraft] = useState("");

  function linkedProduct(idea: ContentIdea) {
    return data.products.find((product) => product.id === idea.productId) || null;
  }

  async function saveIdea(idea: ContentIdea, caption: string, hashtags: string, success: string) {
    await run(async () => {
      await api(`/api/admin/ideas/${idea.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          productId: idea.productId,
          title: idea.title,
          caption: caption.trim(),
          hashtags: hashtags.trim(),
          status: idea.status,
          scheduledFor: idea.scheduledFor,
        }),
      });
      setCaptionEditingId(null);
    }, success);
  }

  function openCaptionEditor(idea: ContentIdea) {
    setCaptionEditingId(idea.id);
    setCaptionDraft(idea.caption);
    setHashtagsDraft(idea.hashtags);
  }

  function standardizeDraft(idea: ContentIdea) {
    const standard = buildStandardCaption({
      store: data.store,
      product: linkedProduct(idea),
      title: idea.title,
      caption: captionDraft,
      hashtags: hashtagsDraft,
    });
    setCaptionDraft(standard.caption);
    setHashtagsDraft(standard.hashtags);
  }

  async function copyIdea(idea: ContentIdea) {
    const text = captionForCopy(idea.caption, idea.hashtags);
    try {
      if (idea.photoUrl && navigator.share) {
        const response = await fetch(idea.photoUrl);
        const blob = await response.blob();
        const file = new File([blob], "cantinho-monteiro.jpg", { type: blob.type || "image/jpeg" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: idea.title, text, files: [file] });
          return;
        }
      }
      await navigator.clipboard.writeText(text);
      alert("Legenda padronizada copiada.");
    } catch {
      await navigator.clipboard.writeText(text).catch(() => undefined);
      alert("Legenda padronizada copiada.");
    }
  }

  return (
    <section>
      <div className="toolbar-heading">
        <h2 className="section-title">Conteúdo</h2>
        <button className="btn-secondary" type="button" onClick={() => void run(async () => {
          await api("/api/admin/ideas/generate-week", { method: "POST", body: "{}" });
        }, "Semana de conteúdo gerada com legendas padronizadas.")}>Gerar semana</button>
        <button className="btn" type="button" onClick={() => { setEditing(null); setShowForm(!showForm); }}>{showForm ? "Fechar" : "Nova ideia"}</button>
      </div>
      {showForm && (
        <IdeaForm
          data={data}
          idea={editing}
          run={run}
          onDone={() => { setShowForm(false); setEditing(null); }}
        />
      )}
      <div className="card-list">
        {!data.ideas.length && <div className="panel">Nenhuma ideia ainda. Gere uma semana a partir do cardápio.</div>}
        {data.ideas.map((idea) => {
          const product = linkedProduct(idea);
          const isEditingCaption = captionEditingId === idea.id;
          return (
            <article className="idea-card" key={idea.id}>
              <div className="card-head">
                <div>
                  <h3>{idea.title}</h3>
                  <p className="muted">{idea.scheduledFor ? formatDateBR(idea.scheduledFor) : "Sem data"} · {idea.productName || "Sem produto vinculado"}</p>
                </div>
                <span className="badge">{idea.status}</span>
              </div>

              {idea.photoUrl && (
                <ZoomablePhoto
                  className="idea-photo-button"
                  photo={{
                    src: idea.photoUrl,
                    alt: idea.productName || idea.title,
                    title: idea.title,
                    subtitle: idea.productName || undefined,
                  }}
                  onOpen={onOpenPhoto}
                />
              )}

              <div className="description-block">
                <div className="description-label">
                  <span>Descrição / legenda</span>
                  {!isEditingCaption && (
                    <button className="btn-ghost" type="button" onClick={() => openCaptionEditor(idea)}>
                      Editar descrição
                    </button>
                  )}
                </div>

                {isEditingCaption ? (
                  <div className="inline-editor">
                    <div className="inline-editor-head">
                      <strong>Editar descrição</strong>
                      <span>{captionDraft.length}/3000</span>
                    </div>
                    <div className="field">
                      <label htmlFor={`idea-caption-${idea.id}`}>Legenda</label>
                      <textarea
                        id={`idea-caption-${idea.id}`}
                        value={captionDraft}
                        maxLength={3000}
                        autoFocus
                        onChange={(event) => setCaptionDraft(event.target.value)}
                        placeholder="Escreva a legenda do post..."
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`idea-hashtags-${idea.id}`}>Hashtags</label>
                      <textarea
                        id={`idea-hashtags-${idea.id}`}
                        value={hashtagsDraft}
                        maxLength={1000}
                        rows={2}
                        onChange={(event) => setHashtagsDraft(event.target.value)}
                        placeholder="#CantinhoMonteiro #ComidaCaseira"
                      />
                      <span className="char-count">{hashtagsDraft.length}/1000</span>
                    </div>
                    <div>
                      <div className="description-label"><span>Prévia profissional</span></div>
                      <RichTextPreview text={captionForCopy(captionDraft, hashtagsDraft)} />
                    </div>
                    <div className="editor-actions">
                      <button className="btn-secondary wide" type="button" onClick={() => standardizeDraft(idea)}>
                        Padronizar legenda
                      </button>
                      <button className="btn-secondary" type="button" onClick={() => setCaptionEditingId(null)}>
                        Cancelar
                      </button>
                      <button
                        className="btn"
                        type="button"
                        onClick={() => void saveIdea(idea, captionDraft, hashtagsDraft, "Descrição atualizada.")}
                      >
                        Salvar descrição
                      </button>
                    </div>
                  </div>
                ) : (
                  <RichTextPreview
                    className="caption-preview"
                    text={captionForCopy(idea.caption, idea.hashtags)}
                  />
                )}
              </div>

              <div className="idea-actions">
                <button
                  className="btn edit-description-action"
                  type="button"
                  onClick={() => isEditingCaption ? setCaptionEditingId(null) : openCaptionEditor(idea)}
                >
                  {isEditingCaption ? "Fechar edição" : "Editar descrição"}
                </button>
                <button className="btn-secondary" type="button" onClick={() => void copyIdea(idea)}>
                  Copiar legenda
                </button>
                {idea.photoUrl && (
                  <button
                    className="btn-secondary"
                    type="button"
                    onClick={() => onOpenPhoto({
                      src: idea.photoUrl!,
                      alt: idea.productName || idea.title,
                      title: idea.title,
                      subtitle: idea.productName || undefined,
                    })}
                  >
                    Ampliar foto
                  </button>
                )}
                <button
                  className="btn-secondary"
                  type="button"
                  onClick={() => {
                    const standard = standardizeIdeaCaption(idea, product, data.store);
                    void saveIdea(idea, standard.caption, standard.hashtags, "Legenda padronizada.");
                  }}
                >
                  Padronizar legenda
                </button>
                <button
                  className="btn-secondary"
                  type="button"
                  onClick={() => { setEditing(idea); setShowForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                >
                  Editar ideia
                </button>
                <button className="btn-danger" type="button" onClick={() => {
                  if (confirm("Excluir esta ideia?")) void run(async () => {
                    await api(`/api/admin/ideas/${idea.id}`, { method: "DELETE" });
                  }, "Ideia excluída.");
                }}>Excluir</button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function IdeaForm({ data, idea, run, onDone }: {
  data: AdminData; idea: ContentIdea | null;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    productId: idea?.productId || "", title: idea?.title || "", caption: idea?.caption || "",
    hashtags: idea?.hashtags || "#CantinhoMonteiro #ComidaCaseira #Encomendas #SaborCaseiro",
    status: idea?.status || "ideia", scheduledFor: idea?.scheduledFor || "",
  });

  function standardize() {
    const product = data.products.find((item) => item.id === form.productId) || null;
    const standard = buildStandardCaption({
      store: data.store,
      product,
      title: form.title || product?.name || data.store.name,
      caption: form.caption,
      hashtags: form.hashtags,
    });
    setForm((current) => ({
      ...current,
      title: current.title || product?.name || current.title,
      caption: standard.caption,
      hashtags: standard.hashtags,
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await api(idea ? `/api/admin/ideas/${idea.id}` : "/api/admin/ideas", {
        method: idea ? "PATCH" : "POST",
        body: JSON.stringify({ ...form, productId: form.productId || null, scheduledFor: form.scheduledFor || null }),
      });
      onDone();
    }, idea ? "Ideia atualizada." : "Ideia criada.");
  }

  return (
    <form className="panel" onSubmit={submit} style={{ marginBottom: "1rem" }}>
      <h2>{idea ? "Editar ideia" : "Nova ideia"}</h2>
      <div className="form-grid">
        <div className="field"><label>Título *</label><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
        <div className="field"><label>Produto vinculado</label>
          <select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
            <option value="">Nenhum</option>
            {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="field full">
          <label htmlFor="idea-form-caption">Descrição / legenda</label>
          <textarea
            id="idea-form-caption"
            value={form.caption}
            maxLength={3000}
            onChange={(e) => setForm({ ...form, caption: e.target.value })}
            placeholder="Escreva a legenda ou toque em Padronizar legenda."
          />
          <span className="char-count">{form.caption.length}/3000</span>
        </div>
        <div className="field full">
          <label htmlFor="idea-form-hashtags">Hashtags</label>
          <textarea
            id="idea-form-hashtags"
            value={form.hashtags}
            maxLength={1000}
            rows={2}
            onChange={(e) => setForm({ ...form, hashtags: e.target.value })}
          />
          <span className="char-count">{form.hashtags.length}/1000</span>
        </div>
        <div className="field"><label>Status</label>
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ContentIdea["status"] })}>
            <option value="ideia">Ideia</option><option value="agendado">Agendado</option><option value="postado">Postado</option>
          </select>
        </div>
        <div className="field"><label>Data</label><input type="date" value={form.scheduledFor} onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })} /></div>
      </div>

      <div className="product-form-preview">
        <div className="description-label"><span>Prévia profissional</span></div>
        <RichTextPreview text={captionForCopy(form.caption, form.hashtags)} />
      </div>

      <div className="editor-actions" style={{ marginTop: "1rem" }}>
        <button className="btn-secondary" type="button" onClick={standardize}>Padronizar legenda</button>
        <button className="btn" type="submit">Salvar ideia</button>
      </div>
    </form>
  );
}

interface OrderImportResult {
  imported: number;
  skipped: number;
  total: number;
  errors: { index: number | null; externalId: string | null; message: string }[];
}

function OrderTransferPanel({ run }: {
  run: (action: () => Promise<void>, success: string) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [result, setResult] = useState<OrderImportResult | null>(null);
  const [exportNotice, setExportNotice] = useState("");
  const [busy, setBusy] = useState<"import" | "export" | null>(null);

  async function importFile() {
    if (!file) return;
    setBusy("import");
    setResult(null);
    try {
      await run(async () => {
        if (file.size > 2_000_000) {
          throw new Error("Arquivo grande demais; o limite é 2 MB.");
        }
        const text = await file.text();
        try {
          JSON.parse(text);
        } catch {
          throw new Error("Arquivo não contém JSON válido.");
        }
        const payload = await api<OrderImportResult & { ok: true }>("/api/admin/orders/transfer", {
          method: "POST",
          body: text,
        });
        setResult(payload);
        setFile(null);
        setFileInputKey((value) => value + 1);
      }, "Importação processada. Veja o resumo no painel de backup.");
    } finally {
      setBusy(null);
    }
  }

  async function exportFile() {
    setBusy("export");
    setExportNotice("");
    try {
      await run(async () => {
        const response = await fetch("/api/admin/orders/transfer", { cache: "no-store" });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.message || "Não foi possível exportar os pedidos.");
        }
        const blob = await response.blob();
        const backup = JSON.parse(await blob.text()) as { count?: number; truncated?: boolean };
        setExportNotice(
          backup.truncated
            ? `Backup baixado com ${backup.count ?? 0} pedidos, mas há mais pedidos no banco; o arquivo está marcado como truncado.`
            : `Backup baixado com ${backup.count ?? 0} pedido(s).`,
        );
        const disposition = response.headers.get("content-disposition") || "";
        const filename = disposition.match(/filename="([^"]+)"/)?.[1]
          || `cantinho-pedidos-${new Date().toISOString().slice(0, 10)}.json`;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
      }, "Backup de pedidos exportado. Guarde o arquivo em local seguro.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel">
      <h2>Backup e importação de pedidos</h2>
      <p className="muted">
        Exporte um JSON com os pedidos atuais ou importe um arquivo no mesmo formato
        (array de pedidos ou objeto com <code>orders[]</code>). A importação é
        idempotente: pedidos já existentes são ignorados, sem duplicar.
      </p>
      <p className="muted">
        O arquivo pode conter telefones e endereços. Guarde em local seguro e
        nunca envie para o Git ou compartilhe publicamente.
      </p>
      <div className="actions">
        <button
          className="btn-secondary"
          type="button"
          disabled={busy !== null}
          onClick={() => void exportFile()}
        >
          {busy === "export" ? "Exportando..." : "Exportar pedidos (JSON)"}
        </button>
      </div>
      <div className="field" style={{ marginTop: "1rem" }}>
        <label htmlFor="order-import-file">Arquivo JSON para importar (máx. 2 MB)</label>
        <input
          key={fileInputKey}
          id="order-import-file"
          type="file"
          accept="application/json,.json"
          disabled={busy !== null}
          onChange={(event) => {
            setFile(event.target.files?.[0] || null);
            setResult(null);
          }}
        />
      </div>
      <button
        className="btn btn-wide"
        type="button"
        style={{ marginTop: "1rem" }}
        disabled={!file || busy !== null}
        onClick={() => void importFile()}
      >
        {busy === "import" ? "Importando..." : "Importar pedidos"}
      </button>
      {exportNotice && (
        <div className="success-box" role="status" style={{ marginTop: "1rem" }}>
          {exportNotice}
        </div>
      )}
      {result && (
        <div className="success-box" role="status" style={{ marginTop: "1rem" }}>
          <strong>Resumo da importação</strong><br />
          {result.imported} importado(s) · {result.skipped} ignorado(s)/duplicado(s) ·{" "}
          {result.errors.length} erro(s) · {result.total} no arquivo.
          {result.errors.length > 0 && (
            <ul>
              {result.errors.slice(0, 20).map((error, index) => (
                <li key={`${error.index ?? "db"}-${error.externalId ?? ""}-${index}`}>
                  {error.index === null ? "Banco de dados" : `Pedido ${error.index + 1}`}: {error.message}
                </li>
              ))}
            </ul>
          )}
          {result.errors.length > 20 && <p>Mostrando os primeiros 20 erros.</p>}
        </div>
      )}
    </div>
  );
}

function StoreTab({ data, canAdmin, run, onOpenPhoto }: {
  data: AdminData; canAdmin: boolean;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const [store, setStore] = useState({
    name: data.store.name, tagline: data.store.tagline, slogan: data.store.slogan,
    ownerName: data.store.ownerName, whatsappPhone: maskPhone(data.store.whatsappPhone),
    whatsappDisplay: data.store.whatsappDisplay, instagram: data.store.instagram,
    notice: data.store.notice, paymentMethod: data.store.paymentMethod,
    logoUrl: data.store.logoUrl || "",
  });
  const [member, setMember] = useState({ email: "", role: "staff" as Role, active: true });
  const siteUrl = typeof window !== "undefined" ? window.location.origin : "";

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    alert("Link copiado.");
  }

  return (
    <section className="admin-grid">
      <div className="panel">
        <h2>Links</h2>
        <p><strong>Cardápio público</strong><br /><a className="link-url" href={`${siteUrl}/`} target="_blank" rel="noreferrer">{siteUrl}/</a></p>
        <button className="btn-secondary" type="button" onClick={() => void copy(`${siteUrl}/`)}>Copiar link do cardápio</button>
        <p style={{ marginTop: "1.2rem" }}><strong>Gestão da família</strong><br /><a className="link-url" href={`${siteUrl}/gestao`} target="_blank" rel="noreferrer">{siteUrl}/gestao</a></p>
        <button className="btn-secondary" type="button" onClick={() => void copy(`${siteUrl}/gestao`)}>Copiar link da gestão</button>
        <p className="muted">Envie o link da gestão só para quem vai gerir. Cada pessoa entra com o próprio email e senha.</p>
      </div>

      <form className="panel" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api("/api/admin/store", { method: "PUT", body: JSON.stringify({ ...store, logoUrl: store.logoUrl || null }) });
        }, "Configurações da loja salvas.");
      }}>
        <h2>Loja</h2>
        <div className="form-grid">
          <div className="field"><label>Nome</label><input disabled={!canAdmin} value={store.name} onChange={(e) => setStore({ ...store, name: e.target.value })} /></div>
          <div className="field"><label>Quem atende</label><input disabled={!canAdmin} value={store.ownerName} onChange={(e) => setStore({ ...store, ownerName: e.target.value })} /></div>
          <div className="field"><label>Chamada</label><input disabled={!canAdmin} value={store.tagline} onChange={(e) => setStore({ ...store, tagline: e.target.value })} /></div>
          <div className="field"><label>Slogan</label><input disabled={!canAdmin} value={store.slogan} onChange={(e) => setStore({ ...store, slogan: e.target.value })} /></div>
          <div className="field"><label>WhatsApp da loja</label><input disabled={!canAdmin} value={store.whatsappPhone} onChange={(e) => setStore({ ...store, whatsappPhone: maskPhone(e.target.value) })} /></div>
          <div className="field"><label>WhatsApp exibido</label><input disabled={!canAdmin} value={store.whatsappDisplay} onChange={(e) => setStore({ ...store, whatsappDisplay: e.target.value })} /></div>
          <div className="field"><label>Instagram</label><input disabled={!canAdmin} value={store.instagram} onChange={(e) => setStore({ ...store, instagram: e.target.value })} placeholder="@cantinhomonteiro" /></div>
          <div className="field"><label>Pagamento padrão</label><input disabled={!canAdmin} value={store.paymentMethod} onChange={(e) => setStore({ ...store, paymentMethod: e.target.value })} /></div>
          <div className="field full"><label>Aviso</label><input disabled={!canAdmin} value={store.notice} onChange={(e) => setStore({ ...store, notice: e.target.value })} /></div>
          <div className="field full"><label>URL do logo</label><input disabled={!canAdmin} value={store.logoUrl} onChange={(e) => setStore({ ...store, logoUrl: e.target.value })} /></div>
        </div>
        <div className="product-form-preview">
          <div className="description-label"><span>Logo</span><span>Toque para ampliar</span></div>
          <ZoomablePhoto
            className="auth-logo-button"
            badge={false}
            photo={{
              src: store.logoUrl || "/assets/logo.jpg",
              alt: `Logo ${store.name}`,
              title: store.name,
              subtitle: store.slogan,
            }}
            onOpen={onOpenPhoto}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={store.logoUrl || "/assets/logo.jpg"} alt="" />
          </ZoomablePhoto>
        </div>
        {canAdmin && <button className="btn btn-wide" type="submit" style={{ marginTop: "1rem" }}>Salvar loja</button>}
      </form>

      <div className="panel">
        <h2>Equipe</h2>
        <p className="muted">Adicione o email da pessoa e o papel. Depois ela cria a conta em /gestao com o mesmo email e já entra autorizada.</p>
        {canAdmin && (
          <form onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await api("/api/admin/members", { method: "POST", body: JSON.stringify(member) });
              setMember({ email: "", role: "staff", active: true });
            }, "Pessoa adicionada à equipe.");
          }}>
            <div className="form-grid">
              <div className="field full"><label>Email</label><input type="email" value={member.email} onChange={(e) => setMember({ ...member, email: e.target.value })} required /></div>
              <div className="field"><label>Papel</label>
                <select value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value as Role })}>
                  <option value="staff">Equipe</option>
                  <option value="admin">Administrador</option>
                  {data.member.role === "owner" && <option value="owner">Proprietária</option>}
                </select>
              </div>
            </div>
            <button className="btn btn-wide" type="submit" style={{ marginTop: "1rem" }}>Adicionar à equipe</button>
          </form>
        )}
        <div className="card-list" style={{ marginTop: "1rem" }}>
          {data.members.map((item) => (
            <div className="cart-line member-row" key={item.id}>
              <span>{item.email}<br /><small className="muted">{roleLabels[item.role]} · {item.active ? "ativo" : "inativo"}{item.authUserId ? " · conta vinculada" : " · aguardando cadastro"}</small></span>
              {canAdmin && item.id !== data.member.id && (
                <span className="member-actions">
                  <select value={item.role} aria-label={`Papel de ${item.email}`} onChange={(e) => void run(async () => {
                    await api(`/api/admin/members/${item.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({ email: item.email, role: e.target.value, active: item.active }),
                    });
                  }, "Papel atualizado.")}>
                    <option value="staff">Equipe</option><option value="admin">Administrador</option>
                    {data.member.role === "owner" && <option value="owner">Proprietária</option>}
                  </select>
                  {item.active && (
                    <button className="btn-danger" type="button" onClick={() => {
                      if (confirm(`Remover acesso de ${item.email}?`)) void run(async () => {
                        await api(`/api/admin/members/${item.id}`, { method: "DELETE" });
                      }, "Acesso removido.");
                    }}>Remover</button>
                  )}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      {canAdmin && <OrderTransferPanel run={run} />}
    </section>
  );
}
