// api/receive-order.js
// Recebe o pedido da página pública e guarda num repositório privado do GitHub.
// O sistema Cantinho Monteiro sincroniza esses arquivos para Pedidos.
// Segredos (nunca no código): GITHUB_TOKEN (PAT com contents read+write no repo de pedidos)
// e ORDERS_REPO (ex.: "Guismonteiro/cantinho-monteiro-pedidos").
const ORDERS_REPO = process.env.ORDERS_REPO || '';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_API = 'https://api.github.com';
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
    const customerName = String(body.nome || '').slice(0, 80);
    const deliveryDate = body.data;
    if (!customerName || !deliveryDate || !items.length) {
      return res.status(400).json({ ok: false, error: 'invalid_order' });
    }
    if (!GITHUB_TOKEN || !ORDERS_REPO) {
      return res.status(500).json({ ok: false, error: 'missing_config' });
    }
    const id = 'pub-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const order = {
      id,
      source: 'vercel',
      createdAt: new Date().toISOString(),
      customerName,
      customerPhone: String(body.telefone || body.customerPhone || '').slice(0, 20),
      deliveryDate,
      deliveryTime: body.horario || '',
      deliveryType: body.tipo === 'entrega' ? 'entrega' : 'retirada',
      address: body.endereco || '',
      notes: body.observacoes || '',
      items,
    };
    const path = 'data/orders/' + id + '.json';
    const content = Buffer.from(JSON.stringify(order, null, 2), 'utf8').toString('base64');
    const r = await fetch(GITHUB_API + '/repos/' + ORDERS_REPO + '/contents/' + path, {
      method: 'PUT',
      headers: {
        'Accept': 'application/vnd.github+json',
        'Authorization': 'Bearer ' + GITHUB_TOKEN,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'cantinho-monteiro-cardapio',
      },
      body: JSON.stringify({ message: 'Novo pedido ' + id, content }),
    });
    if (!r.ok) {
      console.error('receive-order github error:', r.status, await r.text());
      return res.status(502).json({ ok: false, error: 'store_error' });
    }
    return res.status(200).json({ ok: true, id });
  } catch (e) {
    console.error('receive-order error:', e && e.message ? e.message : e);
    return res.status(500).json({ ok: false, error: 'server_error' });
  }
};
