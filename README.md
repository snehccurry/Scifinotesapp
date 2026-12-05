<div align="center">

<h1>Sci-fi Notes</h1>

<p><strong>Notes with a little atmosphere.</strong></p>

<p>Take dated notes per subject in a see-through console that sits over whatever you're watching or reading.</p>

<img src="docs/images/01-notes.webp" width="900" alt="Sci-fi Notes in a translucent Command Prompt window: cyan text reading 'Topic: basics' and three notes about UI and UX, over a design tutorial playing behind it">

</div>

## What you get

- **One file per subject, created for you.** Type a subject such as `ENG` and your notes go to `ENG.txt` in your Documents folder. Next time, the same subject adds to the same file.
- **Notes you can find again.** Every session starts with the date, the subject and a topic, so you can trace back what you wrote and when.
- **Notes on top of the lesson.** Make the console translucent and keep writing over a video or a slide deck without switching windows.
- **Nothing to install.** One Python file and the standard library.

## How it works

1. Run the app. The console text turns cyan.
2. Enter a **subject**. If `Documents\<subject>.txt` exists, notes are added to it; otherwise it is created.
3. Enter a **topic**, then type one note per line and press Enter after each.
4. At the start of every hour the app writes the date again and asks for a new topic.
5. Press Ctrl+C when you're done. The notes are written to the file as the app exits.

A session in the file looks like this:

```text
Date: 03/14/2026
subject: ENG
Topic: basics
Note: Intro to UIUX
UI stands for user interface
```

Change the console's opacity with **Ctrl+Shift+Plus** and **Ctrl+Shift+Minus** (a feature of the Windows console window).

## Run it

Windows only: the app uses `cmd` to set the colour and writes to `C:\Users\<you>\Documents`.

```powershell
git clone https://github.com/snehccurry/Scifinotesapp.git
cd Scifinotesapp
python notesapp.py
```

To save somewhere else, change `path_documents` near the top of [`notesapp.py`](notesapp.py).

## Tech stack

Python (standard library only) in the Windows console.

## Credits

Built by Abhay Gaur, founder of [Longai Industries](https://longai-industries.pages.dev/).
