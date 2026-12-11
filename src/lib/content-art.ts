import { cleanArtDescriptionText } from "./captions";
import {
  contentFormat,
  contentPhotoFit,
  contentTemplate,
  normalizeContentPhotoPosition,
  normalizeContentPhotoZoom,
} from "./content-studio";
import { formatBRL, slugify } from "./format";
import type {
  ContentFormat,
  ContentIdea,
  ContentPhotoFit,
  Product,
  Store,
} from "./types";

export interface ContentArtInput {
  idea: Pick<
    ContentIdea,
    "title" | "caption" | "format" | "template" | "headline" | "cta" | "photoUrl"
  > & Partial<Pick<
    ContentIdea,
    "photoFit" | "photoZoom" | "photoPositionX" | "photoPositionY"
  >>;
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
export interface ContentArtRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ContentArtLayout {
  format: ContentFormat;
  width: number;
  height: number;
  exportScale: number;
  exportWidth: number;
  exportHeight: number;
  /** Fração da altura reservada à moldura da foto, sem o painel por cima. */
  photoVisibleRatio: number;
  photoFrame: ContentArtRect & { radius: number };
  panelY: number;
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
/** Diferença máxima de proporção para o automático ainda preencher a moldura. */
export const CONTENT_PHOTO_AUTO_FILL_MAX_RATIO = 1.18;

export interface ContentArtLayoutOptions {
  imageWidth?: number | null;
  imageHeight?: number | null;
  fit?: ContentPhotoFit | string | null;
}

/**
 * Layout editorial edge-to-edge, como a referência quadrada aprovada:
 * foto larga quase de ponta a ponta no topo e painel ocupando todo o
 * restante do canvas. A altura da moldura acompanha a proporção real da
 * foto (dentro de limites por formato), então foto horizontal em formato
 * vertical aparece inteira e larga sem faixas mortas de fundo desfocado —
 * quem cresce é o painel, com tipografia proporcional.
 */
export function contentArtLayout(
  formatId: string | null | undefined,
  options: ContentArtLayoutOptions = {},
): ContentArtLayout {
  const format = contentFormat(formatId);
  const tall = format.height / format.width > 1.5;
  const square = format.height === format.width;

  const panelInsetX = 24;
  const panelBottom = 24;
  const frameTop = tall ? 64 : square ? 24 : 28;
  const frameGap = 20;
  const frameWidth = format.width - panelInsetX * 2;
  // Faixa de altura do painel: mínimo compacto (foto preenche) e máximo
  // editorial (foto horizontal inteira em formato vertical).
  const panelMin = tall ? 620 : square ? 300 : 430;
  const panelMax = tall ? 1124 : square ? 360 : 620;
  const frameMax = format.height - frameTop - frameGap - panelBottom - panelMin;
  const frameMin = format.height - frameTop - frameGap - panelBottom - panelMax;

  const imageRatio = options.imageWidth && options.imageHeight
    ? options.imageWidth / options.imageHeight
    : 1.5; // padrão: foto horizontal típica do cardápio
  const requestedFit = contentPhotoFit(options.fit || undefined);
  const naturalFrameHeight = frameWidth / imageRatio;
  const frameHeight = Math.round(
    requestedFit === "preencher"
      ? frameMax
      : Math.min(frameMax, Math.max(frameMin, naturalFrameHeight)),
  );
  const panelHeight = format.height - frameTop - frameGap - panelBottom - frameHeight;
  const panelY = frameTop + frameHeight + frameGap;
  const photoFrame = {
    x: panelInsetX,
    y: frameTop,
    width: frameWidth,
    height: frameHeight,
    radius: tall ? 40 : square ? 34 : 38,
  };

  return {
    format: format.id,
    width: format.width,
    height: format.height,
    exportScale: CONTENT_ART_EXPORT_SCALE,
    exportWidth: Math.round(format.width * CONTENT_ART_EXPORT_SCALE),
    exportHeight: Math.round(format.height * CONTENT_ART_EXPORT_SCALE),
    photoVisibleRatio: photoFrame.height / format.height,
    photoFrame,
    panelY,
    panelHeight,
    panelBottom,
    panelInsetX,
    panelRadius: tall ? 40 : square ? 34 : 38,
    // Selo pequeno no canto da moldura: a marca não cobre o produto.
    logoSize: tall ? 68 : square ? 60 : 64,
    logoTop: frameTop + 20,
    logoLeft: panelInsetX + 20,
  };
}

export interface ContentPhotoSettings {
  fit?: ContentPhotoFit | string | null;
  zoom?: number | null;
  positionX?: number | null;
  positionY?: number | null;
}

export interface ContentPhotoGeometry extends ContentArtRect {
  requestedFit: ContentPhotoFit;
  resolvedFit: "inteira" | "preencher";
  scale: number;
  zoom: number;
  positionX: number;
  positionY: number;
  /** Verdadeiro quando a foto inteira cabe dentro da moldura. */
  wholePhotoVisible: boolean;
}

/**
 * Geometria única da foto para prévia e canvas. No automático, proporções
 * próximas preenchem com crop suave; proporções incompatíveis usam contain,
 * sem forçar zoom nem cortar o produto.
 */
export function contentPhotoGeometry({
  imageWidth,
  imageHeight,
  frame,
  fit,
  zoom,
  positionX,
  positionY,
}: {
  imageWidth: number;
  imageHeight: number;
  frame: ContentArtRect;
} & ContentPhotoSettings): ContentPhotoGeometry {
  const safeImageWidth = Math.max(1, imageWidth || 1);
  const safeImageHeight = Math.max(1, imageHeight || 1);
  const requestedFit = contentPhotoFit(fit || undefined);
  const normalizedZoom = normalizeContentPhotoZoom(zoom);
  const normalizedPositionX = normalizeContentPhotoPosition(positionX);
  const normalizedPositionY = normalizeContentPhotoPosition(positionY);
  const imageRatio = safeImageWidth / safeImageHeight;
  const frameRatio = frame.width / frame.height;
  const ratioDifference = Math.max(imageRatio / frameRatio, frameRatio / imageRatio);
  const resolvedFit = requestedFit === "automatico"
    ? (ratioDifference <= CONTENT_PHOTO_AUTO_FILL_MAX_RATIO ? "preencher" : "inteira")
    : requestedFit;
  const baseScale = resolvedFit === "preencher"
    ? Math.max(frame.width / safeImageWidth, frame.height / safeImageHeight)
    : Math.min(frame.width / safeImageWidth, frame.height / safeImageHeight);
  const scale = baseScale * (normalizedZoom / 100);
  const width = safeImageWidth * scale;
  const height = safeImageHeight * scale;
  const x = frame.x + (frame.width - width) * (normalizedPositionX / 100);
  const y = frame.y + (frame.height - height) * (normalizedPositionY / 100);

  return {
    requestedFit,
    resolvedFit,
    scale,
    zoom: normalizedZoom,
    positionX: normalizedPositionX,
    positionY: normalizedPositionY,
    x,
    y,
    width,
    height,
    wholePhotoVisible:
      x >= frame.x - 0.5
      && y >= frame.y - 0.5
      && x + width <= frame.x + frame.width + 0.5
      && y + height <= frame.y + frame.height + 0.5,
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
 * Crop cover usado no fundo desfocado e no logo. A foto principal usa
 * contentPhotoGeometry, para não forçar zoom quando a proporção não combina.
 */
function drawCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
  focalY = 0.5,
  enhance = false,
  focalX = 0.5,
  extraScale = 1,
) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * extraScale;
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  const offsetX = x + (width - drawWidth) * focalX;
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

/**
 * Fundo premium feito da própria foto: reduz drasticamente, amplia com
 * suavização e escurece. Funciona mesmo onde canvas filter/blur é limitado;
 * a foto principal é desenhada depois, nítida e sem esse tratamento.
 */
function drawBlurredCover(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number, y: number, width: number, height: number,
  darkness = 0.34,
) {
  const small = document.createElement("canvas");
  small.width = Math.max(36, Math.round(width / 24));
  small.height = Math.max(36, Math.round(height / 24));
  const smallCtx = small.getContext("2d");
  if (!smallCtx) {
    drawCover(ctx, image, x, y, width, height, 0.5, false, 0.5, 1.12);
  } else {
    smallCtx.imageSmoothingEnabled = true;
    smallCtx.imageSmoothingQuality = "high";
    drawCover(smallCtx, image, 0, 0, small.width, small.height, 0.5, false, 0.5, 1.08);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    try {
      ctx.filter = "blur(18px) saturate(1.16) brightness(.82)";
    } catch {
      // A redução/ampliação acima já produz o desfoque de reserva.
    }
    const overscan = 56;
    ctx.drawImage(small, x - overscan, y - overscan, width + overscan * 2, height + overscan * 2);
    ctx.restore();
  }

  const veil = ctx.createLinearGradient(x, y, x, y + height);
  veil.addColorStop(0, `rgba(18,24,12,${darkness * 0.72})`);
  veil.addColorStop(0.55, `rgba(18,24,12,${darkness * 0.42})`);
  veil.addColorStop(1, `rgba(18,24,12,${darkness})`);
  ctx.fillStyle = veil;
  ctx.fillRect(x, y, width, height);
}

function drawFramedPhoto(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  layout: ContentArtLayout,
  settings: ContentPhotoSettings,
) {
  const frame = layout.photoFrame;
  const geometry = contentPhotoGeometry({
    imageWidth: image.naturalWidth,
    imageHeight: image.naturalHeight,
    frame,
    ...settings,
  });

  // Quando a foto está inteira, ela vira um card nítido sobre o fundo
  // desfocado, sem uma moldura vazia gigante ao redor. A moldura completa
  // só aparece quando o usuário escolhe preencher ou aplica zoom.
  if (!geometry.wholePhotoVisible) {
    ctx.save();
    ctx.shadowColor = "rgba(10,14,7,.42)";
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 22;
    ctx.fillStyle = "rgba(18,24,12,.72)";
    roundRect(ctx, frame.x, frame.y, frame.width, frame.height, frame.radius);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  roundRect(ctx, frame.x, frame.y, frame.width, frame.height, frame.radius);
  ctx.clip();
  if (!geometry.wholePhotoVisible) {
    drawBlurredCover(ctx, image, frame.x, frame.y, frame.width, frame.height, 0.3);
  }

  // Foto principal nítida, exatamente na geometria usada pela prévia.
  const photoRadius = geometry.wholePhotoVisible
    ? Math.min(38, geometry.width / 2, geometry.height / 2)
    : frame.radius;
  ctx.save();
  if (geometry.wholePhotoVisible) {
    ctx.shadowColor = "rgba(10,14,7,.38)";
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
  }
  roundRect(ctx, geometry.x, geometry.y, geometry.width, geometry.height, photoRadius);
  ctx.clip();
  try {
    ctx.filter = "contrast(1.045) saturate(1.07) brightness(1.012)";
  } catch {
    // Sem canvas filter, mantém a foto original.
  }
  ctx.drawImage(image, geometry.x, geometry.y, geometry.width, geometry.height);
  ctx.restore();

  if (geometry.wholePhotoVisible) {
    roundRect(ctx, geometry.x, geometry.y, geometry.width, geometry.height, photoRadius);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,253,247,.82)";
    ctx.stroke();
  }
  ctx.restore();

  if (!geometry.wholePhotoVisible) {
    roundRect(ctx, frame.x, frame.y, frame.width, frame.height, frame.radius);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(255,253,247,.72)";
    ctx.stroke();
    roundRect(
      ctx,
      frame.x + 5,
      frame.y + 5,
      frame.width - 10,
      frame.height - 10,
      Math.max(0, frame.radius - 5),
    );
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(179,134,60,.55)";
    ctx.stroke();
  }
  return geometry;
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
 * Gera a arte premium: fundo desfocado da própria foto, produto inteiro e
 * nítido em moldura arredondada, logo apenas como selo pequeno e painel
 * inferior compacto sem cobrir a foto. Exporta em 1,5× (1620px de largura)
 * em JPEG de alta qualidade.
 */
export async function renderContentArt(input: ContentArtInput): Promise<Blob> {
  let layout = contentArtLayout(input.idea.format, { fit: input.idea.photoFit });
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
  // Geometria editorial final, com a proporção real da foto.
  layout = contentArtLayout(input.idea.format, {
    imageWidth: photo?.naturalWidth,
    imageHeight: photo?.naturalHeight,
    fit: input.idea.photoFit,
  });

  // Fundo premium: a própria foto desfocada/escurecida preenche o formato,
  // enquanto a foto principal aparece inteira e nítida dentro da moldura.
  const background = ctx.createLinearGradient(0, 0, W, H);
  background.addColorStop(0, template.panelAlt);
  background.addColorStop(1, template.panel);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);

  if (photo) {
    drawBlurredCover(ctx, photo, 0, 0, W, H, 0.42);
    drawFramedPhoto(ctx, photo, layout, {
      fit: input.idea.photoFit,
      zoom: input.idea.photoZoom,
      positionX: input.idea.photoPositionX,
      positionY: input.idea.photoPositionY,
    });
  } else {
    const frame = layout.photoFrame;
    const placeholder = ctx.createLinearGradient(frame.x, frame.y, frame.x, frame.y + frame.height);
    placeholder.addColorStop(0, "#f3e7cf");
    placeholder.addColorStop(1, "#dfeccf");
    ctx.save();
    ctx.shadowColor = "rgba(10,14,7,.34)";
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = placeholder;
    roundRect(ctx, frame.x, frame.y, frame.width, frame.height, frame.radius);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#214319";
    ctx.font = `700 54px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.fillText(store.name, W / 2, frame.y + frame.height / 2);
    ctx.textAlign = "left";
  }

  const panelX = layout.panelInsetX;
  const panelY = layout.panelY;
  const panelWidth = W - layout.panelInsetX * 2;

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

  // Tipografia proporcional ao painel editorial: quando a foto horizontal
  // deixa um painel alto no Story/Status, título, descrição e CTA crescem
  // e o espaço é distribuído, em vez de sobrar fundo morto.
  const basePanel = tall ? 440 : square ? 314 : 390;
  const panelScale = Math.min(1.55, Math.max(1, layout.panelHeight / basePanel));
  const editorial = layout.panelHeight > 700;
  const metrics = {
    padX: Math.round((square ? 40 : 46) * Math.min(1.2, panelScale)),
    padTop: Math.round((square ? 21 : 28) * panelScale),
    padBottom: Math.round((square ? 18 : 24) * panelScale),
    gap: Math.round((square ? 9 : 12) * panelScale),
    seal: Math.round((square ? 30 : 34) * Math.min(1.3, panelScale)),
    headline: Math.round(Math.min(94, (square ? 50 : tall ? 64 : 58) * panelScale)),
    description: Math.round(Math.min(46, (square ? 29 : tall ? 34 : 32) * panelScale)),
    action: Math.round(Math.min(112, (square ? 64 : tall ? 78 : 72) * panelScale)),
    footer: Math.round((square ? 27 : 32) * Math.min(1.3, panelScale)),
    sloganBlock: editorial ? 118 : 0,
  };
  const contentX = panelX + metrics.padX;
  const contentWidth = panelWidth - metrics.padX * 2;
  const innerHeight = layout.panelHeight - metrics.padTop - metrics.padBottom;

  let headlineFit = fitFontSize(
    ctx, text.headline, contentWidth, metrics.headline, square ? 40 : 44,
    (size) => `700 ${size}px ${SERIF}`, 2,
  );
  let descriptionFit = fitFontSize(
    ctx, text.description, contentWidth, metrics.description, 27,
    (size) => `500 ${size}px ${SANS}`, editorial ? 3 : 2,
  );
  const requiredHeight = () => metrics.seal + metrics.gap
    + headlineFit.lines.length * headlineFit.size * 1.04 + metrics.gap
    + descriptionFit.lines.length * descriptionFit.size * 1.28 + metrics.gap
    + (metrics.sloganBlock ? metrics.sloganBlock + metrics.gap : 0)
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
  const extraGap = Math.max(0, Math.min(72, (innerHeight - requiredHeight()) / 5));
  const gap = metrics.gap + extraGap;

  let y = panelY + metrics.padTop;

  // Linha superior: selo discreto à esquerda, preço em destaque à direita.
  const sealText = "FEITO SOB ENCOMENDA";
  ctx.font = `800 ${Math.round((square ? 23 : 25) * Math.min(1.3, panelScale))}px ${SANS}`;
  const sealWidth = ctx.measureText(sealText).width + 42;
  ctx.fillStyle = template.chip;
  roundRect(ctx, contentX, y, sealWidth, metrics.seal, metrics.seal / 2);
  ctx.fill();
  ctx.strokeStyle = template.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = template.chipText;
  ctx.textAlign = "center";
  ctx.fillText(sealText, contentX + sealWidth / 2, y + metrics.seal / 2 + metrics.seal * 0.27);

  if (text.priceLabel) {
    ctx.font = `900 ${Math.round((square ? 30 : 34) * Math.min(1.3, panelScale))}px ${SANS}`;
    const priceWidth = ctx.measureText(text.priceLabel).width + 48;
    const priceX = contentX + contentWidth - priceWidth;
    ctx.fillStyle = "#b3863c";
    roundRect(ctx, priceX, y - 3, priceWidth, metrics.seal + 6, (metrics.seal + 6) / 2);
    ctx.fill();
    ctx.fillStyle = "#fffaf0";
    ctx.fillText(text.priceLabel, priceX + priceWidth / 2, y + metrics.seal / 2 + metrics.seal * 0.34);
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

  if (metrics.sloganBlock) {
    // Bloco editorial dos formatos verticais: divisor dourado + slogan em
    // destaque, para o painel alto ficar distribuído e premium.
    const dividerY = y + 10;
    const dividerGradient = ctx.createLinearGradient(contentX, 0, contentX + contentWidth, 0);
    dividerGradient.addColorStop(0, "rgba(179,134,60,0)");
    dividerGradient.addColorStop(0.5, "#b3863c");
    dividerGradient.addColorStop(1, "rgba(179,134,60,0)");
    ctx.fillStyle = dividerGradient;
    ctx.fillRect(contentX, dividerY, contentWidth, 3);
    if (store.slogan) {
      ctx.fillStyle = template.text;
      ctx.font = `italic 600 44px ${SERIF}`;
      ctx.textAlign = "center";
      ctx.fillText(
        truncateToWidth(ctx, `“${store.slogan}”`, contentWidth),
        contentX + contentWidth / 2,
        dividerY + 72,
      );
      ctx.textAlign = "left";
    }
    y += metrics.sloganBlock + gap;
  }

  // Ação: chip de tamanho contido e CTA com espaço real para o texto inteiro.
  let ctaX = contentX;
  let ctaWidth = contentWidth;
  if (text.sizeLabel) {
    const maxSizeWidth = contentWidth * 0.39;
    const sizeFit = fitFontSize(
      ctx, text.sizeLabel, maxSizeWidth - 40, Math.round((square ? 24 : 26) * Math.min(1.35, panelScale)), 20,
      (size) => `800 ${size}px ${SANS}`, 2,
    );
    ctx.font = `800 ${sizeFit.size}px ${SANS}`;
    const widestSizeLine = Math.max(
      ...sizeFit.lines.map((line) => ctx.measureText(line).width),
      0,
    );
    const sizeWidth = Math.min(maxSizeWidth, Math.max(150, widestSizeLine + 42));
    ctx.fillStyle = template.chip;
    roundRect(ctx, contentX, y, sizeWidth, metrics.action, 30);
    ctx.fill();
    ctx.strokeStyle = template.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = template.chipText;
    ctx.textAlign = "center";
    const sizeLineHeight = sizeFit.size * 1.12;
    const sizeStartY = y + metrics.action / 2
      - ((sizeFit.lines.length - 1) * sizeLineHeight) / 2
      + sizeFit.size * 0.36;
    sizeFit.lines.forEach((line, index) => {
      ctx.fillText(line, contentX + sizeWidth / 2, sizeStartY + index * sizeLineHeight);
    });
    ctaX = contentX + sizeWidth + 16;
    ctaWidth = contentWidth - sizeWidth - 16;
  }

  ctx.fillStyle = template.accent;
  roundRect(ctx, ctaX, y, ctaWidth, metrics.action, 30);
  ctx.fill();
  ctx.fillStyle = template.accentText;
  ctx.textAlign = "center";
  const phone = store.whatsappDisplay?.trim() || "";
  // Sem truncar: reduz a fonte e, para CTA personalizado longo, quebra em
  // duas linhas mantendo o número visível.
  const ctaFit = fitFontSize(
    ctx, text.cta, ctaWidth - 40, Math.round((square ? 30 : 34) * Math.min(1.35, panelScale)), 20,
    (size) => `850 ${size}px ${SANS}`, 2,
  );
  ctx.font = `850 ${ctaFit.size}px ${SANS}`;
  const ctaLineHeight = ctaFit.size * 1.08;
  const phoneSize = Math.round((square ? 23 : 26) * Math.min(1.35, panelScale));
  const ctaBlockHeight = ctaFit.lines.length * ctaLineHeight + (phone ? phoneSize * 1.18 : 0);
  let ctaY = y + (metrics.action - ctaBlockHeight) / 2 + ctaFit.size * 0.82;
  for (const line of ctaFit.lines) {
    ctx.fillText(line, ctaX + ctaWidth / 2, ctaY);
    ctaY += ctaLineHeight;
  }
  if (phone) {
    ctx.font = `800 ${phoneSize}px ${SANS}`;
    ctx.globalAlpha = 0.94;
    ctx.fillText(
      phone,
      ctaX + ctaWidth / 2,
      ctaY - ctaFit.size * 0.82 + phoneSize * 0.82,
    );
    ctx.globalAlpha = 1;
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

  if (store.slogan && !metrics.sloganBlock) {
    ctx.fillStyle = template.mutedText;
    ctx.font = `italic 600 ${square ? 23 : 26}px ${SERIF}`;
    const slogan = truncateToWidth(ctx, `“${store.slogan}”`, contentWidth * 0.5);
    ctx.textAlign = "right";
    ctx.fillText(slogan, contentX + contentWidth, footerY);
    ctx.textAlign = "left";
  }

  return encodeArt(canvas);
}
