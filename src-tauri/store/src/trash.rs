//! `.trash/`: deleted things keep the names the first app gave them (`20261228-101530 Name`),
//! with a small `.origin.json` beside each that says where it came from.

use crate::error::{Result, StoreError};
use crate::files;
use crate::history;
use crate::kinds;
use crate::meta::{self, Card};
use crate::names::*;
use crate::store::{dirs, is_page, pages_of, Store, FILES_DIR, PAGE_FILE};
use crate::time;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DIR: &str = ".trash";
const ORIGIN: &str = ".origin.json";
const HISTORY: &str = ".history";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Origin {
    v: u32,
    from: String,
    at: u64,
    #[serde(default)]
    card: Card,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: String,
    pub title: String,
    /// `notebook`, `section`, `page`, or `file` for one picture, video or sound of a page.
    pub kind: String,
    /// Where it was. Empty for things the first app deleted, which did not write it down.
    pub from: String,
    /// Milliseconds. 0 when unknown: then `id` starts with the local time as `YYYYMMDD-HHMMSS`.
    pub at: u64,
}

/// What is inside something in the trash, to look at before it comes back or goes for good.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashLook {
    /// The words of a page. None for everything else, or when they can't be read.
    pub text: Option<String>,
    pub format: String,
    /// The pages of a section, or `Section / Page` for a notebook: the first 200.
    pub pages: Vec<String>,
    pub page_count: usize,
    /// Pictures, videos and other files of the page or pages.
    pub files: usize,
    pub size: u64,
}

/// Files on the pages, and bytes of everything.
fn weigh(p: &Path, in_files: bool, look: &mut TrashLook) {
    let Ok(m) = p.symlink_metadata() else { return };
    if m.is_dir() {
        let name = p.file_name().unwrap_or_default();
        let files = name == FILES_DIR;
        for e in fs::read_dir(p).into_iter().flatten().flatten() {
            weigh(&e.path(), files, look);
        }
    } else {
        look.size += m.len();
        look.files += in_files as usize;
    }
}

fn with(p: &Path, suffix: &str) -> PathBuf {
    let mut n = p.file_name().unwrap_or_default().to_os_string();
    n.push(suffix);
    p.with_file_name(n)
}

fn plain_title(id: &str) -> String {
    let b = id.as_bytes();
    let stamped = b.len() > 16 && b[8] == b'-' && b[..8].iter().chain(&b[9..15]).all(u8::is_ascii_digit) && b[15] == b' ';
    if stamped { id[16..].to_string() } else { id.to_string() }
}

/// `Notebook/Section/Page/files/film.mp4`: the page, and the name of the file.
fn file_in(from: &str) -> Option<(&str, &str)> {
    let (page, name) = from.rsplit_once(&format!("/{FILES_DIR}/"))?;
    (parts(page).ok()?.len() == 3 && check_file_name(name).is_ok() && !name.contains('/')).then_some((page, name))
}

fn guess(p: &Path) -> &'static str {
    if is_page(p) {
        "page"
    } else if p.is_file() {
        "file"
    } else if dirs(p).iter().any(|d| !is_page(&p.join(d))) {
        "notebook"
    } else {
        "section"
    }
}

impl Store {
    fn bin(&self) -> PathBuf {
        self.root().join(DIR)
    }

    fn trashed(&self, id: &str) -> Result<PathBuf> {
        check_file_name(id)?;
        let p = self.bin().join(id);
        if p.symlink_metadata().is_err() {
            return Err(StoreError::missing("That is no longer in the trash."));
        }
        Ok(p)
    }

    /// A picture, video or sound in the trash, only to look at: one of a page's files, or without `name` the thing itself.
    pub fn trash_file_path(&self, id: &str, name: Option<&str>) -> Result<PathBuf> {
        let mut p = self.trashed(id)?;
        if let Some(n) = name {
            check_file_name(n)?;
            p = p.join(FILES_DIR).join(n);
        }
        let shown = p.file_name().and_then(|n| n.to_str()).is_some_and(|n| kinds::of(n).is_some());
        match p.symlink_metadata() {
            Ok(m) if m.is_file() && shown => Ok(p),
            _ => Err(StoreError::missing("That is no longer in the trash.")),
        }
    }

    pub fn trash(&self, r: &str) -> Result<TrashItem> {
        let _one = self.hold();
        let from = self.path(r)?;
        if !from.exists() {
            return Err(StoreError::missing(format!("“{}” is no longer there.", last_of(r))));
        }
        let bin = self.bin();
        fs::create_dir_all(&bin)?;
        let at = files::now_ms();
        let name = last_of(r).to_string();
        let (stem, ext) = if from.is_file() { split_ext(&name) } else { (name.as_str(), "") };
        let id = free_name(&bin, &format!("{} {stem}", &time::stamp(at)[..15]), ext, None);
        let to = bin.join(&id);
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load(&dir);
        let (card, _) = m.take(&name);
        // The note of where it came from is written first: a crash in between leaves the page where it was.
        let origin = Origin { v: 1, from: r.to_string(), at, card };
        files::write_atomic(&with(&to, ORIGIN), serde_json::to_string_pretty(&origin).unwrap_or_default().as_bytes())?;
        if let Err(e) = files::rename_retry(&from, &to) {
            let _ = fs::remove_file(with(&to, ORIGIN));
            return Err(e.into());
        }
        self.drop_imports(r, &to);
        if to.is_file() {
            history::merge(&dir.join(history::DIR).join(&name), &with(&to, HISTORY));
        }
        if dir.join(meta::FILE).exists() {
            let _ = meta::save(&dir, &mut m); // the page has moved; an old line about it does no harm
        }
        self.describe_trash(&to)
    }

    /// Move one of a page's files to the trash. The page itself is not changed, so the app asks first when the file
    /// is still on it.
    pub fn trash_file(&self, page: &str, name: &str) -> Result<TrashItem> {
        let _one = self.hold();
        let from = self.file_path(page, name)?;
        let bin = self.bin();
        fs::create_dir_all(&bin)?;
        let at = files::now_ms();
        let (stem, ext) = split_ext(name);
        let to = bin.join(free_name(&bin, &format!("{} {stem}", &time::stamp(at)[..15]), ext, None));
        let origin = Origin { v: 1, from: format!("{page}/{FILES_DIR}/{name}"), at, card: Card::default() };
        files::write_atomic(&with(&to, ORIGIN), serde_json::to_string_pretty(&origin).unwrap_or_default().as_bytes())?;
        if let Err(e) = files::rename_retry(&from, &to) {
            let _ = fs::remove_file(with(&to, ORIGIN));
            return Err(e.into());
        }
        self.describe_trash(&to)
    }

    fn describe_trash(&self, p: &Path) -> Result<TrashItem> {
        let id = p.file_name().unwrap_or_default().to_string_lossy().to_string();
        let o: Option<Origin> = fs::read(with(p, ORIGIN)).ok().and_then(|b| serde_json::from_slice(&b).ok());
        let o = o.filter(|o| parts(&o.from).is_ok() || file_in(&o.from).is_some());
        let kind = match &o {
            Some(o) if file_in(&o.from).is_some() => "file",
            Some(o) => ["notebook", "section", "page"][parts(&o.from)?.len() - 1],
            None => guess(p),
        };
        let name = o.as_ref().map(|o| last_of(&o.from).to_string()).unwrap_or_else(|| plain_title(&id));
        let stem = if p.is_file() && kind != "file" { split_ext(&name).0.to_string() } else { name };
        Ok(TrashItem {
            title: o.as_ref().and_then(|o| o.card.title.clone()).unwrap_or(stem),
            kind: kind.into(),
            from: o.as_ref().map(|o| o.from.clone()).unwrap_or_default(),
            at: o.map(|o| o.at).unwrap_or(0),
            id,
        })
    }

    pub fn trash_list(&self) -> Vec<TrashItem> {
        let mut v: Vec<TrashItem> = fs::read_dir(self.bin())
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| {
                let n = e.file_name().to_string_lossy().to_string();
                !n.starts_with('.') && !n.ends_with(ORIGIN) && !n.ends_with(HISTORY)
            })
            .filter_map(|e| self.describe_trash(&e.path()).ok())
            .collect();
        v.sort_by(|a, b| b.id.cmp(&a.id));
        v
    }

    /// Look at something without bringing it back.
    pub fn trash_look(&self, id: &str) -> Result<TrashLook> {
        let p = self.trashed(id)?;
        let item = self.describe_trash(&p)?;
        let mut look = TrashLook::default();
        weigh(&p, false, &mut look);
        match item.kind.as_str() {
            "page" => {
                let f = if p.is_dir() { p.join(PAGE_FILE) } else { p.clone() };
                look.format = if p.is_dir() { "md" } else { "txt" }.into();
                look.text = fs::read(f).ok().map(|b| files::decode(&b).0);
            }
            "section" => look.pages = pages_of("", &p).into_iter().map(|x| x.0.title).collect(),
            "notebook" => {
                let m = meta::load(&p);
                for s in dirs(&p).into_iter().filter(|d| !is_page(&p.join(d))) {
                    let title = m.title(&s, &s);
                    look.pages.extend(pages_of("", &p.join(&s)).into_iter().map(|x| format!("{title} / {}", x.0.title)));
                }
            }
            _ => look.files = 1,
        }
        look.page_count = look.pages.len();
        look.pages.truncate(200);
        Ok(look)
    }

    /// Put something back where it was, making the notebook or section again if it is gone. Never replaces anything.
    pub fn trash_restore(&self, id: &str) -> Result<String> {
        let _one = self.hold();
        let p = self.trashed(id)?;
        let item = self.describe_trash(&p)?;
        if item.kind == "file" {
            return self.restore_file(&p, &item.from);
        }
        let name = if item.from.is_empty() { plain_title(id) } else { last_of(&item.from).to_string() };
        let parent = match item.kind.as_str() {
            "notebook" => String::new(),
            _ if !item.from.is_empty() => parent_of(&item.from).to_string(),
            "section" => "Restored".into(),
            _ => "Restored/Pages".into(),
        };
        let dir = self.dir_of(&parent)?;
        fs::create_dir_all(&dir)?;
        let (stem, ext) = if p.is_file() { split_ext(&name) } else { (name.as_str(), "") };
        let free = free_name(&dir, stem, ext, None);
        files::rename_retry(&p, &dir.join(&free))?;
        history::merge(&with(&p, HISTORY), &dir.join(history::DIR).join(&free));
        let origin: Option<Origin> = fs::read(with(&p, ORIGIN)).ok().and_then(|b| serde_json::from_slice(&b).ok());
        if let Some(o) = origin {
            let mut m = meta::load(&dir);
            m.put(&free, o.card);
            if !m.is_empty() {
                let _ = meta::save(&dir, &mut m);
            }
        }
        let _ = fs::remove_file(with(&p, ORIGIN));
        Ok(join_ref(&parent, &free))
    }

    /// A file goes back to its page. Gives the page. When the name is taken by now it gets a number, and nothing is replaced.
    fn restore_file(&self, p: &Path, from: &str) -> Result<String> {
        let gone = || StoreError::missing("The page this file belongs to is gone. Put the page back first.");
        let (page, name) = file_in(from).ok_or_else(gone)?;
        let dir = self.page_path(page).ok().filter(|d| d.is_dir()).ok_or_else(gone)?.join(FILES_DIR);
        fs::create_dir_all(&dir)?;
        let (stem, ext) = split_ext(name);
        files::rename_retry(p, &dir.join(free_name(&dir, stem, ext, None)))?;
        let _ = fs::remove_file(with(p, ORIGIN));
        Ok(page.to_string())
    }

    /// Delete for good. The app asks first, every time.
    pub fn trash_delete(&self, id: &str) -> Result<()> {
        let _one = self.hold();
        let p = self.trashed(id)?;
        if p.is_dir() { fs::remove_dir_all(&p)? } else { fs::remove_file(&p)? }
        let _ = fs::remove_file(with(&p, ORIGIN));
        let _ = fs::remove_dir_all(with(&p, HISTORY));
        Ok(())
    }
}
