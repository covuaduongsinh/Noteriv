---
title: Properties
order: 20
---

# Properties

Properties are the named values at the top of a note, such as its tags, a status or a due date. They are stored in the note as YAML frontmatter, between two lines of `---`. Noteriv shows them above the note as a list of values that you edit in place, each with a type: text, list, number, checkbox, date, date and time, or tags.

The properties editor and the All properties panel are the same in the web app and the desktop app. Only where the chosen types are kept differs; see [Where Types Are Stored](#where-types-are-stored).

For the YAML itself and the properties Noteriv reads, see [Frontmatter](../reference/frontmatter.md).

## Properties Editor

The properties editor is shown above the text of a note. You do not open it: it is there in live mode and in view mode.

| Where | Properties editor |
|---|---|
| Live mode | Shown |
| View mode | Shown |
| Source mode | Not shown. You edit the YAML as text |
| Board, canvas and other notes shown by a plugin's own view | Not shown |
| Desktop app: a [pop-out window](./pop-out-windows.md) | Not shown |

A note with no properties block shows only an **Add properties** button. It makes a block with an empty `tags` list at the top of the note.

### Layout

The header has an arrow, the label **Properties** and the number of properties. Click the header to show the editor or to fold it away. The editor starts folded each time the app opens, and the choice applies to every note you open.

Under the header there is one row for each property, in the order the properties are written in the note:

| Part of the row | What it does |
|---|---|
| Type menu | Shows the type by name. Pick another type to change it for the whole vault |
| Name | The name of the property |
| Value | The value, in a control that suits the type |
| X | Removes the property |

The last line is the **Add property** button. A block with no properties in it says **No properties defined**.

### Adding a Property

Click **Add property**, type a name and press `Enter`. `Esc` closes the box without adding anything.

While you type, up to eight names are suggested: `tags`, `aliases`, `date`, `status` and `cssclasses`, then the names the vault has chosen a type for. Names the note already has are left out. Click a suggestion to add it.

Things to know:

- The new property is added after the others. A list or tags property starts with no items, a checkbox starts unchecked, a date starts with today's date, and anything else starts with no value.
- Its type is the one the vault has for that name. If the vault has none, it is text. See [How a Type Is Chosen](#how-a-type-is-chosen).
- A name the note already has is not added a second time.

### Editing a Value

| Type | Control | How to edit |
|---|---|---|
| Text | A text box | Type, then press `Enter` or click somewhere else. `Esc` drops what you typed |
| Number | A number box | The same as text |
| Checkbox | A checkbox | Click it |
| Date | A date picker | Pick a day |
| Date and time | A date and time picker | Pick a day and a time |
| List, Tags | One chip for each item, and a box after them | See below |

A text box with no value shows `empty`. A value is written to the note only when you have changed it: clicking into a box and out again changes nothing.

To edit a list or tags:

- Type in the box after the chips and press `Enter` or `,` to add an item. Clicking somewhere else adds it too.
- Text with commas in it is split into one item for each part. An item the list already has is not added again.
- Click the **×** on a chip to remove that item.
- `Backspace` in the empty box removes the last item.

Tags are shown with a `#` in front. A `#` you type is left out of the note.

### Renaming and Removing

The editor does not rename a property. To rename one in every note of the vault, use **Rename** in the [All properties panel](#all-properties-panel), or edit the YAML in source mode for one note.

To remove a property, click the X at the end of its row. Removing the last property leaves an empty block (`---` and `---`), which then shows **No properties defined**.

## Property Types

| Type | Holds | In the note |
|---|---|---|
| Text | Any text | `status: open` |
| List | Several values | `aliases: [Plan, Roadmap]` |
| Number | A number | `rating: 4` |
| Checkbox | Yes or no | `done: false` |
| Date | A day | `due: 2026-11-20` |
| Date and time | A day and a time | `start: 2026-11-20T09:30` |
| Tags | Tags, shown with `#` | `tags: [work, planning]` |

### How a Type Is Chosen

Noteriv decides the type of a property in this order:

1. **`tags`.** A property named `tags` is always of type Tags. Its type menu cannot be changed, and no other property can be given the Tags type.
2. **The type you chose.** Once you pick a type for a name, it is kept for the vault, and a property with that name has that type in every note.
3. **The look of the value.** With no chosen type, the type follows the value in each note:

| Value in the note | Type |
|---|---|
| A YAML list | List |
| A number | Number |
| `true` or `false` | Checkbox |
| Text of the form `2026-11-20` | Date |
| Text that starts with a date and a time, such as `2026-11-20T09:30` or `2026-11-20 09:30:00` | Date and time |
| Anything else, or no value | Text |

Until you choose a type, a property can therefore be a number in one note and text in another.

### Changing a Type

Pick a type from the type menu at the start of the row. Two things happen:

- The type is recorded for the vault, under that exact name.
- The value in the note you have open is converted to the new type, but only when nothing would be lost: text and a list of one item, `3` and the number 3, and so on. Otherwise the value stays as it is written.

Values in other notes are not rewritten.

### Values That Do Not Fit

A value that does not fit the type of its property, such as `rating: TBD` in a number property, is not thrown away or blanked. It is shown and edited as text, and saved as the text you type.

A property that holds properties of its own (a nested YAML block) is shown as **Edit in Source mode** and cannot be edited in the editor. It is kept as it is written.

A property with no value fits every type.

### Where Types Are Stored

The types you choose are kept per vault, with the vault's settings on the server. They apply to the vault on every device you open it on.

Only names you have chosen a type for are stored. The type names are `text`, `list`, `number`, `checkbox`, `date`, `datetime` and `tags`. Upper and lower case count in a property name here: `Status` and `status` each have their own type.

> **Desktop app:** the types are kept in the vault folder, in `.noteriv/property-types.json`, as a map from name to type:
>
> ```json
> { "due": "date", "rating": "number", "start": "datetime" }
> ```
>
> Folder sync and WebDAV sync do not carry this file yet (their **Vault settings** switch carries `.noteriv/types.json`, which this edition does not use), so on another device choose the types again.

## The YAML Block in the Note

The properties editor is another way of editing the YAML at the top of the note. The YAML stays in the file.

### What Counts as a Properties Block

- The first line of the note is `---` and nothing else.
- The block ends at the next line that is `---` or `...` and nothing else.

A note whose first line is `---` but which has no closing line has no properties block.

### In Each Mode

| Mode | The YAML block |
|---|---|
| Live | Folded when the note is loaded. Click the `…` marker, or the arrow beside the first line, to unfold it |
| Source | Shown as text with the rest of the note. You can fold it with the arrow in the margin beside the first line |
| View | Hidden. The properties editor above the note shows the values |

See [Folding](../editor/folding.md).

### What an Edit Keeps

A change in the properties editor is made to that one property in the YAML. The block is not written out again from scratch, so comments in the block, the order of the properties, the line endings and the text of the note under the block are kept.

Changing `rating` to 5 in this note changes that line and nothing else:

```yaml
---
title: Weekly plan
# written by hand
tags:
  - work
  - planning
rating: 4
---
```

## All Properties Panel

The All properties panel lists every property used in the vault, with its type and the number of notes that have it. Run **Toggle All properties** from the [command palette](./command-palette.md) (`Ctrl+Shift+P`) to open it, and run it again to close it. In the web app it is also in the app menu, as **All properties**.

The list is sorted with the most used property first.

| Control | What it does |
|---|---|
| Name on a row | Click it to list the notes that have the property; click a note to open it. Double-click it to rename the property |
| Type menu on a row | Sets the type of that property for the vault. No value is rewritten |
| **Rename** | Renames the property in every note that has it |

Things to know:

- **Renaming changes every note.** Noteriv asks no question first, and reports how many notes were changed. A note that already has a property with the new name is left as it is. `tags` cannot be renamed. A type chosen for the old name moves to the new one when every note was renamed.
- **A type nobody chose is a guess.** For a property with no chosen type, the panel shows the type most of its values look like.
- **Only top-level properties are listed.** A property nested inside another is not a row of its own.
- **The list is read when the panel opens.** Close and open it again to see properties added since.

If no note has properties, the panel says **No note has properties yet.**

## Properties Elsewhere

- **Search.** `[status]` finds notes that have a property, and `[status:done]` finds notes where it has that value. See [Vault Search](./search.md#vault-search).
- **Bases.** Desktop app: a base lists notes together with their properties. See [Bases](../views/bases.md).
- **Dataview.** A `dataview` block can show and filter by simple `name: value` properties. See [Dataview](./dataview.md).
- **Links and tags.** `aliases` gives a note other names: link suggestions offer them, the backlinks panel finds unlinked mentions of them, and in the desktop app Quick Open finds the note by them. `tags` adds tags. See [Wiki-Links](./wiki-links.md) and [Tags](./tags.md).

## Tips

- **Choose types for the names you use everywhere.** A chosen type keeps `due` a date and `rating` a number in every note.
- **Use the suggestions.** Picking a name the vault already uses avoids having both `status` and `Status`.
- **Keep nested YAML for source mode.** The editor shows that a value is nested but does not edit it.
