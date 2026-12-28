//! One ordinary .zip with every notebook in it, and the way back. The notes lie in it as they lie on the disk, so
//! any program that opens .zip files can read them. A backup is complete or it does not exist: it is written under
//! another name, read back and checked, and only then gets the name the person picked. Bringing back never replaces
//! anything: a notebook whose name is taken comes in beside it.

use crate::error::{Result, StoreError};
use crate::files::{self, created, modified};
use crate::kinds;
use crate::meta::{self, Card, Meta};
use crate::names::*;
use crate::store::{Store, FILES_DIR, PAGE_FILE};
use crate::{history, time};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs::{self, File, OpenOptions};
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, UNIX_EPOCH};
use zip::result::ZipError;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const NOTES: &str = "Notes/";
const LIST: &str = "backup.json";
const READ_ME: &str = "Read me.txt";
const PIECE: usize = 1024 * 1024;
const LOST_WORDS: &str = "The words of this page were damaged in the backup. Earlier versions of them may be in this page's history.\n";

/// How far a long job is. The window looks at it now and then, and may ask it to stop.
#[derive(Default)]
pub struct Progress {
    pub done: AtomicU64,
    pub all: AtomicU64,
    pub stop: AtomicBool,
}

impl Progress {
    fn add(&self, n: u64) -> Result<()> {
        self.done.fetch_add(n, Relaxed);
        if self.stop.load(Relaxed) { Err(StoreError::Cancelled { message: "Stopped. Nothing was changed.".into() }) } else { Ok(()) }
    }
}

/// `backup.json`, the last thing written.
#[derive(Debug, Serialize, Deserialize)]
struct List {
    v: u32,
    /// Milliseconds.
    at: u64,
    app: String,
    /// When each file and folder was made and last changed. Pages sort by the first.
    times: BTreeMap<String, (u64, u64)>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Made {
    pub notebooks: u64,
    pub pages: u64,
    pub files: u64,
    /// The size of the backup itself.
    pub size: u64,
    pub at: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Packed {
    /// Its folder's name. Asked for by this.
    pub name: String,
    pub title: String,
    pub color: Option<String>,
    pub pages: u64,
    /// Pictures, videos, sounds and drawings.
    pub files: u64,
    pub size: u64,
    /// A notebook with this name is here already, so this one comes in beside it.
    pub there: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contents {
    pub at: u64,
    pub app: String,
    pub notebooks: Vec<Packed>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Back {
    pub notebooks: Vec<String>,
    /// Files that were damaged in the backup and could not be brought back.
    pub damaged: Vec<String>,
}

/// Bytes on their way to the disk go through `files::put` like all others.
struct Out(File);
impl Write for Out {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        files::put(&mut self.0, b)?;
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.0.flush()
    }
}
impl Seek for Out {
    fn seek(&mut self, to: SeekFrom) -> std::io::Result<u64> {
        self.0.seek(to)
    }
}

fn wrong(e: ZipError) -> StoreError {
    match e {
        ZipError::Io(e) => e.into(),
        e => StoreError::io(format!("The backup could not be written: {e}.")),
    }
}

/// Names a backup holds: everything people can see, and the app's own notes about it. No half-written files.
fn belongs(name: &str) -> bool {
    check_file_name(name).is_ok() || [meta::FILE, history::DIR].contains(&name)
}

/// Every file and folder of the notebooks, by its place under the notes folder.
fn walk(dir: &Path, at: &str, out: &mut Vec<(String, bool, u64)>) -> Result<()> {
    let list = match fs::read_dir(dir) {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(StoreError::io(format!("“{at}” could not be read: {}", StoreError::from(e).text()))),
    };
    let mut l: Vec<_> = list.flatten().collect();
    l.sort_by_key(|e| e.file_name());
    for e in l {
        let (Ok(kind), Ok(name)) = (e.file_type(), e.file_name().into_string()) else { continue };
        // Beside the notebooks only the list of their colours and order is ours.
        if kind.is_symlink() || !belongs(&name) || (at.is_empty() && !kind.is_dir() && name != meta::FILE) {
            continue;
        }
        let r = join_ref(at, &name);
        out.push((r.clone(), kind.is_dir(), e.metadata().map(|m| m.len()).unwrap_or(0)));
        if kind.is_dir() {
            walk(&e.path(), &r, out)?;
        }
    }
    Ok(())
}

fn is_words(r: &str) -> bool {
    let v: Vec<&str> = r.split('/').collect();
    (v.len() == 3 && is_plain(v[2]) || v.len() == 4 && v[3] == PAGE_FILE) && v.iter().all(|p| !p.starts_with('.'))
}
fn is_file(r: &str) -> bool {
    let v: Vec<&str> = r.split('/').collect();
    v.len() == 5 && v[3] == FILES_DIR && v.iter().all(|p| !p.starts_with('.'))
}

fn options(name: &str, at: u64, east: i64, size: u64) -> SimpleFileOptions {
    // Pictures, videos and sounds are packed already: doing it again costs minutes and saves nothing.
    let packed = kinds::of(name).is_some_and(|k| matches!(k.0, "image" | "video" | "audio")) && !name.ends_with(".svg") && !name.ends_with(".bmp") && !name.ends_with(".wav");
    let s = time::stamp(at.saturating_add_signed(east.clamp(-1440, 1440) * 60_000));
    let n = |r: std::ops::Range<usize>| s[r].parse::<u16>().unwrap_or(0);
    let when = zip::DateTime::from_date_and_time(n(0..4), n(4..6) as u8, n(6..8) as u8, n(9..11) as u8, n(11..13) as u8, n(13..15) as u8).unwrap_or_default();
    SimpleFileOptions::default().compression_method(if packed { CompressionMethod::Stored } else { CompressionMethod::Deflated }).last_modified_time(when).large_file(size > 3_900_000_000)
}

impl Store {
    /// Write everything into one file. Notes can be used meanwhile: what is renamed while this runs is in the backup
    /// under one of its names, or under both.
    /// `east` is how many minutes the clock on the wall is ahead of UTC: .zip files hold that clock's time.
    pub fn backup(&self, to: &Path, app: &str, east: i64, p: &Progress) -> Result<Made> {
        let dir = to.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
        if fs::canonicalize(dir)?.starts_with(self.root()) {
            return Err(StoreError::bad("Pick a place outside your notes folder, best on another drive."));
        }
        let tmp = files::temp_beside(to);
        let done = self.write_backup(&tmp, app, east, p).and_then(|m| {
            check(&tmp, p)?;
            files::rename_retry(&tmp, to)?;
            Ok(m)
        });
        if done.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        done
    }

    fn write_backup(&self, tmp: &Path, app: &str, east: i64, p: &Progress) -> Result<Made> {
        let mut z = ZipWriter::new(BufWriter::with_capacity(PIECE, Out(OpenOptions::new().write(true).create_new(true).open(tmp)?)));
        let mut list = List { v: 1, at: files::now_ms(), app: app.into(), times: BTreeMap::new() };
        let mut made = Made { notebooks: 0, pages: 0, files: 0, size: 0, at: list.at };
        let mut piece = vec![0; PIECE];
        z.start_file(READ_ME, options(READ_ME, list.at, east, 0)).map_err(wrong)?;
        z.write_all("A backup of Sci-fi Notes.\r\n\r\nYour notebooks are in the folder \"Notes\", as ordinary files: open them with any program.\r\nTo bring them back into the app, use \"Bring back a backup\" in the app and pick this .zip.\r\n".as_bytes())?;
        let mut have = BTreeSet::new();
        // Something may be moved or renamed while this runs, so it is looked at again until nothing new turns up.
        for round in 0..5 {
            let mut now = vec![];
            walk(self.root(), "", &mut now)?;
            now.retain(|(r, _, _)| !have.contains(r));
            if now.is_empty() {
                break;
            }
            // Everything is read twice: once to write it, once to check what was written.
            p.all.fetch_add(now.iter().map(|x| x.2 * 2).sum(), Relaxed);
            for (r, dir, size) in now {
                let from = self.root().join(&r);
                let name = format!("{NOTES}{r}");
                if dir {
                    list.times.insert(r.clone(), (created(&from), modified(&from)));
                    z.add_directory(&name, options(&r, list.at, east, 0)).map_err(wrong)?;
                    made.notebooks += u64::from(!r.contains('/'));
                    have.insert(r);
                    continue;
                }
                let mut f = match File::open(&from) {
                    Ok(f) => f,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound && round < 4 => continue, // it got another name meanwhile
                    Err(e) => return Err(StoreError::io(format!("“{r}” could not be read, so no backup was made. {}", StoreError::from(e).text()))),
                };
                let when = (created(&from), modified(&from));
                z.start_file(&name, options(&r, when.1, east, size)).map_err(wrong)?;
                loop {
                    let n = f.read(&mut piece)?;
                    if n == 0 {
                        break;
                    }
                    z.write_all(&piece[..n])?;
                    p.add(n as u64)?;
                }
                made.pages += u64::from(is_words(&r));
                made.files += u64::from(is_file(&r));
                list.times.insert(r.clone(), when);
                have.insert(r);
            }
        }
        // Last of all: a backup without its list is not a whole one.
        z.start_file(LIST, options(LIST, list.at, east, 0)).map_err(wrong)?;
        z.write_all(serde_json::to_string_pretty(&list).unwrap_or_default().as_bytes())?;
        let out = z.finish().map_err(wrong)?.into_inner().map_err(|e| StoreError::from(e.into_error()))?;
        out.0.sync_all()?;
        made.size = out.0.metadata()?.len();
        Ok(made)
    }

    /// What is in a backup. Nothing is brought back yet.
    pub fn look_into(&self, file: &Path) -> Result<Contents> {
        let (mut z, list) = open(file)?;
        let mut m: Meta = read(&mut z, &format!("{NOTES}{}", meta::FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut all: BTreeMap<String, Packed> = BTreeMap::new();
        for i in 0..z.len() {
            let f = z.by_index_raw(i).map_err(damaged)?;
            let Some(r) = f.name().ok().and_then(|n| place(&n)) else { continue };
            let Some((name, _)) = r.split_once('/').or(f.is_dir().then_some((r.as_str(), ""))) else { continue };
            let nb = all.entry(name.to_string()).or_insert_with(|| Packed { name: name.into(), title: m.title(name, name), color: m.colors.get(name).cloned(), pages: 0, files: 0, size: 0, there: self.root().join(name).exists() });
            nb.pages += u64::from(is_words(&r));
            nb.files += u64::from(is_file(&r));
            nb.size += f.size();
        }
        let mut notebooks: Vec<Packed> = all.into_values().collect();
        // In the order they had.
        let order = std::mem::take(&mut m.order);
        notebooks.sort_by_key(|n| (order.iter().position(|o| *o == n.name).unwrap_or(usize::MAX), list.times.get(&n.name).map_or(0, |t| t.0)));
        Ok(Contents { at: list.at, app: list.app, notebooks })
    }

    fn name_beside(&self, name: &str, mark: &str) -> String {
        let tail = format!(" ({mark})");
        let head: String = name.chars().take(MAX_NAME.saturating_sub(tail.chars().count())).collect();
        free_name(self.root(), &format!("{}{tail}", head.trim_end()), "", None)
    }

    /// Bring notebooks back, each as a whole and beside what is here. Files that are damaged in the backup are left
    /// out and named; everything else of the notebook comes back. `mark` is what is added to a name that is taken,
    /// such as `backup 28 Dec 2026`.
    pub fn bring_back(&self, file: &Path, names: &[String], mark: &str, p: &Progress) -> Result<Back> {
        let mark = clean_name(mark);
        let (mut z, list) = open(file)?;
        let m: Meta = read(&mut z, &format!("{NOTES}{}", meta::FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut wanted: HashMap<&str, Vec<(usize, String, bool)>> = names.iter().map(|n| (n.as_str(), vec![])).collect();
        for i in 0..z.len() {
            let f = z.by_index_raw(i).map_err(damaged)?;
            let Some(r) = f.name().ok().and_then(|n| place(&n)) else { continue };
            if let Some(l) = wanted.get_mut(r.split('/').next().unwrap_or("")) {
                p.all.fetch_add(f.size(), Relaxed);
                l.push((i, r.clone(), f.is_dir()));
            }
        }
        let mut back = Back { notebooks: vec![], damaged: vec![] };
        for name in names {
            let entries = wanted.remove(name.as_str()).unwrap_or_default();
            if check_file_name(name).is_err() || entries.is_empty() {
                return Err(StoreError::missing(format!("“{name}” is not in this backup.")));
            }
            // Unpacked under a name nobody sees, and put in place when it is complete.
            let tmp = files::temp_beside(&self.root().join("x"));
            fs::create_dir(&tmp)?;
            let done = unpack(&mut z, &entries, name, &tmp, &list, p, &mut back.damaged).and_then(|_| {
                let _one = self.hold();
                let taken = self.root().join(name).exists();
                let free = if taken { self.name_beside(name, &mark) } else { name.clone() };
                files::rename_retry(&tmp, &self.root().join(&free))?;
                // The name it is shown with, when a folder can't have it.
                let title = m.titles.get(name).filter(|t| name.starts_with(&clean_name(t)));
                let title = title.map(|t| if taken { format!("{t}{}", &free[free.rfind(&format!(" ({mark}")).unwrap_or(free.len())..]) } else { t.clone() });
                self.put_card("", &free, Card { title, id: None, color: m.colors.get(name).cloned() });
                self.twins_in_trash(&self.root().join(&free));
                back.notebooks.push(free);
                Ok(())
            });
            if let Err(e) = done {
                let _ = fs::remove_dir_all(&tmp);
                return Err(e);
            }
        }
        Ok(back)
    }
}

type Zip = ZipArchive<BufReader<File>>;

fn damaged(_: ZipError) -> StoreError {
    StoreError::io("This backup is damaged and can’t be read.")
}

/// Everything about the way in is decided by what this file says, so nothing in it is trusted.
fn open(file: &Path) -> Result<(Zip, List)> {
    let none = || StoreError::bad("This is not a backup made by this app.");
    let mut f = File::open(file)?;
    let mut head = [0; 4];
    let _ = f.read_exact(&mut head);
    f.seek(SeekFrom::Start(0))?;
    let mut z = ZipArchive::new(BufReader::new(f)).map_err(|_| if head == *b"PK\x03\x04" { StoreError::io("This backup is not complete: its end is missing. It may have been cut off while it was copied. Try another copy of it.") } else { none() })?;
    if z.index_for_name(LIST).is_none() {
        return Err(none());
    }
    let list: List = serde_json::from_slice(&read(&mut z, LIST)?).map_err(|_| damaged(ZipError::FileNotFound))?;
    if list.v > 1 {
        return Err(StoreError::bad("This backup was made by a newer version of the app. Update the app to bring it back."));
    }
    Ok((z, list))
}

fn read(z: &mut Zip, name: &str) -> Result<Vec<u8>> {
    let mut out = vec![];
    z.by_name(name).map_err(damaged)?.take(200_000_000).read_to_end(&mut out).map_err(|_| damaged(ZipError::FileNotFound))?;
    Ok(out)
}

/// `Notes/Physics/Waves/a.txt` as a place under the notes folder. Nothing when it would lead anywhere else.
fn place(name: &str) -> Option<String> {
    let r = name.strip_prefix(NOTES)?.trim_end_matches('/');
    let v: Vec<&str> = r.split('/').collect();
    (v.len() <= 8 && check_file_name(v[0]).is_ok() && v.iter().all(|p| belongs(p))).then(|| r.to_string())
}

/// Read a new backup back from the disk, to the last byte.
fn check(file: &Path, p: &Progress) -> Result<()> {
    let (mut z, _) = open(file)?;
    let mut piece = vec![0; PIECE];
    for i in 0..z.len() {
        let bad = |_| StoreError::io("The backup did not come out right when it was checked, so it was thrown away. The drive may be failing: try another one.");
        let mut f = z.by_index(i).map_err(bad)?;
        loop {
            let n = f.read(&mut piece).map_err(|_| bad(ZipError::FileNotFound))?;
            if n == 0 {
                break;
            }
            p.add(n as u64)?;
        }
    }
    Ok(())
}

fn unpack(z: &mut Zip, entries: &[(usize, String, bool)], name: &str, tmp: &Path, list: &List, p: &Progress, lost: &mut Vec<String>) -> Result<()> {
    let at = |ms: u64| UNIX_EPOCH + Duration::from_millis(ms);
    let to = |r: &str| r.split('/').skip(1).fold(tmp.to_path_buf(), |p, x| p.join(x));
    let make = |dir: &Path, r: &str| -> Result<()> {
        if dir.exists() {
            return Ok(());
        }
        fs::create_dir_all(dir.parent().unwrap_or(tmp))?;
        Ok(files::create_dir_at(dir, at(list.times.get(r).map_or(list.at, |t| t.0)))?)
    };
    let mut piece = vec![0; PIECE];
    for (i, r, dir) in entries {
        if r == name {
            continue; // the notebook itself: its age is set below
        }
        let target = to(r);
        if *dir {
            make(&target, r)?;
            continue;
        }
        make(target.parent().unwrap_or(tmp), parent_of(r))?;
        let mut out = OpenOptions::new().write(true).create_new(true).open(&target)?;
        let mut whole = true;
        match z.by_index(*i) {
            Err(_) => whole = false,
            Ok(f) => {
                let size = f.size();
                let mut f = f.take(size + 1);
                let mut had = 0;
                loop {
                    match f.read(&mut piece) {
                        Ok(0) => break,
                        Ok(n) => {
                            files::put(&mut out, &piece[..n])?;
                            had += n as u64;
                            p.add(n as u64)?;
                        }
                        Err(_) => {
                            whole = false;
                            break;
                        }
                    }
                }
                whole &= had == size;
            }
        }
        let when = list.times.get(r).copied().unwrap_or((list.at, list.at));
        if whole {
            files::set_times(&out, at(when.0), at(when.1));
            out.sync_all()?;
        } else {
            drop(out);
            let _ = fs::remove_file(&target);
            lost.push(r.clone());
            // Without its words a page would not be there at all, and its pictures with it.
            if is_words(r) && r.ends_with(&format!("/{PAGE_FILE}")) {
                files::write_atomic_created(&target, LOST_WORDS.as_bytes(), Some(at(when.0)))?;
            }
        }
    }
    files::age_dir(tmp, at(list.times.get(name).map_or(list.at, |t| t.0)));
    Ok(())
}
