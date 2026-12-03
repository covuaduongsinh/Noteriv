// Canvas board (nodes, edges, freehand strokes), shared by web and desktop since 2.5b. Ported from the web app's
// CanvasView, itself a port of desktop's Canvas.tsx; brought up to upstream 3.0.7 (web page cards, file cards by
// kind, notes from a folder, edge labels / ends / colours, a colour of one's own). All I/O goes through
// `CanvasServices` (see services.ts): note previews and the note picker, opening a note or a web page, images and
// other files. The document is the tab's content: JSON, after a frontmatter block when the file has one (web notes
// carry `canvas: true`; desktop `.canvas` files are plain JSON).

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from "react";
import {
  CanvasData,
  CanvasNode,
  CanvasEdge,
  CanvasEnd,
  CanvasSide,
  CANVAS_COLORS,
  arrowHeadPath,
  canvasBounds,
  canvasColorCss,
  cardsForFiles,
  createTextNode,
  createFileNode,
  createGroupNode,
  createLinkNode,
  createStickyNode,
  createImageNode,
  createDrawingNode,
  createEdge,
  edgeEnds,
  edgeGeometry,
  edgeSides,
  fileCardKind,
  headingSubpath,
  isHexColor,
  notesInFolder,
  pastedWebUrl,
  serializeCanvas,
  parseCanvas,
  getAnchorPoint,
  generateId,
  recalcEdgeSides,
  recalcEdgesFor,
  STICKY_COLORS,
  stickyBackground,
  subpathPage,
} from "@noteriv/core/canvas-utils";
import { splitFrontmatter } from "@noteriv/core/frontmatter-utils";
import { CardChrome, cardColor } from "./CardChrome";
import { edgeEndFields, folderNotice, isAttachmentRef } from "./card-logic";
import { FileCard } from "./FileCard";
import { LinkCard } from "./LinkCard";
import { useImageUrl, useSeen } from "./media";
import { AddressPrompt, FolderPicker, HeadingMenu } from "./Pickers";
import type { CanvasLabels, CanvasServices } from "./services";

// ─── Props ───

interface CanvasViewProps {
  content: string;
  onChange: (content: string) => void;
  services: CanvasServices;
  labels: CanvasLabels;
}

// ─── Constants ───

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;
const MIN_NODE_W = 100;
const MIN_NODE_H = 60;

type CanvasTool = "select" | "text" | "sticky" | "image" | "draw";

const DRAW_STROKE_COLORS = [
  "#cdd6f4", "#f38ba8", "#fab387", "#f9e2af", "#a6e3a1", "#89dceb", "#cba6f7",
];

// ─── Sub-components ───

function EdgeLine({ edge, nodes, selected, hideLabel, onClick, onDoubleClick, onContextMenu }: {
  edge: CanvasEdge; nodes: CanvasNode[]; selected: boolean;
  /** While the label is being typed, the box it is typed in stands in its place. */
  hideLabel: boolean;
  onClick: (id: string, e: React.MouseEvent) => void;
  onDoubleClick: (id: string) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const fromNode = nodes.find((n) => n.id === edge.fromNode);
  const toNode = nodes.find((n) => n.id === edge.toNode);
  if (!fromNode || !toNode) return null;

  // A JSON Canvas file may leave the sides out: they are then chosen from where the two cards are.
  const sides = edgeSides(edge, fromNode, toNode);
  const { path, from, to, middle } = edgeGeometry(fromNode, toNode, sides.from, sides.to);
  const ends = edgeEnds(edge);
  const color = canvasColorCss(edge.color);
  const headClass = `canvas-edge-arrowhead${selected ? " selected" : ""}`;
  const headStyle = color ? { fill: color } : undefined;

  return (
    // The handlers are on the group: the line itself lies over the wider path and takes the clicks that land on it.
    <g className="canvas-edge" onClick={(e) => onClick(edge.id, e)} onDoubleClick={() => onDoubleClick(edge.id)} onContextMenu={(e) => onContextMenu(edge.id, e)}>
      <path d={path} fill="none" stroke="transparent" strokeWidth={14} style={{ pointerEvents: "stroke", cursor: "pointer" }} />
      <path d={path} className={`canvas-edge-line${selected ? " selected" : ""}`} style={color ? { stroke: color } : undefined} />
      {/* Drawn as shapes of their own so that they take the edge's colour */}
      {ends.to === "arrow" && <path d={arrowHeadPath(to, sides.to)} className={headClass} style={headStyle} />}
      {ends.from === "arrow" && <path d={arrowHeadPath(from, sides.from)} className={headClass} style={headStyle} />}
      {edge.label && !hideLabel && <text x={middle.x} y={middle.y} className="canvas-edge-label">{edge.label}</text>}
    </g>
  );
}

function TextNodeView({ node, selected, editing, placeholder, onPointerDown, onDoubleClick, onTextChange, onTextBlur, onAnchorPointerDown, onResizePointerDown, onContextMenu }: {
  node: CanvasNode; selected: boolean; editing: boolean; placeholder: string;
  onPointerDown: (id: string, e: React.PointerEvent) => void; onDoubleClick: (id: string) => void;
  onTextChange: (id: string, text: string) => void; onTextBlur: () => void;
  onAnchorPointerDown: (nodeId: string, side: string, e: React.PointerEvent) => void;
  onResizePointerDown: (nodeId: string, corner: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.selectionStart = textareaRef.current.value.length;
    }
  }, [editing]);

  const color = cardColor(node.color);

  return (
    <div className={`canvas-node canvas-node-text${selected ? " selected" : ""}`} data-color={color.name}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...color.style }}
      onPointerDown={(e) => onPointerDown(node.id, e)} onDoubleClick={() => onDoubleClick(node.id)} onContextMenu={(e) => onContextMenu(node.id, e)}>
      <div className="canvas-node-body">
        {editing ? (
          <textarea ref={textareaRef} value={node.text || ""} onChange={(e) => onTextChange(node.id, e.target.value)} onBlur={onTextBlur} onPointerDown={(e) => e.stopPropagation()} />
        ) : (
          <div className="node-text-display">{node.text || placeholder}</div>
        )}
      </div>
      <CardChrome node={node} selected={selected} onAnchorPointerDown={onAnchorPointerDown} onResizePointerDown={onResizePointerDown} />
    </div>
  );
}

function GroupNodeView({ node, services, selected, editingLabel, defaultLabel, onPointerDown, onDoubleClick, onLabelChange, onLabelBlur, onResizePointerDown, onContextMenu }: {
  defaultLabel: string;
  node: CanvasNode; services: CanvasServices; selected: boolean; editingLabel: boolean;
  onPointerDown: (id: string, e: React.PointerEvent) => void; onDoubleClick: (id: string) => void;
  onLabelChange: (id: string, label: string) => void; onLabelBlur: () => void;
  onResizePointerDown: (nodeId: string, corner: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editingLabel && inputRef.current) { inputRef.current.focus(); inputRef.current.select(); }
  }, [editingLabel]);

  const color = cardColor(node.color);
  // A background picture, as a canvas made in Obsidian can give a group.
  const groupRef = useRef<HTMLDivElement>(null);
  const seen = useSeen(groupRef);
  const background = useImageUrl(services, node.background, seen).url;
  const backgroundStyle: React.CSSProperties = background
    ? {
        backgroundImage: `url("${background}")`,
        backgroundPosition: "center",
        backgroundRepeat: node.backgroundStyle === "repeat" ? "repeat" : "no-repeat",
        backgroundSize: node.backgroundStyle === "repeat" ? "auto" : node.backgroundStyle === "ratio" ? "contain" : "cover",
      }
    : {};

  return (
    <div ref={groupRef} className={`canvas-node canvas-node-group${selected ? " selected" : ""}`} data-color={color.name}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...(background ? { borderColor: color.style.borderColor } : color.style), ...backgroundStyle }}
      onPointerDown={(e) => onPointerDown(node.id, e)} onDoubleClick={() => onDoubleClick(node.id)} onContextMenu={(e) => onContextMenu(node.id, e)}>
      <div className="canvas-group-label">
        {editingLabel ? (
          <input ref={inputRef} value={node.label || ""} onChange={(e) => onLabelChange(node.id, e.target.value)} onBlur={onLabelBlur}
            onKeyDown={(e) => { if (e.key === "Enter") onLabelBlur(); }} onPointerDown={(e) => e.stopPropagation()} />
        ) : (node.label || defaultLabel)}
      </div>
      <CardChrome node={node} selected={selected} anchors={false} onAnchorPointerDown={() => {}} onResizePointerDown={onResizePointerDown} />
    </div>
  );
}

function StickyNoteView({ node, selected, editing, placeholder, onPointerDown, onDoubleClick, onTextChange, onTextBlur, onAnchorPointerDown, onResizePointerDown, onContextMenu }: {
  node: CanvasNode; selected: boolean; editing: boolean; placeholder: string;
  onPointerDown: (id: string, e: React.PointerEvent) => void; onDoubleClick: (id: string) => void;
  onTextChange: (id: string, text: string) => void; onTextBlur: () => void;
  onAnchorPointerDown: (nodeId: string, side: string, e: React.PointerEvent) => void;
  onResizePointerDown: (nodeId: string, corner: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing && textareaRef.current) { textareaRef.current.focus(); textareaRef.current.selectionStart = textareaRef.current.value.length; }
  }, [editing]);

  const rotation = node.rotation ?? 0;

  return (
    <div className={`canvas-node canvas-node-sticky${selected ? " selected" : ""}`} data-sticky-color={node.color || "yellow"}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, transform: `rotate(${rotation}deg)`, background: stickyBackground(node.color) }}
      onPointerDown={(e) => onPointerDown(node.id, e)} onDoubleClick={() => onDoubleClick(node.id)} onContextMenu={(e) => onContextMenu(node.id, e)}>
      <div className="canvas-sticky-body">
        {editing ? (
          <textarea ref={textareaRef} value={node.text || ""} onChange={(e) => onTextChange(node.id, e.target.value)} onBlur={onTextBlur} onPointerDown={(e) => e.stopPropagation()} />
        ) : (
          <div className="sticky-text-display">{node.text || placeholder}</div>
        )}
      </div>
      <CardChrome node={node} selected={selected} onAnchorPointerDown={onAnchorPointerDown} onResizePointerDown={onResizePointerDown} />
    </div>
  );
}

function ImageNodeView({ node, services, selected, onPointerDown, onDoubleClick, onAnchorPointerDown, onResizePointerDown, onContextMenu }: {
  node: CanvasNode; services: CanvasServices; selected: boolean;
  onPointerDown: (id: string, e: React.PointerEvent) => void; onDoubleClick: (id: string) => void;
  onAnchorPointerDown: (nodeId: string, side: string, e: React.PointerEvent) => void;
  onResizePointerDown: (nodeId: string, corner: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  // node.file: a link target from `vault.saveAttachment`/`listAttachments`, or an older form (web attachment id,
  // desktop absolute path) the host still resolves. Read once the card has been on screen.
  const cardRef = useRef<HTMLDivElement>(null);
  const seen = useSeen(cardRef);
  const src = useImageUrl(services, node.file, seen).url;
  const color = cardColor(node.color);

  return (
    <div ref={cardRef} className={`canvas-node canvas-node-image${selected ? " selected" : ""}`} data-color={color.name}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height, ...color.style }}
      onPointerDown={(e) => onPointerDown(node.id, e)} onDoubleClick={() => onDoubleClick(node.id)} onContextMenu={(e) => onContextMenu(node.id, e)}>
      {src ? (
        <img src={src} alt="" draggable={false} />
      ) : (
        <div className="canvas-image-placeholder">
          <svg width="24" height="24" viewBox="0 0 16 16" fill="none">
            <rect x="1" y="2" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" />
            <circle cx="5" cy="6" r="1.5" stroke="currentColor" strokeWidth="1" />
            <path d="M1 11l4-3 3 2 3-4 4 5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      <CardChrome node={node} selected={selected} onAnchorPointerDown={onAnchorPointerDown} onResizePointerDown={onResizePointerDown} />
    </div>
  );
}

/** A card of a kind this version does not know. It keeps its place; what it holds is not shown. */
function UnknownNodeView({ node, selected, labels, onPointerDown, onAnchorPointerDown, onResizePointerDown, onContextMenu }: {
  node: CanvasNode; selected: boolean; labels: CanvasLabels;
  onPointerDown: (id: string, e: React.PointerEvent) => void;
  onAnchorPointerDown: (nodeId: string, side: string, e: React.PointerEvent) => void;
  onResizePointerDown: (nodeId: string, corner: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const kind = typeof node.extra?.type === "string" ? node.extra.type : "";
  return (
    <div className={`canvas-node canvas-node-unknown${selected ? " selected" : ""}`}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
      onPointerDown={(e) => onPointerDown(node.id, e)} onContextMenu={(e) => onContextMenu(node.id, e)}>
      <div className="canvas-card-status">{kind ? labels.card.unknown(kind) : labels.card.unknownPlain}</div>
      <CardChrome node={node} selected={selected} onAnchorPointerDown={onAnchorPointerDown} onResizePointerDown={onResizePointerDown} />
    </div>
  );
}

function DrawingNodeView({ node, selected, onPointerDown, onContextMenu }: {
  node: CanvasNode; selected: boolean;
  onPointerDown: (id: string, e: React.PointerEvent) => void;
  onContextMenu: (id: string, e: React.MouseEvent) => void;
}) {
  const points = node.drawingPoints || [];
  if (points.length < 2) return null;
  const polylinePoints = points.map(([px, py]) => `${px},${py}`).join(" ");

  return (
    <div className={`canvas-node canvas-node-drawing${selected ? " selected" : ""}`}
      style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
      onPointerDown={(e) => { e.stopPropagation(); onPointerDown(node.id, e); }} onContextMenu={(e) => onContextMenu(node.id, e)}>
      <svg viewBox={`0 0 ${node.width} ${node.height}`} preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", top: 0, left: 0, width: node.width, height: node.height, overflow: "visible" }}>
        <polyline points={polylinePoints} fill="none" stroke={node.strokeColor || "#cdd6f4"} strokeWidth={node.strokeWidth || 3} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** One entry of the file picker: what the card keeps, the name shown, and where the file is (empty for a web attachment). */
interface PickerFile {
  file: string;
  name: string;
  detail: string;
}

/** File picker overlay: every file of the vault where the host lists them, otherwise the notes. */
function FilePicker({ files, allFiles, onSelect, onClose, labels }: {
  files: PickerFile[] | null;
  /** The list holds every kind of file, not only notes. */
  allFiles: boolean;
  labels: CanvasLabels;
  onSelect: (file: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const filtered = useMemo(() => {
    if (!files) return [];
    if (!query) return files;
    const q = query.toLowerCase();
    return files.filter((f) => f.name.toLowerCase().includes(q) || f.detail.toLowerCase().includes(q));
  }, [files, query]);
  const active = Math.min(selectedIndex, Math.max(filtered.length - 1, 0));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSelectedIndex(Math.min(active + 1, filtered.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSelectedIndex(Math.max(active - 1, 0)); }
    else if (e.key === "Enter" && filtered[active]) { e.preventDefault(); onSelect(filtered[active].file); }
    // Kept from the canvas's own Escape handler, which would also clear what is selected.
    else if (e.key === "Escape") { e.stopPropagation(); onClose(); }
  };

  return (
    <div className="canvas-file-picker" onClick={onClose}>
      <div className="canvas-file-picker-inner" onClick={(e) => e.stopPropagation()}>
        <div className="canvas-file-picker-header">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <circle cx="7" cy="7" r="5" stroke="var(--text-muted)" strokeWidth="1.3" />
            <path d="M11 11l3 3" stroke="var(--text-muted)" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
          <input ref={inputRef} type="text" value={query} onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }} onKeyDown={handleKeyDown} placeholder={allFiles ? labels.searchFiles : labels.searchNotes} />
        </div>
        <div className="canvas-file-picker-list">
          {filtered.slice(0, 50).map((f, i) => (
            <button key={f.file} className={`canvas-file-picker-item${i === active ? " active" : ""}`} onClick={() => onSelect(f.file)}>
              <span>{f.name.replace(/\.(md|markdown)$/i, "")}</span>
              {f.detail && <span className="file-path">{f.detail}</span>}
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="canvas-picker-empty">{files === null ? labels.loading : allFiles ? labels.noMatchingFiles : labels.noMatchingNotes}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Image picker: images already in the vault (attachments), or a new one uploaded from the computer. */
function ImagePicker({ services, labels, onSelect, onClose }: { services: CanvasServices; labels: CanvasLabels; onSelect: (target: string) => void; onClose: () => void }) {
  const [images, setImages] = useState<{ target: string; name: string; url: string | null }[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await services.images().catch(() => []);
      const withUrls = await Promise.all(list.map(async (img) => ({ ...img, url: await services.imageUrl(img.target).catch(() => null) })));
      if (!cancelled) setImages(withUrls);
    })();
    return () => {
      cancelled = true;
    };
  }, [services]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      onSelect(await services.uploadImage(file));
    } catch {
      setUploading(false);
    }
  };

  return (
    <div className="canvas-file-picker" onClick={onClose} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div className="canvas-file-picker-inner" onClick={(e) => e.stopPropagation()}>
        <div className="canvas-file-picker-header" style={{ justifyContent: "space-between" }}>
          <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{labels.pickImage}</span>
          <button className="canvas-toolbar-btn" style={{ width: "auto", padding: "0 8px", fontSize: 12 }} disabled={uploading} onClick={() => fileInput.current?.click()}>
            {uploading ? labels.uploading : labels.upload}
          </button>
          <input ref={fileInput} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => void upload(e.target.files?.[0])} />
        </div>
        <div className="canvas-file-picker-list" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, padding: 8 }}>
          {images === null && <div style={{ padding: 16, color: "var(--text-muted)", fontSize: 13 }}>{labels.loading}</div>}
          {images !== null && images.length === 0 && (
            <div style={{ padding: 16, color: "var(--text-muted)", fontSize: 13, gridColumn: "1 / -1" }}>{labels.noImages}</div>
          )}
          {images?.map((img) => (
            <button key={img.target} onClick={() => onSelect(img.target)} style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 0, overflow: "hidden", background: "var(--bg-tertiary)", cursor: "pointer", aspectRatio: "1" }} title={img.name}>
              {img.url && <img src={img.url} alt={img.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The row of colours in a menu: none, the six presets, and one of the user's own. */
function ColorRow({ current, labels, onPick, onPickOwn }: {
  current: string;
  labels: CanvasLabels;
  onPick: (color: string) => void;
  /** A colour from the colour chooser. It is applied as it is chosen, so the menu stays open. */
  onPickOwn: (color: string) => void;
}) {
  return (
    <>
      <div style={{ padding: "4px 10px", fontSize: 11, color: "var(--text-muted)" }}>{labels.menu.color}</div>
      <div className="canvas-context-submenu">
        <div className={`canvas-color-dot${current === "" ? " active" : ""}`} style={{ background: "var(--bg-hover)" }} title={labels.menu.noColor} onClick={() => onPick("")} />
        {CANVAS_COLORS.map((c) => (
          <div key={c.preset} className={`canvas-color-dot${current === c.preset ? " active" : ""}`} style={{ background: c.hex }} title={labels.colors[c.name] ?? c.name} onClick={() => onPick(c.preset)} />
        ))}
        <label className={`canvas-color-dot canvas-color-own${isHexColor(current) ? " active" : ""}`} style={isHexColor(current) ? { background: current } : undefined} title={labels.menu.ownColor}>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(current) ? current : "#888888"} onChange={(e) => onPickOwn(e.target.value)} />
        </label>
      </div>
    </>
  );
}

/** What a right-click landed on, which decides what the menu offers. */
type MenuTarget = { kind: "canvas" } | { kind: "node"; node: CanvasNode } | { kind: "edge"; edge: CanvasEdge };

interface MenuActions {
  onDelete: () => void;
  onDuplicate: () => void;
  onColorChange: (color: string, keepOpen?: boolean) => void;
  onStickyColorChange: (color: string) => void;
  onAddTextNode: () => void;
  onAddStickyNote: () => void;
  onAddImage: () => void;
  onAddWebPage: () => void;
  onAddFolder: () => void;
  onOpen: () => void;
  onCopyAddress: () => void;
  onChangeAddress: () => void;
  onShowWholeNote: () => void;
  onEditLabel: () => void;
  onRemoveLabel: () => void;
  onEdgeEnds: (from: CanvasEnd, to: CanvasEnd) => void;
  onClose: () => void;
}

function CanvasContextMenu({ x, y, target, labels, actions }: { x: number; y: number; target: MenuTarget; labels: CanvasLabels; actions: MenuActions }) {
  const { onClose } = actions;
  useEffect(() => {
    const handleClick = () => onClose();
    window.addEventListener("click", handleClick);
    return () => window.removeEventListener("click", handleClick);
  }, [onClose]);

  const menu = labels.menu;
  const node = target.kind === "node" ? target.node : null;
  const edge = target.kind === "edge" ? target.edge : null;
  const ends = edge ? edgeEnds(edge) : null;
  const endChoices: { label: string; from: CanvasEnd; to: CanvasEnd }[] = [
    { label: menu.noArrows, from: "none", to: "none" },
    { label: menu.oneArrow, from: "none", to: "arrow" },
    { label: menu.bothArrows, from: "arrow", to: "arrow" },
  ];

  return (
    <div className="canvas-context-menu" style={{ left: x, top: y }} onClick={(e) => e.stopPropagation()}>
      {node && (
        <>
          {node.type === "link" && (
            <>
              <button className="canvas-context-item" onClick={actions.onOpen}>{menu.openInBrowser}</button>
              <button className="canvas-context-item" onClick={actions.onCopyAddress}>{menu.copyAddress}</button>
              <button className="canvas-context-item" onClick={actions.onChangeAddress}>{menu.changeAddress}</button>
              <div className="canvas-context-divider" />
            </>
          )}
          {node.type === "file" && (
            <>
              <button className="canvas-context-item" onClick={actions.onOpen}>{menu.open}</button>
              {node.subpath && fileCardKind(node.file || "") !== "pdf" && (
                <button className="canvas-context-item" onClick={actions.onShowWholeNote}>{menu.showWholeNote}</button>
              )}
              <div className="canvas-context-divider" />
            </>
          )}
          <button className="canvas-context-item" onClick={actions.onDuplicate}>{menu.duplicate}</button>
          <div className="canvas-context-divider" />
          {node.type === "sticky" ? (
            <>
              <div style={{ padding: "4px 10px", fontSize: 11, color: "var(--text-muted)" }}>{menu.stickyColor}</div>
              <div className="canvas-context-submenu">
                {Object.entries(STICKY_COLORS).map(([name, hex]) => (
                  <div key={name} className={`canvas-sticky-color-dot${node.color === name ? " active" : ""}`} style={{ background: hex }} onClick={() => actions.onStickyColorChange(name)} />
                ))}
              </div>
            </>
          ) : node.type !== "drawing" && node.type !== "unknown" ? (
            <ColorRow current={node.color || ""} labels={labels} onPick={(color) => actions.onColorChange(color)} onPickOwn={(color) => actions.onColorChange(color, true)} />
          ) : null}
          <div className="canvas-context-divider" />
          <button className="canvas-context-item danger" onClick={actions.onDelete}>{menu.delete}</button>
        </>
      )}
      {edge && ends && (
        <>
          <button className="canvas-context-item" onClick={actions.onEditLabel}>{edge.label ? menu.editLabel : menu.addLabel}</button>
          {edge.label && <button className="canvas-context-item" onClick={actions.onRemoveLabel}>{menu.removeLabel}</button>}
          <div className="canvas-context-divider" />
          {endChoices.map((choice) => (
            <button key={choice.label} className={`canvas-context-item${ends.from === choice.from && ends.to === choice.to ? " active" : ""}`} onClick={() => actions.onEdgeEnds(choice.from, choice.to)}>
              {choice.label}
            </button>
          ))}
          <div className="canvas-context-divider" />
          <ColorRow current={edge.color || ""} labels={labels} onPick={(color) => actions.onColorChange(color)} onPickOwn={(color) => actions.onColorChange(color, true)} />
          <div className="canvas-context-divider" />
          <button className="canvas-context-item danger" onClick={actions.onDelete}>{menu.delete}</button>
        </>
      )}
      {target.kind === "canvas" && (
        <>
          <button className="canvas-context-item" onClick={actions.onAddTextNode}>{menu.addText}</button>
          <button className="canvas-context-item" onClick={actions.onAddStickyNote}>{menu.addSticky}</button>
          <button className="canvas-context-item" onClick={actions.onAddImage}>{menu.addImage}</button>
          <button className="canvas-context-item" onClick={actions.onAddWebPage}>{menu.addWebPage}</button>
          <button className="canvas-context-item" onClick={actions.onAddFolder}>{menu.addFolder}</button>
        </>
      )}
    </div>
  );
}

function Minimap({ nodes, panX, panY, zoom, viewportWidth, viewportHeight }: {
  nodes: CanvasNode[]; panX: number; panY: number; zoom: number; viewportWidth: number; viewportHeight: number;
}) {
  const bounds = canvasBounds(nodes);
  if (!bounds) return null;

  const pad = 100;
  const minX = bounds.minX - pad, minY = bounds.minY - pad;
  const worldW = bounds.maxX + pad - minX;
  const worldH = bounds.maxY + pad - minY;
  const mmW = 160;
  const mmH = 100;
  const scale = Math.min(mmW / worldW, mmH / worldH);

  const vpLeft = -panX / zoom;
  const vpTop = -panY / zoom;
  const vpW = viewportWidth / zoom;
  const vpH = viewportHeight / zoom;

  return (
    <div className="canvas-minimap">
      {nodes.map((n) => (
        <div key={n.id} className="canvas-minimap-node"
          style={{ left: (n.x - minX) * scale, top: (n.y - minY) * scale, width: Math.max(n.width * scale, 2), height: Math.max(n.height * scale, 2) }} />
      ))}
      <div className="canvas-minimap-viewport" style={{ left: (vpLeft - minX) * scale, top: (vpTop - minY) * scale, width: vpW * scale, height: vpH * scale }} />
    </div>
  );
}

// ─── Main Canvas Component ───

export function CanvasView({ content, onChange, services, labels }: CanvasViewProps) {
  // The frontmatter block (web notes: `canvas: true`, the marker isCanvasContent looks for) is kept as it was and put
  // back on every save; serializeCanvas only produces the JSON. Desktop `.canvas` files have none and get none.
  const frontmatterRef = useRef<string>("");
  const [canvasData, setCanvasData] = useState<CanvasData>(() => {
    const { frontmatter, body } = splitFrontmatter(content);
    frontmatterRef.current = frontmatter;
    return parseCanvas(body);
  });
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingNode, setIsDraggingNode] = useState(false);
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const [imagePicker, setImagePicker] = useState<{ atX: number; atY: number; replacingNodeId: string | null } | null>(null);
  // Asking for a web address: for a new card (and where to put it), or to change the address of one.
  const [addressPrompt, setAddressPrompt] = useState<{ nodeId: string | null; at?: { x: number; y: number } } | null>(null);
  // The list of a note's headings, opened from a note card.
  const [headingMenu, setHeadingMenu] = useState<{ nodeId: string; x: number; y: number; headings: string[] } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string | null; edgeId?: string } | null>(null);
  // A short message about what was just done, such as how many cards were added.
  const [notice, setNotice] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 800, h: 600 });

  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [drawStrokeColor, setDrawStrokeColor] = useState("#cdd6f4");
  const [drawStrokeWidth] = useState(3);

  const [isDrawing, setIsDrawing] = useState(false);
  const [currentDrawPoints, setCurrentDrawPoints] = useState<number[][]>([]);
  const drawPointsRef = useRef<number[][]>([]);

  const [drawingEdge, setDrawingEdge] = useState<{ fromNode: string; fromSide: string; mouseX: number; mouseY: number } | null>(null);
  const [resizing, setResizing] = useState<{ nodeId: string; corner: string; startX: number; startY: number; origX: number; origY: number; origW: number; origH: number } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const nodeDragRef = useRef<{ nodeId: string; startX: number; startY: number; nodePositions: Map<string, { x: number; y: number }> } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Where the pointer last was over the canvas, so a pasted address lands there.
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const didFitRef = useRef(false);
  // The viewport's size once it has been measured for real (not the initial default): fitting before frames wrong.
  const measuredRef = useRef<{ w: number; h: number } | null>(null);

  const [filePickerFiles, setFilePickerFiles] = useState<{ files: PickerFile[] | null; allFiles: boolean }>({ files: null, allFiles: false });

  useEffect(() => {
    if (!showFilePicker) return;
    let cancelled = false;
    setFilePickerFiles({ files: null, allFiles: false });
    void (async () => {
      // Every file where the vault lists them; the notes otherwise (or when listing them failed).
      const all = services.files ? await services.files().catch(() => null) : null;
      if (all) return { files: all.map((f) => ({ file: f.path, name: f.name, detail: isAttachmentRef(f.path) ? "" : f.path })), allFiles: true };
      const notes = await services.notes().catch(() => []);
      return { files: notes.map((n) => ({ file: n.path, name: n.name, detail: n.path })), allFiles: false };
    })().then((picked) => {
      if (!cancelled) setFilePickerFiles(picked);
    });
    return () => {
      cancelled = true;
    };
  }, [showFilePicker, services]);

  // Take the keyboard when the canvas opens, so its shortcuts work without a click on it first.
  useEffect(() => {
    viewportRef.current?.focus({ preventScroll: true });
  }, []);

  // ─── Observe viewport size ───
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) measuredRef.current = { w: width, h: height };
        setViewportSize({ w: width, h: height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ─── Debounced save ───
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  /** The document as last written (or loaded): an incoming `content` equal to it is our own echo. */
  const writtenRef = useRef(content);
  const pendingRef = useRef<CanvasData | null>(null);
  const flush = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const data = pendingRef.current;
    if (!data) return;
    pendingRef.current = null;
    const doc = frontmatterRef.current + serializeCanvas(data);
    writtenRef.current = doc;
    onChangeRef.current(doc);
  }, []);
  const scheduleSave = useCallback((data: CanvasData) => {
    pendingRef.current = data;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(flush, 500);
  }, [flush]);

  // Closing the tab must not lose the last edit made within the debounce.
  useEffect(() => flush, [flush]);

  // The tab's content changed elsewhere (source mode, the file on disk, a collaborator): show that document.
  useEffect(() => {
    if (content === writtenRef.current) return;
    writtenRef.current = content;
    pendingRef.current = null;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const { frontmatter, body } = splitFrontmatter(content);
    frontmatterRef.current = frontmatter;
    setCanvasData(parseCanvas(body));
  }, [content]);

  const updateCanvas = useCallback((updater: (prev: CanvasData) => CanvasData) => {
    setCanvasData((prev) => {
      const next = updater(prev);
      scheduleSave(next);
      return next;
    });
  }, [scheduleSave]);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (sx - rect.left - panX) / zoom, y: (sy - rect.top - panY) / zoom };
  }, [panX, panY, zoom]);

  const handleViewportPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".canvas-node")) return;

    e.preventDefault();
    setContextMenu(null);
    // The press is cancelled above, so the browser does not move the focus here by itself; without it the canvas's
    // keys would go nowhere.
    viewportRef.current?.focus({ preventScroll: true });

    if (activeTool === "draw") {
      const world = screenToWorld(e.clientX, e.clientY);
      const startPoint = [world.x, world.y];
      setIsDrawing(true);
      setCurrentDrawPoints([startPoint]);
      drawPointsRef.current = [startPoint];
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    setIsPanning(true);
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(null);
    setEditingNodeId(null);
    setEditingEdgeId(null);
    setHeadingMenu(null);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX, panY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [panX, panY, activeTool, screenToWorld]);

  const handleViewportPointerMove = useCallback((e: React.PointerEvent) => {
    lastPointerRef.current = { x: e.clientX, y: e.clientY };

    if (isDrawing) {
      const world = screenToWorld(e.clientX, e.clientY);
      const newPoint = [world.x, world.y];
      drawPointsRef.current = [...drawPointsRef.current, newPoint];
      setCurrentDrawPoints([...drawPointsRef.current]);
      return;
    }

    if (isPanning && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPanX(dragStartRef.current.panX + dx);
      setPanY(dragStartRef.current.panY + dy);
      return;
    }

    if (isDraggingNode && nodeDragRef.current) {
      const drag = nodeDragRef.current;
      if (!drag.nodePositions) return;
      const dx = (e.clientX - drag.startX) / zoom;
      const dy = (e.clientY - drag.startY) / zoom;
      updateCanvas((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          const orig = drag.nodePositions.get(n.id);
          if (!orig) return n;
          return { ...n, x: orig.x + dx, y: orig.y + dy };
        }),
      }));
      return;
    }

    if (drawingEdge) {
      const world = screenToWorld(e.clientX, e.clientY);
      setDrawingEdge((prev) => prev ? { ...prev, mouseX: world.x, mouseY: world.y } : null);
      return;
    }

    if (resizing) {
      const dx = (e.clientX - resizing.startX) / zoom;
      const dy = (e.clientY - resizing.startY) / zoom;
      updateCanvas((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id !== resizing.nodeId) return n;
          let { origX: nx, origY: ny, origW: nw, origH: nh } = resizing;
          const corner = resizing.corner;
          if (corner.includes("e")) nw = Math.max(MIN_NODE_W, nw + dx);
          if (corner.includes("w")) { nw = Math.max(MIN_NODE_W, nw - dx); nx = nw > MIN_NODE_W ? nx + dx : nx; }
          if (corner.includes("s")) nh = Math.max(MIN_NODE_H, nh + dy);
          if (corner.includes("n")) { nh = Math.max(MIN_NODE_H, nh - dy); ny = nh > MIN_NODE_H ? ny + dy : ny; }
          return { ...n, x: nx, y: ny, width: nw, height: nh };
        }),
      }));
      return;
    }
  }, [isDrawing, isPanning, isDraggingNode, drawingEdge, resizing, zoom, updateCanvas, screenToWorld]);

  const handleViewportPointerUp = useCallback((e: React.PointerEvent) => {
    if (isDrawing) {
      setIsDrawing(false);
      const points = drawPointsRef.current;
      if (points.length >= 2) {
        const drawNode = createDrawingNode(points, drawStrokeColor, drawStrokeWidth);
        updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, drawNode] }));
      }
      setCurrentDrawPoints([]);
      drawPointsRef.current = [];
      try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
      return;
    }

    if (isPanning) {
      setIsPanning(false);
      dragStartRef.current = null;
      try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    }

    if (isDraggingNode) {
      setIsDraggingNode(false);
      const drag = nodeDragRef.current;
      nodeDragRef.current = null;
      // The cards that ended up somewhere else. A plain click moves nothing, and must not count as a change.
      const moved = new Set<string>();
      if (drag) {
        for (const n of canvasData.nodes) {
          const start = drag.nodePositions.get(n.id);
          if (start && (start.x !== n.x || start.y !== n.y)) moved.add(n.id);
        }
      }
      if (moved.size > 0) {
        // Recalculate the sides of the edges on the cards that moved.
        updateCanvas((prev) => ({ ...prev, edges: recalcEdgesFor(prev.edges, prev.nodes, moved) }));
      }
    }

    if (drawingEdge) {
      const world = screenToWorld(e.clientX, e.clientY);
      const under = (n: CanvasNode) =>
        n.id !== drawingEdge.fromNode && world.x >= n.x && world.x <= n.x + n.width && world.y >= n.y && world.y <= n.y + n.height;
      // A card inside a group is what was aimed at, not the group around it.
      const targetNode = canvasData.nodes.find((n) => n.type !== "group" && under(n)) ?? canvasData.nodes.find((n) => n.type === "group" && under(n));
      if (targetNode) {
        const fromNode = canvasData.nodes.find((n) => n.id === drawingEdge.fromNode);
        if (fromNode) {
          const exists = canvasData.edges.some((edge) => (edge.fromNode === drawingEdge.fromNode && edge.toNode === targetNode.id) || (edge.fromNode === targetNode.id && edge.toNode === drawingEdge.fromNode));
          if (!exists) {
            const fromSide = drawingEdge.fromSide as CanvasSide;
            const opposite: Record<string, string> = { top: "bottom", bottom: "top", left: "right", right: "left" };
            const toSide = (opposite[fromSide] || "left") as CanvasSide;
            const newEdge = createEdge(drawingEdge.fromNode, targetNode.id, fromSide, toSide);
            const recalced = recalcEdgeSides(newEdge, canvasData.nodes);
            updateCanvas((prev) => ({ ...prev, edges: [...prev.edges, recalced] }));
          }
        }
      }
      setDrawingEdge(null);
    }

    if (resizing) {
      setResizing(null);
      const node = canvasData.nodes.find((n) => n.id === resizing.nodeId);
      const changed = node && (node.x !== resizing.origX || node.y !== resizing.origY || node.width !== resizing.origW || node.height !== resizing.origH);
      if (changed) {
        // Recalculate the sides of the edges on the card that was resized.
        updateCanvas((prev) => ({ ...prev, edges: recalcEdgesFor(prev.edges, prev.nodes, new Set([resizing.nodeId])) }));
      }
    }
  }, [isDrawing, isPanning, isDraggingNode, drawingEdge, resizing, canvasData.nodes, canvasData.edges, screenToWorld, updateCanvas, drawStrokeColor, drawStrokeWidth]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const direction = e.deltaY > 0 ? -1 : 1;
    const factor = 1 + ZOOM_STEP * direction;
    const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
    const scale = newZoom / zoom;
    setPanX(mouseX - (mouseX - panX) * scale);
    setPanY(mouseY - (mouseY - panY) * scale);
    setZoom(newZoom);
  }, [zoom, panX, panY]);

  const handleNodePointerDown = useCallback((nodeId: string, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);

    if (e.shiftKey) {
      setSelectedNodeIds((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) next.delete(nodeId); else next.add(nodeId);
        return next;
      });
    } else {
      if (!selectedNodeIds.has(nodeId)) setSelectedNodeIds(new Set([nodeId]));
    }
    setSelectedEdgeId(null);

    if (editingNodeId === nodeId) return;

    setIsDraggingNode(true);
    const positions = new Map<string, { x: number; y: number }>();
    const idsToMove = selectedNodeIds.has(nodeId) ? selectedNodeIds : new Set([nodeId]);
    if (!selectedNodeIds.has(nodeId)) setSelectedNodeIds(new Set([nodeId]));
    for (const id of idsToMove) {
      const node = canvasData.nodes.find((n) => n.id === id);
      if (node) positions.set(id, { x: node.x, y: node.y });
    }
    const clickedNode = canvasData.nodes.find((n) => n.id === nodeId);
    if (clickedNode && !positions.has(nodeId)) positions.set(nodeId, { x: clickedNode.x, y: clickedNode.y });
    nodeDragRef.current = { nodeId, startX: e.clientX, startY: e.clientY, nodePositions: positions };
  }, [selectedNodeIds, editingNodeId, canvasData.nodes]);

  /** Open what a card points at: its file in the app, or its web page outside it. */
  const openCard = useCallback((nodeId: string) => {
    const node = canvasData.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    if (node.type === "link") {
      if (node.url) services.openWebPage(node.url);
      return;
    }
    if (!node.file) return;
    flush();
    // A PDF card narrowed to a page opens the PDF at that page, where the viewer can.
    const page = fileCardKind(node.file) === "pdf" ? subpathPage(node.subpath) : undefined;
    void (page ? services.openFile(node.file, { page }) : services.openFile(node.file)).then((opened) => {
      if (!opened) setNotice(labels.card.openFailed);
    });
  }, [canvasData.nodes, services, flush, labels]);

  const handleNodeDoubleClick = useCallback((nodeId: string) => {
    const node = canvasData.nodes.find((n) => n.id === nodeId);
    if (!node) return;

    if (node.type === "text" || node.type === "group" || node.type === "sticky") {
      setEditingNodeId(nodeId);
    } else if (node.type === "file" || node.type === "link") {
      openCard(nodeId);
    } else if (node.type === "image") {
      const cx = (-panX + viewportSize.w / 2) / zoom;
      const cy = (-panY + viewportSize.h / 2) / zoom;
      setImagePicker({ atX: cx, atY: cy, replacingNodeId: nodeId });
    }
  }, [canvasData.nodes, openCard, panX, panY, zoom, viewportSize]);

  const handleTextChange = useCallback((nodeId: string, text: string) => {
    updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, text } : n)) }));
  }, [updateCanvas]);

  const handleLabelChange = useCallback((nodeId: string, label: string) => {
    updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, label } : n)) }));
  }, [updateCanvas]);

  const handleEditBlur = useCallback(() => { setEditingNodeId(null); }, []);

  const handleAnchorPointerDown = useCallback((nodeId: string, side: string, e: React.PointerEvent) => {
    e.preventDefault();
    const world = screenToWorld(e.clientX, e.clientY);
    setDrawingEdge({ fromNode: nodeId, fromSide: side, mouseX: world.x, mouseY: world.y });
  }, [screenToWorld]);

  const handleEdgeClick = useCallback((edgeId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedEdgeId(edgeId);
    setSelectedNodeIds(new Set());
  }, []);

  /** Double-click an edge to type its label. */
  const handleEdgeDoubleClick = useCallback((edgeId: string) => {
    setSelectedEdgeId(edgeId);
    setSelectedNodeIds(new Set());
    setEditingEdgeId(edgeId);
  }, []);

  const handleEdgeContextMenu = useCallback((edgeId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedEdgeId(edgeId);
    setSelectedNodeIds(new Set());
    setContextMenu({ x: e.clientX, y: e.clientY, nodeId: null, edgeId });
  }, []);

  const updateEdge = useCallback((edgeId: string, change: (edge: CanvasEdge) => CanvasEdge) => {
    updateCanvas((prev) => ({ ...prev, edges: prev.edges.map((edge) => (edge.id === edgeId ? change(edge) : edge)) }));
  }, [updateCanvas]);

  const handleResizePointerDown = useCallback((nodeId: string, corner: string, e: React.PointerEvent) => {
    e.preventDefault();
    const node = canvasData.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    setResizing({ nodeId, corner, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y, origW: node.width, origH: node.height });
  }, [canvasData.nodes]);

  const handleNodeContextMenu = useCallback((nodeId: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedNodeIds(new Set([nodeId]));
    // The card is now what is selected, not an edge picked earlier.
    setSelectedEdgeId(null);
    setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
  }, []);

  const handleViewportContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    if (!(e.target as HTMLElement).closest(".canvas-node")) setContextMenu({ x: e.clientX, y: e.clientY, nodeId: null });
  }, []);

  const deleteEdge = useCallback((edgeId: string) => {
    updateCanvas((prev) => ({ ...prev, edges: prev.edges.filter((e) => e.id !== edgeId) }));
    setSelectedEdgeId((selected) => (selected === edgeId ? null : selected));
  }, [updateCanvas]);

  /** Remove cards, and the edges that end on them. */
  const deleteNodes = useCallback((ids: Set<string>) => {
    updateCanvas((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !ids.has(n.id)),
      edges: prev.edges.filter((e) => !ids.has(e.fromNode) && !ids.has(e.toNode)),
    }));
    setSelectedNodeIds(new Set());
  }, [updateCanvas]);

  const deleteSelected = useCallback(() => {
    if (selectedEdgeId) {
      deleteEdge(selectedEdgeId);
      return;
    }
    if (selectedNodeIds.size > 0) deleteNodes(selectedNodeIds);
  }, [selectedNodeIds, selectedEdgeId, deleteEdge, deleteNodes]);

  const duplicateSelected = useCallback(() => {
    if (selectedNodeIds.size === 0) return;
    const idMap = new Map<string, string>();
    const newNodes: CanvasNode[] = [];
    for (const id of selectedNodeIds) {
      const node = canvasData.nodes.find((n) => n.id === id);
      if (!node) continue;
      const newId = generateId();
      idMap.set(id, newId);
      newNodes.push({ ...node, id: newId, x: node.x + 30, y: node.y + 30 });
    }
    const newEdges: CanvasEdge[] = [];
    for (const edge of canvasData.edges) {
      if (idMap.has(edge.fromNode) && idMap.has(edge.toNode)) {
        newEdges.push({ ...edge, id: generateId(), fromNode: idMap.get(edge.fromNode)!, toNode: idMap.get(edge.toNode)! });
      }
    }
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, ...newNodes], edges: [...prev.edges, ...newEdges] }));
    setSelectedNodeIds(new Set(newNodes.map((n) => n.id)));
  }, [selectedNodeIds, canvasData, updateCanvas]);

  const changeSelectedColor = useCallback((color: string, keepOpen?: boolean) => {
    if (contextMenu?.edgeId) {
      updateEdge(contextMenu.edgeId, (edge) => ({ ...edge, color: color || undefined }));
    } else if (contextMenu?.nodeId) {
      const id = contextMenu.nodeId;
      updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === id ? { ...n, color: color || undefined } : n)) }));
    }
    // The colour chooser reports each colour tried; the menu waits for the last.
    if (!keepOpen) setContextMenu(null);
  }, [contextMenu, updateCanvas, updateEdge]);

  const overlayOpen = showFilePicker || showFolderPicker || imagePicker !== null || addressPrompt !== null || headingMenu !== null;

  // ─── Keyboard shortcuts ───
  useEffect(() => {
    /**
     * Whether a key press is the canvas's to act on: no card, label or dialog is being typed in, and the focus is on
     * the canvas (or nowhere while the canvas is shown), not in a text field or another part of the app.
     */
    const canvasHasKeyboard = () => {
      if (editingNodeId || editingEdgeId || overlayOpen) return false;
      const focused = document.activeElement as HTMLElement | null;
      if (!focused || focused === document.body) return (containerRef.current?.getClientRects().length ?? 0) > 0;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(focused.tagName) || focused.isContentEditable) return false;
      return containerRef.current?.contains(focused) ?? false;
    };

    /**
     * The canvas's own shortcuts, read on the way down and stopped there, so a key the canvas acts on is not also
     * taken as one of the app's. A key the canvas does not act on reaches the app as before.
     */
    const handleShortcut = (e: KeyboardEvent) => {
      if (!canvasHasKeyboard()) return;
      const mod = e.metaKey || e.ctrlKey;
      const modOnly = mod && !e.shiftKey && !e.altKey;
      const bare = !mod && !e.shiftKey && !e.altKey;
      const key = e.key.toLowerCase();
      let acted = false;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (selectedNodeIds.size > 0 || selectedEdgeId) {
          deleteSelected();
          acted = true;
        }
      } else if (modOnly && key === "a") {
        setSelectedNodeIds(new Set(canvasData.nodes.map((n) => n.id)));
        acted = true;
      } else if (modOnly && key === "d" && selectedNodeIds.size > 0) {
        duplicateSelected();
        acted = true;
      } else if (bare && key === "v" && !isDrawing) {
        setActiveTool("select");
        acted = true;
      } else if (bare && key === "d" && !isDrawing) {
        // A key held down repeats, and would switch the tool on and straight off again.
        if (!e.repeat) setActiveTool((tool) => (tool === "draw" ? "select" : "draw"));
        acted = true;
      }

      if (acted) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editingNodeId || editingEdgeId) return;
      // A dialog over the canvas has the keyboard: Escape closes it.
      if (overlayOpen) return;
      if (selectedNodeIds.size > 0 || selectedEdgeId || drawingEdge || isDrawing || contextMenu || activeTool !== "select") {
        setSelectedNodeIds(new Set());
        setSelectedEdgeId(null);
        setEditingNodeId(null);
        setContextMenu(null);
        setDrawingEdge(null);
        setActiveTool("select");
        setIsDrawing(false);
        setCurrentDrawPoints([]);
        drawPointsRef.current = [];
      }
    };

    document.addEventListener("keydown", handleShortcut, true);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("keydown", handleShortcut, true);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [editingNodeId, editingEdgeId, overlayOpen, deleteSelected, duplicateSelected, canvasData.nodes, selectedNodeIds, selectedEdgeId, drawingEdge, isDrawing, contextMenu, activeTool]);

  const addTextNode = useCallback((atX?: number, atY?: number) => {
    const cx = atX ?? (-panX + viewportSize.w / 2) / zoom;
    const cy = atY ?? (-panY + viewportSize.h / 2) / zoom;
    const node = createTextNode(cx - 130, cy - 80, "");
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeIds(new Set([node.id]));
    setEditingNodeId(node.id);
    setActiveTool("select");
  }, [panX, panY, zoom, viewportSize, updateCanvas]);

  const addStickyNode = useCallback((atX?: number, atY?: number) => {
    const cx = atX ?? (-panX + viewportSize.w / 2) / zoom;
    const cy = atY ?? (-panY + viewportSize.h / 2) / zoom;
    const node = createStickyNode(cx - 100, cy - 100, "", "yellow");
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeIds(new Set([node.id]));
    setEditingNodeId(node.id);
    setActiveTool("select");
  }, [panX, panY, zoom, viewportSize, updateCanvas]);

  /** Opens the attachment picker to create (or replace) an image node. */
  const addImageNode = useCallback((atX?: number, atY?: number) => {
    const cx = atX ?? (-panX + viewportSize.w / 2) / zoom;
    const cy = atY ?? (-panY + viewportSize.h / 2) / zoom;
    setImagePicker({ atX: cx, atY: cy, replacingNodeId: null });
    setActiveTool("select");
  }, [panX, panY, zoom, viewportSize]);

  const handleImagePickerSelect = useCallback((target: string) => {
    if (!imagePicker) return;
    if (imagePicker.replacingNodeId) {
      updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === imagePicker.replacingNodeId ? { ...n, file: target } : n)) }));
    } else {
      const node = createImageNode(imagePicker.atX - 150, imagePicker.atY - 120, target);
      updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
      setSelectedNodeIds(new Set([node.id]));
    }
    setImagePicker(null);
  }, [imagePicker, updateCanvas]);

  /** Change the color of a sticky note via context menu */
  const handleStickyColorChange = useCallback((color: string) => {
    if (contextMenu?.nodeId) {
      updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === contextMenu.nodeId ? { ...n, color } : n)) }));
    }
    setContextMenu(null);
  }, [contextMenu, updateCanvas]);

  const handleFilePickerSelect = useCallback((selectedFile: string) => {
    const cx = (-panX + viewportSize.w / 2) / zoom;
    const cy = (-panY + viewportSize.h / 2) / zoom;
    const card = createFileNode(0, 0, selectedFile);
    const node = { ...card, x: cx - card.width / 2, y: cy - card.height / 2 };
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeIds(new Set([node.id]));
    setShowFilePicker(false);
  }, [panX, panY, zoom, viewportSize, updateCanvas]);

  /** Add a web page card, in the middle of the view unless a place is given. */
  const addLinkNode = useCallback((url: string, at?: { x: number; y: number }) => {
    const cx = at?.x ?? (-panX + viewportSize.w / 2) / zoom;
    const cy = at?.y ?? (-panY + viewportSize.h / 2) / zoom;
    const card = createLinkNode(0, 0, url);
    const node = { ...card, x: cx - card.width / 2, y: cy - card.height / 2 };
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeIds(new Set([node.id]));
    setSelectedEdgeId(null);
  }, [panX, panY, zoom, viewportSize, updateCanvas]);

  /** The address typed into the prompt: a new card, or a new address for the card it was opened from. */
  const handleAddressSubmit = useCallback((url: string) => {
    if (!addressPrompt) return;
    const { nodeId, at } = addressPrompt;
    if (nodeId) {
      updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, url } : n)) }));
    } else {
      addLinkNode(url, at);
    }
    setAddressPrompt(null);
  }, [addressPrompt, addLinkNode, updateCanvas]);

  /** Show the whole note on a card, or only what is under one of its headings. */
  const handleHeadingPick = useCallback((heading: string | null) => {
    if (!headingMenu) return;
    const { nodeId } = headingMenu;
    const subpath = heading === null ? undefined : headingSubpath(heading);
    updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, subpath } : n)) }));
    setHeadingMenu(null);
  }, [headingMenu, updateCanvas]);

  const handleHeadingMenu = useCallback((nodeId: string, at: { x: number; y: number }, headings: string[]) => {
    setContextMenu(null);
    // A second press on the same card's button closes the list again.
    setHeadingMenu((open) => (open?.nodeId === nodeId ? null : { nodeId, x: at.x, y: at.y, headings }));
  }, []);

  const addGroupNode = useCallback(() => {
    const cx = (-panX + viewportSize.w / 2) / zoom;
    const cy = (-panY + viewportSize.h / 2) / zoom;
    const node = createGroupNode(cx - 200, cy - 150, 400, 300, labels.group);
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedNodeIds(new Set([node.id]));
  }, [panX, panY, zoom, viewportSize, updateCanvas, labels.group]);

  const zoomIn = useCallback(() => {
    const newZoom = Math.min(MAX_ZOOM, zoom + ZOOM_STEP);
    const cx = viewportSize.w / 2, cy = viewportSize.h / 2;
    const scale = newZoom / zoom;
    setPanX(cx - (cx - panX) * scale);
    setPanY(cy - (cy - panY) * scale);
    setZoom(newZoom);
  }, [zoom, panX, panY, viewportSize]);

  const zoomOut = useCallback(() => {
    const newZoom = Math.max(MIN_ZOOM, zoom - ZOOM_STEP);
    const cx = viewportSize.w / 2, cy = viewportSize.h / 2;
    const scale = newZoom / zoom;
    setPanX(cx - (cx - panX) * scale);
    setPanY(cy - (cy - panY) * scale);
    setZoom(newZoom);
  }, [zoom, panX, panY, viewportSize]);

  const resetZoom = useCallback(() => { setZoom(1); setPanX(0); setPanY(0); }, []);

  /** Zoom and pan so that all of the given cards are in view. */
  const fitNodes = useCallback((nodes: CanvasNode[]) => {
    const bounds = canvasBounds(nodes);
    if (!bounds) { resetZoom(); return; }
    const { minX, minY, maxX, maxY } = bounds;
    const pad = 80;
    const worldW = maxX - minX + pad * 2;
    const worldH = maxY - minY + pad * 2;
    const fitZoom = Math.min(viewportSize.w / worldW, viewportSize.h / worldH, 1.5);
    const fitPanX = (viewportSize.w - worldW * fitZoom) / 2 - (minX - pad) * fitZoom;
    const fitPanY = (viewportSize.h - worldH * fitZoom) / 2 - (minY - pad) * fitZoom;
    setZoom(fitZoom);
    setPanX(fitPanX);
    setPanY(fitPanY);
  }, [viewportSize, resetZoom]);

  const zoomToFit = useCallback(() => fitNodes(canvasData.nodes), [fitNodes, canvasData.nodes]);

  /** Add a card for each note in a folder, beside what is already on the canvas. */
  const handleFolderSelect = useCallback((folder: string, files: string[]) => {
    setShowFolderPicker(false);
    const notes = notesInFolder(files, folder);
    const centre = { x: (-panX + viewportSize.w / 2) / zoom, y: (-panY + viewportSize.h / 2) / zoom };
    const { added, skipped } = cardsForFiles(canvasData.nodes, notes, centre);
    setNotice(folderNotice(labels.notice, notes.length, added.length, skipped));
    if (added.length === 0) return;
    updateCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, ...added] }));
    setSelectedNodeIds(new Set(added.map((n) => n.id)));
    setSelectedEdgeId(null);
    // Bring the new cards into view, along with the rest.
    fitNodes([...canvasData.nodes, ...added]);
  }, [panX, panY, zoom, viewportSize, canvasData.nodes, updateCanvas, fitNodes, labels]);

  // ─── Paste a web address to make a card of it ───
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (editingNodeId || editingEdgeId || overlayOpen) return;
      // Text pasted into a field anywhere in the app is that field's.
      const focused = document.activeElement as HTMLElement | null;
      if (focused && (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA" || focused.isContentEditable)) return;
      if (focused && focused !== document.body && !containerRef.current?.contains(focused)) return;
      // Nothing has the focus: the canvas takes the paste only while it is shown (not in a hidden tab).
      if ((!focused || focused === document.body) && (containerRef.current?.getClientRects().length ?? 0) === 0) return;
      const url = pastedWebUrl(e.clipboardData?.getData("text/plain") ?? "");
      if (!url) return;
      e.preventDefault();
      const pointer = lastPointerRef.current;
      addLinkNode(url, pointer ? screenToWorld(pointer.x, pointer.y) : undefined);
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [editingNodeId, editingEdgeId, overlayOpen, addLinkNode, screenToWorld]);

  // ─── Clear a notice after a few seconds ───
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  // On first open, frame the whole canvas once the viewport has been measured for real.
  useEffect(() => {
    const measured = measuredRef.current;
    if (didFitRef.current || !measured) return;
    if (viewportSize.w <= 0 || viewportSize.h <= 0) return;
    // This can run late, for a render made before the size had arrived: fit only for the measured size.
    if (viewportSize.w !== measured.w || viewportSize.h !== measured.h) return;
    didFitRef.current = true;
    zoomToFit();
  }, [canvasData, viewportSize, zoomToFit]);

  const drawingEdgeSvg = useMemo(() => {
    if (!drawingEdge) return null;
    const fromNode = canvasData.nodes.find((n) => n.id === drawingEdge.fromNode);
    if (!fromNode) return null;
    const fromPt = getAnchorPoint(fromNode, drawingEdge.fromSide as CanvasSide);
    return <line x1={fromPt.x} y1={fromPt.y} x2={drawingEdge.mouseX} y2={drawingEdge.mouseY} className="canvas-edge-drawing" />;
  }, [drawingEdge, canvasData.nodes]);

  const sortedNodes = useMemo(() => {
    const groups = canvasData.nodes.filter((n) => n.type === "group");
    const others = canvasData.nodes.filter((n) => n.type !== "group" && n.type !== "drawing");
    const drawings = canvasData.nodes.filter((n) => n.type === "drawing");
    return [...groups, ...others, ...drawings];
  }, [canvasData.nodes]);

  const menuTarget = useMemo<MenuTarget | null>(() => {
    if (!contextMenu) return null;
    if (contextMenu.edgeId) {
      const edge = canvasData.edges.find((e) => e.id === contextMenu.edgeId);
      return edge ? { kind: "edge", edge } : null;
    }
    if (contextMenu.nodeId) {
      const node = canvasData.nodes.find((n) => n.id === contextMenu.nodeId);
      return node ? { kind: "node", node } : null;
    }
    return { kind: "canvas" };
  }, [contextMenu, canvasData]);

  // The edge whose label is being typed, and where on the canvas its label sits.
  const labelEditor = useMemo(() => {
    const edge = canvasData.edges.find((e) => e.id === editingEdgeId);
    const from = edge && canvasData.nodes.find((n) => n.id === edge.fromNode);
    const to = edge && canvasData.nodes.find((n) => n.id === edge.toNode);
    if (!edge || !from || !to) return null;
    const sides = edgeSides(edge, from, to);
    return { edge, at: edgeGeometry(from, to, sides.from, sides.to).middle };
  }, [editingEdgeId, canvasData]);

  const headingMenuNode = headingMenu ? canvasData.nodes.find((n) => n.id === headingMenu.nodeId) : undefined;

  const bgPosX = panX % (24 * zoom);
  const bgPosY = panY % (24 * zoom);
  const bgSize = 24 * zoom;

  return (
    <div ref={containerRef} className="canvas-container">
      <div ref={viewportRef}
        className={`canvas-viewport${isPanning ? " is-panning" : ""}${drawingEdge ? " is-connecting" : ""}${activeTool === "draw" ? " is-drawing" : ""}`}
        onPointerDown={handleViewportPointerDown} onPointerMove={handleViewportPointerMove} onPointerUp={handleViewportPointerUp}
        onWheel={handleWheel} onContextMenu={handleViewportContextMenu}
        style={{ backgroundPosition: `${bgPosX}px ${bgPosY}px`, backgroundSize: `${bgSize}px ${bgSize}px` }} tabIndex={0}>
        <div className="canvas-transform" style={{ transform: `translate(${panX}px, ${panY}px) scale(${zoom})` }}>
          <svg className="canvas-edges-svg">
            {canvasData.edges.map((edge) => (
              <EdgeLine key={edge.id} edge={edge} nodes={canvasData.nodes} selected={selectedEdgeId === edge.id} hideLabel={editingEdgeId === edge.id}
                onClick={handleEdgeClick} onDoubleClick={handleEdgeDoubleClick} onContextMenu={handleEdgeContextMenu} />
            ))}
            {drawingEdgeSvg}
          </svg>

          {sortedNodes.map((node) => {
            const isSelected = selectedNodeIds.has(node.id);
            if (node.type === "text") {
              return <TextNodeView key={node.id} node={node} selected={isSelected} editing={editingNodeId === node.id} placeholder={labels.doubleClickToEdit}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick} onTextChange={handleTextChange}
                onTextBlur={handleEditBlur} onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "file") {
              return <FileCard key={node.id} node={node} selected={isSelected} services={services} labels={labels} onOpen={openCard} onHeadingMenu={handleHeadingMenu}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick}
                onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "link") {
              return <LinkCard key={node.id} node={node} selected={isSelected} labels={labels} onOpen={() => openCard(node.id)}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick}
                onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "group") {
              return <GroupNodeView key={node.id} node={node} services={services} selected={isSelected} editingLabel={editingNodeId === node.id} defaultLabel={labels.group}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick} onLabelChange={handleLabelChange}
                onLabelBlur={handleEditBlur} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "sticky") {
              return <StickyNoteView key={node.id} node={node} selected={isSelected} editing={editingNodeId === node.id} placeholder={labels.doubleClickToEdit}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick} onTextChange={handleTextChange}
                onTextBlur={handleEditBlur} onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "image") {
              return <ImageNodeView key={node.id} node={node} services={services} selected={isSelected}
                onPointerDown={handleNodePointerDown} onDoubleClick={handleNodeDoubleClick}
                onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "drawing") {
              return <DrawingNodeView key={node.id} node={node} selected={isSelected} onPointerDown={handleNodePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            if (node.type === "unknown") {
              return <UnknownNodeView key={node.id} node={node} selected={isSelected} labels={labels} onPointerDown={handleNodePointerDown}
                onAnchorPointerDown={handleAnchorPointerDown} onResizePointerDown={handleResizePointerDown} onContextMenu={handleNodeContextMenu} />;
            }
            return null;
          })}

          {/* The box an edge's label is typed in, where the label sits */}
          {labelEditor && (
            <input className="canvas-edge-label-input" style={{ left: labelEditor.at.x, top: labelEditor.at.y }} autoFocus
              value={labelEditor.edge.label || ""} placeholder={labels.edgeLabel}
              onChange={(e) => {
                const label = e.target.value || undefined;
                updateEdge(labelEditor.edge.id, (edge) => ({ ...edge, label }));
              }}
              onBlur={() => setEditingEdgeId(null)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  e.stopPropagation();
                  setEditingEdgeId(null);
                }
              }}
              onPointerDown={(e) => e.stopPropagation()} />
          )}

          {isDrawing && currentDrawPoints.length >= 2 && (
            <svg className="canvas-drawing-live-svg">
              <polyline points={currentDrawPoints.map(([px, py]) => `${px},${py}`).join(" ")} fill="none" stroke={drawStrokeColor} strokeWidth={drawStrokeWidth} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </div>
      </div>

      <div className="canvas-toolbar">
        <button className={`canvas-toolbar-btn${activeTool === "select" ? " active" : ""}`} onClick={() => setActiveTool("select")} title={labels.select}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 2l8 6-3.5.5L10 13l-2-1-2.5-4.5L3 10V2z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>
        </button>
        <div className="canvas-toolbar-divider" />
        <button className={`canvas-toolbar-btn${activeTool === "text" ? " active" : ""}`} onClick={() => { setActiveTool("select"); addTextNode(); }} title={labels.addText}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 3h10M8 3v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        </button>
        <button className={`canvas-toolbar-btn${activeTool === "sticky" ? " active" : ""}`} onClick={() => { setActiveTool("select"); addStickyNode(); }} title={labels.addSticky}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.3" fill="rgba(249,226,175,0.3)" /><path d="M5 6h6M5 9h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
        </button>
        <button className={`canvas-toolbar-btn${activeTool === "image" ? " active" : ""}`} onClick={() => { addImageNode(); }} title={labels.addImage}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="1" y="2" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.2" /><circle cx="5" cy="6" r="1.5" stroke="currentColor" strokeWidth="1" /><path d="M1 11l4-3 3 2 3-4 4 5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /></svg>
        </button>
        <button className="canvas-toolbar-btn" onClick={() => setShowFilePicker(true)} title={labels.addFile}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 1h5l4 4v9a1 1 0 01-1 1H4a1 1 0 01-1-1V2a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.3" /><path d="M9 1v4h4" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
        <button className="canvas-toolbar-btn" onClick={() => setAddressPrompt({ nodeId: null })} title={labels.addWebPage}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.3" /><path d="M1.8 8h12.4M8 1.8c2 2.2 2 10.2 0 12.4M8 1.8c-2 2.2-2 10.2 0 12.4" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
        <button className="canvas-toolbar-btn" onClick={() => setShowFolderPicker(true)} title={labels.addFolder}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M1.5 4a1 1 0 011-1h3l1.5 1.5h6.5a1 1 0 011 1V12a1 1 0 01-1 1h-11a1 1 0 01-1-1V4z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /><path d="M8 7v3.5M6.25 8.75h3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        </button>
        <button className="canvas-toolbar-btn" onClick={addGroupNode} title={labels.addGroup}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.3" strokeDasharray="3 2" /></svg>
        </button>
        <div className="canvas-toolbar-divider" />
        <button className={`canvas-toolbar-btn${activeTool === "draw" ? " active" : ""}`} onClick={() => setActiveTool(activeTool === "draw" ? "select" : "draw")} title={labels.draw}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2.5 13.5l1-4L11 2l2.5 2.5-7.5 7.5-4 1z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /><path d="M9.5 3.5l2.5 2.5" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
        {activeTool === "draw" && (
          <>
            <div className="canvas-toolbar-divider" />
            <div className="canvas-toolbar-color-group">
              {DRAW_STROKE_COLORS.map((c) => (
                <div key={c} className={`canvas-toolbar-color-dot${drawStrokeColor === c ? " active" : ""}`} style={{ background: c }} onClick={() => setDrawStrokeColor(c)} />
              ))}
            </div>
          </>
        )}
        <div className="canvas-toolbar-divider" />
        <button className="canvas-toolbar-btn" onClick={zoomOut} title={labels.zoomOut}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.3" /><path d="M5 7h4M11 11l3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        </button>
        <span className="canvas-toolbar-zoom" onClick={resetZoom} title={labels.resetZoom}>{Math.round(zoom * 100)}%</span>
        <button className="canvas-toolbar-btn" onClick={zoomIn} title={labels.zoomIn}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.3" /><path d="M5 7h4M7 5v4M11 11l3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        </button>
        <button className="canvas-toolbar-btn" onClick={zoomToFit} title={labels.zoomToFit}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 6V3a1 1 0 011-1h3M10 2h3a1 1 0 011 1v3M14 10v3a1 1 0 01-1 1h-3M6 14H3a1 1 0 01-1-1v-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div className="canvas-toolbar-divider" />
        <button className="canvas-toolbar-btn" onClick={deleteSelected} disabled={selectedNodeIds.size === 0 && !selectedEdgeId} title={labels.deleteSelected}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 4h10M6 4V3a1 1 0 011-1h2a1 1 0 011 1v1M5 4v9a1 1 0 001 1h4a1 1 0 001-1V4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        </button>
      </div>

      <Minimap nodes={canvasData.nodes} panX={panX} panY={panY} zoom={zoom} viewportWidth={viewportSize.w} viewportHeight={viewportSize.h} />

      {contextMenu && menuTarget && (
        <CanvasContextMenu x={contextMenu.x} y={contextMenu.y} target={menuTarget} labels={labels}
          actions={{
            onDelete: () => {
              // What the menu was opened on, whatever else is selected.
              if (contextMenu.edgeId) deleteEdge(contextMenu.edgeId);
              else if (contextMenu.nodeId) deleteNodes(new Set([contextMenu.nodeId]));
              setContextMenu(null);
            },
            onColorChange: changeSelectedColor,
            onStickyColorChange: handleStickyColorChange,
            onDuplicate: () => { duplicateSelected(); setContextMenu(null); },
            onAddTextNode: () => { const world = screenToWorld(contextMenu.x, contextMenu.y); addTextNode(world.x, world.y); setContextMenu(null); },
            onAddStickyNote: () => { const world = screenToWorld(contextMenu.x, contextMenu.y); addStickyNode(world.x, world.y); setContextMenu(null); },
            onAddImage: () => { const world = screenToWorld(contextMenu.x, contextMenu.y); addImageNode(world.x, world.y); setContextMenu(null); },
            onAddWebPage: () => { setAddressPrompt({ nodeId: null, at: screenToWorld(contextMenu.x, contextMenu.y) }); setContextMenu(null); },
            onAddFolder: () => { setShowFolderPicker(true); setContextMenu(null); },
            onOpen: () => { if (contextMenu.nodeId) openCard(contextMenu.nodeId); setContextMenu(null); },
            onCopyAddress: () => {
              const url = menuTarget.kind === "node" ? menuTarget.node.url : undefined;
              if (url) navigator.clipboard?.writeText(url).catch(() => {});
              setContextMenu(null);
            },
            onChangeAddress: () => { setAddressPrompt({ nodeId: contextMenu.nodeId }); setContextMenu(null); },
            onShowWholeNote: () => {
              const { nodeId } = contextMenu;
              updateCanvas((prev) => ({ ...prev, nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, subpath: undefined } : n)) }));
              setContextMenu(null);
            },
            onEditLabel: () => { if (contextMenu.edgeId) setEditingEdgeId(contextMenu.edgeId); setContextMenu(null); },
            onRemoveLabel: () => { if (contextMenu.edgeId) updateEdge(contextMenu.edgeId, (edge) => ({ ...edge, label: undefined })); setContextMenu(null); },
            onEdgeEnds: (from, to) => {
              if (contextMenu.edgeId) updateEdge(contextMenu.edgeId, (edge) => ({ ...edge, ...edgeEndFields(from, to) }));
              setContextMenu(null);
            },
            onClose: () => setContextMenu(null),
          }} />
      )}

      {headingMenu && (
        <HeadingMenu x={headingMenu.x} y={headingMenu.y} headings={headingMenu.headings} current={headingMenuNode?.subpath} labels={labels}
          onPick={handleHeadingPick} onClose={() => setHeadingMenu(null)} />
      )}

      {showFilePicker && (
        <FilePicker
          files={filePickerFiles.files}
          allFiles={filePickerFiles.allFiles}
          labels={labels}
          onSelect={handleFilePickerSelect}
          onClose={() => setShowFilePicker(false)}
        />
      )}
      {showFolderPicker && <FolderPicker services={services} labels={labels} onSelect={handleFolderSelect} onClose={() => setShowFolderPicker(false)} />}
      {imagePicker && <ImagePicker services={services} labels={labels} onSelect={handleImagePickerSelect} onClose={() => setImagePicker(null)} />}
      {addressPrompt && (
        <AddressPrompt
          title={addressPrompt.nodeId ? labels.prompt.changeTitle : labels.prompt.addTitle}
          action={addressPrompt.nodeId ? labels.prompt.change : labels.prompt.add}
          initial={canvasData.nodes.find((n) => n.id === addressPrompt.nodeId)?.url ?? ""}
          labels={labels}
          onSubmit={handleAddressSubmit}
          onClose={() => setAddressPrompt(null)}
        />
      )}

      {notice && <div className="canvas-notice" role="status">{notice}</div>}
    </div>
  );
}
