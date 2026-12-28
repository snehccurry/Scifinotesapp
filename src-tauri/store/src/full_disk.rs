//! The disk fills up in the middle of every kind of write. Whatever was there must still be there, whole,
//! and no half-written leftovers may show up as notes.

use crate::files::faults::space;
use crate::store::{Kind, Store};
use crate::{export, files, StoreError};
use std::fs;
use std::path::{Path, PathBuf};

fn folder(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("scifi-full-{name}-{}", files::unique()));
    fs::create_dir_all(&p).unwrap();
    p
}

fn all(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    let mut v = vec![];
    for e in fs::read_dir(dir).unwrap().flatten() {
        if e.path().is_dir() { v.extend(all(&e.path())) } else { v.push((e.path(), fs::read(e.path()).unwrap())) }
    }
    v.sort();
    v
}

fn full<T: std::fmt::Debug>(r: crate::Result<T>) {
    match r {
        Err(StoreError::Io { message }) => assert_eq!(message, "The disk is full."),
        x => panic!("expected a full disk, got {x:?}"),
    }
}

#[test]
fn nothing_is_lost_or_half_written() {
    let dir = folder("notes");
    let mut s = Store::open(&dir).unwrap();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let rich = s.create_page(&sec, "Rich", Kind::Rich, "good words").unwrap();
    let plain = s.create_page(&sec, "Plain", Kind::Plain, "good words").unwrap();
    s.write_file(&rich.r, "a.scene.json", b"{\"v\":1}", true).unwrap();
    s.write_file(&rich.r, "Voice.webm", b"what was said", false).unwrap();
    let before = all(&dir);
    for room in [0, 3, 12] {
        for r in [&rich.r, &plain.r] {
            space(Some(room));
            full(s.save_page(r, "many new words that do not fit any more", None, true));
            space(None);
            assert_eq!(s.read_page(r).unwrap().text, "good words");
        }
        space(Some(room.min(3)));
        full(s.create_page(&sec, "New", Kind::Rich, "words"));
        full(s.create_page(&sec, "New", Kind::Plain, "words"));
        full(s.write_file(&rich.r, "a.scene.json", b"{\"v\":2, \"more\": 1}", true));
        full(s.make_rich(&plain.r, "# good words"));
        let id = s.import_begin(&rich.r, "film.mp4").unwrap();
        full(s.import_chunk(&id, 0, b"0123456789"));
        s.import_cancel(&id);
        // A recording keeps every whole piece and nothing of the one that did not fit.
        full(s.append_file(&rich.r, "Voice.webm", 13, b" and what came next"));
        space(None);
        // Versions of the good words may have been added; everything that was there still is.
        let now = all(&dir);
        for f in &before {
            assert!(now.contains(f), "{:?}", f.0);
        }
        let odd: Vec<_> = now.iter().map(|f| f.0.to_string_lossy().to_string()).filter(|p| p.contains(".~") || p.contains(".part-")).collect();
        assert!(odd.is_empty(), "{odd:?}");
        assert_eq!(s.tree()[0].sections[0].pages.len(), 2);
    }
    // Room again: the same save works, and the first words are in the history.
    s.save_page(&rich.r, "many new words", None, true).unwrap();
    let h = s.history(&rich.r).unwrap();
    assert_eq!(s.history_read(&rich.r, &h[0].id).unwrap().text, "good words");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn an_export_that_does_not_fit_leaves_nothing() {
    let (dir, out) = (folder("from"), folder("to"));
    let s = Store::open(&dir).unwrap();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "words").unwrap();
    s.write_file(&p.r, "a.png", &[7; 500], false).unwrap();
    space(Some(100));
    full(s.export_copy(&nb, &out));
    space(Some(100));
    let mut w = export::Writer::new(&out.join("N.html")).unwrap();
    w.text("<p>").unwrap();
    full(w.picture(&s, &p.r, "a.png"));
    drop(w);
    space(None);
    assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
    assert_eq!(s.export_copy(&nb, &out).unwrap(), "N");
    assert_eq!(fs::read(out.join("N/S/P/files/a.png")).unwrap(), [7; 500]);
    for d in [dir, out] {
        fs::remove_dir_all(d).unwrap();
    }
}

#[test]
fn a_backup_that_does_not_fit_leaves_nothing_either_way() {
    let (dir, out) = (folder("backup"), folder("backup-out"));
    let s = Store::open(&dir).unwrap();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let mut x = 1u64;
    let noise: String = std::iter::repeat_with(|| {
        x = x.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
        char::from(b'a' + ((x >> 40) % 26) as u8)
    })
    .take(60_000)
    .collect();
    s.create_page(&sec, "A", Kind::Rich, &noise).unwrap();
    let (to, p) = (out.join("b.zip"), crate::backup::Progress::default());
    let before = all(&dir);
    for room in [0, 10, 20_000] {
        space(Some(room));
        full(s.backup(&to, "test", 0, &p));
        space(None);
        assert!(all(&out).is_empty());
    }
    s.backup(&to, "test", 0, &p).unwrap();
    for room in [0, 10, 30_000] {
        space(Some(room));
        full(s.bring_back(&to, &["N".into()], "backup", &p));
        space(None);
        assert_eq!(all(&dir), before);
    }
    assert_eq!(s.bring_back(&to, &["N".into()], "backup", &p).unwrap().notebooks.len(), 1);
    fs::remove_dir_all(&dir).unwrap();
    fs::remove_dir_all(&out).unwrap();
}
