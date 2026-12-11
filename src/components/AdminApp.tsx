"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { addDays, dateTimeLocalInSaoPaulo, formatBRL, formatDateBR, formatDateTimeBR, todayInSaoPaulo } from "@/lib/format";
import { paymentMessage, statusMessage, whatsappUrl } from "@/lib/messages";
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
        <Link className="brand-mini" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={data.store.logoUrl || "/assets/logo.jpg"} alt="" />
          {data.store.name} · Gestão
        </Link>
        <div className="actions" style={{ marginTop: 0 }}>
          <span className="badge">{data.user.email} · {roleLabels[data.member.role]}</span>
          <Link className="btn-secondary" href="/" target="_blank" rel="noreferrer">Ver cardápio</Link>
          <button className="btn-ghost" type="button" onClick={async () => { await authClient.signOut(); await load(); }}>Sair</button>
        </div>
      </header>

      <nav className="tabs" aria-label="Áreas da gestão">
        {([
          ["pedidos", "Pedidos"], ["cardapio", "Cardápio"], ["financas", "Finanças"],
          ["conteudo", "Conteúdo"], ["loja", "Loja e equipe"],
        ] as [Tab, string][]).map(([value, label]) => (
          <button key={value} type="button" className={tab === value ? "active" : ""} onClick={() => setTab(value)}>{label}</button>
        ))}
      </nav>

      {notice && <div className="success-box" role="status">{notice}</div>}
      {error && <div className="error-box" role="alert">{error}</div>}

      {tab === "pedidos" && <OrdersTab data={data} run={run} />}
      {tab === "cardapio" && <ProductsTab data={data} canAdmin={canAdmin} run={run} />}
      {tab === "financas" && <FinanceTab data={data} />}
      {tab === "conteudo" && <ContentTab data={data} run={run} />}
      {tab === "loja" && <StoreTab data={data} canAdmin={canAdmin} run={run} />}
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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logo.jpg" alt="Cantinho Monteiro" />
        <h1 style={{ fontSize: "2.2rem" }}>Gestão Cantinho Monteiro</h1>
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
      <div className="stats-grid">
        <div className="stat"><strong>{reminders.today.length}</strong><span>para hoje</span></div>
        <div className="stat"><strong>{reminders.tomorrow.length}</strong><span>para amanhã</span></div>
        <div className="stat"><strong>{reminders.overdue.length}</strong><span>abertos de dias anteriores</span></div>
        <div className="stat"><strong>{reminders.pending.length}</strong><span>aguardando pagamento</span></div>
      </div>

      <div className="toolbar">
        <input className="search-input" placeholder="Buscar cliente, WhatsApp ou item" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por status">
          <option value="todos">Todos os status</option>
          {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <button className="btn" type="button" onClick={() => setShowForm(!showForm)}>{showForm ? "Fechar formulário" : "Novo pedido manual"}</button>
      </div>

      {showForm && <ManualOrderForm data={data} run={run} onDone={() => setShowForm(false)} />}

      <div className="card-list">
        {!filtered.length && <div className="panel">Nenhum pedido encontrado.</div>}
        {filtered.map((order) => (
          <article className="order-card" key={order.id}>
            <div className="card-head">
              <div>
                <h3>{order.customerName}</h3>
                <p className="muted">
                  {order.customerPhone ? maskPhone(order.customerPhone) : "Sem WhatsApp"} · {order.channel}
                </p>
                <p className="order-schedule-summary">
                  <strong>Programado:</strong> {order.deliveryType} em {formatDateBR(order.deliveryDate)}{order.deliveryTime ? ` às ${order.deliveryTime}` : ""}
                  {order.status === "entregue" && order.deliveredAt && (
                    <><br /><strong>Entregue em:</strong> {formatDateTimeBR(order.deliveredAt)}</>
                  )}
                </p>
              </div>
              <div>
                <span className="badge">{statusLabels[order.status]}</span>{" "}
                <span className={`badge ${order.paymentStatus === "pago" ? "" : "warn"}`}>{paymentLabels[order.paymentStatus]}</span>
              </div>
            </div>
            {order.items.map((item) => (
              <div className="cart-line" key={item.id}>
                <span>{item.quantity}× {item.name}{item.sizeLabel ? ` (${item.sizeLabel})` : ""}</span>
                <strong>{formatBRL(item.lineTotalCents)}</strong>
              </div>
            ))}
            <div className="total-line"><span>Total</span><span>{formatBRL(order.totalCents)}</span></div>
            {order.address && <p><strong>Endereço:</strong> {order.address}</p>}
            {order.notes && <p><strong>Observações:</strong> {order.notes}</p>}
            <OrderScheduleEditor key={`${order.id}-${order.status}-${order.deliveryDate}-${order.deliveryTime}-${order.deliveryType}-${order.address}-${order.deliveredAt || ""}`} order={order} patch={patch} />
            <div className="actions">
              <select value={order.status} aria-label="Status do pedido"
                onChange={(e) => void patch(order, { status: e.target.value as Order["status"] })}>
                {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={order.paymentStatus} aria-label="Pagamento do pedido"
                onChange={(e) => void patch(order, { paymentStatus: e.target.value as Order["paymentStatus"] })}>
                {Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {order.customerPhone && (
                <>
                  <a className="btn-secondary" target="_blank" rel="noreferrer"
                    href={whatsappUrl(order.customerPhone, statusMessage(order, data.store))}>Avisar status no WhatsApp</a>
                  {order.paymentStatus !== "pago" && (
                    <a className="btn-secondary" target="_blank" rel="noreferrer"
                      href={whatsappUrl(order.customerPhone, paymentMessage(order, data.store))}>Lembrar pagamento Pix</a>
                  )}
                </>
              )}
            </div>
            <details style={{ marginTop: ".8rem" }}>
              <summary>Ver mensagens prontas</summary>
              <pre className="message-preview">{statusMessage(order, data.store)}</pre>
              {order.paymentStatus !== "pago" && <pre className="message-preview">{paymentMessage(order, data.store)}</pre>}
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
  const [deliveredAt, setDeliveredAt] = useState(dateTimeLocalInSaoPaulo(order.deliveredAt));

  const scheduleChanged = deliveryDate !== order.deliveryDate
    || deliveryTime !== order.deliveryTime
    || deliveryType !== order.deliveryType
    || address !== order.address;
  const actualChanged = deliveredAt !== dateTimeLocalInSaoPaulo(order.deliveredAt);
  const scheduleInvalid = !deliveryDate || (deliveryType === "entrega" && address.trim().length < 8);

  return (
    <div className="schedule-editor">
      <div className="schedule-editor-head">
        <strong>Data e horário</strong>
        <span>Programado é a previsão; entregue em é o que aconteceu de verdade.</span>
      </div>
      <div className="schedule-grid">
        <div className="field">
          <label htmlFor={`scheduled-date-${order.id}`}>Data programada</label>
          <input id={`scheduled-date-${order.id}`} type="date" value={deliveryDate}
            onChange={(e) => setDeliveryDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`scheduled-time-${order.id}`}>Horário programado</label>
          <input id={`scheduled-time-${order.id}`} type="time" value={deliveryTime}
            onChange={(e) => setDeliveryTime(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`delivery-type-${order.id}`}>Tipo</label>
          <select id={`delivery-type-${order.id}`} value={deliveryType}
            onChange={(e) => setDeliveryType(e.target.value as Order["deliveryType"])}>
            <option value="retirada">Retirada</option>
            <option value="entrega">Entrega</option>
          </select>
        </div>
        {deliveryType === "entrega" && (
          <div className="field schedule-address">
            <label htmlFor={`delivery-address-${order.id}`}>Endereço</label>
            <input id={`delivery-address-${order.id}`} value={address}
              onChange={(e) => setAddress(e.target.value)} placeholder="Endereço completo" />
          </div>
        )}
      </div>
      <div className="actions">
        <button className="btn-secondary" type="button" disabled={!scheduleChanged || scheduleInvalid}
          onClick={() => void patch(order, { deliveryDate, deliveryTime, deliveryType, address }, "Programação atualizada.")}>
          Salvar programação
        </button>
      </div>
      {order.status === "entregue" && (
        <div className="actual-delivery-editor">
          <div className="field">
            <label htmlFor={`delivered-at-${order.id}`}>Entregue em (data e hora reais)</label>
            <input id={`delivered-at-${order.id}`} type="datetime-local" value={deliveredAt}
              onChange={(e) => setDeliveredAt(e.target.value)} />
          </div>
          <button className="btn-secondary" type="button" disabled={!actualChanged || !deliveredAt}
            onClick={() => void patch(order, { deliveredAt }, "Data real da entrega atualizada.")}>
            Salvar entrega real
          </button>
        </div>
      )}
    </div>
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
        <div className="field"><label>Nome da cliente *</label><input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} required /></div>
        <div className="field"><label>WhatsApp da cliente</label><input value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: maskPhone(e.target.value) })} placeholder="(11) 99999-9999" /></div>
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
        <div className="field"><label>Produto do cardápio</label>
          <select value={productId} onChange={(e) => setProductId(e.target.value)}>
            {activeProducts.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatBRL(p.priceCents)}</option>)}
          </select>
        </div>
        <div className="field"><label>Quantidade</label>
          <select value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className="field"><label>Ou item avulso</label><input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Nome do item" /></div>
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

function ProductsTab({ data, canAdmin, run }: {
  data: AdminData; canAdmin: boolean;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  return (
    <section>
      <div className="toolbar">
        <h2 style={{ margin: 0, flex: 1 }}>Cardápio</h2>
        {canAdmin && <button className="btn" type="button" onClick={() => { setEditing(null); setShowForm(!showForm); }}>
          {showForm ? "Fechar" : "Novo produto"}</button>}
      </div>
      {!canAdmin && <p className="muted">Seu papel permite consultar o cardápio. Alterações exigem administrador ou proprietária.</p>}
      {showForm && canAdmin && (
        <ProductForm data={data} product={editing} run={run} onDone={() => { setShowForm(false); setEditing(null); }} />
      )}
      <div className="admin-grid">
        {data.products.map((product) => (
          <article className="product-card mini-product" key={product.id}>
            {product.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={product.photoUrl} alt="" />
            ) : <div className="mini-placeholder">CM</div>}
            <div>
              <h3>{product.name}</h3>
              <p className="muted">{product.categoryName} · {product.sizeLabel} · {formatBRL(product.priceCents)}</p>
              <span className={`badge ${product.active ? "" : "warn"}`}>{product.active ? "Ativo" : "Inativo"}</span>
              {canAdmin && (
                <div className="actions">
                  <button className="btn-secondary" type="button" onClick={() => { setEditing(product); setShowForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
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

function ProductForm({ data, product, run, onDone }: {
  data: AdminData; product: Product | null;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    categoryId: product?.categoryId || data.categories[0]?.id || "",
    name: product?.name || "", description: product?.description || "",
    sizeLabel: product?.sizeLabel || "", price: product ? reaisInput(product.priceCents) : "",
    photoUrl: product?.photoUrl || "", active: product?.active ?? true,
    sortOrder: product?.sortOrder || 0,
  });
  const [file, setFile] = useState<File | null>(null);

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
        <div className="field full"><label>Descrição</label><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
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
      <h2>Finanças</h2>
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

function ContentTab({ data, run }: {
  data: AdminData;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<ContentIdea | null>(null);
  const [showForm, setShowForm] = useState(false);

  async function copyIdea(idea: ContentIdea) {
    const text = `${idea.caption}\n\n${idea.hashtags}`.trim();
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
      alert("Legenda copiada. A foto pode ser aberta pelo botão Ver foto.");
    } catch {
      await navigator.clipboard.writeText(text).catch(() => undefined);
      alert("Legenda copiada.");
    }
  }

  return (
    <section>
      <div className="toolbar">
        <h2 style={{ margin: 0, flex: 1 }}>Conteúdo para Instagram</h2>
        <button className="btn-secondary" type="button" onClick={() => void run(async () => {
          await api("/api/admin/ideas/generate-week", { method: "POST", body: "{}" });
        }, "Semana de conteúdo gerada.")}>Gerar semana</button>
        <button className="btn" type="button" onClick={() => { setEditing(null); setShowForm(!showForm); }}>{showForm ? "Fechar" : "Nova ideia"}</button>
      </div>
      {showForm && <IdeaForm data={data} idea={editing} run={run} onDone={() => { setShowForm(false); setEditing(null); }} />}
      <div className="card-list">
        {!data.ideas.length && <div className="panel">Nenhuma ideia ainda. Gere uma semana a partir do cardápio.</div>}
        {data.ideas.map((idea) => (
          <article className="idea-card" key={idea.id}>
            <div className="card-head">
              <div>
                <h3>{idea.title}</h3>
                <p className="muted">{idea.scheduledFor ? formatDateBR(idea.scheduledFor) : "Sem data"} · {idea.productName || "Sem produto vinculado"}</p>
              </div>
              <span className="badge">{idea.status}</span>
            </div>
            {idea.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={idea.photoUrl} alt="" style={{ width: "100%", maxHeight: 320, objectFit: "cover", borderRadius: 16 }} />
            )}
            <p style={{ whiteSpace: "pre-wrap" }}>{idea.caption}</p>
            <p className="muted">{idea.hashtags}</p>
            <div className="actions">
              <button className="btn-secondary" type="button" onClick={() => void copyIdea(idea)}>Copiar foto + legenda</button>
              {idea.photoUrl && <a className="btn-secondary" href={idea.photoUrl} target="_blank" rel="noreferrer">Ver foto</a>}
              <button className="btn-secondary" type="button" onClick={() => { setEditing(idea); setShowForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
              <button className="btn-danger" type="button" onClick={() => {
                if (confirm("Excluir esta ideia?")) void run(async () => {
                  await api(`/api/admin/ideas/${idea.id}`, { method: "DELETE" });
                }, "Ideia excluída.");
              }}>Excluir</button>
            </div>
          </article>
        ))}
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
    hashtags: idea?.hashtags || "#CantinhoMonteiro #ComidaCaseira #Encomendas",
    status: idea?.status || "ideia", scheduledFor: idea?.scheduledFor || "",
  });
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
        <div className="field full"><label>Legenda</label><textarea value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} /></div>
        <div className="field full"><label>Hashtags</label><input value={form.hashtags} onChange={(e) => setForm({ ...form, hashtags: e.target.value })} /></div>
        <div className="field"><label>Status</label>
          <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ContentIdea["status"] })}>
            <option value="ideia">Ideia</option><option value="agendado">Agendado</option><option value="postado">Postado</option>
          </select>
        </div>
        <div className="field"><label>Data</label><input type="date" value={form.scheduledFor} onChange={(e) => setForm({ ...form, scheduledFor: e.target.value })} /></div>
      </div>
      <button className="btn btn-wide" type="submit" style={{ marginTop: "1rem" }}>Salvar ideia</button>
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

function StoreTab({ data, canAdmin, run }: {
  data: AdminData; canAdmin: boolean;
  run: (action: () => Promise<void>, success: string) => Promise<void>;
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
        <p><strong>Cardápio público</strong><br /><a href={`${siteUrl}/`} target="_blank" rel="noreferrer">{siteUrl}/</a></p>
        <button className="btn-secondary" type="button" onClick={() => void copy(`${siteUrl}/`)}>Copiar link do cardápio</button>
        <p style={{ marginTop: "1.2rem" }}><strong>Gestão da família</strong><br /><a href={`${siteUrl}/gestao`} target="_blank" rel="noreferrer">{siteUrl}/gestao</a></p>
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
              <div className="field"><label>Email</label><input type="email" value={member.email} onChange={(e) => setMember({ ...member, email: e.target.value })} required /></div>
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
            <div className="cart-line" key={item.id}>
              <span>{item.email}<br /><small className="muted">{roleLabels[item.role]} · {item.active ? "ativo" : "inativo"}{item.authUserId ? " · conta vinculada" : " · aguardando cadastro"}</small></span>
              {canAdmin && item.id !== data.member.id && (
                <span className="actions" style={{ marginTop: 0 }}>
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
