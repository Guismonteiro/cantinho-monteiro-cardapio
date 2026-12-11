-- Estúdio de conteúdo: formato de publicação, template visual e textos da arte.
-- Idempotente e compatível com conteúdos antigos (defaults sensatos).
-- Pode rodar de novo após aplicação parcial: colunas com IF NOT EXISTS,
-- limpeza de valores inválidos e constraints recriadas com DROP IF EXISTS.

ALTER TABLE content_ideas
  ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'post-instagram',
  ADD COLUMN IF NOT EXISTS template text NOT NULL DEFAULT 'classico-verde',
  ADD COLUMN IF NOT EXISTS headline text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cta text NOT NULL DEFAULT 'Encomende pelo WhatsApp',
  ADD COLUMN IF NOT EXISTS scheduled_time text NOT NULL DEFAULT '';

UPDATE content_ideas SET format = 'post-instagram'
  WHERE format IS NULL OR format NOT IN (
    'story-instagram', 'post-instagram', 'status-whatsapp', 'mensagem-whatsapp'
  );
UPDATE content_ideas SET template = 'classico-verde'
  WHERE template IS NULL OR template NOT IN (
    'classico-verde', 'claro-premium', 'destaque-terracota'
  );
UPDATE content_ideas SET headline = '' WHERE headline IS NULL;
UPDATE content_ideas SET cta = 'Encomende pelo WhatsApp'
  WHERE cta IS NULL OR btrim(cta) = '';
UPDATE content_ideas SET scheduled_time = ''
  WHERE scheduled_time IS NULL
     OR scheduled_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$';

-- Sem bloco DO/dollar-quoting: comandos simples e idempotentes, seguros para
-- rodar de novo mesmo se uma execução anterior aplicou parte da migration.
-- Os UPDATEs acima já limparam valores inválidos, então os CHECKs passam.
ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_format_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_format_check
  CHECK (format IN (
    'story-instagram', 'post-instagram', 'status-whatsapp', 'mensagem-whatsapp'
  ));

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_template_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_template_check
  CHECK (template IN ('classico-verde', 'claro-premium', 'destaque-terracota'));

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_scheduled_time_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_scheduled_time_check
  CHECK (scheduled_time = '' OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

CREATE INDEX IF NOT EXISTS content_ideas_store_format_status_idx
  ON content_ideas(store_id, format, status) WHERE deleted_at IS NULL;
