import type { ContentFormat, ContentPhotoFit, ContentTemplate } from "./types";

export interface ContentFormatDefinition {
  id: ContentFormat;
  label: string;
  shortLabel: string;
  channel: string;
  width: number;
  height: number;
  ratioLabel: string;
  description: string;
}

export const CONTENT_FORMATS: ContentFormatDefinition[] = [
  {
    id: "story-instagram",
    label: "Story Instagram",
    shortLabel: "Story",
    channel: "Instagram",
    width: 1080,
    height: 1920,
    ratioLabel: "9:16",
    description: "Tela cheia para Stories",
  },
  {
    id: "post-instagram",
    label: "Post Instagram",
    shortLabel: "Post",
    channel: "Instagram",
    width: 1080,
    height: 1350,
    ratioLabel: "4:5",
    description: "Post vertical do feed",
  },
  {
    id: "status-whatsapp",
    label: "Status WhatsApp",
    shortLabel: "Status",
    channel: "WhatsApp",
    width: 1080,
    height: 1920,
    ratioLabel: "9:16",
    description: "Tela cheia para Status",
  },
  {
    id: "mensagem-whatsapp",
    label: "Mensagem WhatsApp",
    shortLabel: "Mensagem",
    channel: "WhatsApp",
    width: 1080,
    height: 1080,
    ratioLabel: "1:1",
    description: "Card quadrado para conversa",
  },
];

export const CONTENT_FORMAT_IDS = CONTENT_FORMATS.map((format) => format.id) as [
  ContentFormat,
  ...ContentFormat[],
];

export function contentFormat(id: string | null | undefined): ContentFormatDefinition {
  return CONTENT_FORMATS.find((format) => format.id === id) || CONTENT_FORMATS[1];
}

export interface ContentTemplateDefinition {
  id: ContentTemplate;
  label: string;
  description: string;
  panel: string;
  panelAlt: string;
  text: string;
  mutedText: string;
  accent: string;
  accentText: string;
  chip: string;
  chipText: string;
  line: string;
}

export const CONTENT_TEMPLATES: ContentTemplateDefinition[] = [
  {
    id: "classico-verde",
    label: "Clássico verde",
    description: "Verde da marca com creme e dourado",
    panel: "#214319",
    panelAlt: "#2f5d23",
    text: "#fffaf0",
    mutedText: "rgba(255,250,240,.78)",
    accent: "#c96f2e",
    accentText: "#ffffff",
    chip: "rgba(255,250,240,.14)",
    chipText: "#fffaf0",
    line: "rgba(255,250,240,.24)",
  },
  {
    id: "claro-premium",
    label: "Claro premium",
    description: "Creme elegante com verde profundo",
    panel: "#fffaf0",
    panelAlt: "#f3e7cf",
    text: "#214319",
    mutedText: "#746a5b",
    accent: "#2f5d23",
    accentText: "#ffffff",
    chip: "#edf5e6",
    chipText: "#214319",
    line: "rgba(179,134,60,.38)",
  },
  {
    id: "destaque-terracota",
    label: "Destaque terracota",
    description: "Terracota quente para chamar atenção",
    panel: "#9c4a1f",
    panelAlt: "#c96f2e",
    text: "#fffaf0",
    mutedText: "rgba(255,250,240,.82)",
    accent: "#214319",
    accentText: "#ffffff",
    chip: "rgba(255,250,240,.16)",
    chipText: "#fffaf0",
    line: "rgba(255,250,240,.26)",
  },
];

export const CONTENT_TEMPLATE_IDS = CONTENT_TEMPLATES.map((template) => template.id) as [
  ContentTemplate,
  ...ContentTemplate[],
];

export function contentTemplate(id: string | null | undefined): ContentTemplateDefinition {
  return CONTENT_TEMPLATES.find((template) => template.id === id) || CONTENT_TEMPLATES[0];
}

export const DEFAULT_CONTENT_FORMAT: ContentFormat = "post-instagram";
export const DEFAULT_CONTENT_TEMPLATE: ContentTemplate = "classico-verde";
export const DEFAULT_CONTENT_CTA = "Encomende pelo WhatsApp";
export const DEFAULT_CONTENT_PHOTO_FIT: ContentPhotoFit = "automatico";
export const DEFAULT_CONTENT_PHOTO_ZOOM = 100;
export const DEFAULT_CONTENT_PHOTO_POSITION = 50;

export interface ContentPhotoFitDefinition {
  id: ContentPhotoFit;
  label: string;
  description: string;
}

export const CONTENT_PHOTO_FITS: ContentPhotoFitDefinition[] = [
  {
    id: "automatico",
    label: "Automático",
    description: "Recomendado: mostra inteira quando o formato não combina",
  },
  {
    id: "inteira",
    label: "Mostrar inteira",
    description: "Produto completo, com fundo desfocado da própria foto",
  },
  {
    id: "preencher",
    label: "Preencher",
    description: "Ocupa a moldura e pode cortar as bordas",
  },
];

export const CONTENT_PHOTO_FIT_IDS = CONTENT_PHOTO_FITS.map((fit) => fit.id) as [
  ContentPhotoFit,
  ...ContentPhotoFit[],
];

export function contentPhotoFit(id: string | null | undefined): ContentPhotoFit {
  return CONTENT_PHOTO_FITS.some((fit) => fit.id === id)
    ? id as ContentPhotoFit
    : DEFAULT_CONTENT_PHOTO_FIT;
}

export function normalizeContentPhotoZoom(value: unknown): number {
  const zoom = Number(value);
  return Number.isFinite(zoom)
    ? Math.min(200, Math.max(100, Math.round(zoom)))
    : DEFAULT_CONTENT_PHOTO_ZOOM;
}

export function normalizeContentPhotoPosition(value: unknown): number {
  const position = Number(value);
  return Number.isFinite(position)
    ? Math.min(100, Math.max(0, Math.round(position)))
    : DEFAULT_CONTENT_PHOTO_POSITION;
}

/** Mistura usada ao gerar a semana: Story, Post, Status e Mensagem se alternam. */
export const WEEK_CONTENT_PLAN: {
  format: ContentFormat;
  template: ContentTemplate;
  scheduledTime: string;
}[] = [
  { format: "story-instagram", template: "classico-verde", scheduledTime: "11:30" },
  { format: "post-instagram", template: "claro-premium", scheduledTime: "18:30" },
  { format: "status-whatsapp", template: "destaque-terracota", scheduledTime: "11:30" },
  { format: "mensagem-whatsapp", template: "classico-verde", scheduledTime: "17:30" },
  { format: "story-instagram", template: "claro-premium", scheduledTime: "11:30" },
  { format: "post-instagram", template: "destaque-terracota", scheduledTime: "18:30" },
  { format: "status-whatsapp", template: "classico-verde", scheduledTime: "10:30" },
];
