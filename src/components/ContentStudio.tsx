"use client";

import { CSSProperties, FormEvent, useMemo, useState } from "react";
import { buildStandardCaption, captionForCopy, ensureStandardCaption } from "@/lib/captions";
import {
  contentArtFileName,
  contentArtLayout,
  contentArtText,
  contentPhotoGeometry,
  renderContentArt,
} from "@/lib/content-art";
import {
  CONTENT_FORMATS,
  CONTENT_PHOTO_FITS,
  CONTENT_TEMPLATES,
  DEFAULT_CONTENT_CTA,
  DEFAULT_CONTENT_PHOTO_FIT,
  DEFAULT_CONTENT_PHOTO_POSITION,
  DEFAULT_CONTENT_PHOTO_ZOOM,
  contentFormat,
  contentTemplate,
} from "@/lib/content-studio";
import { formatDateBR } from "@/lib/format";
import type {
  ContentFormat,
  ContentIdea,
  ContentPhotoFit,
  ContentStatus,
  ContentTemplate,
  Product,
  Store,
} from "@/lib/types";
import { RichTextPreview, ZoomablePhoto, type LightboxPhoto } from "@/components/PhotoLightbox";

export interface ContentStudioData {
  store: Store;
  products: Product[];
  ideas: ContentIdea[];
  today: string;
}

type Request = (url: string, init?: RequestInit) => Promise<unknown>;
type Run = (action: () => Promise<void>, success: string) => Promise<boolean>;

interface IdeaDraft {
  productId: string | null;
  title: string;
  caption: string;
  hashtags: string;
  status: ContentStatus;
  scheduledFor: string | null;
  scheduledTime: string;
  format: ContentFormat;
  template: ContentTemplate;
  headline: string;
  cta: string;
  photoFit: ContentPhotoFit;
  photoZoom: number;
  photoPositionX: number;
  photoPositionY: number;
}

const statusLabels: Record<ContentStatus, string> = {
  ideia: "Ideia",
  agendado: "Agendado",
  postado: "Publicado",
};

function draftFromIdea(idea: ContentIdea): IdeaDraft {
  return {
    productId: idea.productId,
    title: idea.title,
    caption: idea.caption,
    hashtags: idea.hashtags,
    status: idea.status,
    scheduledFor: idea.scheduledFor,
    scheduledTime: idea.scheduledTime || "",
    format: idea.format || "post-instagram",
    template: idea.template || "classico-verde",
    headline: idea.headline || "",
    cta: idea.cta || DEFAULT_CONTENT_CTA,
    photoFit: idea.photoFit || DEFAULT_CONTENT_PHOTO_FIT,
    photoZoom: idea.photoZoom || DEFAULT_CONTENT_PHOTO_ZOOM,
    photoPositionX: idea.photoPositionX ?? DEFAULT_CONTENT_PHOTO_POSITION,
    photoPositionY: idea.photoPositionY ?? DEFAULT_CONTENT_PHOTO_POSITION,
  };
}

function isDirty(idea: ContentIdea, draft: IdeaDraft): boolean {
  return JSON.stringify(draft) !== JSON.stringify(draftFromIdea(idea));
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    textarea.remove();
    return ok;
  }
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ContentTab({ data, run, request, onOpenPhoto }: {
  data: ContentStudioData;
  run: Run;
  request: Request;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [formatFilter, setFormatFilter] = useState<"todos" | ContentFormat>("todos");
  const [statusFilter, setStatusFilter] = useState<"todos" | ContentStatus>("todos");
  const [drafts, setDrafts] = useState<Record<string, IdeaDraft>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [sharedPromptId, setSharedPromptId] = useState<string | null>(null);

  const filtered = useMemo(() => data.ideas.filter((idea) => {
    const effective = drafts[idea.id] || draftFromIdea(idea);
    return (formatFilter === "todos" || effective.format === formatFilter)
      && (statusFilter === "todos" || effective.status === statusFilter);
  }), [data.ideas, drafts, formatFilter, statusFilter]);

  function linkedProduct(idea: ContentIdea, draft: IdeaDraft) {
    return data.products.find((product) => product.id === draft.productId)
      || data.products.find((product) => product.id === idea.productId)
      || null;
  }

  function updateDraft(idea: ContentIdea, patch: Partial<IdeaDraft>) {
    setDrafts((current) => ({
      ...current,
      [idea.id]: { ...(current[idea.id] || draftFromIdea(idea)), ...patch },
    }));
  }

  async function persist(idea: ContentIdea, draft: IdeaDraft, success: string) {
    await run(async () => {
      await request(`/api/admin/ideas/${idea.id}`, {
        method: "PATCH",
        body: JSON.stringify(draft),
      });
      setDrafts((current) => {
        const next = { ...current };
        delete next[idea.id];
        return next;
      });
    }, success);
  }

  function artInput(idea: ContentIdea, draft: IdeaDraft) {
    const product = linkedProduct(idea, draft);
    return {
      idea: {
        ...idea,
        title: draft.title,
        caption: draft.caption,
        format: draft.format,
        template: draft.template,
        headline: draft.headline,
        cta: draft.cta,
        photoFit: draft.photoFit,
        photoZoom: draft.photoZoom,
        photoPositionX: draft.photoPositionX,
        photoPositionY: draft.photoPositionY,
        photoUrl: product?.photoUrl || idea.photoUrl,
      },
      product,
      store: data.store,
    };
  }

  function say(idea: ContentIdea, message: string) {
    setFeedback((current) => ({ ...current, [idea.id]: message }));
  }

  /**
   * Legenda antiga é padronizada antes de compartilhar/copiar e a versão
   * nova é salva. A gravação começa sem bloquear o gesto do usuário, para
   * não perder a abertura do compartilhamento/clipboard no Safari.
   */
  function prepareCaption(idea: ContentIdea, draft: IdeaDraft) {
    const ensured = ensureStandardCaption({
      store: data.store,
      product: linkedProduct(idea, draft),
      title: draft.title,
      caption: draft.caption,
      hashtags: draft.hashtags,
    });
    const effectiveDraft = ensured.changed
      ? { ...draft, caption: ensured.caption, hashtags: ensured.hashtags }
      : draft;
    let save: Promise<boolean> | null = null;
    if (ensured.changed) {
      updateDraft(idea, { caption: ensured.caption, hashtags: ensured.hashtags });
      save = request(`/api/admin/ideas/${idea.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...draftFromIdea(idea),
          caption: ensured.caption,
          hashtags: ensured.hashtags,
        }),
      }).then(() => true).catch(() => false);
    }
    return { draft: effectiveDraft, text: ensured.fullText, changed: ensured.changed, save };
  }

  async function captionSaveNote(prepared: ReturnType<typeof prepareCaption>): Promise<string> {
    if (!prepared.changed || !prepared.save) return "";
    return await prepared.save
      ? " Legenda antiga padronizada e salva."
      : " Legenda padronizada para este envio, mas não consegui salvar a nova versão.";
  }

  async function shareArt(idea: ContentIdea, draft: IdeaDraft) {
    const prepared = prepareCaption(idea, draft);
    const input = artInput(idea, prepared.draft);
    const text = prepared.text;
    setBusy(`${idea.id}:share`);
    say(idea, "");
    try {
      const blob = await renderContentArt(input);
      const file = new File([blob], contentArtFileName(input), { type: blob.type || "image/jpeg" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: prepared.draft.title, text, files: [file] });
        say(idea, `Arte enviada para o compartilhamento. Escolha Instagram ou WhatsApp e publique por lá.${await captionSaveNote(prepared)}`);
        setSharedPromptId(idea.id);
        return;
      }
      downloadBlob(blob, file.name);
      const copied = await copyText(text);
      const note = await captionSaveNote(prepared);
      say(idea, copied
        ? `Este navegador não compartilha arquivo direto: baixei a arte e copiei a legenda padronizada. É só anexar a imagem no Instagram ou WhatsApp e colar a legenda.${note}`
        : `Este navegador não compartilha arquivo direto: baixei a arte. Copie a legenda pelo botão abaixo e anexe a imagem onde for publicar.${note}`);
      setSharedPromptId(idea.id);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        say(idea, "Compartilhamento cancelado. A arte continua pronta aqui.");
      } else {
        say(idea, error instanceof Error ? error.message : "Não foi possível gerar a arte.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function downloadArt(idea: ContentIdea, draft: IdeaDraft) {
    const input = artInput(idea, draft);
    setBusy(`${idea.id}:download`);
    try {
      const blob = await renderContentArt(input);
      downloadBlob(blob, contentArtFileName(input));
      const format = contentFormat(draft.format);
      const layout = contentArtLayout(draft.format);
      say(idea, `Imagem baixada em alta qualidade (${layout.exportWidth}×${layout.exportHeight}). Anexe no ${format.channel} para publicar.`);
      setSharedPromptId(idea.id);
    } catch (error) {
      say(idea, error instanceof Error ? error.message : "Não foi possível baixar a arte.");
    } finally {
      setBusy(null);
    }
  }

  async function copyCaption(idea: ContentIdea, draft: IdeaDraft) {
    const prepared = prepareCaption(idea, draft);
    const copied = await copyText(prepared.text);
    const note = await captionSaveNote(prepared);
    say(idea, copied
      ? `Legenda padronizada copiada.${note}`
      : `Não consegui copiar automaticamente. Abra a legenda abaixo e copie manualmente.${note}`);
  }

  async function copyPhotoAndCaption(idea: ContentIdea, draft: IdeaDraft) {
    const product = linkedProduct(idea, draft);
    const photoUrl = product?.photoUrl || idea.photoUrl;
    const prepared = prepareCaption(idea, draft);
    const text = prepared.text;
    setBusy(`${idea.id}:copy-photo`);
    try {
      if (photoUrl && navigator.share) {
        const response = await fetch(photoUrl);
        if (!response.ok) throw new Error("photo");
        const blob = await response.blob();
        const file = new File([blob], "cantinho-monteiro-foto.jpg", { type: blob.type || "image/jpeg" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: prepared.draft.title, text, files: [file] });
          say(idea, `Foto original e legenda padronizada enviadas para compartilhamento.${await captionSaveNote(prepared)}`);
          return;
        }
      }
      const copied = await copyText(text);
      const note = await captionSaveNote(prepared);
      say(idea, copied
        ? `Legenda padronizada copiada. Para levar a foto junto, use Compartilhar arte ou Baixar imagem.${note}`
        : `Não consegui copiar automaticamente neste navegador.${note}`);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        say(idea, "Compartilhamento cancelado.");
      } else {
        const copied = await copyText(text);
        const note = await captionSaveNote(prepared);
        say(idea, copied
          ? `Legenda padronizada copiada. A foto pode ir pelo Compartilhar arte.${note}`
          : `Não consegui copiar neste navegador.${note}`);
      }
    } finally {
      setBusy(null);
    }
  }

  function openWhatsApp(idea: ContentIdea, draft: IdeaDraft) {
    const prepared = prepareCaption(idea, draft);
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(prepared.text)}`, "_blank", "noreferrer");
    say(idea, "WhatsApp aberto com a legenda padronizada. A arte precisa ser anexada pelo Compartilhar arte ou Baixar imagem, porque o link não anexa imagem sozinho.");
    void captionSaveNote(prepared).then((note) => {
      if (note) say(idea, `WhatsApp aberto com a legenda padronizada.${note} A arte precisa ser anexada pelo Compartilhar arte ou Baixar imagem.`);
    });
  }

  function standardize(idea: ContentIdea, draft: IdeaDraft) {
    const standard = buildStandardCaption({
      store: data.store,
      product: linkedProduct(idea, draft),
      title: draft.title,
      caption: draft.caption,
      hashtags: draft.hashtags,
    });
    updateDraft(idea, { caption: standard.caption, hashtags: standard.hashtags });
    say(idea, "Legenda padronizada na prévia. Toque em Salvar alterações para guardar.");
  }

  const counts = {
    total: data.ideas.length,
    agendado: data.ideas.filter((idea) => idea.status === "agendado").length,
    postado: data.ideas.filter((idea) => idea.status === "postado").length,
  };

  return (
    <section className="content-studio">
      <div className="studio-hero">
        <div>
          <span className="studio-eyebrow">Estúdio de conteúdo</span>
          <h2 className="section-title">Story, post e WhatsApp prontos</h2>
          <p>Crie, escolha o formato e compartilhe a arte pronta para publicar.</p>
          <div className="studio-stats" aria-label="Resumo de conteúdos">
            <span>{counts.total} conteúdos</span>
            <span>{counts.agendado} agendados</span>
            <span>{counts.postado} publicados</span>
          </div>
        </div>
        <div className="studio-hero-actions">
          <button className="btn-secondary" type="button" onClick={() => void run(async () => {
            await request("/api/admin/ideas/generate-week", { method: "POST", body: "{}" });
          }, "Semana gerada com Story, Post, Status e Mensagem.")}>
            Gerar semana
          </button>
          <button className="btn" type="button" onClick={() => setShowForm(!showForm)}>
            {showForm ? "Fechar" : "Novo conteúdo"}
          </button>
        </div>
      </div>

      {showForm && (
        <IdeaForm
          data={data}
          run={run}
          request={request}
          onDone={() => setShowForm(false)}
        />
      )}

      <div className="studio-filters" aria-label="Filtrar conteúdos">
        <div className="filter-row">
          <button type="button" className={formatFilter === "todos" ? "filter-chip active" : "filter-chip"}
            onClick={() => setFormatFilter("todos")}>Todos os formatos</button>
          {CONTENT_FORMATS.map((format) => (
            <button key={format.id} type="button"
              className={formatFilter === format.id ? "filter-chip active" : "filter-chip"}
              onClick={() => setFormatFilter(format.id)}>
              {format.label}
            </button>
          ))}
        </div>
        <div className="filter-row">
          {(["todos", "ideia", "agendado", "postado"] as const).map((status) => (
            <button key={status} type="button"
              className={statusFilter === status ? "filter-chip active" : "filter-chip"}
              onClick={() => setStatusFilter(status)}>
              {status === "todos" ? "Todos os status" : statusLabels[status]}
            </button>
          ))}
        </div>
      </div>

      <div className="card-list">
        {!data.ideas.length && (
          <div className="panel studio-empty">
            Nenhum conteúdo ainda. Toque em <strong>Gerar semana</strong> para criar Story, Post, Status e Mensagem a partir do cardápio.
          </div>
        )}
        {data.ideas.length > 0 && !filtered.length && (
          <div className="panel studio-empty">Nenhum conteúdo neste filtro.</div>
        )}

        {filtered.map((idea) => {
          const draft = drafts[idea.id] || draftFromIdea(idea);
          const dirty = isDirty(idea, draft);
          const product = linkedProduct(idea, draft);
          const format = contentFormat(draft.format);
          const expanded = expandedId === idea.id;
          const isBusy = busy?.startsWith(`${idea.id}:`);
          const ensuredCaption = ensureStandardCaption({
            store: data.store,
            product,
            title: draft.title,
            caption: draft.caption,
            hashtags: draft.hashtags,
          });

          return (
            <article className="idea-card studio-card" key={idea.id}>
              <div className="card-head studio-card-head">
                <div>
                  <h3>{draft.title}</h3>
                  <p className="muted">
                    {draft.scheduledFor ? formatDateBR(draft.scheduledFor) : "Sem data"}
                    {draft.scheduledTime ? ` às ${draft.scheduledTime}` : ""}
                    {" · "}{idea.productName || product?.name || "Sem produto vinculado"}
                  </p>
                </div>
                <div className="studio-badges">
                  <span className="badge">{format.label}</span>
                  <span className={`badge ${draft.status === "postado" ? "" : "warn"}`}>{statusLabels[draft.status]}</span>
                </div>
              </div>

              <StudioPreview
                idea={idea}
                draft={draft}
                product={product}
                store={data.store}
                onOpenPhoto={onOpenPhoto}
              />
              <p className="studio-preview-caption">
                Prévia {format.label} · exporta em alta qualidade {contentArtLayout(draft.format).exportWidth}×{contentArtLayout(draft.format).exportHeight}
                {format.height / format.width > 1.5 ? " · áreas seguras respeitadas" : ""}
              </p>

              <div className="studio-step">
                <span className="studio-step-label">1 · Formato</span>
                <div className="format-selector" role="radiogroup" aria-label="Formato de publicação">
                  {CONTENT_FORMATS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.format === option.id}
                      className={draft.format === option.id ? "format-option active" : "format-option"}
                      onClick={() => updateDraft(idea, { format: option.id })}
                    >
                      <span
                        className="format-shape"
                        style={{ aspectRatio: `${option.width} / ${option.height}` }}
                        aria-hidden="true"
                      />
                      <strong>{option.shortLabel}</strong>
                      <small>{option.channel} · {option.ratioLabel}</small>
                    </button>
                  ))}
                </div>
              </div>

              <div className="studio-step">
                <span className="studio-step-label">2 · Estilo</span>
                <div className="template-selector" role="radiogroup" aria-label="Template visual">
                  {CONTENT_TEMPLATES.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.template === option.id}
                      className={draft.template === option.id ? "template-option active" : "template-option"}
                      onClick={() => updateDraft(idea, { template: option.id })}
                    >
                      <span
                        className="template-swatch"
                        style={{ background: `linear-gradient(135deg, ${option.panelAlt}, ${option.panel})` }}
                        aria-hidden="true"
                      >
                        <i style={{ background: option.accent }} />
                      </span>
                      <strong>{option.label}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <div className="studio-step photo-fit-step">
                <div className="photo-fit-head">
                  <span className="studio-step-label">3 · Enquadramento da foto</span>
                  <button
                    className="btn-ghost photo-center-button"
                    type="button"
                    onClick={() => updateDraft(idea, {
                      photoZoom: DEFAULT_CONTENT_PHOTO_ZOOM,
                      photoPositionX: DEFAULT_CONTENT_PHOTO_POSITION,
                      photoPositionY: DEFAULT_CONTENT_PHOTO_POSITION,
                    })}
                  >
                    Centralizar
                  </button>
                </div>
                <div className="photo-fit-selector" role="radiogroup" aria-label="Modo de encaixe da foto">
                  {CONTENT_PHOTO_FITS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={draft.photoFit === option.id}
                      className={draft.photoFit === option.id ? "photo-fit-option active" : "photo-fit-option"}
                      onClick={() => updateDraft(idea, { photoFit: option.id })}
                    >
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </button>
                  ))}
                </div>
                <p className="studio-note">
                  {draft.photoFit === "preencher"
                    ? "Preencher ocupa toda a moldura e pode cortar as bordas da foto."
                    : "A foto inteira fica visível sobre um fundo desfocado feito dela mesma, sem zoom forçado."}
                </p>
                <div className="photo-adjustments">
                  <PhotoRangeControl
                    id={`photo-zoom-${idea.id}`}
                    label="Zoom da foto"
                    value={draft.photoZoom}
                    min={100}
                    max={200}
                    suffix="%"
                    onChange={(photoZoom) => updateDraft(idea, { photoZoom })}
                  />
                  <PhotoRangeControl
                    id={`photo-position-x-${idea.id}`}
                    label="Posição horizontal"
                    value={draft.photoPositionX}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(photoPositionX) => updateDraft(idea, { photoPositionX })}
                  />
                  <PhotoRangeControl
                    id={`photo-position-y-${idea.id}`}
                    label="Posição vertical"
                    value={draft.photoPositionY}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(photoPositionY) => updateDraft(idea, { photoPositionY })}
                  />
                </div>
              </div>

              {dirty && (
                <div className="studio-savebar">
                  <span>Alterações na prévia</span>
                  <button className="btn-ghost" type="button" onClick={() => setDrafts((current) => {
                    const next = { ...current };
                    delete next[idea.id];
                    return next;
                  })}>Descartar</button>
                  <button className="btn" type="button"
                    onClick={() => void persist(idea, draft, "Conteúdo atualizado.")}>
                    Salvar alterações
                  </button>
                </div>
              )}

              <div className="studio-step">
                <span className="studio-step-label">4 · Compartilhar</span>
                <button
                  className="btn studio-share-main"
                  type="button"
                  disabled={isBusy}
                  onClick={() => void shareArt(idea, draft)}
                >
                  {busy === `${idea.id}:share` ? "Gerando arte..." : "Compartilhar arte"}
                </button>
                <div className="studio-actions">
                  <button className="btn-secondary" type="button" disabled={isBusy}
                    onClick={() => void downloadArt(idea, draft)}>
                    {busy === `${idea.id}:download` ? "Gerando..." : "Baixar imagem"}
                  </button>
                  <button className="btn-secondary" type="button"
                    onClick={() => void copyCaption(idea, draft)}>
                    Copiar legenda
                  </button>
                  <button className="btn-secondary" type="button" disabled={isBusy}
                    onClick={() => void copyPhotoAndCaption(idea, draft)}>
                    Copiar foto + legenda
                  </button>
                  <button className="btn-secondary" type="button"
                    onClick={() => openWhatsApp(idea, draft)}>
                    Abrir WhatsApp
                  </button>
                </div>
                <p className="studio-note">
                  Compartilhar arte abre Instagram/WhatsApp para você escolher onde publicar.
                  No WhatsApp, a arte vai anexada pelo compartilhar ou baixar; o link sozinho não anexa imagem.
                </p>
                {feedback[idea.id] && <p className="studio-feedback" role="status">{feedback[idea.id]}</p>}

                {sharedPromptId === idea.id && draft.status !== "postado" && (
                  <div className="studio-published-prompt">
                    <strong>Já publicou?</strong>
                    <button className="btn" type="button" onClick={() => {
                      setSharedPromptId(null);
                      void persist(idea, { ...draft, status: "postado" }, "Marcado como publicado.");
                    }}>Marcar como publicado</button>
                    <button className="btn-secondary" type="button" onClick={() => {
                      setSharedPromptId(null);
                      void persist(idea, {
                        ...draft,
                        status: "agendado",
                        scheduledFor: draft.scheduledFor || data.today,
                      }, "Marcado como agendado.");
                    }}>Agendar</button>
                    <button className="btn-ghost" type="button" onClick={() => setSharedPromptId(null)}>
                      Agora não
                    </button>
                  </div>
                )}
              </div>

              <button
                className="btn-secondary studio-edit-toggle"
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpandedId(expanded ? null : idea.id)}
              >
                {expanded ? "Fechar edição" : "Editar textos e agendamento"}
              </button>

              {expanded && (
                <div className="inline-editor studio-editor">
                  <div className="field">
                    <label htmlFor={`headline-${idea.id}`}>Chamada da arte</label>
                    <input
                      id={`headline-${idea.id}`}
                      value={draft.headline}
                      maxLength={120}
                      placeholder={product?.name || "Ex.: Bolo de cenoura fresquinho"}
                      onChange={(event) => updateDraft(idea, { headline: event.target.value })}
                    />
                    <span className="char-count">{draft.headline.length}/120</span>
                  </div>
                  <div className="field">
                    <label htmlFor={`title-${idea.id}`}>Título do conteúdo</label>
                    <input
                      id={`title-${idea.id}`}
                      value={draft.title}
                      maxLength={180}
                      onChange={(event) => updateDraft(idea, { title: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`caption-${idea.id}`}>Descrição / legenda</label>
                    <textarea
                      id={`caption-${idea.id}`}
                      value={draft.caption}
                      maxLength={3000}
                      onChange={(event) => updateDraft(idea, { caption: event.target.value })}
                      placeholder="Escreva a legenda ou toque em Padronizar legenda."
                    />
                    <span className="char-count">{draft.caption.length}/3000</span>
                  </div>
                  <div className="field">
                    <label htmlFor={`hashtags-${idea.id}`}>Hashtags</label>
                    <textarea
                      id={`hashtags-${idea.id}`}
                      value={draft.hashtags}
                      maxLength={1000}
                      rows={2}
                      onChange={(event) => updateDraft(idea, { hashtags: event.target.value })}
                    />
                    <span className="char-count">{draft.hashtags.length}/1000</span>
                  </div>
                  <div className="field">
                    <label htmlFor={`cta-${idea.id}`}>Botão da arte (CTA)</label>
                    <input
                      id={`cta-${idea.id}`}
                      value={draft.cta}
                      maxLength={80}
                      onChange={(event) => updateDraft(idea, { cta: event.target.value })}
                    />
                  </div>
                  <div className="studio-editor-grid">
                    <div className="field">
                      <label htmlFor={`status-${idea.id}`}>Status</label>
                      <select
                        id={`status-${idea.id}`}
                        value={draft.status}
                        onChange={(event) => updateDraft(idea, { status: event.target.value as ContentStatus })}
                      >
                        <option value="ideia">Ideia</option>
                        <option value="agendado">Agendado</option>
                        <option value="postado">Publicado</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={`date-${idea.id}`}>Data</label>
                      <input
                        id={`date-${idea.id}`}
                        type="date"
                        value={draft.scheduledFor || ""}
                        onChange={(event) => updateDraft(idea, { scheduledFor: event.target.value || null })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`time-${idea.id}`}>Horário</label>
                      <input
                        id={`time-${idea.id}`}
                        type="time"
                        value={draft.scheduledTime}
                        onChange={(event) => updateDraft(idea, { scheduledTime: event.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor={`product-${idea.id}`}>Produto vinculado</label>
                      <select
                        id={`product-${idea.id}`}
                        value={draft.productId || ""}
                        onChange={(event) => updateDraft(idea, { productId: event.target.value || null })}
                      >
                        <option value="">Nenhum</option>
                        {data.products.map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="description-label"><span>Legenda pronta</span></div>
                    <RichTextPreview text={ensuredCaption.fullText} />
                    {ensuredCaption.changed && (
                      <p className="studio-note">Legenda antiga detectada: ela será padronizada e salva ao compartilhar ou copiar.</p>
                    )}
                  </div>

                  <div className="editor-actions">
                    <button className="btn-secondary wide" type="button"
                      onClick={() => standardize(idea, draft)}>
                      Padronizar legenda
                    </button>
                    <button className="btn-secondary" type="button"
                      onClick={() => setExpandedId(null)}>
                      Fechar
                    </button>
                    <button className="btn" type="button" disabled={!dirty}
                      onClick={() => void persist(idea, draft, "Conteúdo atualizado.")}>
                      Salvar alterações
                    </button>
                  </div>
                  <button className="btn-danger studio-delete" type="button" onClick={() => {
                    if (confirm("Excluir este conteúdo?")) {
                      void run(async () => {
                        await request(`/api/admin/ideas/${idea.id}`, { method: "DELETE" });
                      }, "Conteúdo excluído.");
                    }
                  }}>
                    Excluir conteúdo
                  </button>
                </div>
              )}

              {!expanded && (
                <details className="studio-caption-details">
                  <summary>Ver legenda pronta</summary>
                  <RichTextPreview
                    className="caption-preview"
                    text={ensuredCaption.fullText}
                  />
                  {ensuredCaption.changed && (
                    <p className="studio-note">Ao compartilhar ou copiar, esta legenda antiga é padronizada e salva automaticamente.</p>
                  )}
                </details>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PhotoRangeControl({
  id,
  label,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="photo-range-control" htmlFor={id}>
      <span>
        <strong>{label}</strong>
        <output htmlFor={id}>{value}{suffix}</output>
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function StudioPreview({ idea, draft, product, store, onOpenPhoto }: {
  idea: ContentIdea;
  draft: IdeaDraft;
  product: Product | null;
  store: Store;
  onOpenPhoto: (photo: LightboxPhoto) => void;
}) {
  const format = contentFormat(draft.format);
  const template = contentTemplate(draft.template);
  const photoUrl = product?.photoUrl || idea.photoUrl;
  const text = contentArtText({
    idea: { ...idea, ...draft, photoUrl },
    product,
    store,
  });
  const tall = format.height / format.width > 1.5;
  const square = format.height === format.width;
  const [photoSize, setPhotoSize] = useState<{ src: string; width: number; height: number } | null>(null);
  // Mesma geometria editorial do canvas, com a proporção real da foto.
  const layout = contentArtLayout(draft.format, {
    imageWidth: photoSize && photoSize.src === photoUrl ? photoSize.width : null,
    imageHeight: photoSize && photoSize.src === photoUrl ? photoSize.height : null,
    fit: draft.photoFit,
  });
  const basePanel = tall ? 440 : square ? 314 : 390;
  const panelScale = Math.min(1.55, Math.max(1, layout.panelHeight / basePanel));
  const editorial = layout.panelHeight > 700;

  const geometry = photoSize && photoSize.src === photoUrl
    ? contentPhotoGeometry({
      imageWidth: photoSize.width,
      imageHeight: photoSize.height,
      frame: layout.photoFrame,
      fit: draft.photoFit,
      zoom: draft.photoZoom,
      positionX: draft.photoPositionX,
      positionY: draft.photoPositionY,
    })
    : null;
  const frameStyle = {
    left: `${(layout.photoFrame.x / layout.width) * 100}%`,
    top: `${(layout.photoFrame.y / layout.height) * 100}%`,
    width: `${(layout.photoFrame.width / layout.width) * 100}%`,
    height: `${(layout.photoFrame.height / layout.height) * 100}%`,
    borderRadius: `${(layout.photoFrame.radius / layout.width) * 100}cqw`,
  };
  const mainPhotoStyle = geometry
    ? {
      left: `${((geometry.x - layout.photoFrame.x) / layout.photoFrame.width) * 100}%`,
      top: `${((geometry.y - layout.photoFrame.y) / layout.photoFrame.height) * 100}%`,
      width: `${(geometry.width / layout.photoFrame.width) * 100}%`,
      height: `${(geometry.height / layout.photoFrame.height) * 100}%`,
      borderRadius: geometry.wholePhotoVisible ? "3.5cqw" : "0",
    }
    : {
      inset: "0",
      width: "100%",
      height: "100%",
      objectFit: draft.photoFit === "preencher" ? "cover" as const : "contain" as const,
      objectPosition: `${draft.photoPositionX}% ${draft.photoPositionY}%`,
      transform: `scale(${draft.photoZoom / 100})`,
      transformOrigin: `${draft.photoPositionX}% ${draft.photoPositionY}%`,
    };
  const panelStyle = {
    height: `${(layout.panelHeight / layout.height) * 100}%`,
    bottom: `${(layout.panelBottom / layout.height) * 100}%`,
    left: `${(layout.panelInsetX / layout.width) * 100}%`,
    right: `${(layout.panelInsetX / layout.width) * 100}%`,
    borderRadius: `${(layout.panelRadius / layout.width) * 100}cqw`,
    background: `linear-gradient(145deg, ${template.panelAlt}, ${template.panel})`,
    color: template.text,
    "--art-panel-scale": panelScale,
  } as CSSProperties;
  const logoStyle = {
    width: `${(layout.logoSize / layout.width) * 100}cqw`,
    height: `${(layout.logoSize / layout.width) * 100}cqw`,
    top: `${(layout.logoTop / layout.height) * 100}%`,
    left: `${(layout.logoLeft / layout.width) * 100}%`,
  };

  return (
    <div
      className={`studio-preview ${tall ? "is-tall" : ""} ${square ? "is-square" : ""}`}
      style={{
        aspectRatio: `${format.width} / ${format.height}`,
        background: `linear-gradient(160deg, ${template.panelAlt}, ${template.panel})`,
        color: template.text,
      }}
      aria-label={`Prévia ${format.label} no estilo ${template.label}`}
    >
      <div className="studio-preview-photo">
        {photoUrl ? (
          <ZoomablePhoto
            className="studio-preview-photo-button"
            photo={{
              src: photoUrl,
              alt: product?.name || draft.title,
              title: draft.title,
              subtitle: product?.name || undefined,
            }}
            onOpen={onOpenPhoto}
          >
            {/* Fundo desfocado da própria foto, como Instagram/WhatsApp. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="studio-preview-blurred" src={photoUrl} alt="" aria-hidden="true" />
            <span
              className={`studio-preview-frame ${geometry?.wholePhotoVisible ? "is-whole" : ""}`}
              style={frameStyle}
              aria-hidden="true"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="studio-preview-frame-blurred" src={photoUrl} alt="" aria-hidden="true" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="studio-preview-main-photo"
                src={photoUrl}
                alt={product?.name || draft.title}
                style={mainPhotoStyle}
                ref={(image) => {
                  // Foto em cache pode terminar antes da hidratação; sem
                  // isto o onLoad não dispara e a prévia cai no fallback.
                  if (
                    image?.complete
                    && image.naturalWidth
                    && image.naturalHeight
                    && (photoSize?.src !== photoUrl
                      || photoSize.width !== image.naturalWidth
                      || photoSize.height !== image.naturalHeight)
                  ) {
                    setPhotoSize({
                      src: photoUrl,
                      width: image.naturalWidth,
                      height: image.naturalHeight,
                    });
                  }
                }}
                onLoad={(event) => {
                  const image = event.currentTarget;
                  if (image.naturalWidth && image.naturalHeight) {
                    setPhotoSize({
                      src: photoUrl,
                      width: image.naturalWidth,
                      height: image.naturalHeight,
                    });
                  }
                }}
              />
            </span>
          </ZoomablePhoto>
        ) : (
          <div className="studio-preview-placeholder" style={frameStyle}>
            <span>{store.name}</span>
            <small>Adicione uma foto ao produto para a arte ficar completa</small>
          </div>
        )}
      </div>

      {store.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="studio-preview-logo" src={store.logoUrl} alt="" style={logoStyle} />
      )}

      <div className="studio-preview-panel" style={panelStyle}>
        <div className="studio-preview-topline">
          <span
            className="studio-preview-seal"
            style={{ background: template.chip, color: template.chipText, borderColor: template.line }}
          >
            feito sob encomenda
          </span>
          {text.priceLabel && <span className="studio-preview-price">{text.priceLabel}</span>}
        </div>

        <strong className="studio-preview-headline">{text.headline}</strong>
        <p className="studio-preview-description" style={{ color: template.mutedText }}>
          {text.description}
        </p>

        {editorial && store.slogan && (
          <div className="studio-preview-editorial" aria-hidden="true">
            <span className="studio-preview-divider" />
            <em>“{store.slogan}”</em>
          </div>
        )}

        <div className="studio-preview-action">
          {text.sizeLabel && (
            <span
              className="studio-preview-size"
              style={{ background: template.chip, color: template.chipText, borderColor: template.line }}
            >
              {text.sizeLabel}
            </span>
          )}
          <span
            className="studio-preview-cta"
            style={{ background: template.accent, color: template.accentText }}
          >
            <strong>{text.cta}</strong>
            {store.whatsappDisplay && <small>{store.whatsappDisplay}</small>}
          </span>
        </div>

        <div className="studio-preview-footer">
          <span className="studio-preview-brandline">
            {store.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={store.logoUrl} alt="" />
            )}
            <strong>{store.name}</strong>
          </span>
          {store.slogan && !editorial && (
            <small className="studio-preview-slogan" style={{ color: template.mutedText }}>
              “{store.slogan}”
            </small>
          )}
        </div>
      </div>
    </div>
  );
}


function IdeaForm({ data, run, request, onDone }: {
  data: ContentStudioData;
  run: Run;
  request: Request;
  onDone: () => void;
}) {
  const [form, setForm] = useState<IdeaDraft>({
    productId: data.products[0]?.id || null,
    title: "",
    caption: "",
    hashtags: "#CantinhoMonteiro #ComidaCaseira #Encomendas #SaborCaseiro",
    status: "ideia",
    scheduledFor: data.today,
    scheduledTime: "11:30",
    format: "story-instagram",
    template: "classico-verde",
    headline: "",
    cta: DEFAULT_CONTENT_CTA,
    photoFit: DEFAULT_CONTENT_PHOTO_FIT,
    photoZoom: DEFAULT_CONTENT_PHOTO_ZOOM,
    photoPositionX: DEFAULT_CONTENT_PHOTO_POSITION,
    photoPositionY: DEFAULT_CONTENT_PHOTO_POSITION,
  });

  function product() {
    return data.products.find((item) => item.id === form.productId) || null;
  }

  function standardize() {
    const selected = product();
    const standard = buildStandardCaption({
      store: data.store,
      product: selected,
      title: form.title || selected?.name || data.store.name,
      caption: form.caption,
      hashtags: form.hashtags,
    });
    setForm((current) => ({
      ...current,
      title: current.title || selected?.name || current.title,
      headline: current.headline || selected?.name || "",
      caption: standard.caption,
      hashtags: standard.hashtags,
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await request("/api/admin/ideas", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          title: form.title.trim() || product()?.name || "Novo conteúdo",
        }),
      });
      onDone();
    }, "Conteúdo criado.");
  }

  return (
    <form className="panel studio-form" onSubmit={submit}>
      <h2>Novo conteúdo</h2>
      <p className="muted">Escolha o produto, o formato e o estilo. Depois é só compartilhar a arte.</p>

      <div className="studio-step">
        <span className="studio-step-label">Formato</span>
        <div className="format-selector" role="radiogroup" aria-label="Formato de publicação">
          {CONTENT_FORMATS.map((option) => (
            <button key={option.id} type="button" role="radio"
              aria-checked={form.format === option.id}
              className={form.format === option.id ? "format-option active" : "format-option"}
              onClick={() => setForm({ ...form, format: option.id })}>
              <span className="format-shape"
                style={{ aspectRatio: `${option.width} / ${option.height}` }} aria-hidden="true" />
              <strong>{option.shortLabel}</strong>
              <small>{option.channel} · {option.ratioLabel}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="studio-step">
        <span className="studio-step-label">Estilo</span>
        <div className="template-selector" role="radiogroup" aria-label="Template visual">
          {CONTENT_TEMPLATES.map((option) => (
            <button key={option.id} type="button" role="radio"
              aria-checked={form.template === option.id}
              className={form.template === option.id ? "template-option active" : "template-option"}
              onClick={() => setForm({ ...form, template: option.id })}>
              <span className="template-swatch"
                style={{ background: `linear-gradient(135deg, ${option.panelAlt}, ${option.panel})` }}
                aria-hidden="true">
                <i style={{ background: option.accent }} />
              </span>
              <strong>{option.label}</strong>
            </button>
          ))}
        </div>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="new-idea-product">Produto vinculado</label>
          <select id="new-idea-product" value={form.productId || ""}
            onChange={(event) => setForm({ ...form, productId: event.target.value || null })}>
            <option value="">Nenhum</option>
            {data.products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="new-idea-title">Título</label>
          <input id="new-idea-title" value={form.title} maxLength={180}
            placeholder={product()?.name || "Ex.: Bolo de cenoura da semana"}
            onChange={(event) => setForm({ ...form, title: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="new-idea-headline">Chamada da arte</label>
          <input id="new-idea-headline" value={form.headline} maxLength={120}
            placeholder={product()?.name || "Chamada curta e bonita"}
            onChange={(event) => setForm({ ...form, headline: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="new-idea-cta">Botão da arte (CTA)</label>
          <input id="new-idea-cta" value={form.cta} maxLength={80}
            onChange={(event) => setForm({ ...form, cta: event.target.value })} />
        </div>
        <div className="field full">
          <label htmlFor="new-idea-caption">Descrição / legenda</label>
          <textarea id="new-idea-caption" value={form.caption} maxLength={3000}
            placeholder="Escreva a legenda ou toque em Padronizar legenda."
            onChange={(event) => setForm({ ...form, caption: event.target.value })} />
          <span className="char-count">{form.caption.length}/3000</span>
        </div>
        <div className="field full">
          <label htmlFor="new-idea-hashtags">Hashtags</label>
          <textarea id="new-idea-hashtags" value={form.hashtags} maxLength={1000} rows={2}
            onChange={(event) => setForm({ ...form, hashtags: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="new-idea-status">Status</label>
          <select id="new-idea-status" value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value as ContentStatus })}>
            <option value="ideia">Ideia</option>
            <option value="agendado">Agendado</option>
            <option value="postado">Publicado</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="new-idea-date">Data</label>
          <input id="new-idea-date" type="date" value={form.scheduledFor || ""}
            onChange={(event) => setForm({ ...form, scheduledFor: event.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="new-idea-time">Horário</label>
          <input id="new-idea-time" type="time" value={form.scheduledTime}
            onChange={(event) => setForm({ ...form, scheduledTime: event.target.value })} />
        </div>
      </div>

      <div className="product-form-preview">
        <div className="description-label"><span>Legenda pronta</span></div>
        <RichTextPreview text={captionForCopy(form.caption, form.hashtags)} />
      </div>

      <div className="editor-actions" style={{ marginTop: "1rem" }}>
        <button className="btn-secondary" type="button" onClick={standardize}>Padronizar legenda</button>
        <button className="btn" type="submit">Criar conteúdo</button>
      </div>
    </form>
  );
}
