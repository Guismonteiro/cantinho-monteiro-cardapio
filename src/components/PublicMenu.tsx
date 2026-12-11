"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { formatBRL, formatDateBR, todayInSaoPaulo } from "@/lib/format";
import { isValidBrazilianPhone, maskPhone } from "@/lib/validation";
import type { Catalog, Order } from "@/lib/types";
import {
  PhotoLightbox,
  ZoomablePhoto,
  type LightboxPhoto,
} from "@/components/PhotoLightbox";

interface Confirmation {
  order: Order;
  whatsappUrl: string;
}

const timeOptions = Array.from({ length: 25 }, (_, index) => {
  const minutes = 8 * 60 + index * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

export default function PublicMenu({ catalog }: { catalog: Catalog }) {
  const { store, categories, products } = catalog;
  const [cart, setCart] = useState<Record<string, number>>({});
  const [lightbox, setLightbox] = useState<LightboxPhoto | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    customerName: "",
    customerPhone: "",
    deliveryDate: todayInSaoPaulo(),
    deliveryTime: "12:00",
    deliveryType: "retirada" as "retirada" | "entrega",
    address: "",
    notes: "",
  });

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("cantinho:last-order");
      if (saved) { const parsed = JSON.parse(saved) as Confirmation; queueMicrotask(() => setConfirmation(parsed)); }
    } catch {
      sessionStorage.removeItem("cantinho:last-order");
    }
  }, []);

  const cartItems = useMemo(
    () => products.filter((product) => (cart[product.id] || 0) > 0)
      .map((product) => ({ product, quantity: cart[product.id] })),
    [cart, products],
  );
  const totalCents = cartItems.reduce((sum, item) => sum + item.product.priceCents * item.quantity, 0);
  const totalItems = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  function setQuantity(productId: string, quantity: number) {
    setCart((current) => {
      const next = { ...current };
      if (quantity <= 0) delete next[productId];
      else next[productId] = Math.min(99, quantity);
      return next;
    });
  }

  function newOrder() {
    sessionStorage.removeItem("cantinho:last-order");
    sessionStorage.removeItem("cantinho:idempotency-key");
    setConfirmation(null);
    setCart({});
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!cartItems.length) return setError("Adicione pelo menos um item ao pedido.");
    if (form.customerName.trim().length < 2) return setError("Informe seu nome.");
    if (!isValidBrazilianPhone(form.customerPhone)) return setError("Informe um WhatsApp válido com DDD.");
    if (!form.deliveryDate || form.deliveryDate < todayInSaoPaulo()) return setError("Escolha uma data de hoje em diante.");
    if (form.deliveryType === "entrega" && form.address.trim().length < 8) return setError("Informe o endereço completo para entrega.");

    let idempotencyKey = sessionStorage.getItem("cantinho:idempotency-key");
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID().replaceAll("-", "");
      sessionStorage.setItem("cantinho:idempotency-key", idempotencyKey);
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          ...form,
          items: cartItems.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.order) {
        throw new Error(payload.message || "Não foi possível registrar o pedido. Tente novamente.");
      }
      const saved = { order: payload.order as Order, whatsappUrl: String(payload.whatsappUrl) };
      sessionStorage.setItem("cantinho:last-order", JSON.stringify(saved));
      setConfirmation(saved);
      window.open(saved.whatsappUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível registrar o pedido.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="shell topbar-inner">
          <div className="brand-with-logo">
            <ZoomablePhoto
              className="logo-photo-button"
              badge={false}
              photo={{
                src: store.logoUrl || "/assets/logo.jpg",
                alt: `Logo ${store.name}`,
                title: store.name,
                subtitle: store.slogan,
              }}
              onOpen={setLightbox}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={store.logoUrl || "/assets/logo.jpg"} alt="" />
            </ZoomablePhoto>
            <a className="brand-mini" href="#inicio">{store.name}</a>
          </div>
          <a className="btn-secondary" href="#encomenda">Minha encomenda{totalItems ? ` (${totalItems})` : ""}</a>
        </div>
      </header>

      <main className="shell" id="inicio">
        <section className="hero">
          <ZoomablePhoto
            className="hero-logo-button"
            photo={{
              src: store.logoUrl || "/assets/logo.jpg",
              alt: `Logo ${store.name}`,
              title: store.name,
              subtitle: store.slogan,
            }}
            onOpen={setLightbox}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="hero-logo" src={store.logoUrl || "/assets/logo.jpg"} alt="" />
          </ZoomablePhoto>
          <p className="eyebrow">{store.tagline}</p>
          <h1>{store.name}</h1>
          <p className="slogan">“{store.slogan}”</p>
          <p className="notice">{store.notice} Pagamento via {store.paymentMethod}.</p>
          <details className="help">
            <summary>Como encomendar</summary>
            <ol>
              <li>Escolha os itens e as quantidades.</li>
              <li>Preencha nome, seu WhatsApp, data e horário.</li>
              <li>Toque em enviar: o pedido fica registrado e o WhatsApp da {store.ownerName} abre com a mensagem pronta.</li>
              <li>A {store.ownerName} confirma pelo WhatsApp e combina o pagamento via {store.paymentMethod}.</li>
            </ol>
          </details>
          {catalog.source === "seed-fallback" && (
            <div className="setup-warning" role="status">
              Prévia com cardápio de teste: o banco Neon ainda não foi configurado neste ambiente, então pedidos não serão salvos até a configuração ser concluída.
            </div>
          )}
        </section>

        {confirmation ? (
          <section className="panel" aria-live="polite">
            <span className="badge">Pedido registrado!</span>
            <h2>Pedido enviado para a {store.ownerName}!</h2>
            <p>Se o WhatsApp não abriu, toque no botão abaixo. A {store.ownerName} confirma por lá e combina o pagamento via {store.paymentMethod}.</p>
            {confirmation.order.items.map((item) => (
              <div className="cart-line" key={item.id}>
                <span>{item.quantity}× {item.name}</span>
                <strong>{formatBRL(item.lineTotalCents)}</strong>
              </div>
            ))}
            <div className="total-line"><span>Total</span><span>{formatBRL(confirmation.order.totalCents)}</span></div>
            <p className="muted">
              {confirmation.order.deliveryType === "entrega" ? "Entrega" : "Retirada"} em {formatDateBR(confirmation.order.deliveryDate)}
              {confirmation.order.deliveryTime ? ` às ${confirmation.order.deliveryTime}` : ""}. Aguardando pagamento via {store.paymentMethod}.
            </p>
            <div className="actions">
              <a className="btn" href={confirmation.whatsappUrl} target="_blank" rel="noreferrer">Abrir WhatsApp da {store.ownerName}</a>
              <button className="btn-secondary" type="button" onClick={newOrder}>Fazer novo pedido</button>
            </div>
          </section>
        ) : (
          <>
            <nav className="category-nav" aria-label="Categorias do cardápio">
              {categories.map((category) => (
                <a key={category.id} href={`#categoria-${category.id}`}>{category.name}</a>
              ))}
            </nav>

            {categories.map((category) => {
              const categoryProducts = products.filter((product) => product.categoryId === category.id);
              if (!categoryProducts.length) return null;
              return (
                <section className="category-section" id={`categoria-${category.id}`} key={category.id}>
                  <div className="category-head"><h2>{category.name}</h2></div>
                  <div className="product-grid">
                    {categoryProducts.map((product) => {
                      const quantity = cart[product.id] || 0;
                      return (
                        <article className="product-card" key={product.id}>
                          {product.photoUrl ? (
                            <ZoomablePhoto
                              className="product-photo"
                              photo={{
                                src: product.photoUrl,
                                alt: product.name,
                                title: product.name,
                                subtitle: `${product.sizeLabel} · ${formatBRL(product.priceCents)}`,
                              }}
                              onOpen={setLightbox}
                            />
                          ) : (
                            <div className="product-photo">
                              <span className="product-placeholder">{store.name}</span>
                            </div>
                          )}
                          <div className="product-body">
                            <h3>{product.name}</h3>
                            <p className="muted">{product.description}</p>
                            <div className="product-meta">
                              <span>{product.sizeLabel}</span>
                              <span className="price">{formatBRL(product.priceCents)}</span>
                            </div>
                            {quantity === 0 ? (
                              <button className="btn btn-wide" type="button" style={{ marginTop: "1rem" }} onClick={() => setQuantity(product.id, 1)}>
                                Adicionar ao pedido
                              </button>
                            ) : (
                              <div className="qty-row" aria-label={`Quantidade de ${product.name}`}>
                                <button className="qty-btn" type="button" onClick={() => setQuantity(product.id, quantity - 1)} aria-label="Diminuir">−</button>
                                <span className="qty-num">{quantity}</span>
                                <button className="qty-btn plus" type="button" onClick={() => setQuantity(product.id, quantity + 1)} aria-label="Aumentar">+</button>
                                <span className="muted">no pedido</span>
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            <section className="order-layout" id="encomenda">
              <form className="panel" onSubmit={submit}>
                <h2>Sua encomenda</h2>
                {error && <div className="error-box" role="alert">{error}</div>}
                <div className="form-grid">
                  <div className="field full">
                    <label htmlFor="customerName">Seu nome *</label>
                    <input id="customerName" autoComplete="name" value={form.customerName}
                      onChange={(e) => setForm({ ...form, customerName: e.target.value })} required />
                  </div>
                  <div className="field full">
                    <label htmlFor="customerPhone">Seu WhatsApp *</label>
                    <input id="customerPhone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(11) 99999-9999"
                      value={form.customerPhone}
                      onChange={(e) => setForm({ ...form, customerPhone: maskPhone(e.target.value) })} required />
                  </div>
                  <div className="field">
                    <label htmlFor="deliveryDate">Data *</label>
                    <input id="deliveryDate" type="date" min={todayInSaoPaulo()} value={form.deliveryDate}
                      onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })} required />
                  </div>
                  <div className="field">
                    <label htmlFor="deliveryTime">Horário *</label>
                    <select id="deliveryTime" value={form.deliveryTime}
                      onChange={(e) => setForm({ ...form, deliveryTime: e.target.value })} required>
                      {timeOptions.map((time) => <option key={time} value={time}>{time}</option>)}
                    </select>
                  </div>
                  <div className="field full">
                    <label>Retirada ou entrega *</label>
                    <div className="segmented">
                      <button type="button" className={form.deliveryType === "retirada" ? "active" : ""}
                        onClick={() => setForm({ ...form, deliveryType: "retirada" })}>Retirada</button>
                      <button type="button" className={form.deliveryType === "entrega" ? "active" : ""}
                        onClick={() => setForm({ ...form, deliveryType: "entrega" })}>Entrega</button>
                    </div>
                  </div>
                  {form.deliveryType === "entrega" && (
                    <div className="field full">
                      <label htmlFor="address">Endereço completo *</label>
                      <input id="address" autoComplete="street-address" value={form.address}
                        onChange={(e) => setForm({ ...form, address: e.target.value })} required />
                    </div>
                  )}
                  <div className="field full">
                    <label htmlFor="notes">Observações</label>
                    <textarea id="notes" value={form.notes} maxLength={1000}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })}
                      placeholder="Ex.: sem cebola, ponto da massa, mensagem no bolo..." />
                  </div>
                </div>
                <button className="btn btn-wide" type="submit" disabled={submitting} style={{ marginTop: "1rem" }}>
                  {submitting ? "Registrando pedido..." : "Enviar pedido no WhatsApp"}
                </button>
                <p className="muted">O pedido é registrado primeiro; depois o WhatsApp da {store.ownerName} abre com a mensagem pronta para você tocar em enviar.</p>
              </form>

              <aside className="panel" aria-label="Resumo do pedido">
                <h2>Resumo</h2>
                {!cartItems.length && <p className="muted">Seu pedido ainda está vazio. Escolha um item do cardápio.</p>}
                {cartItems.map(({ product, quantity }) => (
                  <div className="cart-line" key={product.id}>
                    <span>{quantity}× {product.name}<br /><small className="muted">{product.sizeLabel}</small></span>
                    <strong>{formatBRL(product.priceCents * quantity)}</strong>
                  </div>
                ))}
                <div className="total-line"><span>Total</span><span>{formatBRL(totalCents)}</span></div>
                <p className="muted">Pagamento via {store.paymentMethod}, combinado na confirmação pelo WhatsApp {store.whatsappDisplay}.</p>
              </aside>
            </section>
          </>
        )}

        <footer className="footer">
          <ZoomablePhoto
            className="footer-logo-button"
            badge={false}
            photo={{
              src: store.logoUrl || "/assets/logo.jpg",
              alt: `Logo ${store.name}`,
              title: store.name,
              subtitle: store.slogan,
            }}
            onOpen={setLightbox}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={store.logoUrl || "/assets/logo.jpg"} alt="" />
          </ZoomablePhoto>
          <p><strong>{store.name}</strong> — {store.slogan}</p>
          <p>{store.notice} WhatsApp: {store.whatsappDisplay}</p>
        </footer>
      </main>

      {!confirmation && totalItems > 0 && (
        <div className="sticky-cart">
          <span>{totalItems} {totalItems === 1 ? "item" : "itens"} · {formatBRL(totalCents)}</span>
          <a href="#encomenda">Finalizar</a>
        </div>
      )}

      <PhotoLightbox photo={lightbox} onClose={() => setLightbox(null)} />
    </>
  );
}
