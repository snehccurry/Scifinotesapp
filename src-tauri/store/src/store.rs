//! Notebooks, sections and pages.

use crate::error::{Result, StoreError};
use crate::files::{self, created, modified};
use crate::lock::{Guard, Lock};
use crate::meta::{self, Card, Meta};
use crate::names::*;
use crate::{history, transfer};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

pub const PAGE_FILE: &str = "page.md";
pub const FILES_DIR: &str = "files";

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// One .txt (or loose .md) file, as in the first app.
    Plain,
    /// A folder with `page.md` and its pictures, videos and drawings.
    Rich,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMeta {
    #[serde(rename = "ref")]
    pub r: String,
    pub title: String,
    pub kind: Kind,
    pub id: Option<String>,
    pub created: u64,
    pub modified: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionNode {
    #[serde(rename = "ref")]
    pub r: String,
    pub title: String,
    pub color: Option<String>,
    pub pages: Vec<PageMeta>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotebookNode {
    #[serde(rename = "ref")]
    pub r: String,
    pub title: String,
    pub color: Option<String>,
    pub sections: Vec<SectionNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageDoc {
    #[serde(flatten)]
    pub meta: PageMeta,
    pub text: String,
    pub rev: String,
    /// `txt` or `md`.
    pub format: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub rev: String,
    pub at: u64,
    pub changed: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    pub from: String,
    pub to: String,
}

pub struct Store {
    root: PathBuf,
    pub(crate) imports: HashMap<String, transfer::Import>,
    lock: Lock,
    newest: Mutex<SystemTime>,
}

/// One child of a folder, with what Windows already told us about it while listing: with thousands of pages,
/// asking again for each file is what makes a list slow.
pub(crate) struct Found {
    pub name: String,
    pub rich: bool,
    pub created: SystemTime,
    pub modified: SystemTime,
    pub len: u64,
}

fn times(m: &fs::Metadata) -> (SystemTime, SystemTime) {
    let modified = m.modified().unwrap_or(SystemTime::UNIX_EPOCH);
    (m.created().unwrap_or(modified), modified)
}

fn scan(dir: &Path, pages: bool) -> Vec<Found> {
    let mut out = vec![];
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        let (Ok(kind), Ok(name)) = (e.file_type(), e.file_name().into_string()) else { continue };
        if kind.is_symlink() || check_file_name(&name).is_err() || !(kind.is_dir() || (pages && is_plain(&name))) {
            continue;
        }
        let rich = pages && kind.is_dir();
        let Ok(m) = (if rich { fs::metadata(e.path().join(PAGE_FILE)) } else { e.metadata() }) else { continue };
        if rich && !m.is_file() {
            continue;
        }
        let (created, modified) = times(&m);
        out.push(Found { name, rich, created, modified, len: m.len() });
    }
    out
}

pub(crate) fn dirs(dir: &Path) -> Vec<String> {
    scan(dir, false).into_iter().map(|f| f.name).collect()
}

pub(crate) fn is_page(p: &Path) -> bool {
    if p.is_dir() { p.join(PAGE_FILE).is_file() } else { p.is_file() && is_plain(&p.to_string_lossy()) }
}

fn sorted(m: &Meta, mut list: Vec<Found>) -> Vec<Found> {
    let rank: HashMap<&str, usize> = m.order.iter().enumerate().map(|(i, n)| (n.as_str(), i)).collect();
    list.sort_by(|a, b| {
        let key = |f: &Found| (rank.get(f.name.as_str()).copied().unwrap_or(usize::MAX), f.created);
        key(a).cmp(&key(b)).then_with(|| a.name.cmp(&b.name))
    });
    list
}

/// The pages of one section in the order people see.
pub(crate) fn pages_of(section: &str, dir: &Path) -> Vec<(PageMeta, Found)> {
    let m = meta::load(dir);
    sorted(&m, scan(dir, true))
        .into_iter()
        .map(|f| {
            let stem = if f.rich { f.name.as_str() } else { split_ext(&f.name).0 };
            let meta = PageMeta {
                r: join_ref(section, &f.name),
                title: m.title(&f.name, stem),
                kind: if f.rich { Kind::Rich } else { Kind::Plain },
                id: m.ids.get(&f.name).cloned(),
                created: files::ms(f.created),
                modified: files::ms(f.modified),
            };
            (meta, f)
        })
        .collect()
}

/// Every notebook and section. Needs only the folder, so it can run beside a save.
pub(crate) fn sections_of(root: &Path) -> Vec<(String, String, Meta, Vec<Found>)> {
    let rm = meta::load(root);
    sorted(&rm, scan(root, false))
        .into_iter()
        .map(|nb| {
            let dir = root.join(&nb.name);
            let nm = meta::load(&dir);
            let sections = sorted(&nm, scan(&dir, false));
            (rm.title(&nb.name, &nb.name), nb.name, nm, sections)
        })
        .collect()
}

pub fn tree_of(root: &Path) -> Vec<NotebookNode> {
    let rm = meta::load(root);
    sections_of(root)
        .into_iter()
        .map(|(title, nb, nm, list)| {
            let sections = list
                .into_iter()
                .map(|s| {
                    let r = join_ref(&nb, &s.name);
                    let pages = pages_of(&r, &root.join(&nb).join(&s.name)).into_iter().map(|p| p.0).collect();
                    SectionNode { title: nm.title(&s.name, &s.name), color: nm.colors.get(&s.name).cloned(), pages, r }
                })
                .collect();
            NotebookNode { title, color: rm.colors.get(&nb).cloned(), r: nb, sections }
        })
        .collect()
}

/// Half-written leftovers in every notebook and section. Run once, away from the window.
pub fn sweep(root: &Path) {
    files::sweep_temps(root);
    for (_, nb, _, sections) in sections_of(root) {
        files::sweep_temps(&root.join(&nb));
        for s in sections {
            files::sweep_temps(&root.join(&nb).join(&s.name));
        }
    }
}

impl Store {
    pub fn open(root: &Path) -> Result<Store> {
        fs::create_dir_all(root)?;
        let root = fs::canonicalize(root)?;
        Ok(Store { lock: Lock::new(&root), root, imports: HashMap::new(), newest: Mutex::new(SystemTime::UNIX_EPOCH) })
    }

    /// A counter that goes up after every change made through this app.
    pub fn changes(&self) -> Arc<AtomicU64> {
        self.lock.changes()
    }

    /// The age for something new. Lists are sorted by age, and Windows' clock for files stands still for up to 16 ms,
    /// so two things made right after each other could change places.
    fn age(&self) -> SystemTime {
        let mut last = self.newest.lock().unwrap_or_else(|e| e.into_inner());
        *last = SystemTime::now().max(*last + Duration::from_millis(1));
        *last
    }

    /// Held by everything that changes notes. Calls inside calls are fine.
    pub(crate) fn hold(&self) -> Guard {
        self.lock.hold()
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Turn a reference into a path. Refuses anything that is not a plain name, and links that lead elsewhere.
    pub fn path(&self, r: &str) -> Result<PathBuf> {
        let mut p = self.root.clone();
        for part in parts(r)? {
            p.push(part);
            if p.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
                return Err(StoreError::bad("That folder is a link to somewhere else, so it was not opened."));
            }
        }
        Ok(p)
    }

    pub(crate) fn existing(&self, r: &str, depth: usize) -> Result<PathBuf> {
        if parts(r)?.len() != depth {
            return Err(StoreError::bad("That is not the right kind of item for this."));
        }
        let p = self.path(r)?;
        if !p.exists() {
            return Err(StoreError::missing(format!("“{}” is no longer there.", last_of(r))));
        }
        Ok(p)
    }

    pub(crate) fn page_path(&self, r: &str) -> Result<PathBuf> {
        let p = self.existing(r, 3)?;
        if is_page(&p) { Ok(p) } else { Err(StoreError::missing(format!("“{}” is not a page.", last_of(r)))) }
    }

    pub(crate) fn text_file(&self, r: &str) -> Result<PathBuf> {
        let p = self.page_path(r)?;
        Ok(if p.is_dir() { p.join(PAGE_FILE) } else { p })
    }

    pub(crate) fn dir_of(&self, parent: &str) -> Result<PathBuf> {
        if parent.is_empty() { Ok(self.root.clone()) } else { self.path(parent) }
    }

    // ---------------------------------------------------------------- read ---

    pub fn tree(&self) -> Vec<NotebookNode> {
        tree_of(&self.root)
    }

    fn describe(section: &str, dir: &Path, m: &Meta, name: &str) -> PageMeta {
        let p = dir.join(name);
        let rich = p.is_dir();
        let text = if rich { p.join(PAGE_FILE) } else { p };
        let stem = if rich { name } else { split_ext(name).0 };
        PageMeta {
            r: join_ref(section, name),
            title: m.title(name, stem),
            kind: if rich { Kind::Rich } else { Kind::Plain },
            id: m.ids.get(name).cloned(),
            created: created(&text),
            modified: modified(&text),
        }
    }

    pub fn page_meta(&self, r: &str) -> Result<PageMeta> {
        let p = self.page_path(r)?;
        let dir = p.parent().unwrap_or(&self.root);
        Ok(Self::describe(parent_of(r), dir, &meta::load(dir), last_of(r)))
    }

    pub fn read_page(&self, r: &str) -> Result<PageDoc> {
        let meta = self.page_meta(r)?;
        let f = self.text_file(r)?;
        let bytes = fs::read(&f)?;
        let md = split_ext(&f.to_string_lossy()).1.eq_ignore_ascii_case(".md");
        Ok(PageDoc { meta, text: files::decode(&bytes).0, rev: files::rev(&bytes), format: if md { "md" } else { "txt" }.into() })
    }

    /// The first words of pages, for the page list: only the ones that can be seen there.
    pub fn peek(&self, pages: &[String]) -> Result<HashMap<String, String>> {
        use std::io::Read;
        let mut out = HashMap::new();
        for r in pages {
            let mut head = vec![];
            let Some(f) = self.text_file(r).ok().and_then(|p| fs::File::open(p).ok()) else { continue };
            if f.take(600).read_to_end(&mut head).is_err() {
                continue;
            }
            while std::str::from_utf8(&head).is_err_and(|e| e.error_len().is_none()) {
                head.pop(); // the read stopped in the middle of a letter
            }
            out.insert(r.clone(), files::decode(&head).0);
        }
        Ok(out)
    }

    // --------------------------------------------------------------- write ---

    /// Note a newcomer in its folder's `.scifi.json`. When the file itself is already in place, a failure here is
    /// not a failure of the whole: at worst the page shows its file name and sorts by age.
    fn add(&self, parent: &str, name: &str, card: Card, at: Option<usize>) -> Result<()> {
        let dir = self.dir_of(parent)?;
        let mut m = meta::load_to_change(&dir)?;
        m.put(name, card);
        if let Some(i) = at {
            // Write down the order people see now, then place the newcomer in it.
            let mut order: Vec<String> = sorted(&m, scan(&dir, parent.contains('/'))).into_iter().map(|f| f.name).collect();
            order.retain(|n| n != name);
            order.insert(i.min(order.len()), name.to_string());
            m.order = order;
        } else if !m.order.is_empty() && !m.order.iter().any(|n| n == name) {
            m.order.push(name.to_string());
        }
        if m.is_empty() && !dir.join(meta::FILE).exists() {
            return Ok(());
        }
        meta::save(&dir, &mut m)
    }

    /// The same for a folder that was put in place as a whole.
    pub(crate) fn put_card(&self, parent: &str, name: &str, card: Card) {
        let _ = self.add(parent, name, card, None);
    }

    fn card(title: &str, stem: &str) -> Card {
        let t = title.trim();
        Card { title: (!t.is_empty() && t != stem && t.chars().count() <= 200).then(|| t.to_string()), ..Default::default() }
    }

    pub fn create_notebook(&self, title: &str) -> Result<String> {
        let _one = self.hold();
        let name = free_name(&self.root, &clean_name(title), "", None);
        files::create_dir_at(&self.root.join(&name), self.age())?;
        let _ = self.add("", &name, Self::card(title, &name), None);
        Ok(name)
    }

    pub fn create_section(&self, notebook: &str, title: &str) -> Result<String> {
        let _one = self.hold();
        let dir = self.existing(notebook, 1)?;
        let name = free_name(&dir, &clean_name(title), "", None);
        files::create_dir_at(&dir.join(&name), self.age())?;
        let _ = self.add(notebook, &name, Self::card(title, &name), None);
        Ok(join_ref(notebook, &name))
    }

    pub fn create_page(&self, section: &str, title: &str, kind: Kind, text: &str) -> Result<PageMeta> {
        self.create_page_at(section, title, kind, text, None)
    }

    pub(crate) fn create_page_at(&self, section: &str, title: &str, kind: Kind, text: &str, when: Option<SystemTime>) -> Result<PageMeta> {
        let _one = self.hold();
        let when = Some(when.unwrap_or_else(|| self.age()));
        let dir = self.existing(section, 2)?;
        let stem = clean_name(title);
        let name = match kind {
            Kind::Plain => {
                let name = free_name(&dir, &stem, ".txt", None);
                let shape = files::Shape { crlf: true, bom: false, utf8: true };
                files::write_atomic_created(&dir.join(&name), &files::encode(text, shape), when)?;
                name
            }
            Kind::Rich => {
                let tmp = files::temp_beside(&dir.join("x"));
                fs::create_dir(&tmp)?;
                let shape = files::Shape { crlf: false, bom: false, utf8: true };
                if let Err(e) = files::write_atomic_created(&tmp.join(PAGE_FILE), &files::encode(text, shape), when) {
                    let _ = fs::remove_dir_all(&tmp);
                    return Err(e);
                }
                let name = free_name(&dir, &stem, "", None);
                files::rename_retry(&tmp, &dir.join(&name))?;
                name
            }
        };
        let shown = if kind == Kind::Plain { split_ext(&name).0 } else { &name };
        let mut card = Self::card(title, shown);
        if clean_name(title) == title.trim() {
            card.title = None; // "Notes (2)" shows its number, so two pages never look the same
        }
        card.id = Some(files::unique());
        let _ = self.add(section, &name, card, None);
        self.page_meta(&join_ref(section, &name))
    }

    /// Save the words of a page. `base` is the `rev` they were read at: if the file has changed since, nothing
    /// is written and the caller gets what is on disk. `keep` puts the replaced version in history no matter what.
    pub fn save_page(&self, r: &str, text: &str, base: Option<&str>, keep: bool) -> Result<Saved> {
        let _one = self.hold();
        let f = self.text_file(r)?;
        let old = fs::read(&f)?;
        let rev = files::rev(&old);
        let (now, shape) = files::decode(&old);
        let fresh = text.replace("\r\n", "\n").replace('\r', "\n");
        if now == fresh {
            return Ok(Saved { rev, at: modified(&f), changed: false });
        }
        let conflict = |text: String, rev: String| StoreError::Conflict { message: "This page was changed outside the app.".into(), text, rev };
        if base.is_some_and(|b| b != rev) {
            return Err(conflict(now, rev));
        }
        let page = self.page_path(r)?;
        let past = history::dir_for(&page, page.is_file());
        // An empty page is no first version, but after others it says that they were wiped.
        if !old.is_empty() || !history::list(&past).is_empty() {
            history::keep(&f, &past, keep || !shape.utf8 || much_less(&now, &fresh))?;
        }
        let bytes = files::encode(&fresh, files::Shape { utf8: true, ..shape });
        files::write_checked(&f, &bytes, None, || {
            // Another program may have saved while the history was written. One more look, right before replacing.
            let last = fs::read(&f)?;
            if files::rev(&last) != rev { Err(conflict(files::decode(&last).0, files::rev(&last))) } else { Ok(()) }
        })?;
        Ok(Saved { rev: files::rev(&bytes), at: modified(&f), changed: true })
    }

    /// Someone was writing on a page whose file is gone, deleted or moved by another program. Put the words back
    /// in the same place. Never replaces anything: if something is there again, the words get a free name.
    pub fn put_back(&self, r: &str, text: &str) -> Result<PageMeta> {
        let _one = self.hold();
        if parts(r)?.len() != 3 {
            return Err(StoreError::bad("That is not the right kind of item for this."));
        }
        let section = parent_of(r).to_string();
        fs::create_dir_all(self.path(&section)?)?;
        let plain = is_plain(last_of(r));
        let stem = if plain { split_ext(last_of(r)).0 } else { last_of(r) };
        self.create_page(&section, stem, if plain { Kind::Plain } else { Kind::Rich }, text)
    }

    pub fn rename(&mut self, r: &str, title: &str) -> Result<Moved> {
        let _one = self.hold();
        let from = self.path(r)?;
        if !from.exists() {
            return Err(StoreError::missing(format!("“{}” is no longer there.", last_of(r))));
        }
        let parent = parent_of(r).to_string();
        let old = last_of(r).to_string();
        let ext = if from.is_file() { split_ext(&old).1.to_string() } else { String::new() };
        let dir = self.dir_of(&parent)?;
        let mut m = meta::load_to_change(&dir)?;
        let stem = clean_name(title);
        let name = if format!("{stem}{ext}") == old { old.clone() } else { free_name(&dir, &stem, &ext, Some(&from)) };
        if name != old {
            files::rename_retry(&from, &dir.join(&name))?;
            if !ext.is_empty() {
                history::merge(&dir.join(history::DIR).join(&old), &dir.join(history::DIR).join(&name));
            }
        }
        let had = m.titles.contains_key(&old);
        let (mut card, at) = m.take(&old);
        card.title = if clean_name(title) == title.trim() { None } else { Self::card(title, &stem).title };
        let changed = name != old || had || card.title.is_some();
        m.put(&name, card);
        if let Some(i) = at {
            m.order.insert(i, name.clone());
        }
        if changed && (!m.is_empty() || dir.join(meta::FILE).exists()) {
            let saved = meta::save(&dir, &mut m);
            if name == old {
                saved?; // only the exact title was to change
            }
        }
        let to = join_ref(&parent, &name);
        self.follow(r, &to);
        self.follow_in_trash(r, &to, None);
        Ok(Moved { from: r.to_string(), to })
    }

    /// Move a page to a section, or a section to a notebook, or change its place in the same one.
    pub fn move_to(&mut self, r: &str, parent: &str, index: Option<usize>) -> Result<Moved> {
        let _one = self.hold();
        let depth = parts(r)?.len();
        let from = self.existing(r, depth)?;
        let dir = if depth == 1 {
            if !parent.is_empty() {
                return Err(StoreError::bad("A notebook cannot go inside another one."));
            }
            self.root.clone()
        } else {
            self.existing(parent, depth - 1)?
        };
        let old_dir = self.dir_of(parent_of(r))?;
        let old = last_of(r).to_string();
        let same = parent_of(r) == parent;
        // Both lists are looked at first: when one of them can't be read, nothing moves.
        let mut m = meta::load_to_change(&old_dir)?;
        if !same {
            meta::load_to_change(&dir)?;
        }
        let name = if same {
            old.clone()
        } else {
            let (stem, ext) = if from.is_file() { split_ext(&old) } else { (old.as_str(), "") };
            free_name(&dir, stem, ext, None)
        };
        if !same {
            files::rename_retry(&from, &dir.join(&name))?;
            if dir.join(&name).is_file() {
                history::merge(&old_dir.join(history::DIR).join(&old), &dir.join(history::DIR).join(&name));
            }
        }
        let (card, _) = m.take(&old);
        if !same && old_dir.join(meta::FILE).exists() {
            let _ = meta::save(&old_dir, &mut m);
        }
        let placed = self.add(parent, &name, card, index);
        if same {
            placed?; // only the place was to change
        }
        let to = join_ref(parent, &name);
        self.follow(r, &to);
        self.follow_in_trash(r, &to, None);
        Ok(Moved { from: r.to_string(), to })
    }

    /// A second copy of a page with everything in it, next to the first or in another section.
    pub fn copy_page(&self, r: &str, section: &str) -> Result<PageMeta> {
        let _one = self.hold();
        let from = self.page_path(r)?;
        let dir = self.existing(section, 2)?;
        let old = last_of(r);
        let (stem, ext) = if from.is_file() { split_ext(old) } else { (old, "") };
        let tmp = files::temp_beside(&dir.join("x"));
        let done = copy_tree(&from, &tmp);
        if let Err(e) = done {
            let _ = if tmp.is_dir() { fs::remove_dir_all(&tmp) } else { fs::remove_file(&tmp) };
            return Err(e.into());
        }
        let name = free_name(&dir, stem, ext, None);
        files::rename_retry(&tmp, &dir.join(&name))?;
        let _ = self.add(section, &name, Card { id: Some(files::unique()), ..Default::default() }, None);
        self.page_meta(&join_ref(section, &name))
    }

    pub fn set_order(&self, parent: &str, order: Vec<String>) -> Result<()> {
        let _one = self.hold();
        for n in &order {
            check_file_name(n)?;
        }
        let dir = self.dir_of(parent)?;
        let mut m = meta::load_to_change(&dir)?;
        m.order = order;
        meta::save(&dir, &mut m)
    }

    /// One of the named colours in the design tokens, or none.
    pub fn set_color(&self, r: &str, color: Option<String>) -> Result<()> {
        let _one = self.hold();
        if color.as_ref().is_some_and(|c| c.len() > 20 || !c.chars().all(|c| c.is_ascii_lowercase())) {
            return Err(StoreError::bad("That is not one of the colours."));
        }
        self.path(r)?;
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load_to_change(&dir)?;
        match color {
            Some(c) => m.colors.insert(last_of(r).into(), c),
            None => m.colors.remove(last_of(r)),
        };
        meta::save(&dir, &mut m)
    }

    /// Links between pages use this id, so they still work after a page is renamed or moved.
    pub fn ensure_id(&self, r: &str) -> Result<String> {
        let _one = self.hold();
        self.page_path(r)?;
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load_to_change(&dir)?;
        if let Some(id) = m.ids.get(last_of(r)) {
            return Ok(id.clone());
        }
        let id = self.id_from_trash(r).unwrap_or_else(files::unique);
        m.ids.insert(last_of(r).into(), id.clone());
        meta::save(&dir, &mut m)?;
        Ok(id)
    }

    /// Give a plain page a folder so it can hold pictures and drawings. The .txt goes to the trash, not away,
    /// and is also the first entry in the new page's history. `md` is its text as Markdown.
    pub fn make_rich(&mut self, r: &str, md: &str) -> Result<PageMeta> {
        let _one = self.hold();
        let from = self.page_path(r)?;
        if from.is_dir() {
            return self.page_meta(r);
        }
        let section = parent_of(r).to_string();
        let dir = self.existing(&section, 2)?;
        let old = last_of(r).to_string();
        let before = meta::load_to_change(&dir)?;
        let title = before.title(&old, split_ext(&old).0);
        let when = fs::metadata(&from)?.created().ok();
        let tmp = files::temp_beside(&dir.join("x"));
        let made = (|| -> Result<()> {
            fs::create_dir(&tmp)?;
            let shape = files::Shape { crlf: false, bom: false, utf8: true };
            files::write_atomic_created(&tmp.join(PAGE_FILE), &files::encode(md, shape), when)?;
            let hist = dir.join(history::DIR).join(&old);
            if hist.is_dir() {
                copy_tree(&hist, &tmp.join(history::DIR))?;
            }
            history::keep(&from, &tmp.join(history::DIR), true)
        })();
        if let Err(e) = made {
            let _ = fs::remove_dir_all(&tmp);
            return Err(e);
        }
        let name = free_name(&dir, split_ext(&old).0, "", None);
        files::rename_retry(&tmp, &dir.join(&name))?;
        let mut m = before.clone();
        let (mut card, at) = m.take(&old);
        card.title = (title != name).then_some(title);
        card.id = card.id.or_else(|| Some(files::unique()));
        m.put(&name, card);
        if let Some(i) = at {
            m.order.insert(i, name.clone());
        }
        if let Err(e) = meta::save(&dir, &mut m).and_then(|_| self.trash(r)) {
            // The .txt could not be moved, so it stays the page. The new folder holds nothing that is not in it.
            let _ = fs::remove_dir_all(dir.join(&name));
            let _ = meta::save(&dir, &mut before.clone());
            return Err(e);
        }
        let to = join_ref(&section, &name);
        self.follow(r, &to);
        self.page_meta(&to)
    }

    /// Files still being copied in follow a page that is renamed or moved meanwhile.
    fn follow(&mut self, from: &str, to: &str) {
        for i in self.imports.values_mut() {
            if i.page == from {
                i.page = to.to_string();
            } else if let Some(rest) = i.page.strip_prefix(&format!("{from}/")) {
                i.page = format!("{to}/{rest}");
            }
        }
    }
}

/// More than a third of a page went in one save, or every word of a small one: select all and one key is enough. Keep
/// what was there, even if a version was kept a minute ago.
fn much_less(before: &str, after: &str) -> bool {
    let (was, is) = (before.len(), after.len());
    (was > is + 200 && history::a_third_less(was, is)) || (after.trim().is_empty() && !before.trim().is_empty())
}

/// Copy a file or a folder. Hidden names (history, temporary files) stay behind unless the folder itself is one.
pub(crate) fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_file() {
        return fs::copy(from, to).map(|_| ());
    }
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)?.flatten() {
        if e.file_name().to_string_lossy().starts_with('.') || e.file_type()?.is_symlink() {
            continue;
        }
        copy_tree(&e.path(), &to.join(e.file_name()))?;
    }
    Ok(())
}
