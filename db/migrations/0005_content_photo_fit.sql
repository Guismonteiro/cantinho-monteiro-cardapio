-- Enquadramento da foto no estúdio de conteúdo.
-- Idempotente e compatível com conteúdos antigos: o padrão automático
-- mostra a foto inteira quando a proporção não combina com o formato.
-- Sem bloco DO/dollar-quoting, seguro para rodar de novo após aplicação parcial.

ALTER TABLE content_ideas
  ADD COLUMN IF NOT EXISTS photo_fit text NOT NULL DEFAULT 'automatico',
  ADD COLUMN IF NOT EXISTS photo_zoom integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS photo_position_x integer NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS photo_position_y integer NOT NULL DEFAULT 50;

UPDATE content_ideas SET photo_fit = 'automatico'
  WHERE photo_fit IS NULL OR photo_fit NOT IN ('automatico', 'inteira', 'preencher');
UPDATE content_ideas SET photo_zoom = 100
  WHERE photo_zoom IS NULL OR photo_zoom < 100 OR photo_zoom > 200;
UPDATE content_ideas SET photo_position_x = 50
  WHERE photo_position_x IS NULL OR photo_position_x < 0 OR photo_position_x > 100;
UPDATE content_ideas SET photo_position_y = 50
  WHERE photo_position_y IS NULL OR photo_position_y < 0 OR photo_position_y > 100;

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_photo_fit_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_photo_fit_check
  CHECK (photo_fit IN ('automatico', 'inteira', 'preencher'));

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_photo_zoom_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_photo_zoom_check
  CHECK (photo_zoom >= 100 AND photo_zoom <= 200);

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_photo_position_x_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_photo_position_x_check
  CHECK (photo_position_x >= 0 AND photo_position_x <= 100);

ALTER TABLE content_ideas DROP CONSTRAINT IF EXISTS content_ideas_photo_position_y_check;
ALTER TABLE content_ideas ADD CONSTRAINT content_ideas_photo_position_y_check
  CHECK (photo_position_y >= 0 AND photo_position_y <= 100);
