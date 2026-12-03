import type { PluginApi } from "@noteriv/plugin-api";
import { listMarkdown, noteTitle } from "../shared/vault";
import { wikiLinkNote } from "./card-logic";

/** The part of pdf.js a PDF card uses. */
export interface CanvasPdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getDocument(src: { data: Uint8Array }): { promise: Promise<any>; destroy?(): Promise<void> };
}

/** Everything the canvas reads or opens outside its own document. */
export interface CanvasServices {
  /** Every note, for the "add note" picker and the folder picker. */
  notes(): Promise<{ path: string; name: string }[]>;
  /** A file node's note, from any reference it may hold (vault path, web note id, desktop absolute path). */
  note(ref: string): Promise<{ path: string; name: string; content: string } | null>;
  openNote(ref: string): void;
  /** Opens a file card's file in the app: its note, or another file of the vault. Resolves false when it cannot. */
  openFile(ref: string): Promise<boolean>;
  /** Opens the note a `[[wiki link]]` in a note card points at. */
  openWikiLink(target: string): void;
  /** Opens a web page outside the app (a browser tab on web, the system browser on desktop). */
  openWebPage(url: string): void;
  /** Images already in the vault, for the image picker. */
  images(): Promise<{ target: string; name: string }[]>;
  /** A URL an `<img>` can show for an image node's target. */
  imageUrl(target: string): Promise<string | null>;
  /** The bytes of a file card's file (a PDF, a recording…). Null when it cannot be read. */
  fileBytes(file: string): Promise<ArrayBuffer | null>;
  /** Stores a picked file as an attachment; returns its target. */
  uploadImage(file: File): Promise<string>;
  /** pdf.js, for the first page a PDF card shows. */
  loadPdfjs(): Promise<CanvasPdfJs>;
}

export interface CanvasLabels {
  searchNotes: string;
  noMatchingNotes: string;
  noteNotFound: string;
  pickImage: string;
  upload: string;
  uploading: string;
  noImages: string;
  loading: string;
  /** Default name of a new group. */
  group: string;
  /** What an empty text or sticky card says. */
  doubleClickToEdit: string;
  /** The placeholder of an edge's label box. */
  edgeLabel: string;
  // Toolbar
  select: string;
  addText: string;
  addSticky: string;
  addImage: string;
  addFile: string;
  addWebPage: string;
  addFolder: string;
  addGroup: string;
  draw: string;
  zoomIn: string;
  zoomOut: string;
  resetZoom: string;
  zoomToFit: string;
  deleteSelected: string;
  /** Right-click menu. */
  menu: {
    duplicate: string;
    stickyColor: string;
    color: string;
    noColor: string;
    ownColor: string;
    delete: string;
    addText: string;
    addSticky: string;
    addImage: string;
    addWebPage: string;
    addFolder: string;
    open: string;
    openInBrowser: string;
    copyAddress: string;
    changeAddress: string;
    showWholeNote: string;
    addLabel: string;
    editLabel: string;
    removeLabel: string;
    noArrows: string;
    oneArrow: string;
    bothArrows: string;
  };
  /** The names of the six preset colours, by name ("red"…). */
  colors: Record<string, string>;
  /** File, web page and unknown cards. */
  card: {
    open: string;
    noFile: string;
    noSection: (part: string) => string;
    empty: string;
    imageUnreadable: string;
    pdfUnreadable: string;
    unreadable: string;
    playSound: string;
    playVideo: string;
    pageOf: (page: number, pages: number) => string;
    page: (page: number) => string;
    moreLines: (count: number) => string;
    oneHeading: string;
    wholeNote: string;
    noAddress: string;
    unknown: (kind: string) => string;
    unknownPlain: string;
    openFailed: string;
  };
  /** The web address prompt. */
  prompt: {
    addTitle: string;
    changeTitle: string;
    add: string;
    change: string;
    cancel: string;
    invalid: string;
  };
  /** The folder picker. */
  folder: {
    title: string;
    search: string;
    top: string;
    notes: (count: number) => string;
    vaultEmpty: string;
    noMatch: string;
  };
  /** What the canvas says after adding the notes of a folder. */
  notice: {
    folderEmpty: string;
    noneAdded: string;
    added: (count: number) => string;
    skipped: (count: number) => string;
  };
}

/**
 * pdf.js 5 from the app's own copy (`public/pdf.min.mjs` and its worker, both apps), loaded natively past the
 * bundler, the way the PDF viewer loads it. Loaded once.
 */
let pdfjs: Promise<CanvasPdfJs> | null = null;
function loadPdfjs(): Promise<CanvasPdfJs> {
  if (!pdfjs) {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
    const nativeImport = new Function("u", "return import(u)") as (u: string) => Promise<unknown>;
    pdfjs = nativeImport("/pdf.min.mjs").then((mod) => {
      const lib = mod as CanvasPdfJs;
      lib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return lib;
    });
    pdfjs.catch(() => {
      pdfjs = null;
    });
  }
  return pdfjs;
}

/**
 * A web address opened the way a link in a note is: through a rendered `a.md-link`. The desktop app takes a click
 * on one to the system browser; a browser opens it in a new tab.
 */
function openWebPage(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const a = document.createElement("a");
  a.className = "md-link";
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.style.display = "none";
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
  }
}

export function pluginCanvasServices(api: PluginApi): CanvasServices {
  const notes = async () => (await listMarkdown(api.vault)).map((path) => ({ path, name: noteTitle(path) }));
  return {
    notes,
    async note(ref) {
      const path = await api.vault.resolve(ref);
      if (!path) return null;
      const content = await api.vault.read(path);
      return content === null ? null : { path, name: noteTitle(path), content };
    },
    openNote(ref) {
      void api.vault.resolve(ref).then((path) => {
        if (path) void api.workspace.openFile(path);
      });
    },
    async openFile(ref) {
      const note = await api.vault.resolve(ref).catch(() => null);
      return api.workspace.openFile(note ?? ref).catch(() => false);
    },
    openWikiLink(target) {
      void notes()
        .then((all) => wikiLinkNote(all.map((n) => n.path), target))
        .then((path) => {
          if (path) void api.workspace.openFile(path);
        })
        .catch(() => {});
    },
    openWebPage,
    images: () => api.vault.listAttachments(),
    imageUrl: (target) => api.vault.attachmentUrl(target),
    fileBytes: (file) => api.vault.readAttachment(file),
    uploadImage: (file) => api.vault.saveAttachment(file.name, file),
    loadPdfjs,
  };
}
