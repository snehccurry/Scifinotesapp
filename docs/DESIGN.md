# Sci-fi Notes 3: design

What the new app is, how it is built, and the contracts that let several people add to it without breaking each other's work. Read all of it before changing code.

The first app (`notesapp.py`) stays in the repository, and stays the released one, until the owner releases this one.

## 1. What people like today, and must keep

| Today | In the new app |
| --- | --- |
| See-through window over a lecture or video | Better: the surfaces are see-through, the words are not. They stay sharp at every level |
| Neon opacity meter: drag, scroll, double-click to flip, 15 to 100 % | Same meter, same range, plus keyboard and screen reader |
| Dark and Glass looks, each remembering its level | Same |
| Pin on top, for page windows too | Same |
| Notebooks, sections, pages, tabs | Same places. Click opens here; double-click, hold, Ctrl+click or middle-click opens a new tab |
| A page in its own window; a page is open in one place at a time | Same |
| Python-style indenting, bullets, numbers, Alt+Up/Down, Ctrl+D, Ctrl+. | Same rules in both kinds of page, tested case by case in `tests/unit/plain-keys.test.ts` and `editors.test.ts` |
| Plain `.txt` files in `Documents\SciFiNotes`, or `SCIFINOTES_HOME` | Same folder, same files |
| Deleting goes to `.trash` | Same folder; Undo puts it back, and the trash screen shows what is in it |
| Remembers tabs, windows, look, sizes | Same; the old settings are read once |

## 2. Stack, and why

**Tauri 2 (Rust) + WebView2 + TypeScript + Preact + ProseMirror (TipTap) + CodeMirror 6 + three.js.**

It was chosen by a test on a real Windows 11 PC, not by taste. One small window showed all three risky things at once: glass over a slide with sharp text, a 3D object turned with the mouse, and a local video that plays and seeks. Playwright drove that same packaged window over WebView2's debugging port.

- One small program. WebView2 is part of Windows, so no browser is shipped with it.
- The page and the disk are separated by a short list of commands in Rust. The web side never sees a path.
- three.js, ProseMirror and `<video>` are the best tools for 3D, rich text and video, and all live in one page.
- Electron would run the same web code, but ships a whole browser. It stays the fallback: only `src-tauri/`, `storage/tauri.ts` and `core/tauri-host.ts` would change.

Two things learned the hard way:

1. **Transparent windows need `no_redirection_bitmap(true)` and a clear `background_color`.** With `transparent(true)` alone the glass can lie over plain white instead of the desktop. Page screenshots do not show this. Only a picture of the real screen does, so `npm run shots -- --real` checks it with a coloured window behind.
2. **CodeMirror adds a `<style>` element**, which the content policy blocks. It gets the one nonce the policy allows (`scifi-editor`). TipTap's own style injection is turned off and its rules are in `styles/editor.css`. Never add `unsafe-inline`.

Libraries: MIT, Apache-2.0, BSD or similar, pinned to an exact version, with lock files. A few small crates inside Tauri, and Lightning CSS (used only while building), are MPL-2.0: fine unchanged, and named in the list of licences that ships with the app (`LICENCES.txt`, made by `npm run licences`). Add a library only if it saves real work, is on npm or crates.io, and has such a licence. No GPL, no paid packs, no downloads at run time.

Preact 11 does not add `px` to numbers in `style`. Write the unit.

## 3. Layout of the code

```
notesapp.py, tools/make_icon.py ...   the first app, untouched
index.html, src/                      the interface
  main.tsx                            start: picks real or in-memory storage, keys, features
  core/                               no drawing here
    app.ts                            App: all state (signals) and everything the app can do
    session.ts                        PageSession: one open page, autosave, conflicts, retries
    commands.ts, app-commands.ts      the command list behind palette, shortcuts sheet and keyboard
    settings.ts, host.ts, tauri-host.ts   settings and windows; WebHost is the test double
    say.ts, undo.ts, colors.ts        numbers, sizes and days in words; steps back and forward; the named colours
    names.ts, links.ts                names and references; addresses of links between pages
    words.ts, find.ts, diff.ts        a page as plain words, finding in it, what changed between two texts
    kinds.ts                          which files are pictures, videos, sounds; the same list as kinds.rs
  storage/
    types.ts                          Storage: the only way to notes
    tauri.ts, memory.ts               the real one and the test double
    contract.ts                       what both must do
  format/markdown.ts, embed.ts        page text to editor document and back
  editor/
    types.ts                          PageEditor, PageContext
    hooks.ts                          where features listen to typing, the cursor, clicked links, paste and drop
    plain/                            .txt pages (CodeMirror)
    rich/                             page.md pages (TipTap): tables, lists, code, find, links, paste
    blocks.ts                         where pictures, video, 3D and ink plug in
  app/                                the window: title bar, meter, sidebar, tabs, page, panels, menu, dialog, icons
    insert.ts                         the insert menu's list, `registerInsert`, `ensureRich`
    slots.ts                          where features add panels, page tools, bars and menu lines
    Picker, SplitDialog, Preview, Float, Choose, Progress, Keys   shared: type and pick, list with a view, a page to
                                      look at, a floating bar, one of a few, how far a job is, a shortcut as keys
    Guard.tsx, Sorry.tsx              what is shown when a part of the window breaks
    places.ts, parts.ts               where you were on each page; F6 from part to part
    drag.ts                           dragging notebooks, sections and pages
  features/index.ts                   the list of installed features, one folder each: writing, search, organize,
                                      history, templates, media, studio3d, ink, exchange (import and export), trash,
                                      backup, welcome, about (licences), rescue
  styles/                             tokens.css, base.css, shell.css, editor.css, media.css, studio.css
  dev/sample.ts                       made-up notes for development and pictures
src-tauri/
  src/                                commands.rs, exchange.rs, backup.rs, media.rs, permissions.rs, system.rs, windows.rs,
                                      settings.rs, single.rs (one running copy), loader.rs (one file), welcome.rs, main.rs
  welcome/                            the first pages and their files, made by tools/welcome.mjs
  store/                              scifi-store: everything that touches notes; no window code, tests by itself
tests/shared/                         cases that Rust and TypeScript both must pass
tests/unit, tests/e2e                 vitest; Playwright on the real window
tools/launch.mjs, screen.*, shots.mjs start the real app on throwaway folders; pictures
tools/film.ts                         small videos, sounds and drawings made by code, for tests and pictures
tools/audit.mjs                       names, contrast and sizes of what is on the screen
tools/icon.mjs, licences.mjs, package.mjs   the icon, the list of licences, the file people download
```

## 4. On disk

Default folder: `<home>\Documents\SciFiNotes`, or `SCIFINOTES_HOME`.

```
Physics/                              notebook
  .scifi.json                         order, colours, exact titles, page ids of what is inside
  Waves/                              section
    .scifi.json
    Doppler effect.txt                plain page: one file, exactly as in the first app
    .history/Doppler effect.txt/      its earlier versions, plain files: 20261228-101530-123.txt (UTC)
    Wave equation/                    page: a folder, so everything in it moves together
      page.md                         its words, as Markdown
      files/                          its pictures, videos, sounds, drawings
        pendulum.png
        Spring.scene.json             a 3D drawing
        Spring.scene.png              its picture, shown in the page and by other apps
        Beats.ink.json, Beats.ink.svg   an ink drawing and its picture
      .history/                       earlier versions of page.md
      .history/files/<name>/          earlier versions of drawings
.trash/
  20261228-101530 Wave equation/      deleted things keep readable names
  20261228-101530 Wave equation.origin.json   where it was, its title and id
  20261228-101530 swing.png           one file of a page (kind `file`); restoring puts it back with its page
.settings.json                        the first app's settings: read once, never written
```

- **A page folder** is any folder at page depth with a `page.md`. The folder's name is the page's name. Renaming, moving, copying and deleting are each one folder operation, so a page and its files cannot come apart.
- **References** (`Ref`) are paths under the notes folder with `/`: `Physics/Waves/Wave equation` or `Physics/Waves/Doppler effect.txt`. Refs change when things are renamed or moved. Never keep one: read `session.ref` or `ctx.page.ref()` each time.
- **Exact titles.** A title such as "What is 5/7?" cannot be a file name, so `What is 5-7` is on disk and the exact title is in the parent's `.scifi.json`. `clean_name` (Rust) and `cleanName` (TypeScript) share their test cases. A stored title is only used while it still fits its file name, so a file renamed in Explorer shows its new name. Without that file you see the file name. Nothing else depends on it.
- **A `.scifi.json` that cannot be read is not an empty one.** Another program may hold it for a moment. Reading waits up to about a second and then shows file names; a change that would have to write it is refused with a message, because writing would throw the titles and order away.
- **Names of devices** (`Con`, `Aux`, `COM1` ...) are never given to new things, but what already has such a name is shown, opened, saved and backed up like everything else. The first app could make them. `check_part` says which.
- **Page ids** are in the parent's `.scifi.json` and travel with moves, trash and restore. `storage.ensureId(ref)` makes one when it is missing. When that file was lost, a page gets the id again that its own files in the trash remember. It is known by its place and by when it was made, so a new page with the old name never gets it (`id_from_trash`).
- **Encodings.** UTF-8 with or without a marker, UTF-16 and Windows-1252 all open. Line endings are kept. A file that was not UTF-8 is copied to history as it was before its first save.

### Rules for writing

1. Only `store/src/files.rs` writes: temporary file beside the target, flush to disk, rename over it. The creation time is kept, because pages sort by it. New things get an age later than the last one made (`Store::age`), because Windows' file clock stands still for a moment and two of the same age would change places. `killed_while_saving_the_page_is_always_whole` stops the writer at random moments, and `full_disk.rs` lets every single step fail in turn.
2. Opening never writes. Saving the same words never writes. `opening_and_reading_old_notebooks_changes_nothing` checks every byte and time stamp.
3. Before a save replaces text, the old text goes to history if five minutes have passed, or always with `keep`. Use `keep` before anything big: replace all, restore, import over. A drawing that is replaced keeps its old version by the same clock, and always when a fifth of it is gone or it has just been emptied (`lost_a_part` in `transfer.rs`, `lostAPart` in `memory.ts`); a page always when a third of it is gone, or every word (`much_less` in `store.rs`). Because the app also saves while someone goes on without a pause, a page that is deleted letter by letter gets smaller save after save: `PageSession.save` keeps what was there before the first save with 20 letters less, and `PageDrawing.words` puts the full drawing into its history once a tenth of it is rubbed out. What is left after such a loss is kept too, as the sign that something was lost there. **Thinning** (`thin` in `history.rs`): everything of the last day stays, then a few for each hour for a week, then a few for each day. Those are the newest, the largest, and every version of which more than a third was lost after it, at once or little by little, together with what was left then. Of a great many such losses in one hour or day the twelve largest stay, and the same words only once. The very first version always stays. The names of the versions keep their order also when the PC's clock was wrong; a version whose name lies in the future shows the time its file was written.
   A file that is replaced keeps exactly the name it was given. Cutting a long name again there once wrote one drawing over another.
4. A save names the version it started from (`rev`). If the file has changed since, nothing is written and the person chooses. The other text goes to history. The look and the write happen under one lock (`lock.rs`, an empty file in the PC's temporary folder), so two copies of the app cannot both think they were first. Other programs do not know the lock; for them the file is looked at once more right before it is replaced.
5. Nothing is deleted by leaving a page. A picture that is no longer in the text stays in `files/`, because an earlier version may need it. A clean-up must check history first, move to the trash and ask.
6. Big files arrive in pieces of 512 KB (bigger ones make typing and playing stutter) as `files/.part-*` and get their name when complete. Cancelling, a failure, closing the window and moving the page to the trash remove it. The line in the page is written only after the file has its name, so a page never points at half a file.
   A recording is the one file that grows under its own name (`appendFile`, every 2 seconds): whatever happens, what was said until then can be played. Its length is written into room kept free at the start (`fillFile`, 64 bytes at most, never past the end).
7. **Words that cannot be saved are put aside at once** (`rescue.rs`: one JSON file for each open page, in the settings folder, never among the notes), and taken away when the page is saved after all. That covers a full disk, a folder without the right to write, a conflict nobody has answered and a file that is gone. At the next start the app offers them as a page of their own, next to the page they were for. It never writes them over anything.
8. The page in front is looked at every 3 seconds, and all pages when the window is used again. A change from outside is shown when nothing here is unsaved. A file missing twice in a row is "gone": the words stay on the screen, and `put_back` can make the page again without replacing anything.
9. The window only closes when everything is saved, or after a yes.

### Markdown

GitHub-style Markdown, readable anywhere. Blocks are one ordinary line, with the extra facts in a comment that readers hide:

```
![Pendulum](files/pendulum.png)<!--scifi {"width":60,"align":"center"}-->
[Lecture 4](files/lecture%204.mp4)<!--scifi {"type":"video","start":12.5,"end":60}-->
![Spring](files/Spring.scene.png)<!--scifi {"type":"scene","file":"Spring.scene.json"}-->
```

- In the editor that is one node, `embed`, with `{ type, src, alt, data }` (`format/embed.ts`).
- `src` is always a name in this page's own `files/`. Anything else is not an embed.
- Unknown types and unknown facts are kept and written back.
- **Whatever the editor has no node for is kept word for word**: HTML, pictures on other sites, another app's extras. It becomes `rawBlock` or `rawInline`, is shown as text, never runs and never loads. A click selects such a piece whole; what is typed or pasted then goes below or behind it, as with a picture, and never in its place (`beside` in `rich.ts`).
- **Signs of other apps** are ordinary words here: formulas (`$x_1$`, `$$...$$`), footnotes (`[^1]`, `^[...]`), call-outs (`[!note]`), `[TOC]`, sources (`[@smith2020]`), other boxes (`[-]`, and at the start of a list item also one with a letter, `- [i]`). No letter of them gets a backslash. `keptAt` in `format/kept.ts` says what such a piece is. The reader and the writer both ask it, so they always agree. `core/words.ts` and `words.rs` take a formula letter for letter too, so a search finds `x*y` in it. "costs $5 and $10" is not a formula.
- **Tables** are GitHub tables: one line for each row, columns padded so the text file can be read, `:-:` for alignment, `\|` for a bar in a cell. A cell holds words, not blocks. A row with more cells than the head makes the table wider when it is read, and a bar inside code does not end a cell, so no words are dropped. **To-do items** are `- [ ]` and `- [x]`, also between ordinary items.
- Where Markdown would read a letter as a sign, or lose a space, the writer uses a backslash or `&#NN;`. `core/words.ts`, `store/src/words.rs` and the editor all read both. A test writes and reads thousands of random pages: opening and saving must give the same page back.
- A line of words that begins with a tag or a comment (`<!-- x --> words`) would be read as nothing but HTML. The writer asks the reader, and only where that would happen it puts `&#8203;` before it, a space without width (`STILL_WORDS` in `format/inline.ts`). The reader drops it again.
- **Code that becomes words keeps its lines.** In code a line break is part of the text; in words it is a thing of its own. `lines` in `rich/code.ts` changes the one into the other in the same step, for every way there is, and the writer never leaves a bare line break in words (`lined` in `format/markdown.ts`). Without that the next opening would make headings and lists of the lines.
- **The indent of a line** is written as no-break spaces at its start, because Markdown drops ordinary ones and four of them would make code. They look like spaces in every program. A real no-break space at the start of a line is written as `&#160;`. The editor, `words.ts` and `words.rs` read them as an indent.
- **`*` `_` and `~` only make bold or italic while typing when they stand right beside a word on both ends** (`rich/signs.ts`), so `2 * pi * r` stays a sum. One Undo gives the signs back. What is typed next looks as the closing sign itself did. `__` makes nothing bold here, because `__init__` is a name; in a file it is read as bold. Ctrl+Shift+V reads no signs at all, and pasted code is not taken for Markdown because of a `# comment` (`rich/paste.ts`): one `#` makes a heading only when the line stands by itself or has a sentence below it.
- Code can be a link, or bold: `` [`x`](address) ``. Two lists of the same kind under each other are written with other signs (`-` and `*`, `1.` and `1)`), or they would be one list the next time.
- Lists and quotes can be 400 levels deep. A page with more is shown as one block of its own text, so nothing of it can be lost.
- An empty line someone made is `<br>`. A line break is a backslash at the end of the line. A break that another program wrote in its own way (two spaces, or nothing) is written back like that, with the spaces after it, for as long as it has words on both sides (`asWritten` in `format/inline.ts`).
- Front matter written by other apps is kept as it is. The app adds none.
- Tags are `#words` in the text, in both kinds of page.
- **Links between pages**: `[Wave equation](../Wave%20equation/page.md#p=<id>)`. The path makes it work in other apps; the id makes it survive renames. To follow one: the id, else the path, else the only page with that title. When a page is next saved its paths are written fresh. Never rewrite another page just because its link target moved.
- **An address becomes a link only when someone types or pastes it**: `http://`, `https://`, `mailto:`, `www.` or an e-mail address, never a name such as `main.py` (`isAddress` and `typedLinks` in `rich/links.ts`). Opening a page, a change from outside, Undo and Replace make none, or a page would change by being looked at. What is typed behind a link is not part of it; what is typed over its words is (`newWords`).
- `[[Wave equation]]`, as other apps write it, is followed by title and kept as it is. Plain pages use this form, because a long address would be ugly in a text file.
- **Moments in a video or sound**: `[0:42](files/lecture%204.mp4#t=42)`, which other players understand too. `core/links.ts` has `momentIn` and `momentLink`. A page may keep notes about a file that is not shown on it.
- **Facts about pictures and players** are in the comment, and only when they differ from normal: `width` (percent of the page, 10 to 100), `align` (`center`, `right`), `crop` (`[left, top, width, height]` in percent of the whole picture), `ink`; `start`, `end` (seconds), `speed` (0.25 to 3), `poster` (a picture in `files/`). For a 3D drawing: `file` (the drawing itself; `src` is its picture), and `width` and `align` as above. Values that make no sense are ignored, never an error. **No file is ever changed for any of them.** `filesOf(embed)` names every file a block needs and `withFiles` gives them other names: when a slice adds a fact that names a file, add it there, and copying between pages works by itself.

### 3D drawings

`<Name>.scene.json` is the drawing and `<Name>.scene.png` its picture. The picture is only for looking at and is made again when it is missing. The drawing is made to be read by people too: one thing is one line, lengths are centimetres, turns are degrees, and Y is up.

```
{
  "v": 1,
  "unit": "cm",
  "light": { "mood": "studio", "angle": 40, "height": 52, "power": 1, "shadows": true },
  "things": [
    { "id": "t1", "name": "Box", "kind": "box", "at": [0, 1, 0], "size": [2, 2, 2], "color": "cyan" },
    { "id": "t2", "name": "Label", "kind": "label", "at": [0, 3, 0], "text": "Weight", "size": 0.4, "tip": [0, 2, 0], "on": "t1" }
  ]
}
```

- `kind` is a solid (`box` `ball` `cylinder` `cone` `pyramid` `wedge` `ring` `arrow` `spring`), a `line`, a `sketch` (an outline and how far it is pulled), a `spun` (a line and that it is turned round), a `label`, a `lamp`, a `model` or a `group`. The exact fields are the types in `studio3d/model.ts`. Solids keep the outline or line they were made from, so they can always be changed.
- `at` is the middle of a solid. `turn` is around X, Y and Z, applied in the order Y, X, Z.
- `camera` is where someone looked from last, `cover` the fixed view for the picture, `views` the kept ones.
- A colour is one of the app's names (`cyan`, `rose` ...) or `#rrggbb`.
- A `model` names a file in the same page's `files/`. Its triangles are never in the drawing.
- Facts and things this version does not know are kept and written back. A drawing with a higher `v` is only shown. A damaged file is never opened half and never written over.
- **Endings of two words** (`.scene.json`, `.scene.png`, `.ink.json`, `.ink.svg`) count as one ending, in `names.rs` and `names.ts`: a copy is `Rocket (2).scene.json`.

### Ink

`<Name>.ink.json` is the drawing and `<Name>.ink.svg` its picture, which any browser shows. One stroke is one line of the file. One unit is one dot on the screen at normal size.

```
{
  "v": 1,
  "w": 860,
  "h": 420,
  "paper": "clear",
  "lines": "plain",
  "strokes": [
    { "tool": "pen", "color": "white", "size": 3, "at": [60, 60, 141, 92, 165, 91], "press": [0.5, 0.38, 0.35] },
    { "tool": "box", "color": "cyan", "size": 3, "at": [420, 60, 490, 130] }
  ]
}
```

- `tool` is `pen`, `marker` or a shape: `line`, `arrow`, `box`, `oval`. `at` is x, y, x, y; a shape has only its two corners or ends. `press` is how hard the pen was pressed at each point, and is left out when it never changed.
- `paper` is `clear` (the page shows through), `dark`, `white` or `none` (it lies over a picture). `lines` is `plain`, `lines`, `squares` or `dots`.
- The same promises as for 3D drawings: what is not known is kept and written back, a higher `v` is only shown, a damaged file is never written over, and the picture is made again when it is missing.
- **Ink over a picture** is a drawing of its own, named in the picture's `ink` fact. The picture never changes. It follows the crop, and it can be taken off again.
- The picture of a sheet with `clear` paper has dark paper in it, so white ink can be seen on a white page of another program. The app asks for it with `#clear` at the end of the address and gets no paper; print asks with `#print` and gets darker colours. `:target` in the SVG does this, without a script.

### A backup

One ordinary `.zip`, which any program can open:

```
Read me.txt                           what this is, in a few plain words
Notes/Physics/Waves/...               every notebook as it lies on the disk, with pictures, drawings and history
backup.json                           the last thing written: when each file was made and changed
```

- The trash, settings and half-copied files stay out. Links and junctions are not followed.
- It is written under a temporary name, read back and checked piece by piece, and only then gets its name. Stopping, a full disk or a crash leave no file that looks like a backup.
- **Bringing back never replaces anything.** Notebooks are picked by name; one whose name is taken comes in beside it, as `Physics (backup 20 Dec 2026)`. Each is built completely under a hidden name first. A damaged file is left out and named, the rest comes in.
- Every name in the archive is checked like any other reference. Sizes are counted while unpacking, not believed.
- It is only made when someone asks. A copy of everything each day would fill a disk with videos without a word.

### From the first app

There is no upgrade step. Old notebooks are valid as they are, and the first app can still open every `.txt` afterwards (page folders are invisible to it).

A plain page becomes a page only when the person asks, or agrees while adding a picture. `make_rich` builds the new folder completely, renames it into place, and only then moves the `.txt` to the trash. The original bytes are also the first entry in the page's history. The page keeps its age, place, title and id.

## 5. Storage and host

All reading and writing goes through `Storage` (`storage/types.ts`), and all windows and settings through `Host` (`core/host.ts`). Interface code never calls Tauri directly.

Beyond pages and files, `Storage` answers three questions over all notes: `search`, `tags` and `backlinks` (`store/src/search.rs`). The index is only in memory and reads a page again when its time or size changed. There is no index file to go stale.

To add a storage method: `types.ts` → `store/` with a Rust test → `commands.rs` and the list in `main.rs` → `tauri.ts` → `memory.ts` → a case in `contract.ts`. The contract runs on the double (vitest) and on the real window (Playwright), so the two cannot drift apart.

Files are shown with `storage.fileUrl(page, name)`. In the app that is `http://media.localhost/<notebook>/<section>/<page>/files/<name>`: read-only, one page's `files/`, known types only, with byte ranges so video can seek, and allowed on a canvas so a frame can be captured. A refused file gives no reason, not even a status. After replacing a file under the same name, add `?v=<number>` to see the new one. `storage.trashUrl(id, name?)` is the same for a page in the trash, `/.trash/<id>/files/<name>`, and for one trashed file, `/.trash/<id>`.

**The trash** is `trash`, `trashFile`, `trashList`, `trashLook` (the words of a page, or the pages of a section or notebook, and how much it is), `trashRestore` and `trashDelete`. Looking changes nothing. Restoring gives a free name when the old one is taken, and makes the notebook again when it is gone.

Trashed things remember where they were, and that follows when the page, section or notebook gets another name or place, or comes out of the trash under another name (`follow_in_trash`). A file also remembers the id of its page and when that page was made. It only goes back to a page that is surely its own (`own_page`): the one at that place with the same id, or, when the list of ids was lost, made at the same moment; or the only page anywhere with that id. After a backup came back beside its notebook two pages have the same id, and then the place decides. When it is not certain, the file stays in the trash and that is said. The earlier versions of a drawing lie beside it in the trash (`<name>.history`, as for a plain page) and come back with it, so a new drawing never shows those of another.

**Earlier versions of drawings** are `fileHistory`, `fileHistoryRead` and `fileRestore`. Bringing one back keeps the version it replaces. `goneDrawings` names the drawings a page has no more, from their versions that are still with the page and from the trash; the page history lists those too, and a new drawing never gets such a name. The history of a drawing that was wiped begins with its last version that has something in it. The page history (`features/history`) shows them beside the words of the page: `media/versions.ts` draws an old version with the `look` of its kind (`drawn` in `media/files.tsx`). The words of an old version show the drawings that are in the trash by now, because bringing it back brings those back too.

**A backup** is made and read in Rust like an export: `host.pickBackup(name)` and `host.openBackup()` show Windows' dialog and give back a handle, with `progress` to ask and `stop`. `host.pickFolder()` and `useFolder` choose another notes folder; the app then starts again with it. It moves nothing: people copy their notes in File Explorer, where they see what happens.

**Export** never gives the page a path. `host.pickExport(kind, name)` lets Rust show Windows' dialog and gives back a handle (`Export`): `copy` a page, section or notebook with its files, or write a web page bit by bit (`text`, `picture` as data, `attach` for video and sound, `finish`), or write a file made in the window (`bytes`, for the kinds `png`, `glb` and `stl`), or print the window to a PDF (`pdf`). A file gets its name when it is complete; `cancel` leaves nothing behind. The document itself is drawn by `features/exchange/render.ts` from the same nodes as the editor. For the PDF it is put into `#print`, the only thing the print style shows.

**Import** gets files from the browser's own picker or a drop, never paths. `plan.ts` decides what becomes what before anything is written, and each page is complete before the next one starts.

**Media** use `addFile` (a file from the browser, with progress and `signal`), `copyFile` (from another page), `appendFile`, `fillFile` and `trashFile`. `host.revealFile` and `host.openFile` show a file in File Explorer or open it in the app Windows uses for it; Rust checks that it is one page's own file and that it is a picture, video or sound. SVG is never opened that way, because a browser would run what is in it.

Errors are `StoreError` with a `code`: `badRef`, `notFound`, `conflict`, `plainPage`, `cancelled`, `io`. Messages are already fit to show.

Several windows: each has its own `App`. Settings are held in Rust and sent to every window. `settings.more` is a drawer for features: write with `app.note(name, value)`, because each name in it is merged by itself, and two windows never take each other's words away. Changes to notebooks are announced with `host.announce`, and open pages follow. Rust owns window places and which page each window shows.

**One running copy** (`single.rs`) for each settings folder. A locked file, `running.lock`, says that a copy is running, and is free again the moment it ends, however it ends. A second start brings the first window to the front and leaves. If the first is just closing, the second waits and takes its place.

**The start** (`main.rs`): the lock, then WebView2 (missing: a question with the address of Microsoft's page), then the notes folder (`SCIFINOTES_HOME`, else the one picked in the settings, else the usual one). A folder that is away, such as a drive that is not connected, is said in words and never replaced by an empty one. `tree` also refuses when the folder vanishes while the app runs. No `settings.json` means it is the first time: `info.first` is `new` when there are no notebooks either, and only then are the first pages made; it is `upgrade` when there are, and then nothing is written among the notes.

**When something breaks**: `Guard.tsx` catches a mistake in what is drawn. A page that breaks shows a short text and *Try again* in its own place, a panel closes with a message, and only when the whole window breaks is there a screen for it. The words are held by the page's session, not by what is drawn, and are saved all the same. What went wrong is added to `problems.txt` in the settings folder, at most about 100 KB, and is never sent anywhere.

## 6. Safety

Everything pasted, dropped, imported or found in the notes folder is untrusted.

- **Policy**: `default-src 'none'`, scripts and styles only from the app itself. No inline scripts, no `eval`, no frames, no forms. Checked in the real window by `nothing on a page can run, load from outside or reach other files`.
- **No network.** The policy allows none, and the browser engine is started so that no outside name can be looked up. The app has no updater, accounts or counters. A link to a website is opened by Windows' own browser and only when clicked (`http`, `https`, `mailto`).
- **Files**: a reference is checked part by part: no `..`, drives, streams, reserved or hidden names, and no links or junctions that lead elsewhere. The page gives names, never paths, and paths never go to the page. If a feature needs a place outside the notes folder (export, backup), Rust shows the system dialog and does the writing.
- **Exports and imports.** A web page that is exported has its own policy without scripts. Reserved names, `..` and links that lead elsewhere are refused in imports like everywhere else.
- **Pasted HTML** is only ever read by ProseMirror's parser into the known nodes, in a document that is not live. The policy ignores every `style` in HTML that is made from text, so in the window nobody would see that something was bold, or code with its spaces; `outside` in `rich/paste.ts` sets each one again by script in that document and turns it into tags. Never use `innerHTML` with anything from a page. SVG is only shown through `<img>`.
- **File types** are a fixed list in `store/src/kinds.rs`. Parsers for models and drawings must limit sizes and counts, and fail with a message.
- **3D models** (`studio3d/models.ts`) are looked over before three.js sees them: at most 64 MB, 500,000 triangles, 5,000 parts, and pictures of 8,192 pixels a side. A model that asks for other files, is packed (Draco, meshopt, Basis), contains itself or is cut off is refused with a reason. The loader has a loading manager that refuses every address. Only surfaces, colours and pictures are taken; scripts, cameras, lights and movement are left behind.
- **Windows**: no navigation away, no new browser windows, and only the permissions in `capabilities/default.json`.
- **Microphone** (`src-tauri/src/permissions.rs`): every request is refused, except one for the microphone within 20 seconds after someone pressed Record (`host.allowMicrophone`). The yes counts once and is not remembered by the browser engine. The red light with Stop stays in every page of that window for as long as the microphone is on.
- **Pictures of the screen** only through the browser engine's own list (`getDisplayMedia`): the person picks a window or screen, one picture is taken, and the stream ends. There is no code of ours that can look at the screen, so nothing can be captured by surprise.
- **What comes in with a paste** (`features/media/clip.ts`): words win over the picture that Word and Excel put beside them; pictures on websites are left behind with a message and never loaded.
- A development build refuses to start without `SCIFINOTES_HOME`. The test launcher refuses the real notes folder.

## 7. Look

An instrument you see through: ink-blue or smoke, hairlines, small corners, one neon. It should feel like the opacity meter looks.

**Tokens** (`styles/tokens.css`; no colour, size or time is written anywhere else):

| Group | Tokens |
| --- | --- |
| Surfaces | `--bg` `--panel` `--panel-2` `--raise`: colour numbers, used as `rgb(var(--bg) / var(--a))` |
| Solidness | `--a` from the meter; `--halo` keeps words readable when it is low |
| Lines | `--line` `--line-strong` |
| Words | `--text` `--strong` `--muted` |
| Neon | `--accent` `--accent-dim` `--meter-low` `--meter-hot` |
| States | `--select` `--hover` `--danger` `--warm` (needs attention, never decoration) |
| Named colours | `--c-cyan` `--c-violet` `--c-rose` `--c-amber` `--c-lime` `--c-sky` `--c-white` `--c-grey` `--c-ink`: section tags (the first six), ink and 3D swatches |
| Type | `--font` `--font-title` (light, for titles) `--font-mono`; `--text-size` is the person's; `--t-xs` to `--t-lg` for the window |
| Space | `--s1` 4 to `--s7` 48 |
| Corners | `--r1` 3, `--r2` 5, `--r3` 8 |
| Time | `--fast` 90 ms, `--calm` 180 ms, both 0 when less movement is wanted; `--ease` |

**Rules**

- Only surfaces fade. Words, icons, pictures and drawings never do.
- One layer of glass. Areas sit side by side and each paints itself once, so 72 % on the meter is 72 % on the screen. Things that float (menus, panels, messages) are close to solid and set `text-shadow: none`.
- Anything on glass must be readable over a white slide and over a black video, at 72 % and at 37 %.
- The accent marks what is active or can be pressed. The segmented bar of the meter is the app's own way to show an amount: use it for progress, trim and volume instead of a plain bar.
- Icons come from `app/Icon.tsx`: 16 by 16, 1.25 line, square ends. Draw new ones there; no icon packs, no emoji.
- The line under a page's name in the list is `core/peek.ts`: its first words, without the signs of tables, boxes and headings, and with the signs of a sum.
- Sentence case, short plain words, no idioms. A button says what it does: "Move to trash", then "Undo". Errors say what happened and what to do. Empty places say what to do next.
- An action that takes something away is `danger`: it comes last in the search box, whatever was typed, and never has the first key.
- The list of pages draws only what can be seen. Its rows are 52 px high (`ROW` in `Sidebar.tsx` and `.row.is-page` in `shell.css` must agree).
- Movement answers an action and is over in under 200 ms. Nothing moves by itself.
- Widths: from 940 px three columns; from 620 px notebooks above pages in one column; below that the column slides over the page. The smallest window is 360 by 320 and must be usable.
- A list is one stop for Tab, on the row that is open; the arrow keys go on from there.
- A contrast theme of Windows brings its own few colours. `tokens.css` gives the tokens those names (`Highlight`, `CanvasText`, `GrayText`), so use tokens and it follows. Colour that says something (swatches, section marks, drawings) keeps itself with `forced-color-adjust: none`, and what is chosen gets a frame: see the `forced-colors` part of `base.css`. Look at it with `npm run shots -- --strong`, and with `--light` added for a light theme.
- Controls are at least 24 by 24, or have that much room around their middle.
- Every control has a name and a visible focus, and works from the keyboard. Panels use `Dialog`, menus use `showMenu`. Text contrast is at least 4.5 to 1 on the app's own surfaces.

## 8. Keyboard

`registerCommands` refuses a key that is already taken. The shortcuts sheet is made from the same list.

| Keys | Does |
| --- | --- |
| Ctrl+K, Ctrl+P | Search pages and actions |
| Ctrl+N / Ctrl+Alt+N | New page / new plain page |
| F2, Delete, Ctrl+S | Rename, move to trash (in lists), save now. After Delete the next row has the keyboard, and Ctrl+Z there brings the last one back (`app/undo.ts`) |
| Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab | Close tab, next, previous |
| Ctrl+Shift+O, Ctrl+\ | Page in its own window, show or hide notebooks |
| Ctrl+Shift+P, Ctrl+Shift+G | Pin on top, Dark or Glass |
| Ctrl+Shift+= / Ctrl+Shift+- | More solid / more see-through |
| Ctrl+= / Ctrl+- | Bigger / smaller text |
| Ctrl+, and F1 | Settings, shortcuts |
| Tab, Shift+Tab, Alt+Up, Alt+Down, Ctrl+D, Ctrl+. | Writing keys of the first app |
| Ctrl+F, Ctrl+H, F3, Shift+F3 | Find in page, replace, next, previous |
| Ctrl+Shift+F | Search everything |
| Ctrl+B, Ctrl+I, Ctrl+E, Ctrl+Shift+S, Ctrl+L | Bold, italic, code, strike, link |
| Ctrl+Alt+0 to 3, Ctrl+Shift+7, 8, 9 | Plain words and headings; numbers, bullets, to-do list |
| `/`, `[[`, `#` | Insert menu, link to a page, tag |
| Ctrl+Enter, Alt+Enter | Tick a to-do item or leave code and tables; follow the link at the cursor |
| Ctrl+Shift+H | Page history |
| Ctrl+Shift+M, Ctrl+Alt+R | Add a picture, video or sound; record a voice note, or stop |
| F8, F9 | Play or pause, note this moment: also while typing |
| Space, Tab (a block is selected) | Play or full view; go to its buttons |
| Space or K, Left, Right, J, L, `,` `.`, Home, End (in a player) | Play; 5 seconds, 10 seconds, one frame, start, end |
| M, N, C, F (in a player) | Sound off, note this moment, save it as a picture, whole screen |
| Arrows, + -, 0, F (full view) | Next picture, zoom, fit, whole screen |
| Ctrl+Shift+D | New 3D drawing |
| Letters, numbers, arrows (in the 3D studio) | F shows all of it, Shift+F what is selected. The list is in `studio3d/keys.ts`, in the studio's help (`?`) and in the shortcuts sheet |
| Ctrl+Shift+I | New ink drawing |
| Letters, arrows (in the ink studio) | The list is in `ink/keys.ts`, in the studio's help (`?`) and in the shortcuts sheet |
| Ctrl+Shift+Delete, Ctrl+Shift+B | Trash; back up, or bring notes back |
| F6, Shift+F6 | Next and previous part of the window: title bar, notebooks, pages, tabs, page, messages. Tab makes a step on a page, so this is the way out of it |
| Ctrl+Enter (in the search box) | Open the page in a new tab |

Studios (3D and ink) take single letters while they are open and must show them in the shortcuts sheet as `shown` commands. Give those commands `scope: '<panel>'`: keys are only compared within one scope, so the studio's Ctrl+D and the page's do not collide. While a whole panel is open, only the keys for the look of the window (group Look) and for playing a sound go to the app; all others belong to the studio.

## 9. Adding a block or a feature

A feature is a folder in `src/features/<name>/` with `index.ts` exporting `install(app)`, added to the list in `features/index.ts`. It may use:

- `registerBlock({ type, name, create(ctx) })`: draws embeds of one type. `ctx.get()`, `ctx.set(change)`, `ctx.remove()`, `ctx.select()`, `ctx.pos()`, `ctx.editor`, `ctx.editable`, `ctx.page.ref()`, `ctx.page.fileUrl(name)`, `ctx.page.storage`. The view may give `enter()` (Tab on the selected block: go to its controls) and `open()` (Space). Put `data-hold` on anything inside that is dragged itself.
- `addFiles(tab, sources, { at?, more? })` from `features/media/add.ts`: copy files into a page with progress and cancel and put a block for each. It asks on a plain page, finds its place again after typing, renames and moves, and works when the tab is closed. `putOn(page, blocks)` puts blocks for files that are there already.
- `barFor` in `features/media/bar.tsx`: the bar over a selected block of another type (its name, how it is opened, what its caption is called). Size, side, full view, copy and remove come with it.
- `carriers` and `takers` in `features/media/add.ts`. A carrier says which other files a file needs (a drawing needs its models) and hears their new names after a copy. A taker gets dropped and pasted files first and may keep them (a dropped `.glb` starts a drawing).
- `drawn` in `features/media/files.tsx`: a kind of drawing with a file, a picture and its parts, shown as one line in the list of files. Its `look` makes a picture of any version, for the page history.
- `pictureLayers` in `features/media/picture.tsx`: draw over a picture, such as ink. Gets the crop; the layer must fill the same box. Call `refresh(name)` after replacing a file.
- `registerRichPart({ extensions, markdown })`: new editor nodes **with** their Markdown reader and writer, and a round-trip test.
- `registerInsert({ id, title, words, icon, order, run(ctx) })`: a line in the insert menu (`/`, and the plus on every page). `ctx` has `app`, `tab`, `editor`, `page` and `embed({ type, src, alt, data })`. Words have an `order` of 0 to 99, media from 100; the menu shows the two as groups, media first. `fits(editor)` hides a line where it cannot work, such as a heading in a table. On a plain page the app asks first and `run` gets the new page.
- `ensureRich(tab)`: the page's ref when it can hold pictures and drawings, after asking to turn a plain page into one. Null when the answer was no. Use the ref it gives back: the old one is gone.
- `registerCommands(...)`, `addPanel(name, Component, { whole? })` (opens when `app.panel.value = name`), `slots.appMenu`, `slots.palette`. A `whole` panel fills the window under the title bar, for a studio: the page behind it is not drawn and cannot be reached. It is not a dialog, so menus, messages and questions work over it. Let `app.beforeClose` save what is open.
- A panel is a modal dialog: menus and messages outside it cannot be reached while it is open. Put buttons and answers inside the panel.
- `addPageTool`, `addPageBar` (above the page, stays while it scrolls), `addPageFoot` (below the words), `addOverlay` (floats over the window), `addNodeMenu` (menus of notebooks, sections and pages), `addNewMenu`.
- `addEditorHooks({ key, change, follow, paste, drop })`: typing, the cursor, clicked links and what comes in, the same for both editors.
- `app.beforeClose` (functions that may keep the window open) and `app.onMoved` (a page got another place: follow it).
- `editorOf(tab)`: the editor of a tab, `PageEditor` in `editor/types.ts`. `setText` does not count as an edit; tell `session.edit` yourself. `app.settings.value.more.<name>`: small remembered things.
- `app.change(work)`: anything that changes notebooks; it reads the lists again and shows what went wrong. `app.ask`, `app.tell`.

**Take the focus at once.** Whatever opens a panel, field or page moves the focus in `useLayoutEffect` or directly in the key handler, never in `useEffect`, a timer or TipTap's `focus` command. Otherwise the keys someone types right after a shortcut land in the page behind it and change a note. `keys typed right after a shortcut go where they should` tests this in the real window.

**The next key goes into the page in front.** `app.activate` asks for the keyboard (`wantPage`) and `PageView` gives it to the words, as soon as no panel lies over them. `stay` leaves it in the lists or the tabs, for someone who moves through them with the keyboard. A page that took a moment takes the keyboard only while the person has not put it somewhere else since, and when something newer was asked for it does not come to the front at all (`wish` in `core/app.ts`; whatever waits before it opens a page asks for its `wish` first and gives it to `openPage`). When the thing that has the keyboard goes away or turns itself off, `keepKeyboard` (`app/keyboard.ts`) puts it back into the panel or the page. What was let go of with `blur()` stays without it. A bar over a page is only drawn while its editor is `front(app)`. Whatever promises a middle-click belongs in `MIDDLE` in `Shell.tsx`, or Windows starts to scroll there and the click never arrives.

**Give the keyboard back through the editor.** A panel, menu or bar that closes uses `giveBack` (`app/Dialog.tsx`), not `focus()` on the page's element: when a page begins with a to-do or code, the browser finds no place for the cursor there and the next letters go nowhere. For the same reason the editor does Ctrl+Home itself (`toTop` in `rich/schema.ts`).

**Finding never moves the cursor.** The find bar only lights up the matches, also when another page comes to the front, because the next key goes into that page. Enter, F3, the arrows and a chosen result of *Search all pages* put the cursor behind the word, with nothing selected, so no key can replace it. `find(q, stay)` in both editors: with `stay` the page does not scroll either.

**A new page is on its way** (`app.making`): the keyboard was let go of on purpose until it is there, and nothing may put it back into the page that is open.

**A name is kept however its field is left.** Titles and captions are saved when the field loses the keyboard, so whatever puts a page away calls `letGo` first and waits for the names on their way (`core/app.ts`): closing, moving, the trash, another window, another page.

**Look at the real window.** Pictures of the page alone missed three bugs that `npm run shots -- --real` showed: white behind the glass, keys lost to the page, and a page shown for a moment without its words.

**Two things the real window showed in slice 3.** `main.tsx` stops browser keys such as Ctrl+G and Ctrl+P on the window. A studio must listen for keys on `document`, which comes before that, or its own Ctrl+G never arrives. And `useSignalEffect` runs after the next paint: use `effect()` inside `useLayoutEffect` when something on the screen is measured from what the effect does.

Heavy parts (three.js, loaders, highlighters) are loaded with `import()` when first used, so the window opens fast.

## 10. The four slices

They are built one after another. A slice may improve the shell, but keeps the contracts above, the tests green and everyone else's folders alone. Each ends with: unit tests, Rust tests for new commands, at least one test in the real window, `npm run shots` looked at in Dark, Glass and small, this document and the README updated, and a commit.

### Slice 1: writing (done)
Tables, to-do lists, code with colours, a bar over the selection, the insert menu, links between pages with backlinks, tags, find and replace, search over everything, page history, templates, import, export as files, as a web page and as a PDF, turning a plain page into a page, moving and dragging, and everything under "Rules for writing".
- Left out on purpose: patterns (regular expressions) in find, because they can hang the window on a long page; the dates of imported files, because a page is as old as it is in these notes.

### Slice 2: pictures, video and sound (done)
One importer for paste, drop and pick, with progress and cancel. Pictures: width, side, caption, crop, full view with zoom, copy, a picture of a window. Video and sound: a player with the meter's segments, cover, trim, speed, notes tied to a moment, a moment saved as a picture, keep in view while the page scrolls, whole screen. Voice notes. A list of all files of a page. Blocks copied to another page bring their files. Missing files and files Windows cannot play say so and can be put right.
- `features/media`: `add.ts` the importer; `clip.ts` what was pasted or dropped; `block.tsx` what all three have in common; `picture.tsx`, `player.tsx`, `timeline.tsx`; `maths.ts` every sum, with no drawing in it.
- Which formats play depends on Windows and the browser engine. Never decide by the name: try, and show the card when it fails. A video whose picture cannot be shown still plays its sound.
- The two trim handles and the crop are only facts in the page. There is no way to cut a file, on purpose: this app never changes the original.
- Left out on purpose: a picture of part of the screen taken by our own code (`capture.rs`). It would have to see the whole screen first. The engine's own list plus the crop panel does the same without that.
- Left out on purpose: changing the size of a file or converting it, recording the screen as a video, and words under a video (subtitles).
- The player's pictures come from a real window with small made-up files only (VP8 and Opus). MP4 and others were not tried with a real recording.

### Slice 3: 3D drawings (done)
A studio that fills the window. Four ways to begin: place a shape, pull a sketch up, spin a line, draw in the air; and four examples made by code. Move, turn and size with handles, numbers or arrow keys; steps and lining up; copies, groups, lock and hide; colours, five materials, light with four moods, lamps; labels that point at things; kept views; `.glb`, `.obj` and `.stl` in, `.glb`, `.stl` and a picture out. In the page a drawing is its picture. "Look around" turns it right there.

`features/studio3d`, from the inside out. The first group has no three.js in it and is tested without a screen:

| Files | What |
| --- | --- |
| `maths.ts`, `camera.ts` | Sums: turns, sheets, outlines, snapping, lining up; the camera as five numbers |
| `model.ts` | The drawing as plain data. Every change gives a new drawing that shares the rest, so Undo is a list of drawings |
| `undo.ts`, `file.ts`, `examples.ts` | Steps back and forward; reading and writing; the four examples |
| `state.ts` | `Studio`: the open drawing, what is selected, the tool in the hand |
| `hands.ts` | What each movement of the mouse, a finger, a pen or a key does |
| `solids.ts`, `objects.ts`, `stage.ts` | Data to triangles, triangles to three.js objects, and the one 3D picture |
| `models.ts`, `export.ts`, `kit.ts` | Models in and out; colours and models for the stage |
| `drawing.ts`, `copies.ts` | Files on the page: saving by itself, conflicts, the picture; models that go along with a copy |
| `studio.tsx`, `gizmo.tsx`, `panel.tsx`, `start.tsx`, `live.tsx`, `block.tsx` | What is seen |

- **One 3D picture at a time.** `Stage.open` closes the one before. `close` frees the graphics card at once (`forceContextLoss`), because a browser engine only allows a few and frees them late. `drawings that were closed leave nothing behind in memory` counts it in the real window. Measure memory with care: Playwright's `waitForSelector` and `$` hold on to every element they return, and its network recording keeps every file that was read, so both look like a leak of the app. Use locators, and a plain debugging connection when the size of the process matters. It draws only when something changed.
- **A new drawing is nothing until there is something in it.** Then its file, its picture and the line on the page are written. The drawing is saved 0.9 seconds after the last change, or 3 seconds after the first one when somebody goes on without a pause (words are saved in the same way, 0.7 seconds after the last letter; what takes long to save waits longer, up to 10 seconds: `saveBy` in `core/session.ts`). Its picture is saved a little later and when it is closed. A drawing that could not be opened is never saved, taken back or taken off the page. If it is empty again when closed, it is taken back into the trash, and so is ink that was wiped off a picture. What goes there is the drawing before its last lines or things were taken away, not the empty one, and Ctrl+Z on the page brings its files back (`takeBack` in `media/drawing.ts`). A drawing that was there before and is emptied stays, and its picture says so: a picture of 2 by 1 dots means empty, 1 by 1 that it could not be made (`NOTHING` and `BLANK` in `drawing.ts`). The page shows a card with *Earlier versions* for both.
- **Changed somewhere else meanwhile**: nothing is written over. What was drawn here is kept as a second drawing next to it. A page that is gone gets a new one for the drawing.
- **The hand never surprises.** Beside things a drag looks around. The view turns around what is selected or under the pointer. Coming nearer goes to what is under the pointer, and never past it. New things stand on what is below the pointer. Half a centimetre is the step, Alt lets go of it. A line that is nearly a circle or a rectangle becomes one, and one Undo brings the hand-drawn line back.
- **Everything is a step**: placing, moving, colours, light, names, kept views. What is only looked at is not.
- three.js, the loaders and the exporter are loaded with `import()` when first used. Import types only (`import type`) from `stage.ts`, `solids.ts`, `objects.ts`, `models.ts`, `export.ts` and `studio.tsx` in anything that is loaded at the start.
- A drawing in an exported web page or PDF is its picture. An exported folder has the drawing itself too.
- Lengths: three.js, `.glb` and other programs use metres, `.stl` files are taken and written as millimetres with Z up, `.obj` as it is with one unit as a centimetre. A model of a very different size is made to fit, and the studio says so.
- Left out on purpose: cutting one solid out of another (it cannot be made reliable for every pair of shapes, and a wrong solid is worse than none); movement and animation; pictures on surfaces, except those a model brings; bending single points of a solid; packed models (Draco, meshopt), because their decoders are big programs of their own; the `.mtl` colours of `.obj` files, which are in a second file.

### Slice 4: ink, and the whole app (done)
Ink on a sheet in a page and over pictures. The search box, the shortcuts sheet, the trash, backup, the first minute with four sample pages, choosing the notes folder, one running copy, going on where you were, several windows, the keyboard and contrast pass, screens for when something breaks, the icon, the licences and one file to download.

| Files | What |
| --- | --- |
| `ink/model.ts`, `draw.ts`, `file.ts` | The drawing as plain data, how a stroke looks, reading and writing. No screen needed |
| `ink/state.ts`, `hands.ts`, `keys.ts`, `board.ts` | What is open and picked; what each movement does; the two canvases |
| `ink/studio.tsx`, `room.tsx`, `block.tsx`, `open.ts` | What is seen |
| `media/drawing.ts`, `studio-top.tsx` | `PageDrawing` and the bar at the top: what the ink and the 3D studio share, such as saving by itself, conflicts, and a page that moves or goes |
| `features/trash`, `backup`, `welcome`, `about` | One panel each |

- **For more over a picture** than ink: `pictureLayers` draws it on the page, `overPicture` (`media/over.ts`) names the file for full view, copies and exports, and `pictureTools` adds a button to the picture's bar.
- Places on pages are kept for the last 200 pages, in `settings.more.places`. A page is held at its place while pictures load, until something else moves it.
- The sample pages are ordinary pages in an ordinary notebook, and can be deleted. *First steps* in the search box makes them again.
- Several windows: a page is open in one place at a time, ink and 3D work in a page's own window, and that window closes when its page goes to the trash.
- **One file.** The exe carries Microsoft's small `WebView2Loader.dll` (`loader.rs`), writes it to the settings folder, checks it and loads it from there by its full path. The functions in `loader.rs` have the names that the rest asks for, so the exe needs nothing beside it. `npm run package` proves that: it reads the list of libraries out of the exe, and starts it alone in an empty folder.
- The `dist` profile unwinds instead of aborting: a mistake in one command must not take the window with it.
- Left out on purpose: backups that are made by themselves (see "A backup"); moving the notes to another folder from inside the app; patterns for ink such as reading handwriting; a signed exe, because the certificate is the owner's to get.
- Not tried on real things: a real pen or touch screen, a screen reader, more than one monitor, display scaling other than 100 %, a PC without WebView2, and another PC.

## 11. Commands

```
npm ci                      install (exact versions)
npm run dev                 the interface in a browser, over notes in memory
npm run check               types
npm test                    unit tests
npm run test:store          storage tests (Rust)
npm run build               web part, then the exe in src-tauri/target/release
npm run test:e2e            tests in the real window
npm run shots               pictures of every main screen, no window needed
npm run shots -- --real     the real window over a slide, and the see-through check
npm run shots -- --audit    also names, contrast and sizes on every screen
npm run shots -- --strong   the same screens with a contrast theme
npm run licences            write LICENCES.txt again after a package changed
npm run package             package/SciFiNotes.exe, the one file to download, checked and started once
node tools/welcome.mjs      the files of the first pages; node tools/icon.mjs the icon
```

`CARGO_TARGET_DIR` moves the Rust build folder, `CARGO_BUILD_JOBS` limits it, and `SCIFI_SCRATCH` is where tests put their throwaway folders. A test that passes takes its folders away again; after a failure they stay, to look at. The app itself reads `SCIFINOTES_HOME` (notes) and `SCIFINOTES_SETTINGS` (settings and WebView2 data); `SCIFINOTES_NO_FOCUS=1` opens it without taking the keyboard, `SCIFINOTES_SAVE_TO=<folder>` answers the export and new-backup dialogs, and `SCIFINOTES_OPEN=<path>` the ones for a backup or folder that is there already, for tests. `SCIFINOTES_EXE` lets the tests drive another exe, such as the packaged one, and `SCIFI_PACKAGE` is where that one goes. The app sets `SCIFINOTES_AFTER` itself for the copy that takes its place.

The version is in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`. `npm run package` stops when they differ.
