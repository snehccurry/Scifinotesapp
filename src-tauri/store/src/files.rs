//! The only place that writes bytes. Every write goes to a temporary file next to the target, is flushed
//! to the disk, and is then renamed over it, so a crash leaves either the old version or the new one.

use crate::error::Result;
use std::fs::{self, File, FileTimes, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static N: AtomicU64 = AtomicU64::new(0);

pub fn unique() -> String {
    let t = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos() as u64;
    format!("{:x}{:x}{:x}", t, std::process::id(), N.fetch_add(1, Ordering::Relaxed))
}

pub fn ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

pub fn now_ms() -> u64 {
    ms(SystemTime::now())
}

pub fn created(p: &Path) -> u64 {
    fs::metadata(p).and_then(|m| m.created().or_else(|_| m.modified())).map(ms).unwrap_or(0)
}

pub fn modified(p: &Path) -> u64 {
    fs::metadata(p).and_then(|m| m.modified()).map(ms).unwrap_or(0)
}

/// Virus scanners and sync clients hold files open for a moment, so a refused rename is tried again.
pub fn rename_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut wait = 15;
    loop {
        match fs::rename(from, to) {
            Err(e) if wait < 600 && matches!(e.raw_os_error(), Some(5) | Some(32) | Some(33)) => {
                std::thread::sleep(Duration::from_millis(wait));
                wait *= 2;
            }
            r => return r,
        }
    }
}

/// Read a file that another program may have open for a moment without sharing it. Gives up after `patience`
/// milliseconds: the caller must then never take it for a file that is not there.
pub fn read_patient(path: &Path, patience: u64) -> std::io::Result<Vec<u8>> {
    let (mut spent, mut wait) = (0, 10);
    loop {
        match fs::read(path) {
            Err(e) if spent < patience && matches!(e.raw_os_error(), Some(32) | Some(33)) => {
                std::thread::sleep(Duration::from_millis(wait));
                spent += wait;
                wait = (wait * 2).min(160);
            }
            r => return r,
        }
    }
}
/// How long to wait before something is changed, and before something is only shown.
pub const LONG: u64 = 2500;
pub const SHORT: u64 = 300;

pub fn set_created(f: &File, when: SystemTime) {
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTimesExt;
        let _ = f.set_times(FileTimes::new().set_created(when));
    }
    #[cfg(not(windows))]
    let _ = (f, when, FileTimes::new());
}

/// Both ages of a file: when it was made, and when it was last changed.
pub fn set_times(f: &File, made: SystemTime, changed: SystemTime) {
    let t = FileTimes::new().set_modified(changed);
    #[cfg(windows)]
    let t = std::os::windows::fs::FileTimesExt::set_created(t, made);
    #[cfg(not(windows))]
    let _ = made;
    let _ = f.set_times(t);
}

/// Make a folder with this age.
pub fn create_dir_at(path: &Path, when: SystemTime) -> std::io::Result<()> {
    fs::create_dir(path)?;
    age_dir(path, when);
    Ok(())
}

pub fn age_dir(path: &Path, when: SystemTime) {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const WRITE_ATTRIBUTES: u32 = 0x100;
        const FOLDER: u32 = 0x0200_0000; // FILE_FLAG_BACKUP_SEMANTICS: without it Windows opens no folders
        if let Ok(f) = OpenOptions::new().access_mode(WRITE_ATTRIBUTES).custom_flags(FOLDER).open(path) {
            set_created(&f, when);
        }
    }
    #[cfg(not(windows))]
    let _ = (path, when);
}

pub fn temp_beside(path: &Path) -> PathBuf {
    path.with_file_name(format!(".~{}", unique()))
}

/// Replace `path` with `bytes`, all or nothing. The creation time survives, because pages sort by it.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    write_checked(path, bytes, None, || Ok(()))
}

pub fn write_atomic_created(path: &Path, bytes: &[u8], when: Option<SystemTime>) -> Result<()> {
    write_checked(path, bytes, when, || Ok(()))
}

/// The same, with a last look: `ready` runs when the new file is complete and only the rename is left.
/// If it says no, nothing has been replaced.
pub fn write_checked(path: &Path, bytes: &[u8], when: Option<SystemTime>, ready: impl FnOnce() -> Result<()>) -> Result<()> {
    let born = when.or_else(|| fs::metadata(path).and_then(|m| m.created()).ok());
    let tmp = temp_beside(path);
    let done = (|| -> Result<()> {
        let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        put(&mut f, bytes)?;
        if let Some(b) = born {
            set_created(&f, b);
        }
        f.sync_all()?;
        drop(f);
        ready()?;
        Ok(rename_retry(&tmp, path)?)
    })();
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done
}

/// Every byte written by this crate goes through here, so the tests can fill the disk half-way through a file.
pub(crate) fn put(f: &mut impl Write, bytes: &[u8]) -> std::io::Result<()> {
    #[cfg(test)]
    faults::room(f, bytes)?;
    f.write_all(bytes)
}

/// A disk that fills up, for tests only. Nothing of this is in the app.
#[cfg(test)]
pub(crate) mod faults {
    use std::cell::Cell;
    use std::io::{Error, Result, Write};
    thread_local!(static LEFT: Cell<Option<u64>> = const { Cell::new(None) });

    /// From now on this thread can write only `bytes` more; `None` is an ordinary disk again.
    pub fn space(bytes: Option<u64>) {
        LEFT.set(bytes);
    }
    pub fn room(f: &mut impl Write, bytes: &[u8]) -> Result<()> {
        let Some(left) = LEFT.get() else { return Ok(()) };
        if (bytes.len() as u64) <= left {
            LEFT.set(Some(left - bytes.len() as u64));
            return Ok(());
        }
        f.write_all(&bytes[..left as usize])?;
        LEFT.set(Some(0));
        Err(Error::from_raw_os_error(112)) // ERROR_DISK_FULL, what Windows says
    }
}

fn leftover(name: &str) -> bool {
    [".~", ".part-"].iter().any(|p| name.strip_prefix(p).is_some_and(|x| x.len() > 12 && x.bytes().all(|b| b.is_ascii_hexdigit())))
}

/// Leftovers of writes that never finished, because the app or the PC stopped. Only our own names, only when
/// more than a day old. Half-made copies of a page are folders of that kind.
pub fn sweep_temps(dir: &Path) {
    let Ok(list) = fs::read_dir(dir) else { return };
    for e in list.flatten().filter(|e| leftover(&e.file_name().to_string_lossy())) {
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d > Duration::from_secs(86_400));
        if old {
            let _ = if e.file_type().is_ok_and(|t| t.is_dir()) { fs::remove_dir_all(e.path()) } else { fs::remove_file(e.path()) };
        }
    }
}

// ------------------------------------------------------------------ text ---

/// What a text file looked like on disk, so saving keeps its line endings and marker.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shape {
    pub crlf: bool,
    pub bom: bool,
    /// False when the bytes were not UTF-8 and had to be converted: the original is kept in history first.
    pub utf8: bool,
}

const CP1252: [char; 32] = [
    '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}', '\u{90}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž', 'Ÿ',
];

pub fn decode(bytes: &[u8]) -> (String, Shape) {
    let mut shape = Shape { crlf: false, bom: false, utf8: true };
    let raw = if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        shape.bom = true;
        String::from_utf8_lossy(rest).into_owned()
    } else if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        shape.utf8 = false;
        let big = bytes[0] == 0xFE;
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| if big { u16::from_be_bytes([c[0], c[1]]) } else { u16::from_le_bytes([c[0], c[1]]) }).collect();
        String::from_utf16_lossy(&units)
    } else {
        match std::str::from_utf8(bytes) {
            Ok(s) => s.to_string(),
            Err(_) => {
                shape.utf8 = false;
                bytes.iter().map(|&b| if (0x80..0xA0).contains(&b) { CP1252[(b - 0x80) as usize] } else { b as char }).collect()
            }
        }
    };
    let pairs = raw.matches("\r\n").count();
    shape.crlf = pairs > 0 && pairs * 2 >= raw.matches('\n').count();
    (raw.replace("\r\n", "\n").replace('\r', "\n"), shape)
}

pub fn encode(text: &str, shape: Shape) -> Vec<u8> {
    let clean = text.replace("\r\n", "\n").replace('\r', "\n");
    let body = if shape.crlf { clean.replace('\n', "\r\n") } else { clean };
    let mut out = if shape.bom { vec![0xEF, 0xBB, 0xBF] } else { vec![] };
    out.extend_from_slice(body.as_bytes());
    out
}

/// A short fingerprint of the bytes on disk (FNV-1a and the length).
pub fn rev(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h = (h ^ *b as u64).wrapping_mul(0x100_0000_01b3);
    }
    format!("{:x}-{:016x}", bytes.len(), h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_round_trips_in_its_own_shape() {
        for raw in [&b"one\r\ntwo\r\n"[..], b"one\ntwo", b"\xEF\xBB\xBFhi\r\n", b"", "naïve ✓".as_bytes()] {
            let (t, s) = decode(raw);
            assert_eq!(encode(&t, s), raw);
        }
    }

    #[test]
    fn old_encodings_become_readable() {
        assert_eq!(decode(b"caf\xe9 \x96 5\x80").0, "café – 5€");
        assert_eq!(decode(&[0xFF, 0xFE, b'h', 0, b'i', 0]).0, "hi");
        assert!(!decode(b"caf\xe9").1.utf8);
    }
}
