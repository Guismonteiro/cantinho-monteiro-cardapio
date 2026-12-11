-- Pedidos marcados como entregues antes da migration 0002 não tinham
-- delivered_at. Usa o melhor registro real disponível na época:
-- status_changed_at, ou updated_at como último recurso. Nunca usa
-- delivery_date (data programada) como se fosse a entrega real.
-- Idempotente: só preenche onde ainda está vazio.
UPDATE orders
SET delivered_at = COALESCE(status_changed_at, updated_at)
WHERE status = 'entregue'
  AND delivered_at IS NULL;
