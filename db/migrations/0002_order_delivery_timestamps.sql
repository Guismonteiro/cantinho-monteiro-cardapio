-- Data/hora real da entrega, separada da data programada em delivery_date.
-- Idempotente para rodar em todo deploy de produção.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_changed_at timestamptz;
CREATE INDEX IF NOT EXISTS orders_store_delivered_at_idx
  ON orders(store_id, delivered_at) WHERE deleted_at IS NULL AND delivered_at IS NOT NULL;
