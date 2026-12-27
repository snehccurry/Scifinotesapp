//! Notebooks, sections and pages.

use crate::error::{Result, StoreError};
use crate::files::{self, created, modified};
use crate::meta::{self, Card, Meta};
use crate::names::*;
use crate::{history, transfer};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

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
}

pub(crate) fn dirs(dir: &Path) -> Vec<String> {
    names(dir, |p| p.is_dir())
}

fn names(dir: &Path, want: impl Fn(&Path) -> bool) -> Vec<String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| !t.is_symlink()) && want(&e.path()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| check_file_name(n).is_ok())
        .collect()
}

pub(crate) fn is_page(p: &Path) -> bool {
    if p.is_dir() { p.join(PAGE_FILE).is_file() } else { p.is_file() && is_plain(&p.to_string_lossy()) }
}

fn sorted(dir: &Path, m: &Meta, mut list: Vec<String>) -> Vec<String> {
    let rank: HashMap<&String, usize> = m.order.iter().enumerate().map(|(i, n)| (n, i)).collect();
    list.sort_by_cached_key(|n| (rank.get(n).copied().unwrap_or(usize::MAX), born(&dir.join(n)), n.clone()));
    list
}

fn born(p: &Path) -> u64 {
    let f = p.join(PAGE_FILE);
    if f.is_file() { created(&f) } else { created(p) }
}

impl Store {
    pub fn open(root: &Path) -> Result<Store> {
        fs::create_dir_all(root)?;
        let root = fs::canonicalize(root)?;
        files::sweep_temps(&root);
        Ok(Store { root, imports: HashMap::new() })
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
        let rm = meta::load(&self.root);
        sorted(&self.root, &rm, dirs(&self.root))
            .into_iter()
            .map(|nb| {
                let np = self.root.join(&nb);
                let nm = meta::load(&np);
                let sections = sorted(&np, &nm, dirs(&np))
                    .into_iter()
                    .map(|s| {
                        let r = join_ref(&nb, &s);
                        SectionNode { title: nm.title(&s, &s), color: nm.colors.get(&s).cloned(), pages: self.pages(&r, &np.join(&s)), r }
                    })
                    .collect();
                NotebookNode { title: rm.title(&nb, &nb), color: rm.colors.get(&nb).cloned(), r: nb, sections }
            })
            .collect()
    }

    fn pages(&self, section: &str, dir: &Path) -> Vec<PageMeta> {
        let m = meta::load(dir);
        sorted(dir, &m, names(dir, is_page)).into_iter().map(|n| Self::describe(section, dir, &m, &n)).collect()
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

    /// The first words of each page of one section, for the page list. Read only when that section is shown.
    pub fn peek(&self, section: &str) -> Result<HashMap<String, String>> {
        use std::io::Read;
        let dir = self.existing(section, 2)?;
        let mut out = HashMap::new();
        for p in self.pages(section, &dir) {
            let mut head = vec![];
            let Ok(f) = fs::File::open(self.text_file(&p.r)?) else { continue };
            if f.take(600).read_to_end(&mut head).is_err() {
                continue;
            }
            while std::str::from_utf8(&head).is_err_and(|e| e.error_len().is_none()) {
                head.pop(); // the read stopped in the middle of a letter
            }
            out.insert(p.r, files::decode(&head).0);
        }
        Ok(out)
    }

    // --------------------------------------------------------------- write ---

    fn add(&self, parent: &str, name: &str, card: Card, at: Option<usize>) -> Result<()> {
        let dir = self.dir_of(parent)?;
        let mut m = meta::load(&dir);
        m.put(name, card);
        if let Some(i) = at {
            // Write down the order people see now, then place the newcomer in it.
            let all = if parent.contains('/') { names(&dir, is_page) } else { dirs(&dir) };
            let mut order = sorted(&dir, &m, all);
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

    fn card(title: &str, stem: &str) -> Card {
        let t = title.trim();
        Card { title: (!t.is_empty() && t != stem && t.chars().count() <= 200).then(|| t.to_string()), ..Default::default() }
    }

    pub fn create_notebook(&self, title: &str) -> Result<String> {
        let name = free_name(&self.root, &clean_name(title), "", None);
        fs::create_dir(self.root.join(&name))?;
        self.add("", &name, Self::card(title, &name), None)?;
        Ok(name)
    }

    pub fn create_section(&self, notebook: &str, title: &str) -> Result<String> {
        let dir = self.existing(notebook, 1)?;
        let name = free_name(&dir, &clean_name(title), "", None);
        fs::create_dir(dir.join(&name))?;
        self.add(notebook, &name, Self::card(title, &name), None)?;
        Ok(join_ref(notebook, &name))
    }

    pub fn create_page(&self, section: &str, title: &str, kind: Kind, text: &str) -> Result<PageMeta> {
        self.create_page_at(section, title, kind, text, None)
    }

    pub(crate) fn create_page_at(&self, section: &str, title: &str, kind: Kind, text: &str, when: Option<SystemTime>) -> Result<PageMeta> {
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
                files::write_atomic_created(&tmp.join(PAGE_FILE), &files::encode(text, shape), when)?;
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
        self.add(section, &name, card, None)?;
        self.page_meta(&join_ref(section, &name))
    }

    /// Save the words of a page. `base` is the `rev` they were read at: if the file has changed since, nothing
    /// is written and the caller gets what is on disk. `keep` puts the replaced version in history no matter what.
    pub fn save_page(&self, r: &str, text: &str, base: Option<&str>, keep: bool) -> Result<Saved> {
        let f = self.text_file(r)?;
        let old = fs::read(&f)?;
        let rev = files::rev(&old);
        let (now, shape) = files::decode(&old);
        let fresh = text.replace("\r\n", "\n").replace('\r', "\n");
        if now == fresh {
            return Ok(Saved { rev, at: modified(&f), changed: false });
        }
        if base.is_some_and(|b| b != rev) {
            return Err(StoreError::Conflict { message: "This page was changed outside the app.".into(), text: now, rev });
        }
        let page = self.page_path(r)?;
        if !old.is_empty() {
            history::keep(&f, &history::dir_for(&page, page.is_file()), keep || !shape.utf8)?;
        }
        let bytes = files::encode(&fresh, files::Shape { utf8: true, ..shape });
        files::write_atomic(&f, &bytes)?;
        Ok(Saved { rev: files::rev(&bytes), at: modified(&f), changed: true })
    }

    pub fn rename(&mut self, r: &str, title: &str) -> Result<Moved> {
        let from = self.path(r)?;
        if !from.exists() {
            return Err(StoreError::missing(format!("“{}” is no longer there.", last_of(r))));
        }
        let parent = parent_of(r).to_string();
        let old = last_of(r).to_string();
        let ext = if from.is_file() { split_ext(&old).1.to_string() } else { String::new() };
        let dir = self.dir_of(&parent)?;
        let stem = clean_name(title);
        let name = if format!("{stem}{ext}") == old { old.clone() } else { free_name(&dir, &stem, &ext, Some(&from)) };
        if name != old {
            files::rename_retry(&from, &dir.join(&name))?;
            if !ext.is_empty() {
                history::merge(&dir.join(history::DIR).join(&old), &dir.join(history::DIR).join(&name));
            }
        }
        let mut m = meta::load(&dir);
        let had = m.titles.contains_key(&old);
        let (mut card, at) = m.take(&old);
        card.title = if clean_name(title) == title.trim() { None } else { Self::card(title, &stem).title };
        let changed = name != old || had || card.title.is_some();
        m.put(&name, card);
        if let Some(i) = at {
            m.order.insert(i, name.clone());
        }
        if changed && (!m.is_empty() || dir.join(meta::FILE).exists()) {
            meta::save(&dir, &mut m)?;
        }
        let to = join_ref(&parent, &name);
        self.follow(r, &to);
        Ok(Moved { from: r.to_string(), to })
    }

    /// Move a page to a section, or a section to a notebook, or change its place in the same one.
    pub fn move_to(&mut self, r: &str, parent: &str, index: Option<usize>) -> Result<Moved> {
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
        let mut m = meta::load(&old_dir);
        let (card, _) = m.take(&old);
        if !same && old_dir.join(meta::FILE).exists() {
            meta::save(&old_dir, &mut m)?;
        }
        self.add(parent, &name, card, index)?;
        let to = join_ref(parent, &name);
        self.follow(r, &to);
        Ok(Moved { from: r.to_string(), to })
    }

    /// A second copy of a page with everything in it, next to the first or in another section.
    pub fn copy_page(&self, r: &str, section: &str) -> Result<PageMeta> {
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
        self.add(section, &name, Card { id: Some(files::unique()), ..Default::default() }, None)?;
        self.page_meta(&join_ref(section, &name))
    }

    pub fn set_order(&self, parent: &str, order: Vec<String>) -> Result<()> {
        for n in &order {
            check_file_name(n)?;
        }
        let dir = self.dir_of(parent)?;
        let mut m = meta::load(&dir);
        m.order = order;
        meta::save(&dir, &mut m)
    }

    /// One of the named colours in the design tokens, or none.
    pub fn set_color(&self, r: &str, color: Option<String>) -> Result<()> {
        if color.as_ref().is_some_and(|c| c.len() > 20 || !c.chars().all(|c| c.is_ascii_lowercase())) {
            return Err(StoreError::bad("That is not one of the colours."));
        }
        self.path(r)?;
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load(&dir);
        match color {
            Some(c) => m.colors.insert(last_of(r).into(), c),
            None => m.colors.remove(last_of(r)),
        };
        meta::save(&dir, &mut m)
    }

    /// Links between pages use this id, so they still work after a page is renamed or moved.
    pub fn ensure_id(&self, r: &str) -> Result<String> {
        self.page_path(r)?;
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load(&dir);
        if let Some(id) = m.ids.get(last_of(r)) {
            return Ok(id.clone());
        }
        let id = files::unique();
        m.ids.insert(last_of(r).into(), id.clone());
        meta::save(&dir, &mut m)?;
        Ok(id)
    }

    /// Give a plain page a folder so it can hold pictures and drawings. The .txt goes to the trash, not away,
    /// and is also the first entry in the new page's history. `md` is its text as Markdown.
    pub fn make_rich(&mut self, r: &str, md: &str) -> Result<PageMeta> {
        let from = self.page_path(r)?;
        if from.is_dir() {
            return self.page_meta(r);
        }
        let section = parent_of(r).to_string();
        let dir = self.existing(&section, 2)?;
        let old = last_of(r).to_string();
        let title = self.page_meta(r)?.title;
        let when = fs::metadata(&from)?.created().ok();
        let tmp = files::temp_beside(&dir.join("x"));
        fs::create_dir(&tmp)?;
        let shape = files::Shape { crlf: false, bom: false, utf8: true };
        files::write_atomic_created(&tmp.join(PAGE_FILE), &files::encode(md, shape), when)?;
        let hist = dir.join(history::DIR).join(&old);
        if hist.is_dir() {
            copy_tree(&hist, &tmp.join(history::DIR))?;
        }
        history::keep(&from, &tmp.join(history::DIR), true)?;
        let name = free_name(&dir, split_ext(&old).0, "", None);
        files::rename_retry(&tmp, &dir.join(&name))?;
        let mut m = meta::load(&dir);
        let (mut card, at) = m.take(&old);
        card.title = (title != name).then_some(title);
        card.id = card.id.or_else(|| Some(files::unique()));
        m.put(&name, card);
        if let Some(i) = at {
            m.order.insert(i, name.clone());
        }
        meta::save(&dir, &mut m)?;
        self.trash(r)?;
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
