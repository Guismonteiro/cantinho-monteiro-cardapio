// api/receive-order.js
// Recebe o pedido da página pública e repassa ao sistema Cantinho Monteiro.
// A chave da loja fica guardada como variável de ambiente ORDER_KEY no Vercel —
// ela NUNCA aparece no código da página pública.
const SYSTEM_ACTIONS_URL = 'https://66deca81-b899-46af-87d0-d0c6000a6103.metaaivm.com/spaces/v2/cantinho-monteiro/actions';
const PUBLIC_ORIGIN = 'https://cantinho-monteiro-cardapio.vercel.app';
module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const itens = Array.isArray(body.itens) ? body.itens : [];
    const items = itens.map((it) => ({
      productId: it.productId == null ? null : parseInt(it.productId, 10),
      name: String(it.nome || '').slice(0, 80),
      qty: Math.max(1, Math.min(99, parseInt(it.quantidade, 10) || 1)),
      unitPriceCents: it.preco == null ? null : parseInt(it.preco, 10),
    }));
    const args = {
      key: process.env.ORDER_KEY,
      origin: PUBLIC_ORIGIN,
      customerName: String(body.nome || '').slice(0, 80),
      deliveryDate: body.data,
      deliveryTime: body.horario || '',
      deliveryType: body.tipo === 'entrega' ? 'entrega' : 'retirada',
      address: body.endereco || '',
      notes: body.observacoes || '',
      items,
    };
    if (!args.key) return res.status(500).json({ ok: false, error: 'missing_key' });
    if (!args.customerName || !args.deliveryDate || !args.items.length) {
      return res.status(400).json({ ok: false, error: 'invalid_order' });
    }
    const r = await fetch(SYSTEM_ACTIONS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        action: 'receivePublicOrder',
        args,
        actionCallId: 'vercel-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      }),
    });
    const text = await r.text();
    console.log('receive-order system status:', r.status);
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    if (!r.ok) return res.status(502).json({ ok: false, error: 'system_error', status: r.status });
    if (data && data.ok === false) return res.status(502).json({ ok: false, error: 'system_rejected' });
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('receive-order error:', e && e.message ? e.message : e, e && e.cause ? e.cause : '');
    return res.status(500).json({ ok: false, error: 'server_error' });
  }
};
