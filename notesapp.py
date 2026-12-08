"""Sci-fi Notes — a see-through notebook that floats over whatever you're watching.

Notebooks hold sections (chapters), sections hold pages, pages open in tabs.
Everything is saved as plain .txt files under Documents\\SciFiNotes, so your
notes stay readable without the app.

Standard library only (tkinter). Run:  python notesapp.py
"""

import json
import os
import re
import shutil
import sys
import tkinter as tk
from datetime import datetime
from pathlib import Path
from tkinter import filedialog, messagebox, simpledialog, ttk

# ---------------------------------------------------------------- storage ---

ROOT = Path(os.environ.get("SCIFINOTES_HOME", Path.home() / "Documents" / "SciFiNotes"))
TRASH = ROOT / ".trash"
SETTINGS_FILE = ROOT / ".settings.json"
BAD_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')

# ------------------------------------------------------------------ theme ---

THEMES = {
    "dark": dict(
        BG="#070c12", PANEL="#0b141d", PANEL_2="#0f1c28", LINE="#16303f", ACCENT="#3ff0ff",
        ACCENT_DIM="#1a8a99", TEXT="#bff8ff", MUTED="#5f8a96", SELECT="#14506a", SEL_FG="#ffffff",
        SEG_LO="#0d5866", SEG_HOT="#e6fdff", SEG_HOVER="#1d3d4d", DANGER="#ff6b81",
    ),
    # smoky tinted glass: meant to run see-through, so whatever's behind shows with a dark tint
    "glass": dict(
        BG="#0e1a23", PANEL="#0c161e", PANEL_2="#112029", LINE="#24404e", ACCENT="#8af7ff",
        ACCENT_DIM="#3aa7b6", TEXT="#f0fdff", MUTED="#93b4bf", SELECT="#2f6b80", SEL_FG="#ffffff",
        SEG_LO="#2a6f7d", SEG_HOT="#ffffff", SEG_HOVER="#36566a", DANGER="#ff7a8f",
    ),
}
THEME = "dark"


def apply_theme(name: str):
    """Swap the module-level colours; widgets built afterwards use the new palette."""
    global THEME
    THEME = name if name in THEMES else "dark"
    globals().update(THEMES[THEME])


apply_theme("dark")
UI_FONT = ("Segoe UI", 10)
UI_BOLD = ("Segoe UI Semibold", 10)
MONO = "Cascadia Mono"
INDENT = "    "  # one indent level, Python style


def clean_name(name: str) -> str:
    name = BAD_CHARS.sub("", name).strip().strip(".")
    return name[:80] or "Untitled"


def unique_path(folder: Path, name: str, suffix: str = "") -> Path:
    candidate = folder / f"{name}{suffix}"
    n = 2
    while candidate.exists():
        candidate = folder / f"{name} ({n}){suffix}"
        n += 1
    return candidate


def created(p: Path) -> float:
    st = p.stat()
    return getattr(st, "st_birthtime", st.st_ctime)


def children(folder: Path, dirs: bool) -> list:
    if not folder.exists():
        return []
    items = [
        p for p in folder.iterdir()
        if not p.name.startswith(".") and (p.is_dir() if dirs else p.suffix.lower() == ".txt")
    ]
    return sorted(items, key=created)


def load_settings() -> dict:
    try:
        return json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def first_run():
    if ROOT.exists() and any(children(ROOT, True)):
        return
    sec = ROOT / "My Notebook" / "Quick Notes"
    sec.mkdir(parents=True, exist_ok=True)
    (sec / "Welcome.txt").write_text(
        "Welcome to Sci-fi Notes.\n\n"
        "• Notebooks on the left hold sections (chapters). Pages of a section are listed next to them.\n"
        "• Click a page to open it here. Double-click or hold the click for a new tab.\n"
        "  Right-click a page to open it in a new window.\n"
        "• Drag (or scroll on) the opacity meter at the top to see through the window.\n"
        "  Double-click it to flip between solid and see-through.\n"
        "• Pin keeps the window on top of your video or slides.\n\n"
        "Keys\n"
        "  Alt+Up / Alt+Down     move the current line up or down\n"
        "  Enter after a colon   indents the next line (Python style)\n"
        "  Tab / Shift+Tab       indent / dedent\n"
        "  Ctrl+D                stamp the date and time\n"
        "  Ctrl+.                toggle a bullet on the line\n"
        "  Ctrl+N                new page      Ctrl+W  close tab\n"
        "  Ctrl+Tab              next tab      Ctrl+Shift+Tab  previous tab\n"
        "  Ctrl+Shift+= / -      more / less see-through\n"
        "  Ctrl+= / Ctrl+-       bigger / smaller text\n\n"
        "Everything saves by itself as .txt files in Documents\\SciFiNotes.\n",
        encoding="utf-8",
    )


# --------------------------------------------------------- opacity dial ---


def mix(c1: str, c2: str, t: float) -> str:
    a = [int(c1[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(c2[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(a, b))


class OpacityDial(tk.Canvas):
    """A segmented neon power meter for window opacity.

    Drag or click to set, scroll the wheel to nudge, double-click to flip
    between solid (100%) and your last see-through level.
    """

    SEGS = 24
    LO, HI = 15, 100

    def __init__(self, parent, var: tk.DoubleVar, on_change):
        super().__init__(parent, width=300, height=34, bg=BG, highlightthickness=0, cursor="sb_h_double_arrow")
        self.var, self.on_change = var, on_change
        self.hover = False
        self.last_clear = var.get() if var.get() < 100 else 70
        self.x0, self.x1 = 34, 236
        self.bind("<Button-1>", self.drag)
        self.bind("<B1-Motion>", self.drag)
        self.bind("<Double-Button-1>", self.flip)
        self.bind("<MouseWheel>", lambda e: self.set(self.var.get() + (5 if e.delta > 0 else -5)))
        self.bind("<Enter>", lambda e: self._hover(True))
        self.bind("<Leave>", lambda e: self._hover(False))
        self.draw()

    def _hover(self, on):
        self.hover = on
        self.draw()

    def set(self, v):
        v = max(self.LO, min(self.HI, round(v)))
        if v < 100:
            self.last_clear = v
        self.var.set(v)
        self.on_change()
        self.draw()

    def drag(self, e):
        if e.x < self.x0 - 8 or e.x > self.x1 + 8:
            return
        t = (e.x - self.x0) / (self.x1 - self.x0)
        self.set(self.LO + t * (self.HI - self.LO))

    def flip(self, _=None):
        self.set(self.last_clear if self.var.get() >= 100 else 100)

    def draw(self):
        self.delete("all")
        v = self.var.get()
        t = (v - self.LO) / (self.HI - self.LO)
        glow = ACCENT if self.hover else mix(ACCENT, BG, 0.15)
        # eye icon: an iris that fills as the window gets solid
        cx, cy = 14, 17
        self.create_oval(cx - 10, cy - 6, cx + 10, cy + 6, outline=glow, width=1.5)
        r = 2 + 3 * t
        self.create_oval(cx - r, cy - r, cx + r, cy + r, fill=glow, outline="")
        # segments: dim → bright cyan, unlit ones are ghosts
        seg_w = (self.x1 - self.x0) / self.SEGS
        lit = round(t * self.SEGS)
        for i in range(self.SEGS):
            x = self.x0 + i * seg_w
            h = 8 + 12 * (i / (self.SEGS - 1))  # rising bars
            on = i < lit
            col = mix(SEG_LO, ACCENT, i / (self.SEGS - 1)) if on else (LINE if not self.hover else SEG_HOVER)
            if on and i == lit - 1:
                # leading edge glows
                self.create_rectangle(x - 1, 27 - h - 2, x + seg_w - 1, 29, fill=mix(ACCENT, BG, 0.7), outline="")
                col = SEG_HOT
            self.create_rectangle(x + 1, 27 - h, x + seg_w - 2, 27, fill=col, outline="")
        # baseline + scan tick
        self.create_line(self.x0, 30, self.x1, 30, fill=mix(ACCENT_DIM, BG, 0.4))
        kx = self.x0 + t * (self.x1 - self.x0)
        self.create_polygon(kx - 4, 34, kx + 4, 34, kx, 29, fill=ACCENT, outline="")
        # readout
        self.create_text(self.x1 + 34, 13, text=f"{int(v)}%", fill=mix(ACCENT, TEXT, 0.3),
                         font=(MONO, 13, "bold"))
        label = "SOLID" if v >= 100 else ("GHOST" if v <= 40 else "CLEAR")
        self.create_text(self.x1 + 34, 28, text=label, fill=MUTED, font=("Segoe UI Semibold", 7))


# ------------------------------------------------------------------- tabs ---


class PageTab:
    """One open page: a tab button plus its editor."""

    def __init__(self, app, path: Path):
        self.app = app
        self.path = path
        self.save_job = None

        # editor
        self.frame = tk.Frame(app.content, bg=BG)
        head = tk.Frame(self.frame, bg=BG)
        head.pack(fill="x", padx=28, pady=(18, 4))
        self.title_var = tk.StringVar(value=path.stem)
        self.title = tk.Entry(
            head, textvariable=self.title_var, font=("Segoe UI Light", 20), bg=BG, fg=ACCENT,
            insertbackground=ACCENT, relief="flat", highlightthickness=0,
        )
        self.title.pack(fill="x")
        tk.Frame(head, bg=ACCENT_DIM, height=1).pack(fill="x", pady=(2, 4))
        stamp = datetime.fromtimestamp(created(path)).strftime("%d %B %Y    %H:%M")
        self.meta = tk.Label(head, text=stamp, font=("Segoe UI", 9), bg=BG, fg=MUTED, anchor="w")
        self.meta.pack(fill="x")
        self.title.bind("<Return>", lambda e: (self.rename(), self.text.focus_set()))
        self.title.bind("<FocusOut>", lambda e: self.rename())

        body = tk.Frame(self.frame, bg=BG)
        body.pack(fill="both", expand=True, padx=(28, 6), pady=(6, 12))
        self.text = tk.Text(
            body, wrap="word", undo=True, maxundo=-1, bg=BG, fg=TEXT, insertbackground=ACCENT,
            insertwidth=2, selectbackground=SELECT, selectforeground=SEL_FG, relief="flat",
            highlightthickness=0, font=(MONO, app.font_size), padx=4, pady=4, spacing1=2, spacing3=2,
        )
        sb = ttk.Scrollbar(body, orient="vertical", command=self.text.yview, style="Sci.Vertical.TScrollbar")
        self.text.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        self.text.pack(side="left", fill="both", expand=True)
        self.text.insert("1.0", path.read_text(encoding="utf-8", errors="replace"))
        self.text.edit_reset()
        self.text.edit_modified(False)
        self.text.mark_set("insert", "1.0")

        t = self.text
        t.bind("<<Modified>>", self.on_modified)
        t.bind("<Alt-Up>", lambda e: self.move_line(-1))
        t.bind("<Alt-Down>", lambda e: self.move_line(1))
        t.bind("<Control-d>", self.insert_stamp)
        t.bind("<Control-period>", self.toggle_bullet)
        t.bind("<Control-a>", lambda e: (t.tag_add("sel", "1.0", "end-1c"), "break")[1])
        t.bind("<Control-z>", lambda e: self.safe(t.edit_undo))
        t.bind("<Control-y>", lambda e: self.safe(t.edit_redo))
        t.bind("<Return>", self.continue_bullet)
        t.bind("<Tab>", self.tab)
        t.bind("<Shift-Tab>", lambda e: self.shift_block(-1))
        t.bind("<BackSpace>", self.backspace)
        # Tk's text widget has Emacs-style keys on these; let the app have them instead
        t.bind("<Control-n>", lambda e: app.new_page() or "break")
        t.bind("<Control-Tab>", lambda e: app.cycle(1))
        t.bind("<Control-Shift-Tab>", lambda e: app.cycle(-1))
        t.bind("<Control-o>", lambda e: "break")

        # tab button
        self.tab = tk.Frame(app.tabbar, bg=PANEL, highlightthickness=1, highlightbackground=LINE)
        self.tab_label = tk.Label(self.tab, text=path.stem, bg=PANEL, fg=MUTED, font=UI_FONT, padx=10, pady=5)
        self.tab_label.pack(side="left")
        self.close_btn = tk.Label(self.tab, text="✕", bg=PANEL, fg=MUTED, font=("Segoe UI", 9), padx=6, cursor="hand2")
        self.close_btn.pack(side="left")
        for w in (self.tab, self.tab_label):
            w.bind("<Button-1>", lambda e: app.activate(self))
            w.bind("<Button-2>", lambda e: app.close_tab(self))
        self.close_btn.bind("<Button-1>", lambda e: app.close_tab(self))
        self.close_btn.bind("<Enter>", lambda e: self.close_btn.configure(fg=DANGER))
        self.close_btn.bind("<Leave>", lambda e: self.close_btn.configure(fg=ACCENT if self.is_active() else MUTED))

    # -- helpers
    def is_active(self):
        return self.app.active is self

    def safe(self, fn):
        try:
            fn()
        except tk.TclError:
            pass
        return "break"

    def set_active(self, on: bool):
        bg = PANEL_2 if on else PANEL
        fg = ACCENT if on else MUTED
        self.tab.configure(bg=bg, highlightbackground=ACCENT_DIM if on else LINE)
        self.tab_label.configure(bg=bg, fg=fg)
        self.close_btn.configure(bg=bg, fg=fg)

    # -- editing
    def move_line(self, direction):
        t = self.text
        if t.tag_ranges("sel"):
            first = int(t.index("sel.first").split(".")[0])
            last_idx = t.index("sel.last")
            last = int(last_idx.split(".")[0])
            if last_idx.endswith(".0") and last > first:
                last -= 1
        else:
            first = last = int(t.index("insert").split(".")[0])
        total = int(t.index("end-1c").split(".")[0])
        if (direction < 0 and first == 1) or (direction > 0 and last >= total):
            return "break"
        col = t.index("insert").split(".")[1]
        cur = int(t.index("insert").split(".")[0])
        block = t.get(f"{first}.0", f"{last}.end")
        t.edit_separator()
        if direction < 0:
            above = t.get(f"{first - 1}.0", f"{first - 1}.end")
            t.delete(f"{first - 1}.0", f"{last}.end")
            t.insert(f"{first - 1}.0", block + "\n" + above)
        else:
            below = t.get(f"{last + 1}.0", f"{last + 1}.end")
            t.delete(f"{first}.0", f"{last + 1}.end")
            t.insert(f"{first}.0", below + "\n" + block)
        t.edit_separator()
        nf, nl = first + direction, last + direction
        t.tag_remove("sel", "1.0", "end")
        if first != last:
            t.tag_add("sel", f"{nf}.0", f"{nl}.end")
        t.mark_set("insert", f"{cur + direction}.{col}")
        t.see("insert")
        return "break"

    def insert_stamp(self, _=None):
        self.text.insert("insert", datetime.now().strftime("— %d %b %Y, %H:%M —\n"))
        return "break"

    def toggle_bullet(self, _=None):
        t = self.text
        line = t.get("insert linestart", "insert lineend")
        if line.startswith("• "):
            t.delete("insert linestart", "insert linestart+2c")
        else:
            t.insert("insert linestart", "• ")
        return "break"

    def continue_bullet(self, _=None):
        """Enter, Python style: keep the indent, indent one more level after a colon,
        and carry bullets / numbered lists on to the next line."""
        t = self.text
        if t.tag_ranges("sel"):
            t.delete("sel.first", "sel.last")
        line = t.get("insert linestart", "insert lineend")
        before = t.get("insert linestart", "insert")
        indent = re.match(r"[ \t]*", line).group(0)
        if len(before) < len(indent):  # cursor inside the indent: don't grow it
            indent = before
        extra = INDENT if before.rstrip().endswith(":") else ""
        m = re.match(r"^([ \t]*)(• |- |\d+\. )", line)
        marker = ""
        if m and len(before) >= len(m.group(0)):
            if line.strip() in ("•", "-") or re.fullmatch(r"[ \t]*\d+\.[ \t]*", line):
                t.delete("insert linestart", "insert lineend")  # empty bullet ends the list
                return "break"
            marker = m.group(2)
            num = re.match(r"(\d+)\. ", marker)
            if num:
                marker = "1. " if extra else f"{int(num.group(1)) + 1}. "
        # trailing spaces left behind on the line you leave are dropped
        rest = t.get("insert", "insert lineend")
        trimmed = before.rstrip(" \t") if before.strip() else before
        t.delete("insert linestart", "insert lineend")
        t.insert("insert", trimmed + "\n" + indent + extra + marker)
        t.mark_set("keep", "insert")
        t.insert("insert", rest.lstrip(" \t"))
        t.mark_set("insert", "keep")
        t.see("insert")
        return "break"

    def tab(self, _=None):
        t = self.text
        if t.tag_ranges("sel") and t.index("sel.first linestart") != t.index("sel.last linestart"):
            return self.shift_block(1)
        col = int(t.index("insert").split(".")[1])
        t.insert("insert", " " * (len(INDENT) - col % len(INDENT)))
        return "break"

    def shift_block(self, d):
        """Indent (d=1) or dedent (d=-1) the current line or every selected line."""
        t = self.text
        if t.tag_ranges("sel"):
            first = int(t.index("sel.first").split(".")[0])
            last_idx = t.index("sel.last")
            last = int(last_idx.split(".")[0])
            if last_idx.endswith(".0") and last > first:
                last -= 1
        else:
            first = last = int(t.index("insert").split(".")[0])
        t.edit_separator()
        for n in range(first, last + 1):
            if d > 0:
                t.insert(f"{n}.0", INDENT)
            else:
                lead = re.match(r" {0,%d}" % len(INDENT), t.get(f"{n}.0", f"{n}.end")).group(0)
                if t.get(f"{n}.0") == "\t":
                    lead = "\t"
                if lead:
                    t.delete(f"{n}.0", f"{n}.{len(lead)}")
        t.edit_separator()
        if first != last:
            t.tag_remove("sel", "1.0", "end")
            t.tag_add("sel", f"{first}.0", f"{last}.end")
        return "break"

    def backspace(self, _=None):
        """In the leading spaces, Backspace removes a whole indent level."""
        t = self.text
        if t.tag_ranges("sel"):
            return None
        before = t.get("insert linestart", "insert")
        if before and set(before) == {" "}:
            n = len(before) % len(INDENT) or len(INDENT)
            t.delete(f"insert-{n}c", "insert")
            return "break"
        return None

    # -- saving
    def on_modified(self, _=None):
        if not self.text.edit_modified():
            return
        self.text.edit_modified(False)
        self.app.set_status("Editing…")
        if self.save_job:
            self.app.root.after_cancel(self.save_job)
        self.save_job = self.app.root.after(700, self.save)

    def save(self):
        self.save_job = None
        try:
            self.path.write_text(self.text.get("1.0", "end-1c"), encoding="utf-8")
            self.app.set_status(f"Saved  {datetime.now():%H:%M:%S}")
        except OSError as exc:
            self.app.set_status(f"Could not save: {exc}")

    def rename(self):
        new = clean_name(self.title_var.get())
        if new == self.path.stem:
            self.title_var.set(new)
            return
        self.save()
        target = unique_path(self.path.parent, new, ".txt")
        try:
            self.path.rename(target)
        except OSError as exc:
            messagebox.showerror("Rename", str(exc))
            self.title_var.set(self.path.stem)
            return
        self.path = target
        self.title_var.set(target.stem)
        self.tab_label.configure(text=target.stem)
        self.app.refresh_pages()


# ---------------------------------------------------------------- windows ---


class PopOut:
    """A page in its own window. Acts as the PageTab's host, passing app-wide calls to the main app."""

    def __init__(self, app, path: Path):
        self.app = app
        self.root = app.root
        self.active = None
        self.win = tk.Toplevel(app.root, bg=BG)
        self.win.title(path.stem)
        self.win.geometry("780x660")
        self.win.minsize(420, 300)
        self.content = tk.Frame(self.win, bg=BG)
        self.content.pack(fill="both", expand=True)
        self.tabbar = tk.Frame(self.win, bg=BG)  # the page's tab button lives here, never shown
        self.tab = PageTab(self, path)
        self.active = self.tab
        self.tab.frame.pack(fill="both", expand=True)
        self.win.attributes("-alpha", app.alpha.get() / 100)
        self.win.attributes("-topmost", app.topmost.get())
        self.win.protocol("WM_DELETE_WINDOW", self.close)
        self.win.bind("<Control-w>", lambda e: self.close())
        title_bar(self.win)
        self.tab.text.focus_set()

    # what PageTab expects from its host
    @property
    def font_size(self):
        return self.app.font_size

    def set_status(self, msg):
        self.app.set_status(msg)

    def refresh_pages(self):
        self.win.title(self.tab.path.stem)
        self.app.refresh_pages()

    def new_page(self):
        return self.app.new_page()

    def activate(self, _tab):
        self.focus()

    def close_tab(self, _tab, pick_next=True):
        return self.close()

    def cycle(self, _d):
        return "break"

    def focus(self):
        self.win.deiconify()
        self.win.lift()
        self.tab.text.focus_set()

    def close(self):
        t = self.tab
        if t.save_job:
            self.root.after_cancel(t.save_job)
            t.save_job = None
        if t.path.exists():
            t.rename()
            t.save()
        if self in self.app.popouts:
            self.app.popouts.remove(self)
        self.win.destroy()
        return "break"


# -------------------------------------------------------------------- app ---


class App:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.s = load_settings()
        self.tabs = []
        self.popouts = []
        self.press_job = None
        self.click_job = None
        self.long_pressed = False
        self.just_doubled = False
        self.active = None
        self.section = None
        self.page_paths = []
        self.font_size = int(self.s.get("font_size", 12))
        apply_theme(self.s.get("theme", "dark"))

        root.title("Sci-fi Notes")
        root.geometry(self.s.get("geometry", "1200x760"))
        root.minsize(760, 420)
        root.configure(bg=BG)
        icon = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent)) / "assets" / "icon.ico"
        if icon.exists():
            try:
                root.iconbitmap(default=str(icon))
            except tk.TclError:
                pass
        self.alpha = tk.DoubleVar(value=float(self.s.get("opacity", 88)))
        self.topmost = tk.BooleanVar(value=bool(self.s.get("topmost", False)))
        self.click_new_tab = tk.BooleanVar(value=bool(self.s.get("click_new_tab", False)))
        self.apply_alpha()
        root.attributes("-topmost", self.topmost.get())

        self.style()
        self.build()
        self.bind_keys()
        self.load_tree()
        self.restore()
        root.protocol("WM_DELETE_WINDOW", self.quit)

    # ---------------------------------------------------------------- ui ---
    def style(self):
        st = ttk.Style(self.root)
        st.theme_use("clam")
        st.configure("Sci.Treeview", background=PANEL, fieldbackground=PANEL, foreground=TEXT,
                     borderwidth=0, font=UI_FONT, rowheight=30)
        st.map("Sci.Treeview", background=[("selected", SELECT)], foreground=[("selected", SEL_FG)])
        st.layout("Sci.Treeview", [("Treeview.treearea", {"sticky": "nswe"})])
        st.configure("Sci.Vertical.TScrollbar", background=PANEL_2, troughcolor=BG, bordercolor=BG,
                     arrowcolor=ACCENT_DIM, lightcolor=PANEL_2, darkcolor=PANEL_2, gripcount=0)
        st.map("Sci.Vertical.TScrollbar", background=[("active", ACCENT_DIM)])
        st.configure("Sci.Horizontal.TScale", background=BG, troughcolor=LINE, bordercolor=BG,
                     lightcolor=ACCENT, darkcolor=ACCENT_DIM)

    def button(self, parent, text, cmd, bg=None, fg=None, **kw):
        bg, fg = bg or PANEL, fg or ACCENT  # resolved now so the current theme applies
        b = tk.Label(parent, text=text, bg=bg, fg=fg, font=UI_FONT, padx=10, pady=5, cursor="hand2", **kw)
        b.bind("<Button-1>", lambda e: cmd())
        b.bind("<Enter>", lambda e: b.configure(bg=SELECT))
        b.bind("<Leave>", lambda e: b.configure(bg=bg))
        return b

    def build(self):
        r = self.root
        # top bar
        top = tk.Frame(r, bg=BG)
        top.pack(fill="x", padx=12, pady=(8, 6))
        tk.Label(top, text="◈ SCI-FI NOTES", bg=BG, fg=ACCENT, font=("Segoe UI Semibold", 11)).pack(side="left")
        self.status = tk.Label(top, text="", bg=BG, fg=MUTED, font=("Segoe UI", 9))
        self.status.pack(side="left", padx=16)

        self.button(top, "A+", lambda: self.zoom(1), bg=BG).pack(side="right")
        self.button(top, "◇ Glass mode" if THEME == "dark" else "◆ Dark mode", self.toggle_theme, bg=BG).pack(side="right")
        self.button(top, "A−", lambda: self.zoom(-1), bg=BG).pack(side="right")
        self.pin_btn = self.button(top, "", self.toggle_pin, bg=BG)
        self.pin_btn.pack(side="right", padx=(0, 6))
        self.update_pin()
        self.dial = OpacityDial(top, self.alpha, self.apply_alpha)
        self.dial.pack(side="right", padx=(6, 10))
        self.apply_alpha()
        tk.Frame(r, bg=LINE, height=1).pack(fill="x")

        main = tk.PanedWindow(r, orient="horizontal", bg=LINE, sashwidth=3, bd=0, showhandle=False)
        main.pack(fill="both", expand=True)

        # notebooks + sections
        left = tk.Frame(main, bg=PANEL)
        lh = tk.Frame(left, bg=PANEL)
        lh.pack(fill="x", padx=8, pady=(10, 4))
        tk.Label(lh, text="NOTEBOOKS", bg=PANEL, fg=MUTED, font=("Segoe UI Semibold", 9)).pack(side="left")
        self.tree = ttk.Treeview(left, style="Sci.Treeview", show="tree", selectmode="browse")
        self.tree.pack(fill="both", expand=True, padx=4)
        self.tree.tag_configure("notebook", foreground=ACCENT, font=UI_BOLD)
        self.tree.tag_configure("section", foreground=TEXT)
        self.tree.bind("<<TreeviewSelect>>", self.on_tree_select)
        self.tree.bind("<Button-3>", self.tree_menu)
        self.tree.bind("<F2>", lambda e: self.rename_selected())
        self.tree.bind("<Delete>", lambda e: self.delete_selected())
        lb = tk.Frame(left, bg=PANEL)
        lb.pack(fill="x", padx=4, pady=6)
        self.button(lb, "＋ Notebook", self.new_notebook).pack(side="left")
        self.button(lb, "＋ Section", self.new_section).pack(side="left")
        main.add(left, minsize=170, width=int(self.s.get("w_left", 230)))

        # pages
        mid = tk.Frame(main, bg=PANEL_2)
        mh = tk.Frame(mid, bg=PANEL_2)
        mh.pack(fill="x", padx=8, pady=(10, 4))
        self.section_label = tk.Label(mh, text="PAGES", bg=PANEL_2, fg=MUTED, font=("Segoe UI Semibold", 9), anchor="w")
        self.section_label.pack(side="left", fill="x", expand=True)
        self.pages = tk.Listbox(
            mid, bg=PANEL_2, fg=TEXT, selectbackground=SELECT, selectforeground=SEL_FG, activestyle="none",
            relief="flat", highlightthickness=0, font=UI_FONT, bd=0,
        )
        self.pages.pack(fill="both", expand=True, padx=4)
        self.pages.bind("<ButtonPress-1>", self.on_page_press, add="+")
        self.pages.bind("<ButtonRelease-1>", self.on_page_click)
        self.pages.bind("<Double-Button-1>", self.on_page_double)
        self.pages.bind("<Button-2>", self.on_page_middle)
        self.pages.bind("<Return>", lambda e: self.open_selected_page())
        self.pages.bind("<Button-3>", self.page_menu)
        self.pages.bind("<Delete>", lambda e: self.delete_page())
        self.pages.bind("<F2>", lambda e: self.rename_page())
        pb = tk.Frame(mid, bg=PANEL_2)
        pb.pack(fill="x", padx=4, pady=6)
        self.button(pb, "＋ Page", self.new_page, bg=PANEL_2).pack(side="left")
        self.button(pb, "Import .txt", self.import_txt, bg=PANEL_2, fg=MUTED).pack(side="left")
        main.add(mid, minsize=150, width=int(self.s.get("w_mid", 210)))

        # tabs + editor
        right = tk.Frame(main, bg=BG)
        self.tabbar = tk.Frame(right, bg=BG)
        self.tabbar.pack(fill="x", padx=8, pady=(8, 0))
        tk.Frame(right, bg=LINE, height=1).pack(fill="x")
        self.content = tk.Frame(right, bg=BG)
        self.content.pack(fill="both", expand=True)
        self.empty = tk.Label(self.content, text="Pick a page on the left, or press Ctrl+N for a new one.",
                              bg=BG, fg=MUTED, font=("Segoe UI", 11))
        self.empty.pack(expand=True)
        main.add(right, minsize=300)
        self.main = main

    def bind_keys(self):
        r = self.root
        r.bind_all("<Control-n>", lambda e: self.new_page())
        r.bind_all("<Control-w>", lambda e: self.active and self.close_tab(self.active))
        r.bind_all("<Control-Tab>", lambda e: self.cycle(1))
        r.bind_all("<Control-Shift-Tab>", lambda e: self.cycle(-1))
        r.bind_all("<Control-ISO_Left_Tab>", lambda e: self.cycle(-1))
        r.bind_all("<Control-s>", lambda e: self.active and self.active.save())
        r.bind_all("<Control-plus>", lambda e: self.bump_alpha(5))
        r.bind_all("<Control-equal>", lambda e: self.zoom(1))
        r.bind_all("<Control-minus>", lambda e: self.zoom(-1))
        r.bind_all("<Control-underscore>", lambda e: self.bump_alpha(-5))

    def set_status(self, msg):
        self.status.configure(text=msg)

    # ------------------------------------------------------ transparency ---
    def apply_alpha(self):
        v = max(15, min(100, self.alpha.get()))
        self.root.attributes("-alpha", v / 100)
        for p in getattr(self, "popouts", []):
            p.win.attributes("-alpha", v / 100)
        if hasattr(self, "dial"):
            self.dial.draw()

    def bump_alpha(self, d):
        self.alpha.set(max(15, min(100, self.alpha.get() + d)))
        self.apply_alpha()
        return "break"

    def toggle_pin(self):
        self.topmost.set(not self.topmost.get())
        self.root.attributes("-topmost", self.topmost.get())
        for p in self.popouts:
            p.win.attributes("-topmost", self.topmost.get())
        self.update_pin()

    def update_pin(self):
        on = self.topmost.get()
        self.pin_btn.configure(text="📌 Pinned" if on else "📌 Pin on top", fg=ACCENT if on else MUTED)

    def zoom(self, d):
        self.font_size = max(8, min(36, self.font_size + d))
        for t in self.all_tabs():
            t.text.configure(font=(MONO, self.font_size))
        return "break"

    # -------------------------------------------------------------- tree ---
    def load_tree(self, select=None):
        self.tree.delete(*self.tree.get_children())
        for nb in children(ROOT, True):
            self.tree.insert("", "end", iid=str(nb), text=f"  ▣  {nb.name}", open=True, tags=("notebook",))
            for sec in children(nb, True):
                self.tree.insert(str(nb), "end", iid=str(sec), text=f"  ▍ {sec.name}", tags=("section",))
        if select and self.tree.exists(str(select)):
            self.tree.selection_set(str(select))
            self.tree.see(str(select))

    def selected_node(self):
        sel = self.tree.selection()
        return Path(sel[0]) if sel else None

    def on_tree_select(self, _=None):
        node = self.selected_node()
        if node is None:
            return
        if node.parent == ROOT:  # notebook -> its first section
            secs = children(node, True)
            if secs:
                self.tree.selection_set(str(secs[0]))
                self.section = secs[0]
            else:
                self.section = None
        else:
            self.section = node
        self.refresh_pages()

    def refresh_pages(self):
        self.pages.delete(0, "end")
        self.page_paths = children(self.section, False) if self.section else []
        self.section_label.configure(
            text=(self.section.name.upper() if self.section else "PAGES")
        )
        for p in self.page_paths:
            self.pages.insert("end", "  " + p.stem)
        if self.active:
            self.mark_current_page()

    def mark_current_page(self):
        self.pages.selection_clear(0, "end")
        if self.active and self.active.path in self.page_paths:
            i = self.page_paths.index(self.active.path)
            self.pages.selection_set(i)
            self.pages.see(i)

    def ask(self, title, prompt, initial=""):
        v = simpledialog.askstring(title, prompt, initialvalue=initial, parent=self.root)
        return clean_name(v) if v and v.strip() else None

    def new_notebook(self):
        name = self.ask("New notebook", "Notebook name:")
        if not name:
            return
        nb = unique_path(ROOT, name)
        sec = nb / "New Section"
        sec.mkdir(parents=True)
        self.load_tree(select=sec)

    def new_section(self):
        node = self.selected_node()
        nb = None
        if node:
            nb = node if node.parent == ROOT else node.parent
        if nb is None:
            nbs = children(ROOT, True)
            if not nbs:
                return self.new_notebook()
            nb = nbs[0]
        name = self.ask("New section", f"Section (chapter) name in “{nb.name}”:")
        if not name:
            return
        sec = unique_path(nb, name)
        sec.mkdir(parents=True)
        self.load_tree(select=sec)

    def tree_menu(self, e):
        row = self.tree.identify_row(e.y)
        if row:
            self.tree.selection_set(row)
        m = tk.Menu(self.root, tearoff=0, bg=PANEL_2, fg=TEXT, activebackground=SELECT, activeforeground=SEL_FG)
        m.add_command(label="New notebook", command=self.new_notebook)
        m.add_command(label="New section", command=self.new_section)
        if row:
            m.add_separator()
            m.add_command(label="Rename  (F2)", command=self.rename_selected)
            m.add_command(label="Open folder", command=lambda: os.startfile(row))
            m.add_command(label="Delete", command=self.delete_selected)
        m.tk_popup(e.x_root, e.y_root)

    def rename_selected(self):
        node = self.selected_node()
        if not node:
            return
        kind = "notebook" if node.parent == ROOT else "section"
        name = self.ask(f"Rename {kind}", f"New {kind} name:", node.name)
        if not name or name == node.name:
            return
        self.save_all()
        target = unique_path(node.parent, name)
        try:
            node.rename(target)
        except OSError as exc:
            return messagebox.showerror("Rename", str(exc))
        for t in self.all_tabs():  # keep open tabs and windows pointing at the moved files
            try:
                t.path = target / t.path.relative_to(node)
            except ValueError:
                pass
        if self.section:
            try:
                self.section = target / self.section.relative_to(node)
            except ValueError:
                pass
        self.load_tree(select=self.section or target)

    def delete_selected(self):
        node = self.selected_node()
        if not node:
            return
        kind = "notebook" if node.parent == ROOT else "section"
        if not messagebox.askyesno("Delete", f"Move the {kind} “{node.name}” and all its pages to the trash folder?\n\n"
                                             f"(It goes to {TRASH}, so you can get it back.)"):
            return
        for t in list(self.tabs):
            if node in t.path.parents:
                self.close_tab(t)
        for p in list(self.popouts):
            if node in p.tab.path.parents:
                p.close()
        self.to_trash(node)
        if self.section and (self.section == node or node in self.section.parents):
            self.section = None
        self.load_tree()
        self.refresh_pages()

    def to_trash(self, p: Path):
        TRASH.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        shutil.move(str(p), str(unique_path(TRASH, f"{stamp} {p.stem}", p.suffix)))

    # ------------------------------------------------------------- pages ---
    def new_page(self):
        if not self.section:
            messagebox.showinfo("New page", "Pick or create a section first.")
            return "break"
        p = unique_path(self.section, "Untitled page", ".txt")
        p.write_text("", encoding="utf-8")
        self.refresh_pages()
        tab = self.open_page(p, new_tab=True)
        tab.title.focus_set()
        tab.title.select_range(0, "end")
        return "break"

    def page_at(self, e):
        i = self.pages.nearest(e.y)
        if 0 <= i < len(self.page_paths):
            bbox = self.pages.bbox(i)
            if bbox and bbox[1] <= e.y <= bbox[1] + bbox[3]:
                return i
        return None

    # single click: this tab (or a new one, see the setting) - waits a moment in case it's a double-click
    # double-click or long-press: new tab.  Ctrl+click / middle-click: new tab straight away.
    LONG_PRESS_MS = 450
    DOUBLE_CLICK_MS = 260

    def cancel_click_jobs(self):
        for job in ("press_job", "click_job"):
            if getattr(self, job):
                self.root.after_cancel(getattr(self, job))
                setattr(self, job, None)

    def on_page_press(self, e):
        self.cancel_click_jobs()
        self.long_pressed = False
        i = self.page_at(e)
        if i is not None:
            self.press_job = self.root.after(self.LONG_PRESS_MS, lambda: self.on_long_press(i))

    def on_long_press(self, i):
        self.press_job = None
        self.long_pressed = True
        self.set_status("Opened in a new tab")
        self.open_page(self.page_paths[i], new_tab=True)

    def on_page_click(self, e):
        if self.press_job:
            self.root.after_cancel(self.press_job)
            self.press_job = None
        if self.long_pressed:
            self.long_pressed = False
            return
        i = self.page_at(e)
        if i is None:
            return
        path = self.page_paths[i]
        if e.state & 0x0004:  # Ctrl
            return self.open_page(path, new_tab=True)
        if self.just_doubled:  # the release that ends a double-click
            self.just_doubled = False
            return
        self.click_job = self.root.after(self.DOUBLE_CLICK_MS, lambda: self.single_click(path))

    def single_click(self, path):
        self.click_job = None
        self.open_page(path, new_tab=self.click_new_tab.get())

    def on_page_double(self, e):
        self.cancel_click_jobs()
        self.just_doubled = True
        i = self.page_at(e)
        if i is not None:
            self.open_page(self.page_paths[i], new_tab=True)
        return "break"

    def on_page_middle(self, e):
        i = self.page_at(e)
        if i is not None:
            self.open_page(self.page_paths[i], new_tab=True)

    def open_selected_page(self, new_tab=False):
        sel = self.pages.curselection()
        if sel:
            self.open_page(self.page_paths[sel[0]], new_tab=new_tab)

    def all_tabs(self):
        return self.tabs + [p.tab for p in self.popouts]

    def open_window(self, path: Path):
        for p in self.popouts:
            if p.tab.path == path:
                p.focus()
                return p.tab
        for t in list(self.tabs):  # a page lives in one place at a time
            if t.path == path:
                self.close_tab(t)
        p = PopOut(self, path)
        self.popouts.append(p)
        self.mark_current_page()
        return p.tab

    def open_page(self, path: Path, new_tab=False):
        for p in self.popouts:
            if p.tab.path == path:
                p.focus()
                return p.tab
        for t in self.tabs:
            if t.path == path:
                self.activate(t)
                return t
        if self.active and not new_tab:
            old = self.active
            idx = self.tabs.index(old)
            tab = PageTab(self, path)
            self.tabs.insert(idx, tab)
            self.close_tab(old, pick_next=False)
        else:
            tab = PageTab(self, path)
            self.tabs.append(tab)
        self.layout_tabs()
        self.activate(tab)
        return tab

    def layout_tabs(self):
        for t in self.tabs:
            t.tab.pack_forget()
        for t in self.tabs:
            t.tab.pack(side="left", padx=(0, 3))

    def activate(self, tab):
        if self.active and self.active is not tab:
            self.active.frame.pack_forget()
            self.active.set_active(False)
        self.empty.pack_forget()
        self.active = tab
        tab.set_active(True)
        tab.frame.pack(fill="both", expand=True)
        tab.text.focus_set()
        if tab.path.parent != self.section and self.tree.exists(str(tab.path.parent)):
            self.tree.selection_set(str(tab.path.parent))
            self.tree.see(str(tab.path.parent))
            self.section = tab.path.parent
            self.refresh_pages()
        else:
            self.mark_current_page()

    def close_tab(self, tab, pick_next=True):
        if tab.save_job:
            self.root.after_cancel(tab.save_job)
        if tab.path.exists():
            tab.save()
        idx = self.tabs.index(tab)
        self.tabs.remove(tab)
        tab.tab.destroy()
        tab.frame.destroy()
        if self.active is tab:
            self.active = None
            if pick_next and self.tabs:
                self.activate(self.tabs[min(idx, len(self.tabs) - 1)])
            elif pick_next:
                self.empty.pack(expand=True)
                self.pages.selection_clear(0, "end")
        return "break"

    def cycle(self, d):
        if self.tabs and self.active:
            i = (self.tabs.index(self.active) + d) % len(self.tabs)
            self.activate(self.tabs[i])
        return "break"

    def page_menu(self, e):
        i = self.page_at(e)
        m = tk.Menu(self.root, tearoff=0, bg=PANEL_2, fg=TEXT, activebackground=SELECT, activeforeground=SEL_FG)
        m.add_command(label="New page  (Ctrl+N)", command=self.new_page)
        m.add_checkbutton(label="Single click opens a new tab", variable=self.click_new_tab,
                          selectcolor=ACCENT)
        if i is not None:
            self.pages.selection_clear(0, "end")
            self.pages.selection_set(i)
            path = self.page_paths[i]
            m.add_command(label="Open here", command=lambda: self.open_page(path))
            m.add_command(label="Open in new tab   (double-click / hold)",
                          command=lambda: self.open_page(path, new_tab=True))
            m.add_command(label="Open in new window", command=lambda: self.open_window(path))
            m.add_separator()
            m.add_command(label="Rename  (F2)", command=self.rename_page)
            m.add_command(label="Delete", command=self.delete_page)
        m.tk_popup(e.x_root, e.y_root)

    def rename_page(self):
        sel = self.pages.curselection()
        if not sel:
            return
        p = self.page_paths[sel[0]]
        tab = self.open_page(p)
        tab.title.focus_set()
        tab.title.select_range(0, "end")

    def delete_page(self):
        sel = self.pages.curselection()
        if not sel:
            return
        p = self.page_paths[sel[0]]
        if not messagebox.askyesno("Delete page", f"Move “{p.stem}” to the trash folder?"):
            return
        for t in list(self.tabs):
            if t.path == p:
                self.close_tab(t)
        for w in list(self.popouts):
            if w.tab.path == p:
                w.close()
        self.to_trash(p)
        self.refresh_pages()

    def import_txt(self):
        if not self.section:
            return messagebox.showinfo("Import", "Pick a section to import into first.")
        files = filedialog.askopenfilenames(
            title="Import text files as pages", initialdir=str(Path.home() / "Documents"),
            filetypes=[("Text files", "*.txt"), ("All files", "*.*")],
        )
        for f in files:
            src = Path(f)
            shutil.copy2(src, unique_path(self.section, clean_name(src.stem), ".txt"))
        self.refresh_pages()

    # --------------------------------------------------------- lifecycle ---
    def save_all(self):
        for t in self.all_tabs():
            if t.save_job:
                self.root.after_cancel(t.save_job)
                t.save_job = None
            if t.path.exists():
                t.save()

    def restore(self):
        sec = self.s.get("section")
        if sec and self.tree.exists(sec):
            self.tree.selection_set(sec)
        else:
            nbs = self.tree.get_children()
            if nbs:
                self.tree.selection_set(nbs[0])
        self.on_tree_select()
        for p in self.s.get("tabs", []):
            if Path(p).exists():
                self.open_page(Path(p), new_tab=True)
        act = self.s.get("active")
        for t in self.tabs:
            if str(t.path) == act:
                self.activate(t)
        for p in self.s.get("windows", []):
            if Path(p).exists():
                self.open_window(Path(p))
        if not self.tabs and self.page_paths:
            self.open_page(self.page_paths[0])

    def toggle_theme(self):
        """Rebuild the whole window in the other palette, keeping tabs and layout."""
        going_glass = THEME == "dark"
        self.s["theme"] = "glass" if going_glass else "dark"
        # glass only looks like glass when you can see through it
        if going_glass:
            self.s["opacity_solid"] = round(self.alpha.get())
            self.alpha.set(min(self.alpha.get(), 72))
        else:
            self.alpha.set(self.s.get("opacity_solid", 88))
        self.apply_alpha()
        self.save_state()
        root = self.root
        for w in root.winfo_children():
            w.destroy()
        new = App(root)
        title_bar(root)
        return new

    def quit(self):
        self.save_state()
        self.root.destroy()

    def save_state(self):
        if self.active:
            self.active.rename()
        self.save_all()
        try:
            panes = self.main.panes()
            s = {
                "geometry": self.root.geometry() if self.root.state() == "normal" else self.s.get("geometry"),
                "opacity": round(self.alpha.get()),
                "topmost": self.topmost.get(),
                "font_size": self.font_size,
                "section": str(self.section) if self.section else None,
                "tabs": [str(t.path) for t in self.tabs],
                "windows": [str(p.tab.path) for p in self.popouts],
                "click_new_tab": self.click_new_tab.get(),
                "active": str(self.active.path) if self.active else None,
                "w_left": self.main.sash_coord(0)[0] if len(panes) > 1 else 230,
                "w_mid": (self.main.sash_coord(1)[0] - self.main.sash_coord(0)[0]) if len(panes) > 2 else 210,
                "theme": self.s.get("theme", THEME),
                "opacity_solid": self.s.get("opacity_solid", 88),
            }
            self.s.update(s)
            SETTINGS_FILE.write_text(json.dumps(s, indent=2), encoding="utf-8")
        except Exception:
            pass


def title_bar(root: tk.Tk):
    """Paint the Windows title bar to match the theme (Windows 10 20H1+ light/dark, Windows 11 exact colour)."""
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes
        root.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(root.winfo_id()) or root.winfo_id()
        dwm = ctypes.windll.dwmapi.DwmSetWindowAttribute
        dwm.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]

        def put(attr, value):
            v = ctypes.c_int(value)
            return dwm(hwnd, attr, ctypes.byref(v), ctypes.sizeof(v))

        dark = 1
        if put(20, dark) != 0:  # DWMWA_USE_IMMERSIVE_DARK_MODE (older builds use 19)
            put(19, dark)

        def colorref(hex_color):  # #rrggbb -> 0x00bbggrr
            r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
            return (b << 16) | (g << 8) | r

        put(35, colorref(BG))      # DWMWA_CAPTION_COLOR (Windows 11)
        put(36, colorref(ACCENT))  # DWMWA_TEXT_COLOR
        put(34, colorref(LINE))    # DWMWA_BORDER_COLOR
    except Exception:
        pass


def main():
    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.shcore.SetProcessDpiAwareness(1)
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Longai.SciFiNotes")
        except Exception:
            pass
    ROOT.mkdir(parents=True, exist_ok=True)
    first_run()
    root = tk.Tk()
    App(root)
    title_bar(root)
    root.mainloop()


if __name__ == "__main__":
    main()
