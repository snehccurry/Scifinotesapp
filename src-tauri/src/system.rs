//! The few things asked of Windows itself: open a web address, show a file in File Explorer, a plain message box.

use scifi_store::{Result, StoreError};
use std::path::Path;

/// Paths inside the app start with `\\?\` so they may be long. Other programs do not all know that form.
pub fn plain(p: &Path) -> String {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => s.trim_start_matches(r"\\?\").to_string(),
    }
}

/// Web and mail addresses only. Anything else could start a program.
fn checked(url: &str) -> Result<String> {
    let low = url.trim().to_ascii_lowercase();
    let ok = ["https://", "http://", "mailto:"].iter().any(|s| low.len() > s.len() && low.starts_with(s));
    let clean = url.trim().chars().all(|c| !c.is_control() && !c.is_whitespace() && !matches!(c, '"' | '<' | '>' | '\\' | '^' | '`' | '|'));
    if !ok || !clean || url.len() > 4000 {
        return Err(StoreError::bad("Only web and mail addresses can be opened."));
    }
    Ok(url.trim().to_string())
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    #[link(name = "shell32")]
    unsafe extern "system" {
        pub fn ShellExecuteW(window: *mut c_void, verb: *const u16, file: *const u16, args: *const u16, dir: *const u16, show: i32) -> isize;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        pub fn MessageBoxW(window: *mut c_void, text: *const u16, title: *const u16, kind: u32) -> i32;
    }
    pub fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().filter(|c| *c != 0).chain([0]).collect()
    }
}

#[cfg(windows)]
fn open(what: &str) -> bool {
    let (verb, file) = (win::wide("open"), win::wide(what));
    let none = std::ptr::null();
    // SAFETY: both strings end in a zero and live until the call returns; every other argument may be empty.
    unsafe { win::ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), none, none, 1) > 32 }
}

#[cfg(windows)]
pub fn open_link(url: &str) -> Result<()> {
    if open(&checked(url)?) { Ok(()) } else { Err(StoreError::io("Windows has no app to open this address with.")) }
}

/// Pictures, videos and sounds only. Not .svg: other apps would run what is written in it.
fn is_media(p: &Path) -> bool {
    let name = p.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    !name.ends_with(".svg") && scifi_store::kinds::of(&name).is_some_and(|k| matches!(k.0, "image" | "video" | "audio"))
}

#[cfg(windows)]
pub fn open_media(p: &Path) -> Result<()> {
    if !is_media(p) {
        return Err(StoreError::bad("This kind of file can’t be opened from here."));
    }
    if open(&plain(p)) { Ok(()) } else { Err(StoreError::io("Windows has no app to open this file with.")) }
}

#[cfg(windows)]
pub fn message(text: &str) {
    let (text, title) = (win::wide(text), win::wide("Sci-fi Notes"));
    // SAFETY: both strings end in a zero and live until the box is closed. 0x30 is a warning with one button.
    unsafe { win::MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x30) };
}

/// A question with Yes and No, for when there is no window yet.
#[cfg(windows)]
pub fn ask(text: &str) -> bool {
    let (text, title) = (win::wide(text), win::wide("Sci-fi Notes"));
    // SAFETY: as in `message`. 0x34 is a warning with Yes and No; 6 is Yes.
    unsafe { win::MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x34) == 6 }
}

/// Write down what went wrong inside the app, in a small file next to the settings. It goes nowhere else.
pub fn note_problem(settings: &Path, what: &str) {
    use std::io::Write;
    let file = settings.join("problems.txt");
    let big = std::fs::metadata(&file).is_ok_and(|m| m.len() > 100_000);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).write(true).append(!big).truncate(big).open(&file) {
        let what: String = what.chars().take(2000).collect();
        let _ = writeln!(f, "{} {} {}", scifi_store::time::stamp(scifi_store::files::now_ms()), env!("CARGO_PKG_VERSION"), what.trim());
    }
}

/// Mistakes in the app's own Rust part end up there too.
pub fn note_panics(settings: &Path) {
    let dir = settings.to_path_buf();
    std::panic::set_hook(Box::new(move |p| {
        let what = p.payload().downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
        let at = p.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        note_problem(&dir, &format!("{at} {what}"));
    }));
}

#[cfg(windows)]
pub fn reveal(p: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", plain(p))).spawn()?;
    Ok(())
}

#[cfg(not(windows))]
pub fn open_link(url: &str) -> Result<()> {
    checked(url).and(Err(StoreError::io("Not on this system yet.")))
}
#[cfg(not(windows))]
pub fn open_media(p: &Path) -> Result<()> {
    if is_media(p) { Err(StoreError::io("Not on this system yet.")) } else { Err(StoreError::bad("This kind of file can’t be opened from here.")) }
}
#[cfg(not(windows))]
pub fn message(text: &str) {
    eprintln!("{text}");
}
#[cfg(not(windows))]
pub fn ask(text: &str) -> bool {
    eprintln!("{text}");
    false
}
#[cfg(not(windows))]
pub fn reveal(_: &Path) -> Result<()> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_and_mail_addresses_leave_the_app() {
        for ok in ["https://example.org/a?b=c&d=%20#e", "HTTP://example.org", "mailto:someone@example.org"] {
            assert!(checked(ok).is_ok(), "{ok}");
        }
        for bad in ["", "https://", "file:///C:/Windows/notepad.exe", "C:\\Windows\\notepad.exe", "notepad", "javascript:alert(1)", "ms-settings:", "https://a.b/\" & calc", "https://a b", "\\\\server\\x", "https://a.b/\nx"] {
            assert!(checked(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_media_is_opened_in_other_apps() {
        for ok in ["a.png", "A film.MP4", "tune.wma"] {
            assert!(is_media(Path::new(ok)), "{ok}");
        }
        for bad in ["a.svg", "a.exe", "a.json", "a.png.lnk", "a.html", "png", ""] {
            assert!(!is_media(Path::new(bad)), "{bad}");
        }
    }

    #[test]
    fn paths_for_other_programs() {
        assert_eq!(plain(Path::new(r"\\?\C:\Notes\a.txt")), r"C:\Notes\a.txt");
        assert_eq!(plain(Path::new(r"\\?\UNC\server\notes\a.txt")), r"\\server\notes\a.txt");
    }
}
