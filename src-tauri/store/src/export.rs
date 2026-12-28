//! Copies of notes for other places. The person picks the place in Windows' own dialog, so only the app crate
//! ever hands a path to this file. Nothing in the notes folder is changed, and nothing at the other end is replaced
//! unless the person picked that very file.

use crate::error::{Result, StoreError};
use crate::files;
use crate::kinds;
use crate::names::*;
use crate::store::{is_page, Store, FILES_DIR, PAGE_FILE};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};

/// Hidden names stay behind: history, trash and the app's own notes about order and colours.
fn copy_visible(from: &Path, to: &Path) -> Result<()> {
    if from.is_file() {
        let mut out = OpenOptions::new().write(true).create_new(true).open(to)?;
        let mut piece = vec![0; 1024 * 1024];
        let mut f = File::open(from)?;
        loop {
            let n = f.read(&mut piece)?;
            if n == 0 {
                break;
            }
            files::put(&mut out, &piece[..n])?;
        }
        return Ok(out.sync_all()?);
    }
    fs::create_dir(to)?;
    for e in fs::read_dir(from)?.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.starts_with('.') && !e.file_type()?.is_symlink() {
            copy_visible(&e.path(), &to.join(name))?;
        }
    }
    Ok(())
}

fn remove(p: &Path) {
    let _ = if p.is_dir() { fs::remove_dir_all(p) } else { fs::remove_file(p) };
}

impl Store {
    /// Copy a page, section or notebook with its files into `into`, under a free name. Gives that name.
    /// A page with nothing but words becomes one file; anything else keeps its folders, so links and pictures work.
    pub fn export_copy(&self, r: &str, into: &Path) -> Result<String> {
        let from = self.path(r)?;
        if !from.exists() {
            return Err(StoreError::missing(format!("“{}” is no longer there.", last_of(r))));
        }
        if fs::canonicalize(into)?.starts_with(self.root()) {
            return Err(StoreError::bad("Pick a folder outside your notes folder."));
        }
        let has_files = fs::read_dir(from.join(FILES_DIR)).is_ok_and(|mut d| d.next().is_some());
        let words_only = parts(r)?.len() == 3 && from.is_dir() && is_page(&from) && !has_files;
        let source = if words_only { from.join(PAGE_FILE) } else { from.clone() };
        let (stem, ext) = if words_only { (last_of(r), ".md") } else if from.is_file() { split_ext(last_of(r)) } else { (last_of(r), "") };
        let name = free_name(into, stem, ext, None);
        // Complete under a temporary name first: a copy that stopped half-way must not look finished.
        let tmp = files::temp_beside(&into.join(&name));
        let done = copy_visible(&source, &tmp).and_then(|_| Ok(files::rename_retry(&tmp, &into.join(&name))?));
        if let Err(e) = done {
            remove(&tmp);
            return Err(e);
        }
        Ok(name)
    }
}

/// One document written from start to end, such as an HTML file with its pictures inside.
pub struct Writer {
    target: PathBuf,
    tmp: PathBuf,
    out: BufWriter<File>,
    /// Videos and sounds are too big to be inside: they go in a folder beside the document.
    beside: Option<(PathBuf, PathBuf)>,
    named: HashMap<(String, String), String>,
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64(bytes: &[u8], out: &mut Vec<u8>) {
    for c in bytes.chunks(3) {
        let n = u32::from(c[0]) << 16 | u32::from(*c.get(1).unwrap_or(&0)) << 8 | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            out.push(if i <= c.len() { B64[(n >> (18 - 6 * i) & 63) as usize] } else { b'=' });
        }
    }
}

impl Writer {
    pub fn new(target: &Path) -> Result<Writer> {
        let tmp = files::temp_beside(target);
        let out = BufWriter::new(OpenOptions::new().write(true).create_new(true).open(&tmp)?);
        Ok(Writer { target: target.to_path_buf(), tmp, out, beside: None, named: HashMap::new() })
    }

    pub fn text(&mut self, s: &str) -> Result<()> {
        self.bytes(s.as_bytes())
    }
    pub fn bytes(&mut self, b: &[u8]) -> Result<()> {
        Ok(files::put(&mut self.out, b)?)
    }

    /// The bytes of a picture as a `data:` address, straight from the file, however big it is.
    pub fn picture(&mut self, store: &Store, page: &str, name: &str) -> Result<()> {
        let mut f = File::open(store.file_path(page, name)?)?;
        let mime = kinds::of(name).map_or("application/octet-stream", |k| k.1);
        self.text(&format!("data:{mime};base64,"))?;
        let mut piece = vec![0; 3 * 256 * 1024];
        loop {
            // Whole groups of three until the end, or the letters in the middle would be wrong.
            let mut n = 0;
            while n < piece.len() {
                match f.read(&mut piece[n..])? {
                    0 => break,
                    m => n += m,
                }
            }
            if n == 0 {
                return Ok(());
            }
            let mut out = Vec::with_capacity(n / 3 * 4 + 4);
            base64(&piece[..n], &mut out);
            files::put(&mut self.out, &out)?;
        }
    }

    /// Copy a video or sound next to the document. Gives its address from there.
    pub fn attach(&mut self, store: &Store, page: &str, name: &str) -> Result<String> {
        let from = store.file_path(page, name)?;
        if let Some(a) = self.named.get(&(page.into(), name.into())) {
            return Ok(a.clone());
        }
        if self.beside.is_none() {
            let dir = self.target.parent().unwrap_or(Path::new("."));
            let stem = self.target.file_stem().unwrap_or_default().to_string_lossy().to_string();
            let last = dir.join(free_name(dir, &format!("{stem} files"), "", None));
            let tmp = files::temp_beside(&last);
            fs::create_dir(&tmp)?;
            self.beside = Some((tmp, last));
        }
        let (tmp, last) = self.beside.as_ref().expect("made above");
        let (stem, ext) = split_ext(name);
        let free = free_name(tmp, stem, ext, None);
        copy_visible(&from, &tmp.join(&free))?;
        let address = format!("{}/{free}", last.file_name().unwrap_or_default().to_string_lossy());
        self.named.insert((page.into(), name.into()), address.clone());
        Ok(address)
    }

    pub fn finish(mut self) -> Result<()> {
        self.out.flush()?;
        self.out.get_ref().sync_all()?;
        if let Some((tmp, last)) = self.beside.take() {
            if let Err(e) = files::rename_retry(&tmp, &last) {
                remove(&tmp);
                return Err(e.into());
            }
        }
        Ok(files::rename_retry(&self.tmp, &self.target)?)
    }
}

impl Drop for Writer {
    /// Not finished, so it never happened.
    fn drop(&mut self) {
        // Windows removes an open file only after it is closed, so swap in a handle to nothing first.
        if let Ok(nul) = File::open(if cfg!(windows) { "NUL" } else { "/dev/null" }) {
            let old = std::mem::replace(&mut self.out, BufWriter::new(nul));
            let _ = old.into_parts();
        }
        remove(&self.tmp);
        if let Some((tmp, _)) = &self.beside {
            remove(tmp);
        }
    }
}

#[cfg(test)]
#[test]
fn base64_as_everyone_writes_it() {
    for (a, b) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foobar", "Zm9vYmFy")] {
        let mut out = vec![];
        base64(a.as_bytes(), &mut out);
        assert_eq!(out, b.as_bytes());
    }
}
