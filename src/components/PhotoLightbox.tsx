"use client";

import {
  PointerEvent as ReactPointerEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export interface LightboxPhoto {
  src: string;
  alt: string;
  title?: string;
  subtitle?: string;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ZoomablePhoto({
  photo,
  className = "",
  imageClassName = "",
  badge = true,
  children,
  onOpen,
}: {
  photo: LightboxPhoto;
  className?: string;
  imageClassName?: string;
  badge?: boolean;
  children?: ReactNode;
  onOpen: (photo: LightboxPhoto) => void;
}) {
  return (
    <button
      className={`zoomable-photo ${className}`.trim()}
      type="button"
      onClick={() => onOpen(photo)}
      aria-label={`Ampliar foto: ${photo.title || photo.alt}`}
    >
      {children || (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={imageClassName} src={photo.src} alt={photo.alt} loading="lazy" />
      )}
      {badge && (
        <span className="zoom-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
            strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.8-3.8M11 8v6M8 11h6" />
          </svg>
          Ampliar
        </span>
      )}
    </button>
  );
}

interface Transform {
  scale: number;
  x: number;
  y: number;
}

export function PhotoLightbox({
  photo,
  onClose,
}: {
  photo: LightboxPhoto | null;
  onClose: () => void;
}) {
  if (!photo) return null;
  return (
    <PhotoLightboxInner
      key={`${photo.src}-${photo.title || photo.alt}`}
      photo={photo}
      onClose={onClose}
    />
  );
}

function PhotoLightboxInner({
  photo,
  onClose,
}: {
  photo: LightboxPhoto;
  onClose: () => void;
}) {
  const [transform, setTransform] = useState<Transform>({ scale: 1, x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    startTransform: Transform;
    startDistance: number;
    startMidpoint: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef(0);

  const clampTransform = useCallback((next: Transform): Transform => {
    const scale = clamp(next.scale, MIN_SCALE, MAX_SCALE);
    if (scale <= 1.01) return { scale: 1, x: 0, y: 0 };

    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage || !image) return { ...next, scale };

    const stageRect = stage.getBoundingClientRect();
    const baseWidth = image.offsetWidth;
    const baseHeight = image.offsetHeight;
    const maxX = Math.max(0, (baseWidth * scale - stageRect.width) / 2 + 24);
    const maxY = Math.max(0, (baseHeight * scale - stageRect.height) / 2 + 24);
    return {
      scale,
      x: clamp(next.x, -maxX, maxX),
      y: clamp(next.y, -maxY, maxY),
    };
  }, []);

  const setZoom = useCallback((scale: number, center?: { x: number; y: number }) => {
    setTransform((current) => {
      const nextScale = clamp(scale, MIN_SCALE, MAX_SCALE);
      if (nextScale <= 1.01) return { scale: 1, x: 0, y: 0 };
      if (!center || !stageRef.current) {
        return clampTransform({ ...current, scale: nextScale });
      }
      const rect = stageRef.current.getBoundingClientRect();
      const cx = center.x - rect.left - rect.width / 2;
      const cy = center.y - rect.top - rect.height / 2;
      const ratio = nextScale / current.scale;
      return clampTransform({
        scale: nextScale,
        x: cx - (cx - current.x) * ratio,
        y: cy - (cy - current.y) * ratio,
      });
    });
  }, [clampTransform]);

  const reset = useCallback(() => setTransform({ scale: 1, x: 0, y: 0 }), []);

  useEffect(() => {
    pointersRef.current.clear();
    gestureRef.current = null;
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 30);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "+" || event.key === "=") {
        setTransform((current) => clampTransform({ ...current, scale: current.scale + 0.5 }));
      }
      if (event.key === "-") {
        setTransform((current) => clampTransform({ ...current, scale: current.scale - 0.5 }));
      }
      if (event.key === "0") reset();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
    };
  }, [clampTransform, onClose, reset]);

  function pointerDistance(points: { x: number; y: number }[]) {
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }

  function pointerMidpoint(points: { x: number; y: number }[]) {
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  }

  function beginGesture() {
    const points = [...pointersRef.current.values()];
    gestureRef.current = {
      startTransform: transform,
      startDistance: pointerDistance(points),
      startMidpoint: pointerMidpoint(points),
      moved: false,
    };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    beginGesture();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId) || !gestureRef.current) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointersRef.current.values()];
    const gesture = gestureRef.current;
    const midpoint = pointerMidpoint(points);
    const dx = midpoint.x - gesture.startMidpoint.x;
    const dy = midpoint.y - gesture.startMidpoint.y;
    if (Math.hypot(dx, dy) > 4) gesture.moved = true;

    if (points.length >= 2 && gesture.startDistance > 0) {
      const scale = clamp(
        gesture.startTransform.scale * (pointerDistance(points) / gesture.startDistance),
        MIN_SCALE,
        MAX_SCALE,
      );
      const ratio = scale / gesture.startTransform.scale;
      const rect = stageRef.current?.getBoundingClientRect();
      const cx = rect ? gesture.startMidpoint.x - rect.left - rect.width / 2 : 0;
      const cy = rect ? gesture.startMidpoint.y - rect.top - rect.height / 2 : 0;
      setTransform(clampTransform({
        scale,
        x: cx - (cx - gesture.startTransform.x) * ratio + dx,
        y: cy - (cy - gesture.startTransform.y) * ratio + dy,
      }));
      return;
    }

    if (gesture.startTransform.scale > 1) {
      setTransform(clampTransform({
        ...gesture.startTransform,
        x: gesture.startTransform.x + dx,
        y: gesture.startTransform.y + dy,
      }));
    }
  }

  function endPointer(event: ReactPointerEvent<HTMLDivElement>) {
    const wasSingle = pointersRef.current.size === 1;
    const moved = gestureRef.current?.moved;
    pointersRef.current.delete(event.pointerId);

    if (wasSingle && !moved && event.type === "pointerup") {
      const now = Date.now();
      if (now - lastTapRef.current < 320) {
        lastTapRef.current = 0;
        if (transform.scale > 1.05) reset();
        else setZoom(2.5, { x: event.clientX, y: event.clientY });
      } else {
        lastTapRef.current = now;
      }
    }

    if (pointersRef.current.size) beginGesture();
    else gestureRef.current = null;
  }

  return (
    <div
      className="photo-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={photo.title || photo.alt}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="photo-lightbox-head">
        <div className="photo-lightbox-title">
          <strong>{photo.title || photo.alt}</strong>
          {photo.subtitle && <span>{photo.subtitle}</span>}
        </div>
        <button
          ref={closeRef}
          className="lightbox-icon-button"
          type="button"
          onClick={onClose}
          aria-label="Fechar foto ampliada"
        >
          ×
        </button>
      </div>

      <div
        ref={stageRef}
        className={`photo-lightbox-stage ${transform.scale > 1 ? "is-zoomed" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onWheel={(event) => {
          event.preventDefault();
          setZoom(transform.scale + (event.deltaY < 0 ? 0.35 : -0.35), {
            x: event.clientX,
            y: event.clientY,
          });
        }}
        onDoubleClick={(event) => {
          if (transform.scale > 1.05) reset();
          else setZoom(2.5, { x: event.clientX, y: event.clientY });
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imageRef}
          src={photo.src}
          alt={photo.alt}
          draggable={false}
          style={{
            transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          }}
        />
      </div>

      <div className="photo-lightbox-controls" aria-label="Controles de zoom">
        <button type="button" onClick={() => setZoom(transform.scale - 0.5)}
          disabled={transform.scale <= MIN_SCALE} aria-label="Diminuir zoom">−</button>
        <span aria-live="polite">{Math.round(transform.scale * 100)}%</span>
        <button type="button" onClick={() => setZoom(transform.scale + 0.5)}
          disabled={transform.scale >= MAX_SCALE} aria-label="Aumentar zoom">+</button>
        <button className="lightbox-reset" type="button" onClick={reset}
          disabled={transform.scale === 1}>Resetar</button>
      </div>
      <p className="photo-lightbox-hint">Pinça para ampliar · arraste para mover · toque duas vezes para alternar</p>
    </div>
  );
}

export function RichTextPreview({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  const lines = text.split("\n");
  return (
    <div className={`rich-preview ${className}`.trim()}>
      {lines.map((line, lineIndex) => {
        if (!line.trim()) return <div className="rich-preview-space" key={lineIndex} />;
        const parts = line.split(/(\*[^*]+\*|#[\p{L}\p{N}_]+)/gu).filter(Boolean);
        return (
          <p key={lineIndex}>
            {parts.map((part, partIndex) => {
              if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
                return <strong key={partIndex}>{part.slice(1, -1)}</strong>;
              }
              if (part.startsWith("#")) {
                return <span className="rich-hashtag" key={partIndex}>{part}</span>;
              }
              return <span key={partIndex}>{part}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}
