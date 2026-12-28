//! A backup must bring everything back, and a bad one must never do harm.

use scifi_store::backup::{Contents, Progress};
use scifi_store::store::Kind;
use scifi_store::{files, Store, StoreError};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::Relaxed;
use std::time::{Duration, SystemTime};

struct Dir(PathBuf);
impl Dir {
    fn new(name: &str) -> Dir {
        let p = std::env::temp_dir().join(format!("scifi-backup-{name}-{}", files::unique()));
        fs::create_dir_all(&p).unwrap();
        Dir(p)
    }
    fn at(&self, p: &str) -> PathBuf {
        self.0.join(p)
    }
}
impl Drop for Dir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn all(dir: &Path) -> Vec<(String, Vec<u8>)> {
    fn go(dir: &Path, at: &str, v: &mut Vec<(String, Vec<u8>)>) {
        for e in fs::read_dir(dir).unwrap().flatten() {
            let r = format!("{at}{}", e.file_name().to_string_lossy());
            if e.path().is_dir() { go(&e.path(), &format!("{r}/"), v) } else { v.push((r, fs::read(e.path()).unwrap())) }
        }
    }
    let mut v = vec![];
    go(dir, "", &mut v);
    v.sort();
    v
}

/// Two notebooks with old and new pages, a film, a drawing, history, colours and a title no folder can have.
fn notes(d: &Dir) -> Store {
    let s = Store::open(&d.0).unwrap();
    let nb = s.create_notebook("Physics").unwrap();
    let waves = s.create_section(&nb, "Waves").unwrap();
    s.create_page(&waves, "First", Kind::Plain, "SHM:\n    F = -kx\n").unwrap();
    let lab = s.create_page(&waves, "What is 5/7?", Kind::Rich, "one").unwrap();
    let film: Vec<u8> = (0..3_000_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect();
    s.write_file(&lab.r, "film.webm", &film, true).unwrap();
    s.write_file(&lab.r, "Rocket.scene.json", b"{\"v\":1}", true).unwrap();
    let rev = s.read_page(&lab.r).unwrap().rev;
    s.save_page(&lab.r, "two", Some(&rev), true).unwrap();
    s.set_color(&nb, Some("amber".into())).unwrap();
    s.create_section(&nb, "Empty").unwrap();
    let other = s.create_notebook("कविता").unwrap();
    let sec = s.create_section(&other, "नई").unwrap();
    s.create_page(&sec, "पहला", Kind::Rich, "शब्द").unwrap();
    s
}
fn names(c: &Contents) -> Vec<&str> {
    c.notebooks.iter().map(|n| n.name.as_str()).collect()
}
fn made(s: &Store, to: &Path) -> scifi_store::backup::Made {
    s.backup(to, "test", 330, &Progress::default()).unwrap()
}
fn strs(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

#[test]
fn everything_comes_back_as_it_was() {
    let (d, out, empty) = (Dir::new("notes"), Dir::new("out"), Dir::new("empty"));
    let s = notes(&d);
    s.create_page("Physics/Waves", "Gone", Kind::Rich, "x").unwrap();
    s.trash("Physics/Waves/Gone").unwrap();
    fs::write(d.at("Physics/.~0123456789abcdef"), "half").unwrap();
    let old = SystemTime::now() - Duration::from_secs(90 * 86_400);
    files::set_times(&fs::OpenOptions::new().write(true).open(d.at("Physics/Waves/First.txt")).unwrap(), old, old + Duration::from_secs(60));
    let before = all(&d.0);
    let (to, p) = (out.at("b.zip"), Progress::default());
    let m = s.backup(&to, "test", 330, &p).unwrap();
    assert_eq!((m.notebooks, m.pages, m.files), (2, 3, 2));
    assert_eq!(m.size, fs::metadata(&to).unwrap().len());
    assert!(p.done.load(Relaxed) >= 6_000_000, "written, then read back");
    assert_eq!(all(&d.0), before, "making a backup changes nothing");
    assert_eq!(fs::read_dir(&out.0).unwrap().count(), 1);

    let fresh = Store::open(&empty.0).unwrap();
    let c = fresh.look_into(&to).unwrap();
    assert_eq!(names(&c), ["Physics", "कविता"]);
    let n = &c.notebooks[0];
    assert_eq!((n.pages, n.files, n.color.as_deref(), n.there), (2, 2, Some("amber"), false));
    let back = fresh.bring_back(&to, &strs(&["Physics", "कविता"]), "backup 28 Dec 2026", &Progress::default()).unwrap();
    assert_eq!((back.notebooks, back.damaged.len()), (strs(&["Physics", "कविता"]), 0));
    let (a, b) = (s.tree(), fresh.tree());
    assert_eq!(serde_json::to_string(&a[0]).unwrap(), serde_json::to_string(&b[0]).unwrap(), "names, titles, ids, colours, ages and order");
    let kept: Vec<_> = before.into_iter().filter(|(r, _)| !r.starts_with(".trash") && !r.contains(".~") && r != ".scifi.json").collect();
    let now: Vec<_> = all(&empty.0).into_iter().filter(|(r, _)| r != ".scifi.json").collect();
    assert_eq!(now, kept);
    assert_eq!(fresh.history("Physics/Waves/What is 5-7").unwrap().len(), 1);
    assert!(b[0].sections.iter().any(|s| s.title == "Empty"));
}

#[test]
fn a_notebook_that_is_here_stays_and_the_other_comes_in_beside_it() {
    let (d, out) = (Dir::new("beside"), Dir::new("out"));
    let s = notes(&d);
    let to = out.at("b.zip");
    made(&s, &to);
    let page = "Physics/Waves/First.txt";
    s.save_page(page, "newer words", None, false).unwrap();
    let before: Vec<_> = all(&d.0).into_iter().filter(|(r, _)| r.starts_with("Physics/")).collect();
    let c = s.look_into(&to).unwrap();
    assert!(c.notebooks[0].there);
    let beside = "Physics (backup 28 Dec 2026)".to_string();
    for n in 0..2 {
        let back = s.bring_back(&to, &strs(&["Physics"]), "backup 28 Dec 2026", &Progress::default()).unwrap().notebooks;
        assert_eq!(back, [if n == 0 { beside.clone() } else { format!("{beside} (2)") }]);
        assert!(s.read_page(&format!("{}/Waves/First.txt", back[0])).unwrap().text.contains("F = -kx"));
    }
    let after: Vec<_> = all(&d.0).into_iter().filter(|(r, _)| r.starts_with("Physics/")).collect();
    assert_eq!(after, before);
    assert_eq!(s.tree().len(), 4);
}

#[test]
fn a_cut_off_a_foreign_and_a_newer_file_are_refused_and_change_nothing() {
    let (d, out, empty) = (Dir::new("cut"), Dir::new("out"), Dir::new("empty"));
    let s = notes(&d);
    let to = out.at("b.zip");
    made(&s, &to);
    let whole = fs::read(&to).unwrap();
    let fresh = Store::open(&empty.0).unwrap();
    let says = |bytes: &[u8], what: &str| {
        let f = out.at("x.zip");
        fs::write(&f, bytes).unwrap();
        for e in [fresh.look_into(&f).unwrap_err(), fresh.bring_back(&f, &strs(&["Physics"]), "backup 28 Dec 2026", &Progress::default()).unwrap_err()] {
            assert!(e.text().contains(what), "{}", e.text());
        }
    };
    for part in [4, whole.len() / 2, whole.len() - 30] {
        says(&whole[..part], "not complete");
    }
    says(b"", "not a backup");
    says(b"MZ something else", "not a backup");
    let zip = |entries: &[(&str, &str)]| {
        let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
        for (n, b) in entries {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b.as_bytes()).unwrap();
        }
        z.finish().unwrap().into_inner()
    };
    says(&zip(&[("holiday.jpg", "x")]), "not a backup");
    says(&zip(&[("Notes/Physics/a.txt", "x"), ("backup.json", r#"{"v":9,"at":1,"app":"9","times":{}}"#)]), "newer version");
    says(&zip(&[("backup.json", "{")]), "damaged");
    assert_eq!(all(&empty.0).len(), 0);
}

#[test]
fn names_that_lead_out_of_the_notes_folder_are_not_followed() {
    let (out, empty) = (Dir::new("out"), Dir::new("inner"));
    let inner = empty.at("notes");
    let s = Store::open(&inner).unwrap();
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
    let o = zip::write::SimpleFileOptions::default();
    for n in ["Notes/../../evil.txt", "Notes/N/../../../evil.txt", "Notes/N/S/../../evil.txt", "/Notes/N/evil.txt", "Notes/N/C:/evil.txt", "Notes/N/S/evil.txt:stream", "Notes/N/S/.hidden/evil.txt", "Notes/N/S\\..\\..\\evil.txt", "Notes/N/S/nul.txt", "Notes/.trash/evil.txt", "evil.txt", "Notes/N/S/good.txt"] {
        z.start_file(n, o).unwrap();
        z.write_all(b"words").unwrap();
    }
    z.start_file("backup.json", o).unwrap();
    z.write_all(br#"{"v":1,"at":1798452930123,"app":"x","times":{}}"#).unwrap();
    let f = out.at("evil.zip");
    fs::write(&f, z.finish().unwrap().into_inner()).unwrap();
    assert_eq!(names(&s.look_into(&f).unwrap()), ["N"]);
    s.bring_back(&f, &strs(&["N"]), "backup 28 Dec 2026", &Progress::default()).unwrap();
    for bad in ["..", "../x", ".trash", ""] {
        assert!(s.bring_back(&f, &strs(&[bad]), "backup 28 Dec 2026", &Progress::default()).is_err());
    }
    let there: Vec<String> = all(&empty.0).into_iter().map(|x| x.0).filter(|r| !r.ends_with(".scifi.json")).collect();
    // The name of a device is an ordinary file here, as it was in the first app: its words are in it.
    assert_eq!(there, ["notes/N/S/good.txt", "notes/N/S/nul.txt"]);
    assert_eq!(s.read_page("N/S/nul.txt").unwrap().text, "words");
}

#[test]
fn a_damaged_file_is_named_and_the_rest_comes_back() {
    let (d, out, empty) = (Dir::new("damaged"), Dir::new("out"), Dir::new("empty"));
    let s = notes(&d);
    let to = out.at("b.zip");
    made(&s, &to);
    let mut bytes = fs::read(&to).unwrap();
    // The film lies in the backup as it is, so one of its bytes can be turned over.
    let film = fs::read(d.at("Physics/Waves/What is 5-7/files/film.webm")).unwrap();
    let at = bytes.windows(64).position(|w| w == &film[1_000_000..1_000_064]).unwrap();
    bytes[at] ^= 0xFF;
    // And the words of the same page: the packed bytes right behind its name.
    let name = b"Notes/Physics/Waves/What is 5-7/page.md";
    let w = bytes.windows(name.len()).position(|w| w == name).unwrap() + name.len();
    bytes[w..w + 4].copy_from_slice(&[0xFF; 4]);
    fs::write(&to, bytes).unwrap();
    let fresh = Store::open(&empty.0).unwrap();
    let mut back = fresh.bring_back(&to, &strs(&["Physics"]), "backup 28 Dec 2026", &Progress::default()).unwrap();
    back.damaged.sort();
    assert_eq!(back.damaged, ["Physics/Waves/What is 5-7/files/film.webm", "Physics/Waves/What is 5-7/page.md"]);
    let page = fresh.read_page("Physics/Waves/What is 5-7").unwrap();
    assert!(page.text.contains("damaged in the backup"));
    assert_eq!(fresh.files("Physics/Waves/What is 5-7").unwrap().len(), 1, "the drawing is there, half a film is not");
    let old = fresh.history("Physics/Waves/What is 5-7").unwrap();
    assert_eq!(fresh.history_read("Physics/Waves/What is 5-7", &old[0].id).unwrap().text, "one");
    assert!(fresh.read_page("Physics/Waves/First.txt").unwrap().text.contains("F = -kx"));
}

#[test]
fn stopping_leaves_nothing_behind_and_the_old_backup_whole() {
    let (d, out) = (Dir::new("stop"), Dir::new("out"));
    let s = notes(&d);
    let to = out.at("b.zip");
    made(&s, &to);
    let was = fs::read(&to).unwrap();
    let p = Progress::default();
    p.stop.store(true, Relaxed);
    assert!(matches!(s.backup(&to, "test", 330, &p), Err(StoreError::Cancelled { .. })));
    assert_eq!(fs::read(&to).unwrap(), was);
    assert_eq!(fs::read_dir(&out.0).unwrap().count(), 1);
    let before = all(&d.0);
    assert!(matches!(s.bring_back(&to, &strs(&["Physics"]), "backup 28 Dec 2026", &p), Err(StoreError::Cancelled { .. })));
    assert_eq!(all(&d.0), before);
    assert!(s.backup(&d.at("Physics/b.zip"), "test", 330, &Progress::default()).is_err(), "not into the notes themselves");
}

#[test]
fn a_page_renamed_meanwhile_is_not_lost() {
    let (d, out) = (Dir::new("busy"), Dir::new("out"));
    let s = Store::open(&d.0).unwrap();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    for i in 0..60 {
        s.create_page(&sec, &format!("Page {i}"), Kind::Rich, &format!("words {i} ").repeat(400)).unwrap();
    }
    let mut other = Store::open(&d.0).unwrap();
    let busy = std::thread::spawn(move || {
        for i in (0..60).rev() {
            other.rename(&format!("N/S/Page {i}"), &format!("A new name {i}")).unwrap();
        }
    });
    let to = out.at("b.zip");
    made(&s, &to);
    busy.join().unwrap();
    let empty = Dir::new("empty");
    let fresh = Store::open(&empty.0).unwrap();
    fresh.bring_back(&to, &strs(&["N"]), "backup 28 Dec 2026", &Progress::default()).unwrap();
    let tree = fresh.tree();
    let there: Vec<String> = tree[0].sections[0].pages.iter().map(|p| fresh.read_page(&p.r).unwrap().text).collect();
    for i in 0..60 {
        assert!(there.iter().any(|t| t.starts_with(&format!("words {i} "))), "page {i} is missing");
    }
}
