import { cleanArtDescriptionText } from "./captions";
import { contentFormat, contentTemplate } from "./content-studio";
import { formatBRL, slugify } from "./format";
import type { ContentFormat, ContentIdea, Product, Store } from "./types";

export interface ContentArtInput {
  idea: Pick<ContentIdea, "title" | "caption" | "format" | "template" | "headline" | "cta" | "photoUrl">;
  product?: Product | null;
  store: Store;
}

export interface ContentArtText {
  headline: string;
  description: string;
  priceLabel: string;
  sizeLabel: string;
  cta: string;
}

/**
 * Geometria compartilhada entre a prévia do estúdio e o canvas exportado.
 * Todas as medidas estão na grade base de 1080px de largura; a exportação
 * usa escala maior para manter textos e logo nítidos depois da compressão
 * do Instagram/WhatsApp.
 */
export interface ContentArtLayout {
  format: ContentFormat;
  width: number;
  height: number;
  exportScale: number;
  exportWidth: number;
  exportHeight: number;
  /** Fração da altura em que a foto aparece sem o painel por cima. */
  photoVisibleRatio: number;
  panelHeight: number;
  panelBottom: number;
  panelInsetX: number;
  panelRadius: number;
  logoSize: number;
  logoTop: number;
  logoLeft: number;
}

export const CONTENT_ART_EXPORT_SCALE = 1.5;
export const CONTENT_ART_MIME_TYPE = "image/jpeg";

export function contentArtLayout(formatId: string | null | undefined): ContentArtLayout {
  const format = contentFormat(formatId);
  const tall = format.height / format.width > 1.5;
  const square = format.height === format.width;

  const panelHeight = tall ? 470 : square ? 322 : 400;
  const panelBottom = tall ? 64 : square ? 22 : 30;

  return {
    format: format.id,
    width: format.width,
    height: format.height,
    exportScale: CONTENT_ART_EXPORT_SCALE,
    exportWidth: Math.round(format.width * CONTENT_ART_EXPORT_SCALE),
    exportHeight: Math.round(format.height * CONTENT_ART_EXPORT_SCALE),
    photoVisibleRatio: (format.height - panelHeight - panelBottom) / format.height,
    panelHeight,
    panelBottom,
    panelInsetX: tall ? 42 : square ? 34 : 38,
    panelRadius: tall ? 46 : square ? 36 : 42,
    // Selo pequeno: a marca não cobre o produto nem leva nome sobre a foto.
    logoSize: tall ? 78 : square ? 68 : 72,
    logoTop: tall ? 150 : square ? 42 : 46,
    logoLeft: tall ? 48 : square ? 42 : 44,
  };
}

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

/** Extrai uma descrição curta e limpa para a arte, sem "Teste." nem repetições. */
export function shortArtDescription(input: ContentArtInput): string {
  const { idea, product } = input;
  const caption = (idea.caption || "").trim();
  const blocks = caption.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);

  let description = "";
  if (caption.startsWith("✨") && blocks.length > 1) {
    // Legenda padronizada: o segundo bloco é a descrição.
    description = cleanArtDescriptionText(blocks[1]);
  }
  if (!description) {
    // Legenda antiga/mecânica: a descrição do produto é mais limpa do que
    // tentar reaproveitar um bloco que repete título, preço e WhatsApp.
    description = cleanArtDescriptionText(product?.description || "");
  }
  if (!description) {
    description = cleanArtDescriptionText(
      caption
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .filter((line) => !line.startsWith("#"))
        .filter((line) => !line.startsWith("✨"))
        .filter((line) => !line.startsWith("•"))
        .filter((line) => !/whatsapp/i.test(line))
        .filter((line) => !line.startsWith("—"))
        .filter((line) => !line.startsWith("“"))
        .filter((line) => !/R\$\s*\d/.test(line))
        .join(" "),
    );
  }
  if (!description) {
    description = "Feito sob encomenda, com sabor caseiro e muito carinho.";
  }
  if (description.length > 150) {
    description = `${description.slice(0, 147).trimEnd()}…`;
  }
  return description;
}

export function contentArtText(input: ContentArtInput): ContentArtText {
  const { idea, product } = input;
  const headline = (idea.headline || "").trim()
    || product?.name
    || idea.title.split(/\s+[—–-]\s+/)[0]?.trim()
    || idea.title;
  return {
    headline,
    description: shortArtDescription(input),
    priceLabel: product ? formatBRL(product.priceCents) : "",
    sizeLabel: product?.sizeLabel?.trim() || "",
    cta: (idea.cta || "").trim() || "Encomende pelo WhatsApp",
  };
}

export function contentArtFileName(input: ContentArtInput): string {
  const layout = contentArtLayout(input.idea.format);
  const base = slugify(contentArtText(input).headline) || "conteudo";
  return `cantinho-monteiro-${base}-${layout.format}-${layout.exportWidth}x${layout.exportHeight}.jpg`;
}

/** Quebra texto em linhas usando um medidor (canvas measureText ou mock de teste). */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
  maxLines = 4,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);

  const consumed = lines.join(" ").split(" ").filter(Boolean).length;
  if (consumed < words.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && measure(`${last}…`) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines.slice(0, maxLines);
}

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  // Fetch -> blob -> objectURL evita canvas "tainted" quando o servidor
  // permite CORS; fotos do próprio site e do storage público funcionam.
  try {
    const response = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!response.ok) throw new Error("fetch failed");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    try {
      const image = await new Promise<HTMLImageElement | null>((resolve) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => resolve(null);
        element.src = url;
      });
      // Garante decodificação completa antes de desenhar em alta escala.
      if (image && "decode" in image) {
        try { await image.decode(); } catch { /* onload já confirmou a imagem */ }
      }
      return image;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
  } catch {
    return new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = src;
    });
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, width: number, height: number, radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Crop cover com foco levemente acima do centro, onde normalmente fica o
 * prato/produto. A foto recebe um realce leve de contraste/cor para manter
 * presença depois da compressão das redes sociais.
 */
function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
  focalY = 0.42,
  enhance = false,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  const offsetX = x + (width - drawWidth) / 2;
  const offsetY = y + (height - drawHeight) * focalY;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  if (enhance) {
    try {
      ctx.filter = "contrast(1.045) saturate(1.07) brightness(1.012)";
    } catch {
      // Navegadores sem canvas filter apenas desenham a foto original.
    }
  }
  ctx.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
  ctx.restore();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  font: (size: number) => string,
  maxLines: number,
): { size: number; lines: string[] } {
  let size = startSize;
  while (size > minSize) {
    ctx.font = font(size);
    const lines = wrapTextLines(text, maxWidth, (value) => ctx.measureText(value).width, maxLines + 1);
    if (lines.length <= maxLines) return { size, lines };
    size -= 3;
  }
  ctx.font = font(minSize);
  return {
    size: minSize,
    lines: wrapTextLines(text, maxWidth, (value) => ctx.measureText(value).width, maxLines),
  };
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let value = text;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1).trimEnd();
  }
  return `${value}…`;
}

async function encodeArt(canvas: HTMLCanvasElement): Promise<Blob> {
  const encode = (quality: number) => new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, CONTENT_ART_MIME_TYPE, quality);
  });
  let blob = await encode(0.94);
  // Qualidade alta sem arquivo absurdo para compartilhar no celular.
  if (blob && blob.size > 4_500_000) blob = await encode(0.88);
  if (!blob || blob.size === 0) {
    throw new Error("A arte gerada ficou vazia. Tente baixar novamente.");
  }
  return blob;
}

/**
 * Gera a arte premium: foto protagonista em tela cheia, logo apenas como
 * selo pequeno e painel inferior compacto/flutuante. Exporta em 1,5×
 * (1620px de largura) em JPEG de alta qualidade.
 */
export async function renderContentArt(input: ContentArtInput): Promise<Blob> {
  const layout = contentArtLayout(input.idea.format);
  const template = contentTemplate(input.idea.template);
  const text = contentArtText(input);
  const { store } = input;
  const W = layout.width;
  const H = layout.height;
  const tall = H / W > 1.5;
  const square = H === W;

  const canvas = document.createElement("canvas");
  canvas.width = layout.exportWidth;
  canvas.height = layout.exportHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível gerar a arte neste navegador.");
  ctx.scale(layout.exportScale, layout.exportScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const [photo, logo] = await Promise.all([
    input.idea.photoUrl ? loadImage(input.idea.photoUrl) : Promise.resolve(null),
    store.logoUrl ? loadImage(store.logoUrl) : Promise.resolve(null),
  ]);

  // Fundo de segurança atrás da foto/painel.
  const background = ctx.createLinearGradient(0, 0, W, H);
  background.addColorStop(0, template.panelAlt);
  background.addColorStop(1, template.panel);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);

  // Foto protagonista, sem véu escuro sobre o produto.
  if (photo) {
    drawCover(ctx, photo, 0, 0, W, H, 0.42, true);
  } else {
    const placeholder = ctx.createLinearGradient(0, 0, W, H);
    placeholder.addColorStop(0, "#f3e7cf");
    placeholder.addColorStop(1, "#dfeccf");
    ctx.fillStyle = placeholder;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#214319";
    ctx.font = `700 54px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText(store.name, W / 2, H * 0.36);
    ctx.textAlign = "left";
  }

  // Sombra suave apenas atrás do painel, para separá-lo da foto.
  const panelX = layout.panelInsetX;
  const panelY = H - layout.panelBottom - layout.panelHeight;
  const panelWidth = W - layout.panelInsetX * 2;
  const shadowGradient = ctx.createLinearGradient(0, panelY - 150, 0, H);
  shadowGradient.addColorStop(0, "rgba(18,24,12,0)");
  shadowGradient.addColorStop(1, "rgba(18,24,12,.28)");
  ctx.fillStyle = shadowGradient;
  ctx.fillRect(0, panelY - 150, W, H - panelY + 150);

  // Logo discreto: só o selo circular, sem nome/tagline sobre a foto.
  if (logo) {
    const { logoSize, logoTop, logoLeft } = layout;
    ctx.save();
    ctx.shadowColor = "rgba(18,24,12,.34)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    ctx.beginPath();
    ctx.arc(logoLeft + logoSize / 2, logoTop + logoSize / 2, logoSize / 2 + 5, 0, Math.PI * 2);
    ctx.fillStyle = "#fffdf7";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(logoLeft + logoSize / 2, logoTop + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.clip();
    drawCover(ctx, logo, logoLeft, logoTop, logoSize, logoSize, 0.5);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(logoLeft + logoSize / 2, logoTop + logoSize / 2, logoSize / 2 + 2, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#b3863c";
    ctx.stroke();
  }

  // Painel compacto flutuante.
  ctx.save();
  ctx.shadowColor = "rgba(18,24,12,.34)";
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 18;
  const panelGradient = ctx.createLinearGradient(panelX, panelY, panelX + panelWidth, panelY + layout.panelHeight);
  panelGradient.addColorStop(0, template.panelAlt);
  panelGradient.addColorStop(1, template.panel);
  ctx.fillStyle = panelGradient;
  roundRect(ctx, panelX, panelY, panelWidth, layout.panelHeight, layout.panelRadius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, panelX, panelY, panelWidth, layout.panelHeight, layout.panelRadius);
  ctx.clip();
  // Brilho superior sutil + linha dourada, acabamento premium sem bloco chapado.
  const sheen = ctx.createLinearGradient(0, panelY, 0, panelY + layout.panelHeight * 0.55);
  sheen.addColorStop(0, "rgba(255,255,255,.14)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(panelX, panelY, panelWidth, layout.panelHeight * 0.55);
  ctx.fillStyle = "#b3863c";
  ctx.fillRect(panelX, panelY, panelWidth, 5);
  ctx.restore();

  roundRect(ctx, panelX, panelY, panelWidth, layout.panelHeight, layout.panelRadius);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(179,134,60,.72)";
  ctx.stroke();

  const metrics = tall
    ? { padX: 48, padTop: 32, padBottom: 28, gap: 15, seal: 34, headline: 68, description: 35, action: 70, footer: 34 }
    : square
      ? { padX: 40, padTop: 23, padBottom: 20, gap: 10, seal: 30, headline: 52, description: 30, action: 58, footer: 28 }
      : { padX: 44, padTop: 28, padBottom: 24, gap: 12, seal: 32, headline: 61, description: 33, action: 64, footer: 31 };
  const contentX = panelX + metrics.padX;
  const contentWidth = panelWidth - metrics.padX * 2;
  const innerHeight = layout.panelHeight - metrics.padTop - metrics.padBottom;

  let headlineFit = fitFontSize(
    ctx, text.headline, contentWidth, metrics.headline, square ? 40 : 44,
    (size) => `700 ${size}px ${SERIF}`, 2,
  );
  let descriptionFit = fitFontSize(
    ctx, text.description, contentWidth, metrics.description, 27,
    (size) => `500 ${size}px ${SANS}`, 2,
  );
  const requiredHeight = () => metrics.seal + metrics.gap
    + headlineFit.lines.length * headlineFit.size * 1.04 + metrics.gap
    + descriptionFit.lines.length * descriptionFit.size * 1.28 + metrics.gap
    + metrics.action + metrics.gap + metrics.footer;

  // Se título e descrição forem longos, reduz a fonte antes de apertar o painel.
  while (requiredHeight() > innerHeight && descriptionFit.size > 27) {
    descriptionFit = fitFontSize(
      ctx, text.description, contentWidth, descriptionFit.size - 2, 27,
      (size) => `500 ${size}px ${SANS}`, 2,
    );
  }
  while (requiredHeight() > innerHeight && headlineFit.size > (square ? 40 : 44)) {
    headlineFit = fitFontSize(
      ctx, text.headline, contentWidth, headlineFit.size - 3, square ? 40 : 44,
      (size) => `700 ${size}px ${SERIF}`, 2,
    );
  }
  const extraGap = Math.max(0, Math.min(18, (innerHeight - requiredHeight()) / 4));
  const gap = metrics.gap + extraGap;

  let y = panelY + metrics.padTop;

  // Linha superior: selo discreto à esquerda, preço em destaque à direita.
  const sealText = "FEITO SOB ENCOMENDA";
  ctx.font = `800 ${square ? 23 : 25}px ${SANS}`;
  const sealWidth = ctx.measureText(sealText).width + 42;
  ctx.fillStyle = template.chip;
  roundRect(ctx, contentX, y, sealWidth, metrics.seal, metrics.seal / 2);
  ctx.fill();
  ctx.strokeStyle = template.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = template.chipText;
  ctx.textAlign = "center";
  ctx.fillText(sealText, contentX + sealWidth / 2, y + metrics.seal / 2 + (square ? 8 : 9));

  if (text.priceLabel) {
    ctx.font = `900 ${square ? 30 : 34}px ${SANS}`;
    const priceWidth = ctx.measureText(text.priceLabel).width + 48;
    const priceX = contentX + contentWidth - priceWidth;
    ctx.fillStyle = "#b3863c";
    roundRect(ctx, priceX, y - 3, priceWidth, metrics.seal + 6, (metrics.seal + 6) / 2);
    ctx.fill();
    ctx.fillStyle = "#fffaf0";
    ctx.fillText(text.priceLabel, priceX + priceWidth / 2, y + metrics.seal / 2 + (square ? 10 : 12));
  }
  ctx.textAlign = "left";
  y += metrics.seal + gap;

  // Título e descrição curta.
  ctx.fillStyle = template.text;
  ctx.font = `700 ${headlineFit.size}px ${SERIF}`;
  for (const line of headlineFit.lines) {
    y += headlineFit.size * 1.04;
    ctx.fillText(line, contentX, y - headlineFit.size * 0.16);
  }
  y += gap;

  ctx.fillStyle = template.mutedText;
  ctx.font = `500 ${descriptionFit.size}px ${SANS}`;
  for (const line of descriptionFit.lines) {
    y += descriptionFit.size * 1.28;
    ctx.fillText(line, contentX, y - descriptionFit.size * 0.22);
  }
  y += gap;

  // Ação: tamanho como chip e CTA ocupando o restante.
  let ctaX = contentX;
  let ctaWidth = contentWidth;
  if (text.sizeLabel) {
    ctx.font = `800 ${square ? 26 : 29}px ${SANS}`;
    const sizeText = truncateToWidth(ctx, text.sizeLabel, contentWidth * 0.36);
    const sizeWidth = Math.min(contentWidth * 0.42, ctx.measureText(sizeText).width + 44);
    ctx.fillStyle = template.chip;
    roundRect(ctx, contentX, y, sizeWidth, metrics.action, metrics.action / 2);
    ctx.fill();
    ctx.strokeStyle = template.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = template.chipText;
    ctx.textAlign = "center";
    ctx.fillText(sizeText, contentX + sizeWidth / 2, y + metrics.action / 2 + (square ? 9 : 10));
    ctaX = contentX + sizeWidth + 18;
    ctaWidth = contentWidth - sizeWidth - 18;
  }

  ctx.fillStyle = template.accent;
  roundRect(ctx, ctaX, y, ctaWidth, metrics.action, metrics.action / 2);
  ctx.fill();
  ctx.fillStyle = template.accentText;
  ctx.textAlign = "center";
  const phone = store.whatsappDisplay?.trim() || "";
  const ctaFit = fitFontSize(
    ctx, text.cta, ctaWidth - 44, square ? 31 : 35, 26,
    (size) => `850 ${size}px ${SANS}`, 1,
  );
  ctx.font = `850 ${ctaFit.size}px ${SANS}`;
  if (phone) {
    ctx.fillText(ctaFit.lines[0] || text.cta, ctaX + ctaWidth / 2, y + metrics.action / 2 - 3);
    ctx.font = `800 ${square ? 24 : 27}px ${SANS}`;
    ctx.globalAlpha = 0.92;
    ctx.fillText(phone, ctaX + ctaWidth / 2, y + metrics.action / 2 + (square ? 25 : 29));
    ctx.globalAlpha = 1;
  } else {
    ctx.fillText(
      ctaFit.lines[0] || text.cta,
      ctaX + ctaWidth / 2,
      y + metrics.action / 2 + ctaFit.size * 0.36,
    );
  }
  ctx.textAlign = "left";
  y += metrics.action + gap;

  // Rodapé com a marca completa, pequena e fora da foto.
  const footerY = y + metrics.footer - 8;
  let brandX = contentX;
  if (logo) {
    const footerLogo = square ? 30 : 34;
    ctx.save();
    ctx.beginPath();
    ctx.arc(brandX + footerLogo / 2, footerY - footerLogo / 2 + 4, footerLogo / 2, 0, Math.PI * 2);
    ctx.clip();
    drawCover(ctx, logo, brandX, footerY - footerLogo + 4, footerLogo, footerLogo, 0.5);
    ctx.restore();
    brandX += footerLogo + 14;
  }
  ctx.fillStyle = template.text;
  ctx.font = `700 ${square ? 25 : 28}px ${SERIF}`;
  const brandText = truncateToWidth(ctx, store.name, contentWidth * 0.42);
  ctx.fillText(brandText, brandX, footerY);

  if (store.slogan) {
    ctx.fillStyle = template.mutedText;
    ctx.font = `italic 600 ${square ? 23 : 26}px ${SERIF}`;
    const slogan = truncateToWidth(ctx, `“${store.slogan}”`, contentWidth * 0.5);
    ctx.textAlign = "right";
    ctx.fillText(slogan, contentX + contentWidth, footerY);
    ctx.textAlign = "left";
  }

  return encodeArt(canvas);
}
