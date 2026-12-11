import { formatBRL } from "./format";
import type { ContentIdea, Product, Store } from "./types";

export interface StandardCaption {
  caption: string;
  hashtags: string;
  fullText: string;
}

export interface EnsuredStandardCaption extends StandardCaption {
  /** true quando a legenda antiga foi reescrita e precisa ser salva. */
  changed: boolean;
}

const DEFAULT_HASHTAGS = [
  "#CantinhoMonteiro",
  "#ComidaCaseira",
  "#Encomendas",
  "#SaborCaseiro",
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanSpaces(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ +\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function ensureSentence(value: string): string {
  const text = cleanSpaces(value).replace(/^[-–—•\s]+/, "").trim();
  if (!text) return "";
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

function removePhrase(value: string, phrase?: string | null): string {
  const target = phrase?.trim();
  if (!target) return value;
  return value.replace(new RegExp(escapeRegExp(target), "gi"), " ");
}

/**
 * Remove marcações internas e frases mecânicas de uma descrição.
 * Ex.: "Bolo fofinho. Teste." vira apenas "Bolo fofinho."
 */
export function cleanArtDescriptionText(value = ""): string {
  const sentences = cleanSpaces(value)
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .filter((sentence) => !/^teste\.?$/i.test(sentence))
    .filter((sentence) => !/^para compartilhar\.?$/i.test(sentence));

  const seen = new Set<string>();
  const unique = sentences.filter((sentence) => {
    const key = sentence.toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return unique
    .join(" ")
    .replace(/\bteste\b\s*\.?/gi, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function normalizeHashtags(value = "", extra: string[] = []): string {
  const found = `${value} ${extra.join(" ")}`.match(/#[\p{L}\p{N}_]+/gu) || [];
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const tag of [...DEFAULT_HASHTAGS, ...found]) {
    const key = tag.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }

  return tags.slice(0, 10).join(" ");
}

export function captionForCopy(caption: string, hashtags = ""): string {
  const withoutTags = cleanSpaces(caption.replace(/#[\p{L}\p{N}_]+/gu, " "));
  const normalizedTags = normalizeHashtags(`${caption} ${hashtags}`);
  return [withoutTags, normalizedTags].filter(Boolean).join("\n\n");
}

function themeFromTitle(title: string, productName?: string): string {
  const parts = title.split(/\s+[—–-]\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) return parts.slice(1).join(" — ");
  if (productName && title.toLocaleLowerCase("pt-BR").startsWith(productName.toLocaleLowerCase("pt-BR"))) {
    return title.slice(productName.length).replace(/^[\s—–-]+/, "").trim();
  }
  return "";
}

function cleanDescription(
  rawCaption: string,
  store: Store,
  product: Product | null | undefined,
  title: string,
  theme: string,
): string {
  let text = ` ${rawCaption || ""} `;

  // Remove a parte mecânica de legendas antigas/geradas. O que sobra é a
  // descrição que a pessoa realmente escreveu, para a padronização não apagar
  // uma edição manual.
  text = text.replace(/#[\p{L}\p{N}_]+/gu, " ");
  text = text.replace(/R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}/gi, " ");
  text = text.replace(/(?:\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[-\s]?\d{4}/g, " ");
  text = text.replace(/trabalhamos somente mediante encomenda[^.!?\n]*/gi, " ");
  text = text.replace(/(?:peça|peca|encomendas?|pedidos?)[^.!?\n]*whatsapp[^.!?\n]*/gi, " ");
  text = text.replace(/whatsapp\s*:?\s*/gi, " ");
  text = text.replace(/^[^\n]*\|\s*Cantinho Monteiro\s*$/gim, " ");
  text = text.replace(/^\s*[—–-]\s*(?:Selma|Cantinho Monteiro).*$/gim, " ");

  for (const phrase of [
    store.slogan,
    store.notice,
    store.whatsappDisplay,
    product?.sizeLabel,
    theme,
    product?.name,
    title,
  ]) {
    text = removePhrase(text, phrase);
  }

  text = text
    .replace(/\b(?:tamanho|serve|valor|preço|preco)\s*:\s*/gi, " ")
    .replace(/\bpara compartilhar\b/gi, " ")
    .replace(/[•|]+/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/([.!?])\s*([.!?])+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s—–\-:;,.]+|[\s—–\-:;,]+$/g, "")
    .trim();
  text = cleanArtDescriptionText(text);

  const generic = /^(?:feito sob encomenda|sabor caseiro|para compartilhar|encomende com antecedência|favorito da casa|fim de semana especial|detalhe que faz diferença)\.?$/i;
  if (text.length < 3 || generic.test(text)) {
    text = cleanArtDescriptionText(product?.description?.trim() || "");
    text = removePhrase(text, product?.sizeLabel)
      .replace(/\s+([,.!?;:])/g, "$1")
      .replace(/\s{2,}/g, " ")
      .trim();
    text = cleanArtDescriptionText(text);
  }

  if (!text) {
    text = product
      ? "Preparado sob encomenda, com o cuidado de sempre."
      : "Feito sob encomenda, com sabor caseiro e muito carinho.";
  }

  return ensureSentence(text);
}

export function buildStandardCaption(input: {
  store: Store;
  product?: Product | null;
  title?: string;
  caption?: string;
  hashtags?: string;
  theme?: string;
}): StandardCaption {
  const { store, product } = input;
  const title = input.title?.trim() || product?.name || store.name;
  const productName = product?.name?.trim() || title.split(/\s+[—–-]\s+/)[0]?.trim() || store.name;
  const rawTheme = input.theme?.trim() || themeFromTitle(title, productName);
  const theme = /^(?:para compartilhar|teste)$/i.test(rawTheme) ? "" : rawTheme;
  const description = cleanDescription(input.caption || "", store, product, title, theme);

  const opening = theme
    ? `✨ ${productName} — ${theme.charAt(0).toLocaleLowerCase("pt-BR")}${theme.slice(1)}`
    : `✨ ${productName}`;

  const details: string[] = [];
  if (product?.sizeLabel?.trim()) details.push(`• Tamanho: ${product.sizeLabel.trim()}`);
  if (product) details.push(`• Valor: ${formatBRL(product.priceCents)}`);

  const whatsapp = store.whatsappDisplay?.trim();
  const signature = store.ownerName?.trim()
    ? `— ${store.ownerName.trim()} | ${store.name}`
    : `— ${store.name}`;

  const caption = [
    opening,
    description,
    details.length ? details.join("\n") : "",
    whatsapp ? `📲 Encomendas pelo WhatsApp: ${whatsapp}` : "",
    store.slogan?.trim() ? `“${store.slogan.trim()}”\n${signature}` : signature,
  ].filter(Boolean).join("\n\n");

  const categoryName = product?.categoryName?.trim();
  const categoryTag = categoryName
    ? `#${categoryName === "À la carte"
      ? "ALaCarte"
      : categoryName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]/gu, "")}`
    : "";
  const hashtags = normalizeHashtags(input.hashtags || "", categoryTag ? [categoryTag] : []);

  return {
    caption,
    hashtags,
    fullText: `${caption}\n\n${hashtags}`,
  };
}

export function standardizeIdeaCaption(
  idea: Pick<ContentIdea, "title" | "caption" | "hashtags">,
  product: Product | null | undefined,
  store: Store,
): StandardCaption {
  return buildStandardCaption({
    store,
    product,
    title: idea.title,
    caption: idea.caption,
    hashtags: idea.hashtags,
  });
}

/**
 * Reconhece uma legenda já no padrão profissional, inclusive quando foi
 * editada manualmente. Legendas antigas de um bloco só, repetindo produto,
 * preço e WhatsApp, não passam neste teste.
 */
export function isStandardCaption(input: {
  store: Store;
  caption?: string;
}): boolean {
  const caption = cleanSpaces(input.caption || "");
  if (!caption.startsWith("✨")) return false;
  if ((caption.match(/\n\n/g) || []).length < 3) return false;
  if (/trabalhamos somente mediante encomenda/i.test(caption)) return false;
  if (/\bpara compartilhar\b/i.test(caption)) return false;
  if (/(^|\n)\s*teste\.?\s*($|\n)/i.test(caption)) return false;

  const signature = input.store.ownerName?.trim()
    ? `— ${input.store.ownerName.trim()} | ${input.store.name}`
    : `— ${input.store.name}`;
  if (!caption.includes(signature)) return false;
  if (input.store.whatsappDisplay?.trim()
    && !caption.includes(`📲 Encomendas pelo WhatsApp: ${input.store.whatsappDisplay.trim()}`)) {
    return false;
  }
  return true;
}

/**
 * Garante a legenda profissional antes de compartilhar/copiar.
 * Se já estiver padronizada (mesmo editada à mão), preserva o texto.
 */
export function ensureStandardCaption(input: {
  store: Store;
  product?: Product | null;
  title?: string;
  caption?: string;
  hashtags?: string;
}): EnsuredStandardCaption {
  const hashtags = normalizeHashtags(`${input.caption || ""} ${input.hashtags || ""}`);
  if (isStandardCaption(input)) {
    const caption = cleanSpaces((input.caption || "").replace(/#[\p{L}\p{N}_]+/gu, " "));
    return {
      caption,
      hashtags,
      fullText: `${caption}\n\n${hashtags}`,
      changed: caption !== cleanSpaces(input.caption || "")
        || hashtags !== cleanSpaces(input.hashtags || ""),
    };
  }

  const standard = buildStandardCaption(input);
  return {
    ...standard,
    changed: standard.caption !== cleanSpaces(input.caption || "")
      || standard.hashtags !== cleanSpaces(input.hashtags || ""),
  };
}
