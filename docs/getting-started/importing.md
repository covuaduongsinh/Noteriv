---
title: Importing Notes
order: 8
---

# Importing Notes

Noteriv can bring in notes you kept in another app. An import reads an export that the other app made and writes Markdown notes, with their pictures and files, into a folder of your vault. It reads:

| Source | What to pick |
|---|---|
| Notion | The `.zip` from Notion's **Export** with **Markdown & CSV**: pages, sub-pages, databases and files |
| Evernote | One or more `.enex` files (export a notebook from Evernote): notes, tags, dates, pictures and files |
| HTML pages | A folder or `.zip` of HTML pages, such as Bear's HTML export, Google Keep from Google Takeout, or saved web pages. Markdown files in it are taken too |

Importing works the same in the web app and the desktop app. Everything is read and converted on your device; only the finished notes are written to the vault.

To bring in a folder or a `.zip` of Markdown notes, such as an Obsidian vault, you do not need this: see [Import and Export](../features/import-export.md#importing). In the desktop app you can also open an Obsidian vault folder as it is; see [Coming from Obsidian](./from-obsidian.md).

## Running an Import

1. Run **Import from Notion, Evernote, HTML…** from the [command palette](../features/command-palette.md) (`Ctrl+Shift+P`); in the web app it is also in the app menu. The **Import from another app** window opens.
2. Under **Import from**, pick the source: **Notion**, **Evernote** or **HTML pages**.
3. Pick what to import with **Choose file…**, **Choose .enex files…** or **Choose folder…**. Noteriv reads it and says what it found, for example `Found 120 notes and 45 attachments.`, and lists the files it leaves out and why.
4. Under **Put them in the folder**, keep or change the folder the notes go into. It starts as `Notion`, `Evernote` or `HTML`.
5. Click **Import**. The window shows the progress. **Cancel** stops between two items: what was imported before that stays in the vault.

When the import is done, the window says how many items were imported. **Open the first note** opens one of them.

## What an Import Keeps

- Nothing already in the vault is overwritten. A note whose name is taken gets a number (`Note 2.md`). An item that is already at its place in the vault, unchanged, is kept as it was and counted separately.
- Links between the imported notes are written as `[[Folder/Note]]`, so they work in Noteriv straight away.
- Pictures and other files are saved in a `_resources` folder inside the import folder, and the notes link to them there.

## Limits

- An export over 1 GB, or over 2 GB once its zips are unpacked, or with more than 50,000 files, is not imported. Export it in parts, or a few folders at a time.
- A file the import cannot read, or of a kind it does not take, is left out and listed before you click **Import**.
- The importers were written from each app's description of its export and checked with sample exports made for testing. After an import, look over the notes before you rely on them, and keep the export until you have.
