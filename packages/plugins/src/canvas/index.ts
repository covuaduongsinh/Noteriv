import { createElement } from "react";
import type { CorePlugin, PluginApi } from "@noteriv/plugin-api";
import { pluginT } from "../shared/i18n";
import { isCanvasContent, serializeCanvas } from "@noteriv/core/canvas-utils";
import { reactFileView } from "../shared/react-view";
import { createKindFile } from "../shared/new-file";
import { CanvasView } from "./CanvasView";
import { pluginCanvasServices, type CanvasLabels } from "./services";

export { pluginCanvasServices, type CanvasServices, type CanvasLabels } from "./services";

export const FILE_VIEW_ID = "canvas";

/** The canvas's text in the app's language (exported for the tests). */
export function labelsFor(api: PluginApi): CanvasLabels & { create: string; failed: string } {
  const t = pluginT(api, "canvas");
  return {
    create: t("create"),
    failed: t("failed"),
    searchNotes: t("searchNotes"),
    noMatchingNotes: t("noMatchingNotes"),
    searchFiles: t("searchFiles"),
    noMatchingFiles: t("noMatchingFiles"),
    noteNotFound: t("noteNotFound"),
    pickImage: t("pickImage"),
    upload: t("upload"),
    uploading: t("uploading"),
    noImages: t("noImages"),
    loading: t("loading"),
    group: t("group"),
    doubleClickToEdit: t("doubleClickToEdit"),
    edgeLabel: t("edgeLabel"),
    select: t("select"),
    addText: t("addText"),
    addSticky: t("addSticky"),
    addImage: t("addImage"),
    addFile: t("addFile"),
    addWebPage: t("addWebPage"),
    addFolder: t("addFolder"),
    addGroup: t("addGroup"),
    draw: t("draw"),
    zoomIn: t("zoomIn"),
    zoomOut: t("zoomOut"),
    resetZoom: t("resetZoom"),
    zoomToFit: t("zoomToFit"),
    deleteSelected: t("deleteSelected"),
    menu: {
      duplicate: t("menu.duplicate"),
      stickyColor: t("menu.stickyColor"),
      color: t("menu.color"),
      noColor: t("menu.noColor"),
      ownColor: t("menu.ownColor"),
      delete: t("menu.delete"),
      addText: t("menu.addText"),
      addSticky: t("menu.addSticky"),
      addImage: t("menu.addImage"),
      addWebPage: t("menu.addWebPage"),
      addFolder: t("menu.addFolder"),
      open: t("menu.open"),
      openInBrowser: t("menu.openInBrowser"),
      copyAddress: t("menu.copyAddress"),
      changeAddress: t("menu.changeAddress"),
      showWholeNote: t("menu.showWholeNote"),
      addLabel: t("menu.addLabel"),
      editLabel: t("menu.editLabel"),
      removeLabel: t("menu.removeLabel"),
      noArrows: t("menu.noArrows"),
      oneArrow: t("menu.oneArrow"),
      bothArrows: t("menu.bothArrows"),
    },
    colors: {
      red: t("colors.red"),
      orange: t("colors.orange"),
      yellow: t("colors.yellow"),
      green: t("colors.green"),
      blue: t("colors.blue"),
      purple: t("colors.purple"),
    },
    card: {
      open: t("card.open"),
      noFile: t("card.noFile"),
      noSection: (part) => t("card.noSection", { part }),
      empty: t("card.empty"),
      imageUnreadable: t("card.imageUnreadable"),
      pdfUnreadable: t("card.pdfUnreadable"),
      unreadable: t("card.unreadable"),
      playSound: t("card.playSound"),
      playVideo: t("card.playVideo"),
      pageOf: (page, pages) => t("card.pageOf", { page, pages }),
      page: (page) => t("card.page", { page }),
      moreLines: (count) => t("card.moreLines", { count }),
      oneHeading: t("card.oneHeading"),
      wholeNote: t("card.wholeNote"),
      noAddress: t("card.noAddress"),
      unknown: (kind) => t("card.unknown", { kind }),
      unknownPlain: t("card.unknownPlain"),
      openFailed: t("card.openFailed"),
    },
    prompt: {
      addTitle: t("prompt.addTitle"),
      changeTitle: t("prompt.changeTitle"),
      add: t("prompt.add"),
      change: t("prompt.change"),
      cancel: t("prompt.cancel"),
      invalid: t("prompt.invalid"),
    },
    folder: {
      title: t("folder.title"),
      search: t("folder.search"),
      top: t("folder.top"),
      notes: (count) => t("folder.notes", { count }),
      vaultEmpty: t("folder.vaultEmpty"),
      noMatch: t("folder.noMatch"),
    },
    notice: {
      folderEmpty: t("notice.folderEmpty"),
      noneAdded: t("notice.noneAdded"),
      added: (count) => t("notice.added", { count }),
      skipped: (count) => t("notice.skipped", { count }),
    },
  };
}

/** A canvas: a `.canvas` file (desktop) or a note with `canvas: true` frontmatter (web). */
export function isCanvas(file: { path: string; content: string }): boolean {
  return file.path.endsWith(".canvas") || isCanvasContent(file.content);
}

/** Canvas: boards of text, note, sticky, image and group nodes joined by edges, shown in place of the editor. */
const canvas: CorePlugin = {
  onload(api: PluginApi) {
    const t = labelsFor(api);
    const services = pluginCanvasServices(api);
    api.ui.registerFileView(
      reactFileView(FILE_VIEW_ID, isCanvas, ({ content, onChange }) => createElement(CanvasView, { content, onChange, services, labels: t }))
    );
    api.ui.addCommand({
      id: "new",
      name: t.create,
      callback: async () => {
        try {
          await createKindFile(api, { base: "Canvas", desktopExt: ".canvas", marker: "canvas", body: serializeCanvas({ nodes: [], edges: [] }) });
        } catch (e) {
          console.error("[canvas] create failed:", e);
          api.ui.showNotice(t.failed);
        }
      },
    });
  },
};

export default canvas;
