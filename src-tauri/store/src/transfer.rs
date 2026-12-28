//! Pictures, videos and drawings inside a page folder. Big files arrive in pieces into `files/.part-*`
//! and get their real name only when complete, so a cancelled or broken copy never looks like a file.

use crate::error::{Result, StoreError};
use crate::files;
use crate::history::{self, Version};
use crate::kinds;
use crate::names::*;
use crate::store::{Store, FILES_DIR};
use crate::time;
use crate::trash;
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

pub struct Import {
    pub(crate) page: String,
    part: String,
    name: String,
    written: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub name: String,
    pub size: u64,
    /// `image`, `video`, `audio`, `model`, `drawing` or `text`.
    pub kind: String,
    pub mime: String,
}

fn known(name: &str) -> Result<()> {
    if kinds::of(name).is_some() {
        return Ok(());
    }
    let ext = split_ext(name).1;
    let e = if ext.is_empty() { "This file".to_string() } else { format!("{} files", ext.to_ascii_lowercase()) };
    Err(StoreError::bad(format!("{e} can’t be added to a page.")))
}

/// A tidy name for something new, made from any name.
fn wanted(name: &str) -> Result<(String, String)> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    known(base)?;
    let (stem, ext) = split_ext(base);
    Ok((clean_name(stem), ext.to_ascii_lowercase()))
}

/// A drawing that a page has no more, and its id in the trash when it is there.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct GoneDrawing {
    pub name: String,
    pub trash: Option<String>,
}

/// A fifth of a drawing went in one save, or everything in it. What was there stays, however new it is.
fn lost_a_part(old: &[u8], new: &[u8]) -> bool {
    (old.len() > new.len() + 40 && new.len() * 5 < old.len() * 4) || (history::blank(new) && !history::blank(old))
}

impl Store {
    pub(crate) fn files_dir(&self, page: &str) -> Result<PathBuf> {
        let p = self.page_path(page)?;
        if p.is_file() {
            return Err(StoreError::PlainPage { message: "A plain text page can’t hold pictures, videos or drawings.".into() });
        }
        let d = p.join(FILES_DIR);
        if d.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) {
            return Err(StoreError::bad("That folder is a link to somewhere else, so it was not opened."));
        }
        Ok(d)
    }

    /// Where one of a page's files is. Used by the media address, so it refuses everything else.
    pub fn file_path(&self, page: &str, name: &str) -> Result<PathBuf> {
        check_file_name(name)?;
        if kinds::of(name).is_none() {
            return Err(StoreError::bad("That is not a file a page can show."));
        }
        let p = self.files_dir(page)?.join(name);
        match p.symlink_metadata() {
            Ok(m) if m.is_file() => Ok(p),
            _ => Err(StoreError::missing(format!("“{name}” is missing from this page."))),
        }
    }

    fn info(&self, page: &str, name: &str) -> Result<FileInfo> {
        let (kind, mime) = kinds::of(name).unwrap_or(("text", "application/octet-stream"));
        let size = fs::metadata(self.files_dir(page)?.join(name))?.len();
        Ok(FileInfo { name: name.into(), size, kind: kind.into(), mime: mime.into() })
    }

    pub fn files(&self, page: &str) -> Result<Vec<FileInfo>> {
        let mut v = vec![];
        for e in fs::read_dir(self.files_dir(page)?).into_iter().flatten().flatten() {
            if let Ok(n) = e.file_name().into_string() {
                if e.path().is_file() && check_file_name(&n).is_ok() && kinds::of(&n).is_some() {
                    v.push(self.info(page, &n)?);
                }
            }
        }
        v.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(v)
    }

    /// Write a small file whole: a drawing, a preview picture, a captured frame. With `replace` it takes the
    /// place of the file of that name and, for drawings, the old one goes to history. Without, it gets a free name.
    ///
    /// A name to replace is meant to the letter. Tidying it could make it the name of another file: two long names
    /// that differ only at the end, such as `… (2).ink.json`, would both be cut to the same one.
    pub fn write_file(&self, page: &str, name: &str, bytes: &[u8], replace: bool) -> Result<FileInfo> {
        self.write_file_keeping(page, name, bytes, replace, false)
    }

    /// The same. With `keep` the old one of a drawing goes to history no matter what.
    pub fn write_file_keeping(&self, page: &str, name: &str, bytes: &[u8], replace: bool, keep: bool) -> Result<FileInfo> {
        let _one = self.hold();
        let dir = self.files_dir(page)?;
        let file = if replace {
            check_file_name(name)?;
            known(name)?;
            name.to_string()
        } else {
            let (stem, ext) = wanted(name)?;
            self.free_file(page, &dir, &stem, &ext)?
        };
        fs::create_dir_all(&dir)?;
        let p = dir.join(&file);
        if replace && kinds::of(&file).is_some_and(|k| k.0 == "drawing") {
            match files::read_patient(&p, files::LONG) {
                // Emptied, or most of it gone at once: what was there stays, however new it is.
                Ok(old) => history::keep(&p, &self.past_of(page, &file)?, keep || lost_a_part(&old, bytes))?,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
        files::write_atomic(&p, bytes)?;
        self.info(page, &file)
    }

    /// Where the earlier versions of one of a page's drawings are.
    pub(crate) fn past_of(&self, page: &str, name: &str) -> Result<PathBuf> {
        check_file_name(name)?;
        Ok(self.page_path(page)?.join(history::DIR).join(FILES_DIR).join(name))
    }

    /// The same, or in the trash, where they are together with the drawing.
    fn past_now(&self, page: &str, name: &str) -> Result<PathBuf> {
        let own = self.past_of(page, name)?;
        if own.is_dir() || self.file_path(page, name).is_ok() {
            return Ok(own);
        }
        Ok(self.drawings_in_trash(page).into_iter().filter(|d| d.0 == name).find_map(|d| trash::past(&d.1)).unwrap_or(own))
    }

    /// A free name for something new. Never that of a drawing whose earlier versions are still here: they are not its own.
    fn free_file(&self, page: &str, dir: &Path, stem: &str, ext: &str) -> Result<String> {
        let mut n = 1;
        loop {
            let name = if n == 1 { format!("{stem}{ext}") } else { format!("{stem} ({n}){ext}") };
            if dir.join(&name).symlink_metadata().is_err() && !self.past_of(page, &name)?.exists() {
                return Ok(name);
            }
            n += 1;
        }
    }

    /// Drawings this page had and has no more: their earlier versions are still here, or they are in the trash.
    pub fn gone_drawings(&self, page: &str) -> Result<Vec<GoneDrawing>> {
        let files = self.files_dir(page)?;
        let past = self.page_path(page)?.join(history::DIR).join(FILES_DIR);
        let mut v: Vec<GoneDrawing> = self.drawings_in_trash(page).into_iter().map(|(name, p)| GoneDrawing { name, trash: Some(p.file_name().unwrap_or_default().to_string_lossy().into()) }).collect();
        for e in fs::read_dir(&past).into_iter().flatten().flatten().filter(|e| !history::list(&e.path()).is_empty()) {
            v.extend(e.file_name().into_string().ok().filter(|n| check_file_name(n).is_ok()).map(|name| GoneDrawing { name, trash: None }));
        }
        v.retain(|d| !files.join(&d.name).exists());
        v.sort_by(|a, b| a.name.cmp(&b.name)); // of the same name the one that was deleted last
        v.dedup_by(|b, a| a.name == b.name);
        Ok(v)
    }

    /// The earlier versions of a drawing, newest first. The drawing itself may be gone from the page.
    pub fn file_history(&self, page: &str, name: &str) -> Result<Vec<Version>> {
        Ok(history::list(&self.past_now(page, name)?))
    }

    /// One of them, as text. Drawings are text.
    pub fn file_history_read(&self, page: &str, name: &str, id: &str) -> Result<String> {
        if time::parse(id).is_none() || !kinds::of(name).is_some_and(|k| k.0 == "drawing") {
            return Err(StoreError::bad("That is not a saved version."));
        }
        check_file_name(id)?;
        Ok(files::decode(&files::read_patient(&self.past_now(page, name)?.join(id), files::LONG)?).0)
    }

    /// Bring one of them back. What is there now becomes a version first, whatever its age. Gives the id of that one,
    /// for the way back, or nothing when the drawing was gone.
    pub fn file_restore(&self, page: &str, name: &str, id: &str) -> Result<Option<String>> {
        let old = self.file_history_read(page, name, id)?;
        let _one = self.hold();
        let (p, past) = (self.files_dir(page)?.join(name), self.past_of(page, name)?);
        // They were in the trash with the drawing. It stays there; they belong to what is on the page now.
        let away = self.past_now(page, name)?;
        if away != past {
            history::merge(&away, &past);
        }
        let was = match files::read_patient(&p, files::LONG) {
            Ok(_) => {
                history::keep(&p, &past, true)?;
                history::list(&past).first().map(|v| v.id.clone())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.into()),
        };
        fs::create_dir_all(self.files_dir(page)?)?;
        files::write_atomic(&p, old.as_bytes())?;
        Ok(was)
    }

    /// Add to the end of a sound while it is being recorded, so that a crash keeps everything up to the last piece.
    /// `at` is how long the file is now. A piece that does not fit on the disk is taken back whole.
    pub fn append_file(&self, page: &str, name: &str, at: u64, bytes: &[u8]) -> Result<FileInfo> {
        let _one = self.hold();
        let mut f = self.recording(page, name)?;
        if f.seek(SeekFrom::End(0))? != at {
            return Err(StoreError::io("A piece of the recording arrived out of order."));
        }
        if let Err(e) = files::put(&mut f, bytes) {
            let _ = f.set_len(at);
            return Err(e.into());
        }
        f.sync_data()?;
        self.info(page, name)
    }

    /// Write over a few bytes in the middle: the length of a recording, which is only known when it ends. The room
    /// for it was left at the start, so nothing else moves.
    pub fn fill_file(&self, page: &str, name: &str, at: u64, bytes: &[u8]) -> Result<FileInfo> {
        let _one = self.hold();
        let mut f = self.recording(page, name)?;
        if bytes.len() > 64 || at + bytes.len() as u64 > f.metadata()?.len() {
            return Err(StoreError::bad("That is not inside the recording."));
        }
        f.seek(SeekFrom::Start(at))?;
        files::put(&mut f, bytes)?;
        f.sync_data()?;
        self.info(page, name)
    }

    fn recording(&self, page: &str, name: &str) -> Result<fs::File> {
        let p = self.file_path(page, name)?;
        if !kinds::of(name).is_some_and(|k| matches!(k.0, "audio" | "video")) {
            return Err(StoreError::bad("Only a recording can grow."));
        }
        Ok(OpenOptions::new().write(true).open(&p)?)
    }

    pub fn import_begin(&mut self, page: &str, name: &str) -> Result<String> {
        let dir = self.files_dir(page)?;
        let (stem, ext) = wanted(name)?;
        fs::create_dir_all(&dir)?;
        files::sweep_temps(&dir);
        let id = files::unique();
        let part = format!(".part-{id}");
        OpenOptions::new().write(true).create_new(true).open(dir.join(&part))?;
        self.imports.insert(id.clone(), Import { page: page.into(), part, name: format!("{stem}{ext}"), written: 0 });
        Ok(id)
    }

    fn import(&self, id: &str) -> Result<(PathBuf, &Import)> {
        let i = self.imports.get(id).ok_or(StoreError::Cancelled { message: "The copy was cancelled.".into() })?;
        Ok((self.files_dir(&i.page)?.join(&i.part), i))
    }

    pub fn import_chunk(&mut self, id: &str, offset: u64, bytes: &[u8]) -> Result<u64> {
        let (p, i) = self.import(id)?;
        if offset != i.written {
            return Err(StoreError::io("A piece of the file arrived out of order."));
        }
        let mut f = OpenOptions::new().append(true).open(p)?;
        files::put(&mut f, bytes)?;
        let i = self.imports.get_mut(id).expect("checked above");
        i.written += bytes.len() as u64;
        Ok(i.written)
    }

    /// Copy the next piece of another page's file into this import: how a picture comes along when it is pasted on
    /// another page. In pieces, so saving never waits for a long film. Gives how much is here now, and how much there is.
    pub fn import_from(&mut self, id: &str, page: &str, name: &str) -> Result<(u64, u64)> {
        const PIECE: u64 = 8 * 1024 * 1024;
        let at = self.import(id)?.1.written;
        let mut f = fs::File::open(self.file_path(page, name)?)?;
        let all = f.metadata()?.len();
        let mut piece = vec![];
        f.seek(SeekFrom::Start(at))?;
        f.take(PIECE).read_to_end(&mut piece)?;
        Ok((self.import_chunk(id, at, &piece)?, all))
    }

    pub fn import_finish(&mut self, id: &str) -> Result<FileInfo> {
        let _one = self.hold();
        let (p, i) = self.import(id)?;
        OpenOptions::new().append(true).open(&p)?.sync_all()?;
        let dir = self.files_dir(&i.page)?;
        let (stem, ext) = split_ext(&i.name);
        let name = self.free_file(&i.page, &dir, stem, ext)?;
        files::rename_retry(&p, &dir.join(&name))?;
        let page = i.page.clone();
        self.imports.remove(id);
        self.info(&page, &name)
    }

    /// The page, or what it is in, went to the trash as `to`. Half a file is of no use there. The next piece finds
    /// its place gone, which ends the copy.
    pub(crate) fn drop_imports(&self, r: &str, to: &Path) {
        for i in self.imports.values() {
            if let Some(rest) = i.page.strip_prefix(r).filter(|x| x.is_empty() || x.starts_with('/')) {
                let _ = fs::remove_file(to.join(rest.trim_start_matches('/')).join(FILES_DIR).join(&i.part));
            }
        }
    }

    pub fn import_cancel(&mut self, id: &str) {
        if let Ok((p, _)) = self.import(id) {
            let _ = fs::remove_file(p);
        }
        self.imports.remove(id);
    }
}
