---
title: Coming from Obsidian
order: 7
---

# Coming from Obsidian

An Obsidian vault is a folder of markdown files, and so is a Noteriv vault. How you bring it in depends on the app:

- **Web app:** your vaults are kept on the server, so you import the vault: **File → Import as New Vault…**, then pick the vault folder or a `.zip` of it. Links, folders and attachments come along. See [Import and Export](/features/import-export#importing).
- **Desktop app:** you can open your existing vault folder as it is, with no import or conversion step, and keep using Obsidian on the same folder. See [Open your vault in the desktop app](#open-your-vault-in-the-desktop-app).

Notes kept in Notion or Evernote, or saved as HTML pages, need an import of their own. See [Importing Notes](/getting-started/importing).

## Open your vault in the desktop app

1. Click the vault name in the top-left corner to open the vault switcher.
2. Click **New vault**, then choose **Open folder** in the wizard.
3. Pick your Obsidian vault folder.

Your notes and folders appear in the sidebar straight away. Nothing is copied or moved: Noteriv reads and writes the same `.md` files.

Noteriv keeps its own settings in a `.noteriv/` folder inside the vault. It does not change `.obsidian/`, and hides that folder from the file tree. You can switch back to Obsidian at any time, or run both.

## What carries over

Rows marked *Desktop app* are only in the desktop app; the rest work in both apps.

| Obsidian feature | In Noteriv |
|---|---|
| Notes and folders | Shown as they are |
| `[[Note]]` and `[[Note\|alias]]` links | Work, including links by name to notes in other folders |
| `[[Note#Heading]]` and `[[Note#^block]]` links | Open the note at that heading or block |
| Foldable callouts (`> [!tip]-` and `> [!tip]+`) | Fold and open with the arrow in the callout's header, in Live and View mode. Folding does not change the note. See [Collapsible Callouts](/reference/callouts#collapsible-callouts) |
| `aliases` in frontmatter | Link suggestions after `[[` offer a note's aliases, and the backlinks panel finds unlinked mentions of them. *Desktop app:* Quick Open also finds a note by its aliases |
| Markdown links to notes, such as `[text](Folder/Note.md)` and `[text](Note.md#Heading)` | Open the note on a click. See [Markdown Syntax](/reference/markdown-syntax) |
| Link format settings: "New link format" and "Use \[\[Wikilinks\]\]" | *Desktop app:* both are in Settings > General. They apply to links Noteriv adds from now on. Links already in your notes are not converted |
| `![[Note]]`, `![[Note#Heading]]` and `![[Note#^block]]` embeds | Shown inline when the embed is on a line of its own. Inside a sentence it stays a link |
| `![[image.png]]` and `![[image.png\|160]]` embeds | The image is shown |
| `![[audio.mp3]]` embeds | A player is shown in the note |
| `#tags` and nested `#parent/child` tags | Work |
| YAML frontmatter (properties) | Kept. Shown above the note as typed values you can edit: text, list, number, checkbox, date, date and time, tags. The YAML is folded in live mode and hidden in view mode. See [Properties](/features/properties) |
| Property types | Chosen again in Noteriv: `.obsidian/types.json` is not read. See [Where Types Are Stored](/features/properties#where-types-are-stored) |
| All properties view | The **Toggle All properties** command lists every property with its type and the number of notes that have it. See [All Properties Panel](/features/properties#all-properties-panel) |
| Bases: `.base` files | *Desktop app:* shown as tables, cards and lists, with filters, formulas, sorting, grouping and summaries. A base is changed as YAML text. See [Bases](/views/bases) |
| Callouts (`> [!note]`) | Work |
| `==Highlights==`, task lists, tables, footnotes | Work |
| Inline footnotes (`^[text]`) | Shown in place, small and raised. See [Footnotes](/features/footnotes) |
| `%%comments%%`, inline and as a block | Dimmed in live mode, hidden in view mode, and left out of published pages and PDFs. See [Comments](/editor/comments) |
| LaTeX math and Mermaid diagrams | Work |
| Canvases | Open in the canvas view. *Desktop app:* `.canvas` files (JSON Canvas). In the web app a canvas is a note with `canvas: true` in its frontmatter. See [Canvas](/views/canvas) |
| Links updated when a note is renamed or moved | Done when you rename or move a note in Noteriv |
| Search operators: `file:`, `path:`, `content:`, `tag:`, `line:()`, `match-case:`, `[property]`, `/regex/`, `OR`, `-` | Work in Vault Search. See [Vault Search](/features/search#vault-search) |
| Backlinks, unlinked mentions and outgoing links | In the [backlinks panel](/features/wiki-links#backlinks-panel) and the outgoing links panel |
| The graph | See [Graph View](/views/graph-view) |
| Folding headings and list items | Fold arrows beside the line. *Desktop app:* also commands to fold and unfold everything. See [Folding](/editor/folding) |
| Multiple cursors | `Alt+Click` adds a cursor; `Shift+Alt` and a drag selects a rectangle. See [Multiple Cursors](/editor/multiple-cursors) |
| Unique notes named by timestamp | The **Unique note creator** core plugin and its **Create unique note** command. See [Unique Notes](/features/file-settings#unique-notes) |
| Settings for new note location, attachment folder, excluded files and deleted files | *Desktop app:* in Settings > General. See [File Settings](/features/file-settings) |
| Pinned commands in the command palette | Work. See [Command Palette](/features/command-palette) |
| Workspaces | *Desktop app:* saved under a name with **Manage Workspace Layouts**. Workspaces saved in Obsidian are not read. See [Workspace Layouts](/features/workspaces) |
| Pop-out windows | *Desktop app:* **Open the Note in a New Window** and **Move the Note to a New Window**. See [Pop-Out Windows](/features/pop-out-windows) |
| Web viewer | *Desktop app:* a reader, not a viewer. Noteriv fetches the page's HTML and shows the article from it, and never runs the page. It can save the page as a note. See [Web Page Reader](/features/web-reader) |
| `obsidian://` links | *Desktop app:* `noteriv://` links with the actions `open`, `new`, `daily`, `unique` and `search`. See [Command Line and Links](/reference/command-line#links) |

## What does not carry over yet

| Obsidian feature | In Noteriv |
|---|---|
| `query` code blocks (search results in a note) | Not shown. Use [Vault Search](/features/search#vault-search) |
| `base` code blocks and `![[file.base]]` embeds | Not shown. *Desktop app:* open the `.base` file itself |
| `![[video.mp4]]` and `![[paper.pdf]]` embeds | Not drawn in the note. Open the file with a link instead |
| Callouts, math and diagrams inside an embedded note | The embedded text is shown, but these are not drawn the way they are in the note itself |
| Web pages embedded with an `<iframe>` | Not shown. Frames are removed from note content on purpose |
| Bookmarks made in Obsidian | Not read. Noteriv keeps its own [bookmarks](/features/bookmarks) |
| `cssclasses` | Kept as a list property, but not applied to the note |
| Dataview queries | Noteriv has its own [`dataview` block](/features/dataview) rather than the Obsidian plugin, so check each query: results may differ |
| Community plugins and themes | Obsidian plugins and themes do not run in Noteriv. It has its own [plugin API](/plugins/) and [themes](/themes/) |

None of this changes your files. Anything Noteriv does not render stays in the note exactly as you wrote it.

## How the two apps differ

| | Noteriv | Obsidian |
|---|---|---|
| Source code | Open source, MIT licence | Free to use, not open source |
| Notes | Web app: Markdown notes kept on the server, which you can export or keep in a Git repository. Desktop app: plain markdown files on your disk | Plain markdown files on your disk |
| Sync | Web app: your vaults are on every device you sign in on; Git and WebDAV connections too. Desktop app: Git and WebDAV built in, or any synced folder. See [Sync](/sync/) | Obsidian Sync as a paid add-on, or any synced folder |
| Plugins | A plugin API with a small catalogue | Community plugins and themes |

Obsidian has been around longer and its community plugin library is much larger. If your workflow depends on specific Obsidian plugins, check the second table above before switching.
