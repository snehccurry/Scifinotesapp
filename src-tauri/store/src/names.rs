//! Names and references. A reference is the path under the notes folder with forward slashes:
//! `Notebook`, `Notebook/Section`, `Notebook/Section/Page` (a folder) or `Notebook/Section/Page.txt`.

use crate::error::{Result, StoreError};
use std::path::{Path, PathBuf};

pub const MAX_NAME: usize = 80;

/// Characters Windows itself does not allow in a name.
fn forbidden(c: char) -> bool {
    matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control()
}

fn bad_char(c: char) -> bool {
    forbidden(c)
        // Invisible direction marks can make "txt.exe" look like something else.
        || matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
}

/// Names of devices. The app never gives one to something new, because older programs can't open it. Things that have
/// one already are ordinary files on Windows 11, and the first app made and showed them: `Aux. verbs.txt`. They are
/// safe to open, because every path here starts at the notes folder's full `\\?\` path, where no name is a device.
fn reserved(stem: &str) -> bool {
    let s = stem.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    matches!(s.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (s.len() == 4 && (s.starts_with("COM") || s.starts_with("LPT")) && s.as_bytes()[3].is_ascii_digit())
}

/// Turn what someone typed into a safe file or folder name. Same rules as the first app, plus reserved names,
/// and a hyphen where dropping a sign would join two words: "5/7" is "5-7", "10:30" is "10-30".
pub fn clean_name(name: &str) -> String {
    let all: Vec<char> = name.chars().collect();
    let joins = |i: usize| {
        matches!(all[i], '/' | '\\' | '|' | ':') && i > 0 && all[i - 1].is_alphanumeric() && all.get(i + 1).is_some_and(|c| c.is_alphanumeric())
    };
    let kept: String = (0..all.len()).filter_map(|i| if joins(i) { Some('-') } else { Some(all[i]).filter(|c| !bad_char(*c)) }).collect();
    let short: String = kept.trim().trim_matches('.').trim().chars().take(MAX_NAME).collect();
    let short = short.trim_end().trim_end_matches('.').trim_end().to_string();
    if short.is_empty() {
        "Untitled".into()
    } else if reserved(&short) {
        // The mark goes before the first dot: Windows still takes "nul.txt_" for the device "nul".
        let stem = short.split('.').next().unwrap_or(&short).trim_end();
        format!("{stem}_{}", &short[short.find('.').unwrap_or(short.len())..])
    } else {
        short
    }
}

/// A single path part that may already exist on disk, so anything Windows allows is fine except hidden and relative names.
fn check_part(p: &str) -> Result<()> {
    if p.is_empty() || p.starts_with('.') || p.ends_with('.') || p.ends_with(' ') || p.chars().any(forbidden) || p.chars().count() > 255 {
        return Err(StoreError::bad(format!("“{p}” is not a name this app can open.")));
    }
    Ok(())
}

pub fn parts(r: &str) -> Result<Vec<&str>> {
    let v: Vec<&str> = r.split('/').collect();
    if v.is_empty() || v.len() > 3 {
        return Err(StoreError::bad("That is not a notebook, section or page."));
    }
    for p in &v {
        check_part(p)?;
    }
    Ok(v)
}

pub fn check_file_name(name: &str) -> Result<()> {
    check_part(name)
}

pub fn parent_of(r: &str) -> &str {
    r.rfind('/').map(|i| &r[..i]).unwrap_or("")
}

pub fn last_of(r: &str) -> &str {
    r.rfind('/').map(|i| &r[i + 1..]).unwrap_or(r)
}

pub fn join_ref(parent: &str, name: &str) -> String {
    if parent.is_empty() { name.to_string() } else { format!("{parent}/{name}") }
}

/// A page kept as one file. Anything else at page depth is a page folder.
pub fn is_plain(name: &str) -> bool {
    let l = name.to_ascii_lowercase();
    l.ends_with(".txt") || l.ends_with(".md")
}

/// A drawing's two files have an ending of two words, so that a copy gets `Rocket (2).scene.json`.
const TWO: [&str; 4] = [".scene.json", ".scene.png", ".ink.json", ".ink.svg"];

pub fn split_ext(name: &str) -> (&str, &str) {
    for e in TWO {
        let at = name.len().saturating_sub(e.len());
        if at > 0 && name.is_char_boundary(at) && name[at..].eq_ignore_ascii_case(e) {
            return name.split_at(at);
        }
    }
    match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    }
}

/// First free name: `Name`, `Name (2)`, `Name (3)`... `keep` is a path that may be taken (renaming only the case).
pub fn free_name(dir: &Path, stem: &str, ext: &str, keep: Option<&Path>) -> String {
    let same = |p: &PathBuf| keep.is_some_and(|k| k.to_string_lossy().to_lowercase() == p.to_string_lossy().to_lowercase());
    let mut n = 1;
    loop {
        let name = if n == 1 { format!("{stem}{ext}") } else { format!("{stem} ({n}){ext}") };
        let p = dir.join(&name);
        if p.symlink_metadata().is_err() || same(&p) {
            return name;
        }
        n += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_like_the_first_app() {
        assert_eq!(clean_name("  Lecture 4: waves?  "), "Lecture 4 waves");
        assert_eq!(clean_name("What is 5/7 at 10:30?"), "What is 5-7 at 10-30");
        assert_eq!(clean_name("..."), "Untitled");
        assert_eq!(clean_name(".hidden."), "hidden");
        assert_eq!(clean_name("con"), "con_");
        assert_eq!(clean_name("COM1.txt"), "COM1_.txt");
        assert_eq!(clean_name("काम की सूची"), "काम की सूची");
        assert_eq!(clean_name(&"x".repeat(200)).len(), 80);
        assert_eq!(clean_name("photo\u{202e}gpj.exe"), "photogpj.exe");
    }

    #[test]
    fn refuses_ways_out_of_the_folder() {
        for r in ["", "..", "a/..", "a/../b", "/etc", "C:/x", "a//b", "a/b/c/d", "a\\b", ".trash", "a/.history", "a/b:stream", "a/b.", "a/b "] {
            assert!(parts(r).is_err(), "{r} should be refused");
        }
        assert!(parts("English/Aux/Con.txt").is_ok(), "the first app made these, and they are ordinary files");
        assert!(parts("Physics/Waves/Wave equation.txt").is_ok());
    }

    #[test]
    fn a_drawing_has_an_ending_of_two_words() {
        assert_eq!(split_ext("Rocket.scene.json"), ("Rocket", ".scene.json"));
        assert_eq!(split_ext("A.b.Scene.PNG"), ("A.b", ".Scene.PNG"));
        assert_eq!(split_ext("Arrow.ink.svg"), ("Arrow", ".ink.svg"));
        assert_eq!(split_ext("scene.json"), ("scene", ".json"));
        assert_eq!(split_ext(".scene.json"), (".scene", ".json"));
        assert_eq!(split_ext("तस्वीर.png"), ("तस्वीर", ".png"));
        assert_eq!(split_ext("none"), ("none", ""));
    }
}
