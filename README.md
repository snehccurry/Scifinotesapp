<div align="center">

<img src="docs/images/icon.png" width="96" alt="Sci-fi Notes icon: a neon cyan notebook inside a glowing hexagon">

<h1>Sci-fi Notes</h1>

<p><strong>Notes with a little atmosphere.</strong></p>

<p>A see-through notebook that floats over whatever you're watching or reading.<br>Words, pictures, videos, ink and 3D drawings on one page. Everything stays in ordinary files on your PC.</p>

<p>Windows 10 and 11 · one file, no install · works offline · no account</p>

<img src="docs/images/v3-glass.webp" width="900" alt="Sci-fi Notes in Glass mode over a lecture slide titled Waves and Oscillations: notebooks on the left, a page called Pendulum lab with a table of readings and a to-do list on the right, and the slide's damped wave showing through">

</div>

<p align="center"><a href="https://github.com/snehccurry/Scifinotesapp/releases/latest/download/SciFiNotes.exe"><strong>⬇ Download SciFiNotes.exe</strong></a> · Windows · no install needed · <a href="https://github.com/snehccurry/Scifinotesapp/releases/latest">release notes</a></p>

**Version 3 is a new app that opens the same notebooks.** The exe isn't signed, so Windows may say it's from an unknown publisher the first time: click **More info → Run anyway**. [What changed](CHANGELOG.md) lists what is new. The [first app](#the-first-app) is still here too.

## Write over the lecture

Drag the meter at the top and the window turns to glass. The slide or video behind shows through, and your words stay sharp at every level. **Pin on top** keeps the window above it while you watch.

<img src="docs/images/v3-ghost.webp" width="720" alt="The same window with the meter at 37 percent: the slide behind is bright, and the words of the page have a dark edge so they can still be read">

## What goes on a page

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/v3-3d.webp" alt="The 3D studio with a rocket: white body, rose nose cone and fins, and two labels that say Nose cone and Fins keep it straight"><p><strong>3D drawings.</strong> Place shapes, pull a sketch up into a solid, spin a line into a vase, or draw lines in the air. Add colours, light and labels. Look around it right on the page. Models come in as <code>.glb</code>, <code>.obj</code> or <code>.stl</code> and go out as <code>.glb</code>, <code>.stl</code> or a picture.</p></td>
<td width="50%" valign="top"><img src="docs/images/v3-film.webp" alt="A page with a video of a pendulum, the player's segmented timeline with three marks, and notes below that begin with a time"><p><strong>Pictures, videos and sounds.</strong> Drop them in. Crop, size and caption pictures. Play a video on the page and write notes tied to a moment. Record a voice note. The files themselves are never changed.</p></td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/v3-ink.webp" alt="The ink studio with a pen drawing: a hand-written word with highlighter behind it, and a cyan wave on two axes"><p><strong>Ink.</strong> Pen, highlighter, shapes and an eraser, on a sheet of its own or right over a picture. It feels how hard a pen is pressed.</p></td>
<td width="50%" valign="top"><img src="docs/images/v3-search.webp" alt="Search over everything: the word length found in the title of one page and in four lines of another"><p><strong>Words that find each other.</strong> Tables, to-do lists and coloured code. Links between pages with <code>[[</code>, tags with <code>#</code>, and a search over everything. Python-style indenting, as before.</p></td>
</tr>
</table>

Type `/` on a page to see everything you can put there, or press **Ctrl+K** and type what you want to do.

## Your notes are safe

- **Ordinary files.** A page is a Markdown file with its pictures beside it, in `Documents\SciFiNotes\<notebook>\<section>\`. Any other program can read them.
- **Old notebooks open as they are.** Pages from the first app stay `.txt` files, and opening them changes nothing.
- **It saves by itself** every few seconds while you write, keeps earlier versions of every page and every drawing, and never writes over a change made by another program.
- **Deleting goes to the trash**, where you can look at a page and put it back with everything on it.
- **A backup is one `.zip`** that any program can open. Bringing notes back never replaces what is there.
- **It never goes online by itself.** No account, no counting, no updates of its own.

## Keys

Press **F1** in the app for all of them.

| Keys | Does |
| --- | --- |
| Ctrl+K | Find a page or an action |
| Ctrl+N / Ctrl+Alt+N | New page / new plain page |
| `/`, `[[`, `#` | Insert something, link to a page, tag |
| Ctrl+Shift+D / Ctrl+Shift+I / Ctrl+Shift+M | 3D drawing / ink drawing / picture, video or sound |
| F8 / F9 | Play or pause / note this moment, also while typing |
| Ctrl+Shift+F / Ctrl+F | Search everything / find in this page |
| Ctrl+Shift+H | Earlier versions of this page and its drawings |
| Ctrl+Shift+Delete / Ctrl+Shift+B | Trash / back up, or bring notes back |
| Ctrl+Shift+= / Ctrl+Shift+- | More solid / more see-through |
| Ctrl+Shift+P / Ctrl+Shift+G | Pin on top / Dark or Glass |
| Ctrl+Shift+O | This page in its own window |
| F6 | Next part of the window |
| Tab, Alt+Up / Alt+Down, Ctrl+D, Ctrl+. | Indent, move a line, date and time, bullet |

## Build it

You need Windows, [Node.js](https://nodejs.org/) 22.18 or later, and [Rust](https://www.rust-lang.org/tools/install) with the GNU toolchain (`stable-x86_64-pc-windows-gnu`).

```powershell
npm ci
npm run package
```

That makes `package\SciFiNotes.exe`, one file of about 7 MB that starts without installing. It uses [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/), which is part of Windows 11 and of most Windows 10 PCs; if it is missing, the app says so and shows where to get it. It has been tried on Windows 11 only so far. The exe isn't signed, so Windows may say it's from an unknown publisher the first time: click **More info → Run anyway**.

`npm run dev` shows the interface in a browser with made-up notes. [docs/DESIGN.md](docs/DESIGN.md) has the design, the file format, the tests and every other command.

To keep your notes somewhere else, open **Settings → Notes folder**, or set `SCIFINOTES_HOME` to a folder before starting the app.

**Made with** Tauri, TypeScript, Preact, ProseMirror (TipTap), CodeMirror and three.js. [LICENCES.txt](LICENCES.txt) names every part and its licence, and the app shows the same list.

## The first app

`notesapp.py` is the first Sci-fi Notes, up to [version 2.1](https://github.com/snehccurry/Scifinotesapp/releases/tag/v2.1.0). It uses the same notes folder, so you can go back to it at any time: it opens every plain page, and doesn't show the new kind.

<p><a href="https://github.com/snehccurry/Scifinotesapp/releases/download/v2.1.0/SciFiNotes.exe"><strong>⬇ Download version 2.1</strong></a> · Windows · no install needed · <a href="https://github.com/snehccurry/Scifinotesapp/releases/tag/v2.1.0">release notes</a></p>

<img src="docs/images/02-glass.webp" width="900" alt="The first Sci-fi Notes in Glass mode at 72% opacity over a lecture slide titled Waves and Oscillations; the slide's damped wave shows through behind the notes">

### What you get

<img src="docs/images/01-notebooks.webp" width="900" alt="Sci-fi Notes in dark mode at 85% over a Waves and Oscillations lecture slide: notebooks Physics, Computer Science and Ideas on the left, the Waves section's pages in the middle, and an open page called Simple harmonic motion with indented notes, in one of three tabs">

- **Notebooks → sections → pages.** Notebooks and their sections (chapters) sit on the left, the section's pages next to them, the page you're writing on the right.
- **Tabs and windows.** Click a page to open it in the current tab. **Double-click**, **hold the click**, Ctrl+click or middle-click opens it in a **new tab**. Right-click a page for **Open here**, **Open in new tab** or **Open in new window**, or turn on **Single click opens a new tab** if you always want tabs. Windows follow the opacity and Pin on top, and come back next time.
- **A real editor.** Move around the lines with the arrow keys and the mouse, edit anything, undo and redo. Alt+Up / Alt+Down moves a line.
- **Python-style indenting.** End a line with `:` and press Enter, and the next line is indented. Enter keeps your indent, Tab and Shift+Tab indent and dedent, and bullets and numbered lists carry on by themselves.
- **Saves itself.** Every page is a plain `.txt` file in `Documents\SciFiNotes\<notebook>\<section>\`, so your notes stay readable without the app.
- **Deleting is safe.** Deleted pages, sections and notebooks go to `Documents\SciFiNotes\.trash`, so you can get them back.
- **Remembers where you were.** Open tabs, mode, opacity, window size and text size come back next time.

### Write over the lecture

**Glass mode** turns the window into smoky tinted glass: the slide or video behind shows through and your notes stay readable. Press **Pin on top** to keep the window above it while you watch. **Dark mode** brings back the solid look and your old opacity.

<img src="docs/images/03-opacity.webp" width="640" alt="The opacity meter at 80 percent: an eye icon, a row of rising cyan bars and the label CLEAR, with the slide faintly showing through">

Set how see-through it is with the opacity meter at the top: drag it, scroll on it, or double-click it to flip between solid and see-through.

### Keys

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

### Run it

**Easiest:** download [SciFiNotes.exe](https://github.com/snehccurry/Scifinotesapp/releases/download/v2.1.0/SciFiNotes.exe) from [version 2.1](https://github.com/snehccurry/Scifinotesapp/releases/tag/v2.1.0) and double-click it. It runs on Windows without Python. The exe isn't code-signed, so the first time Windows may say it's from an unknown publisher: click **More info → Run anyway**.

**From source:** you need Python 3.9 or later for Windows. The installer from [python.org](https://www.python.org/downloads/) includes tkinter, and nothing else is needed.

```powershell
git clone https://github.com/snehccurry/Scifinotesapp.git
cd Scifinotesapp
python notesapp.py
```

Or double-click **`Sci-fi Notes.bat`** to start it without a console window.

#### Build a standalone .exe

Double-click **`build_exe.bat`** to get `dist\SciFiNotes.exe`, which runs on Windows without Python. It makes a private `.venv-build` folder, installs [PyInstaller](https://pyinstaller.org/) and Pillow there (not into your main Python) and draws the icon first.

#### Keep notes somewhere else

Set the `SCIFINOTES_HOME` environment variable to a folder before starting the app, for example a synced OneDrive folder:

```powershell
$env:SCIFINOTES_HOME = "D:\Notes"; python notesapp.py
```

### Tech stack

Python standard library only: tkinter for the window, plain text files for storage. Pillow and PyInstaller are only used to build the icon and the .exe.

## Credits

Built by Abhay Gaur, founder of [Longai Industries](https://longai-industries.pages.dev/).
