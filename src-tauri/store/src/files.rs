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

pub fn set_created(f: &File, when: SystemTime) {
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTimesExt;
        let _ = f.set_times(FileTimes::new().set_created(when));
    }
    #[cfg(not(windows))]
    let _ = (f, when, FileTimes::new());
}

pub fn temp_beside(path: &Path) -> PathBuf {
    path.with_file_name(format!(".~{}", unique()))
}

/// Replace `path` with `bytes`, all or nothing. The creation time survives, because pages sort by it.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    write_atomic_created(path, bytes, None)
}

pub fn write_atomic_created(path: &Path, bytes: &[u8], when: Option<SystemTime>) -> Result<()> {
    let born = when.or_else(|| fs::metadata(path).and_then(|m| m.created()).ok());
    let tmp = temp_beside(path);
    let done = (|| -> std::io::Result<()> {
        let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        if let Some(b) = born {
            set_created(&f, b);
        }
        f.sync_all()?;
        drop(f);
        rename_retry(&tmp, path)
    })();
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(done?)
}

/// Leftovers of writes that never finished. Only our own names, only when more than a day old.
pub fn sweep_temps(dir: &Path) {
    let Ok(list) = fs::read_dir(dir) else { return };
    for e in list.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let ours = name.starts_with(".~") || name.starts_with(".part-");
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d > Duration::from_secs(86_400));
        if ours && old && e.path().is_file() {
            let _ = fs::remove_file(e.path());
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
