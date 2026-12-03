import { afterEach, describe, expect, it } from "vitest";
import { readProperties } from "@noteriv/core/properties";
import { createDesktopVaultAdapter } from "../desktopVaultAdapter";
import type { RawNoteMeta } from "../vault-index";

const scope = globalThis as { window?: unknown };
const before = scope.window;

const raw = (over: Partial<RawNoteMeta>): RawNoteMeta => ({
  filePath: "/v/Note.md",
  relativePath: "Note.md",
  name: "Note",
  size: 10,
  mtime: 1,
  ctime: 1,
  frontmatter: null,
  tags: [],
  links: [],
  tasksOpen: 0,
  tasksDone: 0,
  ...over,
});

afterEach(() => {
  scope.window = before;
});

describe("desktop vault adapter: frontmatterHeads", () => {
  it("gives the start of each note with front matter, from one index call", async () => {
    const asked: string[] = [];
    scope.window = {
      electronAPI: {
        vaultIndex: async (dir: string) => {
          asked.push(dir);
          return [
            raw({ filePath: "/v/a/Plan.md", relativePath: "a/Plan.md", name: "Plan", frontmatter: "aliases:\n  - Roadmap" }),
            raw({ filePath: "/v/Plain.md", relativePath: "Plain.md", name: "Plain", frontmatter: null }),
            raw({ filePath: "/v/Empty.md", relativePath: "Empty.md", name: "Empty", frontmatter: "" }),
          ];
        },
      },
    };
    const heads = await createDesktopVaultAdapter("/v").frontmatterHeads!();
    expect(asked).toEqual(["/v"]);
    expect(heads.map((h) => h.ref)).toEqual([
      { id: "/v/a/Plan.md", path: "a/Plan.md", name: "Plan.md" },
      { id: "/v/Empty.md", path: "Empty.md", name: "Empty.md" },
    ]);
    const plan = readProperties(heads[0].head);
    expect(plan.hasBlock).toBe(true);
    expect(plan.properties).toEqual([expect.objectContaining({ key: "aliases", value: ["Roadmap"] })]);
    expect(readProperties(heads[1].head).hasBlock).toBe(true);
  });
});

describe("desktop vault adapter: plugin extras", () => {
  it("lists every file of the vault folder as vault paths, in one call", async () => {
    const asked: string[] = [];
    scope.window = {
      electronAPI: {
        listVaultFiles: async (dir: string) => {
          asked.push(dir);
          return ["Plan.md", "docs/paper.pdf", "rec/memo.mp3"];
        },
      },
    };
    expect(await createDesktopVaultAdapter("/v").listFiles!()).toEqual([
      { path: "Plan.md", name: "Plan.md" },
      { path: "docs/paper.pdf", name: "paper.pdf" },
      { path: "rec/memo.mp3", name: "memo.mp3" },
    ]);
    expect(asked).toEqual(["/v"]);
  });

  it("gives an empty list when the listing fails, and the excluded files the app last loaded", async () => {
    scope.window = { electronAPI: { listVaultFiles: async () => Promise.reject(new Error("denied")) } };
    expect(await createDesktopVaultAdapter("/v").listFiles!()).toEqual([]);
    const { setVaultPrefs } = await import("../vault-prefs");
    setVaultPrefs({ excludedFiles: "Archive\n# note\n*.tmp" });
    try {
      expect(await createDesktopVaultAdapter("/v").excludedPatterns!()).toEqual(["Archive", "*.tmp"]);
    } finally {
      setVaultPrefs({});
    }
  });
});
