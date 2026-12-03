// A card that shows a file of the vault. Ported from upstream desktop's canvas/FileCard.tsx (3.0.7): the files are
// read through `CanvasServices` (the vault API), and a card may still hold what older canvases kept (a web note id, a
// desktop absolute path), which `services.note` resolves to the note.

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  fileCardKind,
  fileCardTitle,
  subpathAnchor,
  subpathPage,
  type CanvasNode,
  type FileCardKind,
} from "@noteriv/core/canvas-utils";
import { extractEmbedSection } from "@noteriv/core/embed-utils";
import { extractHeadings } from "@noteriv/core/toc-utils";
import { CardChrome, cardColor, stopPointer, type CardHandlers } from "./CardChrome";
import { cardFileName, isVaultImageSrc, noteCardHtml, subpathText } from "./card-logic";
import { useImageUrl, useObjectUrl, useSeen } from "./media";
import type { CanvasLabels, CanvasPdfJs, CanvasServices } from "./services";

type CardText = CanvasLabels["card"];

/** A note read for a card: undefined while it is being read, null when the card's file is no note of the vault. */
type LoadedNote = { path: string; name: string; content: string } | null | undefined;

/**
 * The card's note, read once the card is wanted, and read again when the vault says the note changed (edited in
 * another tab or program, created after the card was made). What was shown stays until the new text is in.
 */
function useNote(services: CanvasServices, file: string, wanted: boolean): LoadedNote {
  const [loaded, setLoaded] = useState<{ file: string; note: LoadedNote } | null>(null);
  const [version, setVersion] = useState(0);
  const current = loaded && loaded.file === file ? loaded.note : undefined;
  const notePath = current?.path ?? null;

  useEffect(() => {
    if (!file || !wanted || !services.onFileChange) return;
    return services.onFileChange((path) => {
      if (path === notePath || path === file) setVersion((v) => v + 1);
    });
  }, [services, file, notePath, wanted]);

  useEffect(() => {
    if (!file || !wanted) return;
    let gone = false;
    services
      .note(file)
      .catch(() => null)
      .then((note) => {
        if (!gone) setLoaded({ file, note: note ? { path: note.path, name: note.name, content: note.content } : null });
      });
    return () => {
      gone = true;
    };
  }, [services, file, wanted, version]);
  return current;
}

// ─── A note ───

function NoteBody({ services, text, subpath, labels }: { services: CanvasServices; text: string; subpath: string | undefined; labels: CanvasLabels }) {
  const ref = useRef<HTMLDivElement>(null);
  const anchor = useMemo(() => subpathAnchor(subpath), [subpath]);
  const section = useMemo(() => extractEmbedSection(text, anchor), [text, anchor]);
  const html = useMemo(() => (section ? noteCardHtml(section, labels.card.moreLines) : ""), [section, labels]);

  // Pictures given by a path inside the vault are loaded through the vault, as the editor loads them.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let gone = false;
    for (const img of root.querySelectorAll("img")) {
      const src = img.getAttribute("src") ?? "";
      if (!isVaultImageSrc(src)) continue;
      let file = src;
      try {
        file = decodeURIComponent(src);
      } catch {
        // Kept as written.
      }
      img.removeAttribute("src");
      void services
        .imageUrl(file)
        .catch(() => null)
        .then((url) => {
          if (!gone && url) img.src = url;
        });
    }
    return () => {
      gone = true;
    };
  }, [html, services]);

  if (section === null) return <div className="canvas-card-status">{labels.card.noSection(subpathText(subpath, labels.card.page))}</div>;
  if (!section) return <div className="canvas-card-status">{labels.card.empty}</div>;

  return (
    <div
      ref={ref}
      className="canvas-card-note embed-content"
      // A wiki link opens its note; a web link opens outside the app, never in the app's own window.
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        const target = (e.target as HTMLElement).closest(".md-wikilink")?.getAttribute("data-target");
        if (!target) return;
        e.preventDefault();
        services.openWikiLink(target);
      }}
      onClick={(e) => {
        const link = (e.target as HTMLElement).closest("a");
        if (!link) return;
        e.preventDefault();
        const href = link.getAttribute("href") || "";
        if (/^https?:\/\//i.test(href)) services.openWebPage(href);
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

// ─── An image ───

function ImageBody({ services, file, seen, name, labels }: { services: CanvasServices; file: string; seen: boolean; name: string; labels: CanvasLabels }) {
  const { url, failed } = useImageUrl(services, file, seen);
  if (failed) return <div className="canvas-card-status">{labels.card.imageUnreadable}</div>;
  if (!url) return <div className="canvas-card-status">{labels.loading}</div>;
  return <img className="canvas-card-image" src={url} alt={name} draggable={false} />;
}

// ─── Sound and video ───

/** A player that reads its file only when asked to play. A recording can be large, and a canvas shows all its cards at once. */
function MediaBody({ services, file, kind, name, labels }: { services: CanvasServices; file: string; kind: "audio" | "video"; name: string; labels: CanvasLabels }) {
  const [wanted, setWanted] = useState(false);
  const { url, failed } = useObjectUrl(services, file, wanted);
  const player = useRef<HTMLMediaElement | null>(null);

  // The press on Play is what asked for the file, so start once it is here.
  useEffect(() => {
    if (url) player.current?.play()?.catch(() => {});
  }, [url]);

  if (!url) {
    return (
      <div className="canvas-card-media">
        <button
          type="button"
          className="canvas-card-button"
          disabled={wanted && !failed}
          onPointerDown={stopPointer}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => setWanted(true)}
        >
          {failed ? labels.card.unreadable : wanted ? labels.loading : kind === "audio" ? labels.card.playSound : labels.card.playVideo}
        </button>
      </div>
    );
  }
  return (
    <div className="canvas-card-media" onPointerDown={stopPointer} onDoubleClick={(e) => e.stopPropagation()}>
      {kind === "audio" ? (
        <audio ref={(el) => { player.current = el; }} controls src={url} title={name} />
      ) : (
        <video ref={(el) => { player.current = el; }} controls src={url} title={name} />
      )}
    </div>
  );
}

// ─── A PDF ───

interface PdfPage {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvasContext: CanvasRenderingContext2D; canvas: HTMLCanvasElement; viewport: unknown }): { promise: Promise<void>; cancel(): void };
}
interface PdfDocument {
  numPages: number;
  getPage(page: number): Promise<PdfPage>;
}

/** How wide a page is drawn, in pixels: sharp on a card a few hundred wide, and no more. */
const PDF_PREVIEW_WIDTH = 800;

/** One page of a PDF as a picture. The whole document opens in the PDF viewer. */
function PdfBody({ services, file, page, seen, labels }: { services: CanvasServices; file: string; page: number; seen: boolean; labels: CanvasLabels }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState<{ page: number; pages: number } | "failed" | null>(null);

  useEffect(() => {
    if (!seen) return;
    let gone = false;
    let loading: ReturnType<CanvasPdfJs["getDocument"]> | null = null;
    let drawing: { cancel(): void } | null = null;

    (async () => {
      const [pdfjs, bytes] = await Promise.all([services.loadPdfjs(), services.fileBytes(file)]);
      if (gone) return;
      if (!bytes) {
        setShown("failed");
        return;
      }
      loading = pdfjs.getDocument({ data: new Uint8Array(bytes) });
      const pdf = (await loading.promise) as PdfDocument;
      if (gone) return;
      const number = Math.min(Math.max(page, 1), pdf.numPages);
      const pdfPage = await pdf.getPage(number);
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (gone || !canvas || !context) return;
      const viewport = pdfPage.getViewport({ scale: PDF_PREVIEW_WIDTH / pdfPage.getViewport({ scale: 1 }).width });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const task = pdfPage.render({ canvasContext: context, canvas, viewport });
      drawing = task;
      await task.promise;
      if (!gone) setShown({ page: number, pages: pdf.numPages });
    })().catch(() => {
      // Cancelling the drawing on the way out also lands here.
      if (!gone) setShown("failed");
    });

    return () => {
      gone = true;
      drawing?.cancel();
      // Frees the document and the worker's copy of it.
      loading?.destroy?.().catch(() => {});
    };
  }, [services, file, page, seen]);

  return (
    <div className="canvas-card-pdf">
      {shown === "failed" ? (
        <div className="canvas-card-status">{labels.card.pdfUnreadable}</div>
      ) : (
        <>
          <canvas ref={canvasRef} style={shown ? undefined : { visibility: "hidden" }} />
          {!shown && <div className="canvas-card-status canvas-card-status-over">{labels.loading}</div>}
          {shown && <div className="canvas-card-caption">{labels.card.pageOf(shown.page, shown.pages)}</div>}
        </>
      )}
    </div>
  );
}

// ─── The card ───

const NOTE_ICON = (
  <>
    <path d="M4 1h5l4 4v9a1 1 0 01-1 1H4a1 1 0 01-1-1V2a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" />
    <path d="M9 1v4h4" stroke="currentColor" strokeWidth="1.3" />
  </>
);

const KIND_ICONS: Record<FileCardKind, React.ReactNode> = {
  note: NOTE_ICON,
  image: (
    <>
      <rect x="1" y="2" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="5" cy="6" r="1.5" stroke="currentColor" strokeWidth="1" />
      <path d="M1 11l4-3 3 2 3-4 4 5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  audio: <path d="M6 12V3l7-1.5V10M6 12a2 2 0 11-2-2 2 2 0 012 2zm7-2a2 2 0 11-2-2 2 2 0 012 2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />,
  video: (
    <>
      <rect x="1.5" y="3" width="13" height="10" rx="2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6.5 6v4l3.5-2-3.5-2z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </>
  ),
  pdf: (
    <>
      <path d="M4 1h5l4 4v9a1 1 0 01-1 1H4a1 1 0 01-1-1V2a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.5 9h5M5.5 11.5h5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  other: NOTE_ICON,
};

/**
 * A card that shows a file of the vault: a note as rendered text (all of it, or one heading), an image, one page of
 * a PDF, a player for sound or video. Any other file shows its name and a button that opens it.
 */
export function FileCard({
  node,
  selected,
  services,
  labels,
  onOpen,
  onHeadingMenu,
  ...handlers
}: {
  node: CanvasNode;
  selected: boolean;
  services: CanvasServices;
  labels: CanvasLabels;
  /** Open the card's file in the app. */
  onOpen: (nodeId: string) => void;
  /** Ask the canvas to show the list of the note's headings under the given point. */
  onHeadingMenu: (nodeId: string, at: { x: number; y: number }, headings: string[]) => void;
} & CardHandlers) {
  const cardRef = useRef<HTMLDivElement>(null);
  const seen = useSeen(cardRef);
  const file = node.file || "";
  const fileName = cardFileName(file);
  const named = fileCardKind(fileName);
  // A note by its extension, or a reference without one (an older canvas's note id) that may still be a note.
  const note = useNote(services, file, seen && (named === "note" || named === "other"));
  const kind: FileCardKind = note ? "note" : named;
  const headings = useMemo(() => (note ? extractHeadings(note.content).map((h) => h.text) : []), [note]);
  const color = cardColor(node.color);
  const title = note?.name || (file ? fileCardTitle(fileName) : "") || labels.card.noFile;
  const part = subpathText(node.subpath, labels.card.page);
  const text: CardText = labels.card;

  let body: React.ReactNode;
  if (!file) {
    body = <div className="canvas-card-status">{text.noFile}</div>;
  } else if (note) {
    body = <NoteBody services={services} text={note.content} subpath={node.subpath} labels={labels} />;
  } else if ((named === "note" || named === "other") && note === undefined) {
    body = <div className="canvas-card-status">{labels.loading}</div>;
  } else if (named === "note") {
    body = <div className="canvas-card-status">{labels.noteNotFound}</div>;
  } else if (named === "image") {
    body = <ImageBody key={file} services={services} file={file} seen={seen} name={title} labels={labels} />;
  } else if (named === "pdf") {
    body = <PdfBody key={file} services={services} file={file} page={subpathPage(node.subpath) ?? 1} seen={seen} labels={labels} />;
  } else if (named === "audio" || named === "video") {
    body = <MediaBody key={file} services={services} file={file} kind={named} name={title} labels={labels} />;
  } else {
    body = (
      <div className="canvas-card-other">
        <span className="canvas-card-other-name">{fileName}</span>
        <button
          type="button"
          className="canvas-card-button"
          onPointerDown={stopPointer}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={() => onOpen(node.id)}
        >
          {text.open}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      className={`canvas-node canvas-node-file${selected ? " selected" : ""}`}
      data-kind={kind}
      data-color={color.name}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...color.style }}
      onPointerDown={(e) => handlers.onPointerDown(node.id, e)}
      onDoubleClick={() => handlers.onDoubleClick(node.id)}
      onContextMenu={(e) => handlers.onContextMenu(node.id, e)}
    >
      <div className="canvas-node-header">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          {KIND_ICONS[kind]}
        </svg>
        <span className="file-name" title={file}>
          {title}
          {part && <span className="canvas-card-part"> › {part}</span>}
        </span>
        <span className="canvas-card-tools">
          {kind === "note" && (
            <button
              type="button"
              className={`canvas-card-tool${node.subpath ? " active" : ""}`}
              title={text.oneHeading}
              aria-label={text.oneHeading}
              disabled={headings.length === 0 && !node.subpath}
              onPointerDown={stopPointer}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                // The list closes on a click anywhere; this click is the one that opens it.
                e.stopPropagation();
                const box = e.currentTarget.getBoundingClientRect();
                onHeadingMenu(node.id, { x: box.left, y: box.bottom + 4 }, headings);
              }}
            >
              #
            </button>
          )}
          <button
            type="button"
            className="canvas-card-tool"
            title={text.open}
            aria-label={text.open}
            disabled={!file}
            onPointerDown={stopPointer}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => onOpen(node.id)}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M6 3H3v10h10v-3M9 3h4v4M13 3L7 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </span>
      </div>
      <div
        className="canvas-card-body"
        // A selected card scrolls its own content; otherwise the wheel zooms the canvas.
        onWheel={(e) => {
          if (selected) e.stopPropagation();
        }}
      >
        {body}
      </div>
      <CardChrome node={node} selected={selected} onAnchorPointerDown={handlers.onAnchorPointerDown} onResizePointerDown={handlers.onResizePointerDown} />
    </div>
  );
}
