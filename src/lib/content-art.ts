import { contentFormat, contentTemplate } from "./content-studio";
import { formatBRL, slugify } from "./format";
import type { ContentIdea, Product, Store } from "./types";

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

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

/** Extrai uma descrição curta e limpa da legenda padronizada para a arte. */
export function shortArtDescription(input: ContentArtInput): string {
  const { idea, product, store } = input;
  const lines = (idea.caption || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith("#"))
    .filter((line) => !line.startsWith("✨"))
    .filter((line) => !line.startsWith("•"))
    .filter((line) => !/whatsapp/i.test(line))
    .filter((line) => !line.startsWith("—"))
    .filter((line) => !line.startsWith("“"))
    .filter((line) => line !== store.slogan)
    .filter((line) => !/R\$\s*\d/.test(line));

  let description = lines.join(" ").replace(/\s+/g, " ").trim();
  if (!description || /^teste\.?$/i.test(description)) {
    description = product?.description?.trim() || "Feito sob encomenda, com sabor caseiro e muito carinho.";
  }
  if (description.length > 180) {
    description = `${description.slice(0, 177).trimEnd()}…`;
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
  const format = contentFormat(input.idea.format);
  const base = slugify(contentArtText(input).headline) || "conteudo";
  return `cantinho-monteiro-${base}-${format.id}-${format.width}x${format.height}.png`;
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
      return await new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = url;
      });
    } finally {
      // A imagem já foi decodificada; revogar depois de um instante é seguro.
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

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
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
    size -= 4;
  }
  ctx.font = font(minSize);
  return {
    size: minSize,
    lines: wrapTextLines(text, maxWidth, (value) => ctx.measureText(value).width, maxLines),
  };
}

/**
 * Gera a arte final em alta resolução (1080px de largura) no navegador.
 * Story/Status respeitam áreas seguras no topo e no rodapé.
 */
export async function renderContentArt(input: ContentArtInput): Promise<Blob> {
  const format = contentFormat(input.idea.format);
  const template = contentTemplate(input.idea.template);
  const text = contentArtText(input);
  const { store } = input;
  const W = format.width;
  const H = format.height;
  const tall = H / W > 1.5;
  const square = H === W;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível gerar a arte neste navegador.");

  const [photo, logo] = await Promise.all([
    input.idea.photoUrl ? loadImage(input.idea.photoUrl) : Promise.resolve(null),
    store.logoUrl ? loadImage(store.logoUrl) : Promise.resolve(null),
  ]);

  // Métricas por formato: o painel de texto é medido antes e a foto ocupa
  // o restante, então título/descrição/chips/CTA nunca se sobrepõem.
  const margin = 72;
  const contentWidth = W - margin * 2;
  const metrics = tall
    ? { padTop: 54, rule: 42, headline: 88, description: 40, chip: 66, cta: 92, bottomSafe: 170 }
    : square
      ? { padTop: 32, rule: 28, headline: 62, description: 33, chip: 54, cta: 78, bottomSafe: 48 }
      : { padTop: 40, rule: 34, headline: 76, description: 37, chip: 60, cta: 86, bottomSafe: 60 };
  const headlineFit = fitFontSize(
    ctx, text.headline, contentWidth, metrics.headline, 48,
    (size) => `700 ${size}px ${SERIF}`, 2,
  );
  const descriptionFit = fitFontSize(
    ctx, text.description, contentWidth, metrics.description, 30,
    (size) => `500 ${size}px ${SANS}`, tall ? 3 : 2,
  );
  const chips = [text.sizeLabel, text.priceLabel].filter(Boolean);
  const neededPanel =
    metrics.padTop + metrics.rule
    + headlineFit.lines.length * headlineFit.size * 1.08 + 24
    + descriptionFit.lines.length * descriptionFit.size * 1.32 + 28
    + (chips.length ? metrics.chip + 32 : 0)
    + 24 + metrics.cta + 52 + 50 + metrics.bottomSafe;

  // Fundo do painel
  const panelGradient = ctx.createLinearGradient(0, 0, W, H);
  panelGradient.addColorStop(0, template.panelAlt);
  panelGradient.addColorStop(1, template.panel);
  ctx.fillStyle = panelGradient;
  ctx.fillRect(0, 0, W, H);

  // Foto (crop cover) ocupando a parte superior
  const photoHeight = Math.round(Math.min(H * 0.58, Math.max(H * 0.34, H - neededPanel)));
  if (photo) {
    drawCover(ctx, photo, 0, 0, W, photoHeight);
  } else {
    const placeholder = ctx.createLinearGradient(0, 0, W, photoHeight);
    placeholder.addColorStop(0, "#f3e7cf");
    placeholder.addColorStop(1, "#dfeccf");
    ctx.fillStyle = placeholder;
    ctx.fillRect(0, 0, W, photoHeight);
    ctx.fillStyle = "#214319";
    ctx.font = `700 54px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText(store.name, W / 2, photoHeight / 2);
    ctx.textAlign = "left";
  }

  // Gradiente de transição foto -> painel
  const fade = ctx.createLinearGradient(0, photoHeight - 260, 0, photoHeight + 40);
  fade.addColorStop(0, "rgba(0,0,0,0)");
  fade.addColorStop(1, template.panel);
  ctx.fillStyle = fade;
  ctx.fillRect(0, photoHeight - 260, W, 300);

  // Véu superior para legibilidade da marca (área segura do Story/Status)
  const topSafe = tall ? 150 : 64;
  const topVeil = ctx.createLinearGradient(0, 0, 0, topSafe + 190);
  topVeil.addColorStop(0, "rgba(18,24,12,.52)");
  topVeil.addColorStop(1, "rgba(18,24,12,0)");
  ctx.fillStyle = topVeil;
  ctx.fillRect(0, 0, W, topSafe + 190);

  // Logo circular + nome da loja
  const logoSize = tall ? 118 : 104;
  const logoY = topSafe;
  if (logo) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(margin + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.clip();
    drawCover(ctx, logo, margin, logoY, logoSize, logoSize);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(margin + logoSize / 2, logoY + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#b3863c";
    ctx.stroke();
  }
  const brandX = margin + (logo ? logoSize + 28 : 0);
  ctx.fillStyle = "#fffaf0";
  ctx.font = `700 ${tall ? 52 : 48}px ${SERIF}`;
  ctx.fillText(store.name, brandX, logoY + 52);
  ctx.fillStyle = "rgba(255,250,240,.85)";
  ctx.font = `600 30px ${SANS}`;
  ctx.fillText(store.tagline || "cozinha afetiva", brandX, logoY + 96);

  // Selo "feito sob encomenda"
  const sealText = "feito sob encomenda";
  ctx.font = `800 28px ${SANS}`;
  const sealWidth = ctx.measureText(sealText).width + 52;
  const sealX = margin;
  const sealY = photoHeight - 92;
  ctx.fillStyle = "rgba(255,250,240,.94)";
  roundRect(ctx, sealX, sealY, sealWidth, 56, 28);
  ctx.fill();
  ctx.fillStyle = "#214319";
  ctx.textAlign = "center";
  ctx.fillText(sealText, sealX + sealWidth / 2, sealY + 38);
  ctx.textAlign = "left";

  // Painel de texto
  let y = photoHeight + metrics.padTop;

  // Linha dourada decorativa
  ctx.fillStyle = "#b3863c";
  roundRect(ctx, margin, y, 92, 7, 4);
  ctx.fill();
  y += metrics.rule;

  const headline = headlineFit;
  ctx.fillStyle = template.text;
  ctx.font = `700 ${headline.size}px ${SERIF}`;
  for (const line of headline.lines) {
    y += headline.size * 1.08;
    ctx.fillText(line, margin, y);
  }
  y += 24;

  const description = descriptionFit;
  ctx.fillStyle = template.mutedText;
  ctx.font = `500 ${description.size}px ${SANS}`;
  for (const line of description.lines) {
    y += description.size * 1.32;
    ctx.fillText(line, margin, y);
  }
  y += 28;

  // Chips de tamanho e preço
  if (chips.length) {
    let chipX = margin;
    ctx.font = `800 34px ${SANS}`;
    for (const chip of chips) {
      const chipWidth = ctx.measureText(chip).width + 56;
      ctx.fillStyle = template.chip;
      roundRect(ctx, chipX, y, chipWidth, metrics.chip, metrics.chip / 2);
      ctx.fill();
      ctx.strokeStyle = template.line;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = template.chipText;
      ctx.textAlign = "center";
      ctx.fillText(chip, chipX + chipWidth / 2, y + metrics.chip / 2 + 12);
      ctx.textAlign = "left";
      chipX += chipWidth + 20;
    }
    y += metrics.chip + 32;
  }

  // CTA + telefone + slogan ancorados acima da área segura inferior
  const ctaHeight = metrics.cta;
  const ctaY = y + 24;
  const phoneY = ctaY + ctaHeight + 52;
  const sloganY = phoneY + 50;

  ctx.fillStyle = template.accent;
  roundRect(ctx, margin, ctaY, contentWidth, ctaHeight, 46);
  ctx.fill();
  ctx.fillStyle = template.accentText;
  const ctaFit = fitFontSize(
    ctx, text.cta, contentWidth - 80, 42, 32,
    (size) => `800 ${size}px ${SANS}`, 1,
  );
  ctx.font = `800 ${ctaFit.size}px ${SANS}`;
  ctx.textAlign = "center";
  ctx.fillText(ctaFit.lines[0] || text.cta, W / 2, ctaY + ctaHeight / 2 + ctaFit.size * 0.36);

  if (store.whatsappDisplay) {
    ctx.fillStyle = template.text;
    ctx.font = `800 44px ${SANS}`;
    ctx.fillText(store.whatsappDisplay, W / 2, phoneY);
  }
  if (store.slogan) {
    ctx.fillStyle = template.mutedText;
    ctx.font = `italic 600 34px ${SERIF}`;
    ctx.fillText(`“${store.slogan}”`, W / 2, sloganY);
  }
  ctx.textAlign = "left";

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size === 0) {
    throw new Error("A arte gerada ficou vazia. Tente baixar novamente.");
  }
  return blob;
}
