//! `.trash/`: deleted things keep the names the first app gave them (`20261228-101530 Name`),
//! with a small `.origin.json` beside each that says where it came from.

use crate::error::{Result, StoreError};
use crate::files;
use crate::history;
use crate::kinds;
use crate::meta::{self, Card};
use crate::names::*;
use crate::store::{dirs, is_page, pages_of, sections_of, Store, FILES_DIR, PAGE_FILE};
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
    /// Where it was. Follows when that place gets another name.
    from: String,
    at: u64,
    #[serde(default)]
    card: Card,
    /// For one file of a page: the id of that page, which stays the same when the page is renamed or moved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    page: Option<String>,
}

/// What was written down when it was deleted. None when the first app deleted it. An error when the note is there
/// but can't be read just now: that is not the same as none.
fn origin(p: &Path, patience: u64) -> Result<Option<Origin>> {
    match files::read_patient(&with(p, ORIGIN), patience) {
        Ok(b) => Ok(serde_json::from_slice(&b).ok()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// The earlier versions of a plain page or a drawing lie beside it, as `<name>.history`. A page can be called that, too.
pub(crate) fn past(p: &Path) -> Option<PathBuf> {
    let h = with(p, HISTORY);
    (!p.is_dir() && h.is_dir() && !with(&h, ORIGIN).exists() && !is_page(&h)).then_some(h)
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

    /// A free name in the trash, also for what lies beside it.
    fn free_id(&self, at: u64, stem: &str, ext: &str) -> String {
        let bin = self.bin();
        let mut n = 1;
        loop {
            let more = if n == 1 { String::new() } else { format!(" ({n})") };
            let id = format!("{} {stem}{more}{ext}", &time::stamp(at)[..15]);
            let p = bin.join(&id);
            if [p.clone(), with(&p, ORIGIN), with(&p, HISTORY)].iter().all(|x| x.symlink_metadata().is_err()) {
                return id;
            }
            n += 1;
        }
    }

    /// A notebook or section has another name or place now. What was deleted from it finds its way back there.
    /// Files of a page find their page by its id, so a renamed page needs no look at everything in the trash.
    pub(crate) fn follow_in_trash(&self, from: &str, to: &str) {
        if from == to || from.split('/').count() > 2 {
            return;
        }
        for e in fs::read_dir(self.bin()).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let Some(id) = name.strip_suffix(ORIGIN) else { continue };
            let p = self.bin().join(id);
            let Ok(Some(mut o)) = origin(&p, files::SHORT) else { continue };
            // What was itself deleted keeps its own name.
            if let Some(rest) = o.from.strip_prefix(from).filter(|x| x.starts_with('/')) {
                o.from = format!("{to}{rest}");
                let _ = files::write_atomic(&e.path(), serde_json::to_string_pretty(&o).unwrap_or_default().as_bytes());
            }
        }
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
        let to = bin.join(self.free_id(at, stem, ext));
        let dir = self.dir_of(parent_of(r))?;
        let mut m = meta::load_to_change(&dir)?;
        let (card, _) = m.take(&name);
        // The note of where it came from is written first: a crash in between leaves the page where it was.
        let origin = Origin { v: 1, from: r.to_string(), at, card, page: None };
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
        let to = bin.join(self.free_id(at, stem, ext));
        let id = self.ensure_id(page).ok();
        let origin = Origin { v: 1, from: format!("{page}/{FILES_DIR}/{name}"), at, card: Card::default(), page: id };
        files::write_atomic(&with(&to, ORIGIN), serde_json::to_string_pretty(&origin).unwrap_or_default().as_bytes())?;
        if let Err(e) = files::rename_retry(&from, &to) {
            let _ = fs::remove_file(with(&to, ORIGIN));
            return Err(e.into());
        }
        history::merge(&self.past_of(page, name)?, &with(&to, HISTORY));
        self.describe_trash(&to)
    }

    /// The notes about files of pages with such names, as (note, name of the file, the file in the trash), the last
    /// deleted first.
    fn files_in_trash(&self, such: impl Fn(&str) -> bool) -> Vec<(Origin, String, PathBuf)> {
        let mut v = vec![];
        for e in fs::read_dir(self.bin()).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let Some(p) = name.strip_suffix(ORIGIN).filter(|id| such(id)).map(|id| self.bin().join(id)).filter(|p| p.is_file()) else { continue };
            let Ok(Some(o)) = origin(&p, files::SHORT) else { continue };
            if let Some((_, file)) = file_in(&o.from).map(|(a, b)| (a.to_string(), b.to_string())) {
                v.push((o, file, p));
            }
        }
        v.sort_by(|a, b| b.2.cmp(&a.2));
        v
    }

    /// The drawings of this page that are in the trash, as (name, the file there), the last deleted first.
    pub(crate) fn drawings_in_trash(&self, page: &str) -> Vec<(String, PathBuf)> {
        let id = self.dir_of(parent_of(page)).ok().and_then(|d| meta::load(&d).ids.get(last_of(page)).cloned()).or_else(|| self.id_from_trash(page));
        let here = |o: &Origin| if o.page.is_some() { o.page == id } else { file_in(&o.from).is_some_and(|f| f.0 == page) };
        self.files_in_trash(|n| kinds::of(n).is_some_and(|k| k.0 == "drawing")).into_iter().filter(|(o, ..)| here(o)).map(|(_, name, p)| (name, p)).collect()
    }

    /// The list that knew the id of the page at `page` is gone or damaged. What was deleted from that page knows it
    /// still. Not when another page has that id, here or in the trash.
    pub(crate) fn id_from_trash(&self, page: &str) -> Option<String> {
        let ids: Vec<String> = self.files_in_trash(|_| true).into_iter().filter(|(o, ..)| file_in(&o.from).is_some_and(|f| f.0 == page)).filter_map(|(o, ..)| o.page).collect();
        ids.into_iter().find(|id| self.page_with(id, page).is_none() && !self.trash_has(id))
    }

    /// Is the page with this id in the trash, by itself or in its section or notebook?
    fn trash_has(&self, id: &str) -> bool {
        let bin = self.bin();
        let knows = |d: &Path| meta::load(d).ids.values().any(|i| i == id);
        fs::read_dir(&bin).into_iter().flatten().flatten().any(|e| {
            let p = e.path();
            let own = || origin(&p, files::SHORT).ok().flatten().is_some_and(|o| o.card.id.as_deref() == Some(id));
            own() || (p.is_dir() && !is_page(&p) && (knows(&p) || dirs(&p).iter().any(|s| knows(&p.join(s)))))
        })
    }

    fn describe_trash(&self, p: &Path) -> Result<TrashItem> {
        let id = p.file_name().unwrap_or_default().to_string_lossy().to_string();
        let o = origin(p, files::SHORT).unwrap_or(None);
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
        let bin = self.bin();
        let mut v: Vec<TrashItem> = fs::read_dir(&bin)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| {
                // What lies beside a deleted thing is not a thing of its own. A page called `Browser.history` is.
                let n = e.file_name().to_string_lossy().to_string();
                let note = n.ends_with(ORIGIN) && e.path().is_file();
                let versions = n.strip_suffix(HISTORY).is_some_and(|b| past(&bin.join(b)).is_some_and(|h| h == e.path()));
                !n.starts_with('.') && !note && !versions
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
        let note = origin(&p, files::LONG)?;
        let item = self.describe_trash(&p)?;
        if item.kind == "file" {
            return self.restore_file(&p, &item.from, note.and_then(|o| o.page));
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
        let mut m = meta::load_to_change(&dir)?;
        let (stem, ext) = if p.is_file() { split_ext(&name) } else { (name.as_str(), "") };
        let free = free_name(&dir, stem, ext, None);
        let versions = past(&p);
        files::rename_retry(&p, &dir.join(&free))?;
        if let Some(h) = versions {
            history::merge(&h, &dir.join(history::DIR).join(&free));
        }
        if let Some(o) = note {
            m.put(&free, o.card);
            if !m.is_empty() {
                let _ = meta::save(&dir, &mut m);
            }
        }
        let _ = fs::remove_file(with(&p, ORIGIN));
        Ok(join_ref(&parent, &free))
    }

    /// The page with this id. More than one can have it, after a backup came back beside the notebook it was made
    /// from: then the one at `at` is meant.
    fn page_with(&self, id: &str, at: &str) -> Option<String> {
        let has = |r: &str| self.page_path(r).is_ok() && self.dir_of(parent_of(r)).is_ok_and(|d| meta::load(&d).ids.get(last_of(r)).is_some_and(|i| i == id));
        if has(at) {
            return Some(at.to_string());
        }
        for (_, nb, _, sections) in sections_of(self.root()) {
            for s in sections {
                let section = join_ref(&nb, &s.name);
                let there = meta::load(&self.root().join(&nb).join(&s.name)).ids.into_iter().filter(|(_, i)| i == id).map(|(n, _)| join_ref(&section, &n)).find(|r| self.page_path(r).is_ok());
                if there.is_some() {
                    return there;
                }
            }
        }
        None
    }

    /// Why a file can't go back, and what to do.
    fn no_page(&self, id: Option<&str>, page: &str) -> StoreError {
        let there = self.trash_list().into_iter().filter(|i| i.kind != "file").find(|i| {
            let same = id.is_some() && origin(&self.bin().join(&i.id), files::SHORT).ok().flatten().is_some_and(|o| o.card.id.as_deref() == id);
            same || page == i.from || page.starts_with(&format!("{}/", i.from))
        });
        StoreError::missing(match there {
            Some(i) => format!("The page this file belongs to is in the trash too. Put back “{}” first.", i.title),
            None => "The page this file belongs to is gone. The file stays in the trash.".into(),
        })
    }

    /// A file goes back to its page, wherever that is now. Gives the page. When the name is taken by now it gets a
    /// number, and nothing is replaced.
    fn restore_file(&self, p: &Path, from: &str, id: Option<String>) -> Result<String> {
        let (old, name) = file_in(from).ok_or_else(|| self.no_page(None, from))?;
        let page = match &id {
            Some(id) => match self.page_with(id, old) {
                // Never another page that has the old name now. One without an id gets it back, when nobody else has it.
                None if self.page_path(old).is_ok() => (self.ensure_id(old)? == *id).then(|| old.to_string()),
                found => found,
            },
            None => Some(old.to_string()),
        };
        let page = page.ok_or_else(|| self.no_page(id.as_deref(), old))?;
        let dir = self.page_path(&page).ok().filter(|d| d.is_dir()).ok_or_else(|| self.no_page(id.as_deref(), old))?.join(FILES_DIR);
        fs::create_dir_all(&dir)?;
        let (stem, ext) = split_ext(name);
        let (free, versions) = (free_name(&dir, stem, ext, None), past(p));
        files::rename_retry(p, &dir.join(&free))?;
        if let Some(h) = versions {
            history::merge(&h, &self.past_of(&page, &free)?);
        }
        let _ = fs::remove_file(with(p, ORIGIN));
        Ok(page)
    }

    /// Delete for good. The app asks first, every time.
    pub fn trash_delete(&self, id: &str) -> Result<()> {
        let _one = self.hold();
        let p = self.trashed(id)?;
        let versions = past(&p);
        if p.is_dir() { fs::remove_dir_all(&p)? } else { fs::remove_file(&p)? }
        let _ = fs::remove_file(with(&p, ORIGIN));
        if let Some(h) = versions {
            let _ = fs::remove_dir_all(h);
        }
        Ok(())
    }
}
