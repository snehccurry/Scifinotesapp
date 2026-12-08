<div align="center">

<h1>Sci-fi Notes</h1>

<p><strong>Notes with a little atmosphere.</strong></p>

<p>A see-through notebook that floats over whatever you're watching or reading. Notebooks, chapters and pages like OneNote, with tabs and an opacity slider.</p>

<img src="docs/images/01-notes.webp" width="900" alt="Sci-fi Notes in a translucent window, cyan text over a design tutorial playing behind it">

</div>

## What you get

- **Notebooks → sections → pages.** Notebooks and their sections (chapters) sit on the left, the section's pages next to them, the page you're writing on the right.
- **Tabs.** Click a page to open it. Ctrl+click or middle-click opens it in a new tab, so you can keep several pages open at once.
- **See through it.** Drag or scroll on the neon opacity meter (15–100%) and write over a video or slide deck. Double-click it to flip between solid and see-through. **Pin on top** keeps the window above them.
- **A real editor.** Move around the lines with the arrow keys and the mouse, edit anything, undo and redo.
- **Saves itself.** Every page is a plain `.txt` file in `Documents\SciFiNotes\<notebook>\<section>\`, so your notes stay readable without the app.
- **Deleting is safe.** Deleted pages, sections and notebooks go to `Documents\SciFiNotes\.trash`, not away for good.
- **Dark or Glass.** The **Glass mode** button turns the window into smoky tinted glass you can see through (it drops opacity to 72% if it was higher). **Dark mode** brings back solid dark and your old opacity.
- **Remembers where you were.** Open tabs, theme, opacity, window size and text size come back next time.

## Keys

| Keys | Does |
| --- | --- |
| Alt+Up / Alt+Down | Move the current line (or selected lines) up or down |
| Enter | Keeps your indent; after a line ending in `:` it indents one more level, like Python |
| Tab / Shift+Tab | Indent / dedent (the whole selection too); Backspace in the indent removes a level |
| Ctrl+D | Stamp the date and time |
| Ctrl+. | Turn a bullet on or off for the line (Enter continues bullets and numbered lists) |
| Ctrl+N | New page in the current section |
| Ctrl+W | Close the tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+Shift+= / Ctrl+Shift+- | More / less opaque |
| Ctrl+= / Ctrl+- | Bigger / smaller text |
| F2 | Rename the selected notebook, section or page |

Right-click notebooks, sections and pages for rename, delete and more. **Import .txt** brings old text files (such as notes from the first version of this app in your Documents folder) in as pages.

## Run it

You need Python 3.9 or later for Windows (the installer from [python.org](https://www.python.org/downloads/) includes tkinter). Nothing else to install.

```powershell
git clone https://github.com/snehccurry/Scifinotesapp.git
cd Scifinotesapp
python notesapp.py
```

Or double-click **`Sci-fi Notes.bat`** to start it without a console window.

### Build a standalone .exe

Double-click **`build_exe.bat`**. It installs [PyInstaller](https://pyinstaller.org/) and builds `dist\SciFiNotes.exe`, which runs on Windows machines without Python.

### Keep notes somewhere else

Set the `SCIFINOTES_HOME` environment variable to a folder before starting the app, for example a synced OneDrive folder:

```powershell
$env:SCIFINOTES_HOME = "D:\Notes"; python notesapp.py
```

## Tech stack

Python standard library only: tkinter for the window, plain text files for storage.

## Credits

Built by Abhay Gaur, founder of [Longai Industries](https://longai-industries.pages.dev/).
