//! Pictures, videos and drawings inside a page folder. Big files arrive in pieces into `files/.part-*`
//! and get their real name only when complete, so a cancelled or broken copy never looks like a file.

use crate::error::{Result, StoreError};
use crate::files;
use crate::history;
use crate::kinds;
use crate::names::*;
use crate::store::{Store, FILES_DIR};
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

fn wanted(name: &str) -> Result<(String, String)> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let (stem, ext) = split_ext(base);
    if kinds::of(base).is_none() {
        let e = if ext.is_empty() { "This file".to_string() } else { format!("{} files", ext.to_ascii_lowercase()) };
        return Err(StoreError::bad(format!("{e} can’t be added to a page.")));
    }
    Ok((clean_name(stem), ext.to_ascii_lowercase()))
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
    pub fn write_file(&self, page: &str, name: &str, bytes: &[u8], replace: bool) -> Result<FileInfo> {
        let _one = self.hold();
        let dir = self.files_dir(page)?;
        let (stem, ext) = wanted(name)?;
        fs::create_dir_all(&dir)?;
        let file = if replace { format!("{stem}{ext}") } else { free_name(&dir, &stem, &ext, None) };
        let p = dir.join(&file);
        if replace && p.is_file() && kinds::of(&file).is_some_and(|k| k.0 == "drawing") {
            let past = self.page_path(page)?.join(history::DIR).join(FILES_DIR).join(&file);
            history::keep(&p, &past, false)?;
        }
        files::write_atomic(&p, bytes)?;
        self.info(page, &file)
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
        let name = free_name(&dir, stem, ext, None);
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
