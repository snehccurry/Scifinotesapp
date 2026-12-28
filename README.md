<div align="center">

<img src="docs/images/icon.png" width="96" alt="Sci-fi Notes icon: a neon cyan notebook inside a glowing hexagon">

<h1>Sci-fi Notes</h1>

<p><strong>Notes with a little atmosphere.</strong></p>

<p>A see-through notebook that floats over whatever you're watching or reading.<br>Notebooks, chapters and pages like OneNote, with tabs, Python-style indenting and a neon opacity meter.</p>

<p><a href="https://github.com/snehccurry/Scifinotesapp/releases/latest/download/SciFiNotes.exe"><strong>⬇ Download SciFiNotes.exe</strong></a> · Windows · no install needed · <a href="https://github.com/snehccurry/Scifinotesapp/releases/latest">release notes</a></p>

<img src="docs/images/02-glass.webp" width="900" alt="Sci-fi Notes in Glass mode at 72% opacity over a lecture slide titled Waves and Oscillations; the slide's damped wave shows through behind the notes">

</div>

## What you get

<img src="docs/images/01-notebooks.webp" width="900" alt="Sci-fi Notes in dark mode at 85% over a Waves and Oscillations lecture slide: notebooks Physics, Computer Science and Ideas on the left, the Waves section's pages in the middle, and an open page called Simple harmonic motion with indented notes, in one of three tabs">

- **Notebooks → sections → pages.** Notebooks and their sections (chapters) sit on the left, the section's pages next to them, the page you're writing on the right.
- **Tabs and windows.** Click a page to open it in the current tab. **Double-click**, **hold the click**, Ctrl+click or middle-click opens it in a **new tab**. Right-click a page for **Open here**, **Open in new tab** or **Open in new window**, or turn on **Single click opens a new tab** if you always want tabs. Windows follow the opacity and Pin on top, and come back next time.
- **A real editor.** Move around the lines with the arrow keys and the mouse, edit anything, undo and redo. Alt+Up / Alt+Down moves a line.
- **Python-style indenting.** End a line with `:` and press Enter, and the next line is indented. Enter keeps your indent, Tab and Shift+Tab indent and dedent, and bullets and numbered lists carry on by themselves.
- **Saves itself.** Every page is a plain `.txt` file in `Documents\SciFiNotes\<notebook>\<section>\`, so your notes stay readable without the app.
- **Deleting is safe.** Deleted pages, sections and notebooks go to `Documents\SciFiNotes\.trash`, so you can get them back.
- **Remembers where you were.** Open tabs, mode, opacity, window size and text size come back next time.

## Write over the lecture

**Glass mode** turns the window into smoky tinted glass: the slide or video behind shows through and your notes stay readable. Press **Pin on top** to keep the window above it while you watch. **Dark mode** brings back the solid look and your old opacity.

<img src="docs/images/03-opacity.webp" width="640" alt="The opacity meter at 80 percent: an eye icon, a row of rising cyan bars and the label CLEAR, with the slide faintly showing through">

Set how see-through it is with the opacity meter at the top: drag it, scroll on it, or double-click it to flip between solid and see-through.

## Keys

| Keys | Does |
| --- | --- |
| Enter | Keeps your indent; after a line ending in `:` it indents one more level, like Python |
| Tab / Shift+Tab | Indent / dedent (the whole selection too); Backspace in the indent removes a level |
| Alt+Up / Alt+Down | Move the current line (or selected lines) up or down |
| Ctrl+D | Stamp the date and time |
| Ctrl+. | Turn a bullet on or off for the line |
| Ctrl+N | New page in the current section |
| Ctrl+W | Close the tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Next / previous tab |
| Ctrl+Shift+= / Ctrl+Shift+- | More / less opaque |
| Ctrl+= / Ctrl+- | Bigger / smaller text |
| F2 | Rename the selected notebook, section or page |
| Delete | Delete the selected page, section or notebook (it goes to the trash folder) |

Right-click notebooks, sections and pages to rename, delete or open them. **Import .txt** brings old text files in as pages, such as the `<subject>.txt` files the first version of this app saved in your Documents folder.

## Run it

**Easiest:** download [SciFiNotes.exe](https://github.com/snehccurry/Scifinotesapp/releases/latest/download/SciFiNotes.exe) from the [latest release](https://github.com/snehccurry/Scifinotesapp/releases/latest) and double-click it. It runs on Windows without Python. The exe isn't code-signed, so the first time Windows may say it's from an unknown publisher: click **More info → Run anyway**.

**From source:** you need Python 3.9 or later for Windows. The installer from [python.org](https://www.python.org/downloads/) includes tkinter, and nothing else is needed.

```powershell
git clone https://github.com/snehccurry/Scifinotesapp.git
cd Scifinotesapp
python notesapp.py
```

Or double-click **`Sci-fi Notes.bat`** to start it without a console window.

### Build a standalone .exe

Double-click **`build_exe.bat`** to get `dist\SciFiNotes.exe`, which runs on Windows without Python. It makes a private `.venv-build` folder, installs [PyInstaller](https://pyinstaller.org/) and Pillow there (not into your main Python) and draws the icon first.

### Keep notes somewhere else

Set the `SCIFINOTES_HOME` environment variable to a folder before starting the app, for example a synced OneDrive folder:

```powershell
$env:SCIFINOTES_HOME = "D:\Notes"; python notesapp.py
```

## Tech stack

Python standard library only: tkinter for the window, plain text files for storage. Pillow and PyInstaller are only used to build the icon and the .exe.

## The next version

Sci-fi Notes 2 is being built in `src/` and `src-tauri/`: the same notebooks and the same files. Working now: rich pages with tables, to-do lists and coloured code, links between pages, tags, search over everything, page history, templates, import, and export to files, a web page or PDF. Pages hold pictures, videos, sounds and voice notes: drop them in, crop and size them, write notes tied to a moment, and choose which part is played. The files themselves are never changed. Pages hold 3D drawings too: place shapes, pull a sketch up into a solid, spin a line into a vase, draw lines in the air, add labels, and look around it right in the page. Models go in as `.glb`, `.obj` or `.stl` and out as `.glb`, `.stl` or a picture. Drawing by hand is next. It isn't released yet. [docs/DESIGN.md](docs/DESIGN.md) has the plan, the file format and the build commands.

## Credits

Built by Abhay Gaur, founder of [Longai Industries](https://longai-industries.pages.dev/).
