//! The promises the app makes about notes, checked on a real throwaway folder.

use scifi_store::store::{Kind, Store};
use scifi_store::{files, StoreError};
use std::fs;
use std::path::PathBuf;

struct Tmp(PathBuf);
impl Tmp {
    fn new(name: &str) -> Tmp {
        let p = std::env::temp_dir().join(format!("scifi-store-{name}-{}", files::unique()));
        fs::create_dir_all(&p).unwrap();
        Tmp(p)
    }
    fn put(&self, r: &str, text: &str) {
        let p = self.0.join(r);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    fn read(&self, r: &str) -> String {
        fs::read_to_string(self.0.join(r)).unwrap()
    }
    fn has(&self, r: &str) -> bool {
        self.0.join(r).exists()
    }
    fn open(&self) -> Store {
        Store::open(&self.0).unwrap()
    }
}
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn old_notes() -> Tmp {
    let t = Tmp::new("old");
    t.put("Physics/Waves/Wave equation.txt", "SHM:\r\n    F = -kx\r\n");
    std::thread::sleep(std::time::Duration::from_millis(20));
    t.put("Physics/Waves/Doppler effect.txt", "pitch");
    t.put("Physics/Optics/Lenses.txt", "");
    t.put(".trash/20261208-155900 Old idea.txt", "keep me");
    t.put(".settings.json", "{}");
    t
}

fn every_file(t: &Tmp) -> Vec<(PathBuf, Vec<u8>, std::time::SystemTime)> {
    fn walk(d: &std::path::Path, v: &mut Vec<(PathBuf, Vec<u8>, std::time::SystemTime)>) {
        for e in fs::read_dir(d).unwrap().flatten() {
            if e.path().is_dir() { walk(&e.path(), v) } else { v.push((e.path(), fs::read(e.path()).unwrap(), e.metadata().unwrap().modified().unwrap())) }
        }
    }
    let mut v = vec![];
    walk(&t.0, &mut v);
    v.sort();
    v
}

#[test]
fn opening_and_reading_old_notebooks_changes_nothing() {
    let t = old_notes();
    let before = every_file(&t);
    let s = t.open();
    let tree = s.tree();
    assert_eq!(tree.len(), 1);
    let waves = tree[0].sections.iter().find(|x| x.title == "Waves").unwrap();
    assert_eq!(waves.pages.iter().map(|p| p.title.as_str()).collect::<Vec<_>>(), ["Wave equation", "Doppler effect"], "oldest first, as before");
    let d = s.read_page("Physics/Waves/Wave equation.txt").unwrap();
    assert_eq!(d.text, "SHM:\n    F = -kx\n");
    assert_eq!(d.meta.kind, Kind::Plain);
    assert_eq!(s.peek(&["Physics/Waves/Wave equation.txt".into(), "Physics/Waves/None.txt".into()]).unwrap().len(), 1);
    s.save_page("Physics/Waves/Wave equation.txt", &d.text, Some(&d.rev), false).unwrap();
    assert_eq!(s.trash_list().len(), 1);
    assert_eq!(before, every_file(&t));
}

#[test]
fn saving_keeps_line_endings_age_and_the_old_version() {
    let t = old_notes();
    let s = t.open();
    let r = "Physics/Waves/Wave equation.txt";
    let born = fs::metadata(t.0.join(r)).unwrap().created().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(30));
    let d = s.read_page(r).unwrap();
    let a = s.save_page(r, "one\ntwo\n", Some(&d.rev), false).unwrap();
    assert!(a.changed);
    assert_eq!(t.read(r), "one\r\ntwo\r\n");
    assert_eq!(fs::metadata(t.0.join(r)).unwrap().created().unwrap(), born);
    let h = s.history(r).unwrap();
    assert_eq!(h.len(), 1);
    assert_eq!(s.history_read(r, &h[0].id).unwrap().text, "SHM:\n    F = -kx\n");
    // Typing on does not make a version for every save.
    s.save_page(r, "one\ntwo\nthree\n", Some(&a.rev), false).unwrap();
    assert_eq!(s.history(r).unwrap().len(), 1);
    s.save_page(r, "four\n", None, true).unwrap();
    assert_eq!(s.history(r).unwrap().len(), 2);
    assert!(fs::read_dir(t.0.join("Physics/Waves")).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".~")));
}

#[test]
fn losing_much_of_a_page_at_once_keeps_what_was_there() {
    let t = old_notes();
    let s = t.open();
    let r = "Physics/Waves/Doppler effect.txt";
    let long = "word ".repeat(200);
    s.save_page(r, &long, None, true).unwrap();
    let before = s.history(r).unwrap().len();
    s.save_page(r, &format!("{long}more"), None, false).unwrap();
    assert_eq!(s.history(r).unwrap().len(), before, "typing on makes no version yet");
    s.save_page(r, "x", None, false).unwrap(); // select all, one key
    let h = s.history(r).unwrap();
    assert_eq!(s.history_read(r, &h[0].id).unwrap().text, format!("{long}more"));
}

#[test]
fn words_of_a_page_that_vanished_can_be_put_back() {
    let t = old_notes();
    let s = t.open();
    let r = "Physics/Waves/Doppler effect.txt";
    let d = s.read_page(r).unwrap();
    fs::remove_dir_all(t.0.join("Physics/Waves")).unwrap();
    assert!(matches!(s.save_page(r, "typed since", Some(&d.rev), false), Err(StoreError::NotFound { .. })));
    let p = s.put_back(r, "typed since").unwrap();
    assert_eq!((p.r.as_str(), t.read(r).as_str()), (r, "typed since"));
    assert_eq!(s.put_back(r, "again").unwrap().r, "Physics/Waves/Doppler effect (2).txt", "nothing is replaced");
    assert_eq!(s.put_back("Chemistry/Acids/pH", "7").unwrap().kind, Kind::Rich);
    assert!(s.put_back("../a/b", "x").is_err());
}

#[test]
fn a_page_changed_elsewhere_is_not_overwritten() {
    let t = old_notes();
    let s = t.open();
    let r = "Physics/Waves/Doppler effect.txt";
    let d = s.read_page(r).unwrap();
    t.put(r, "written by another app");
    match s.save_page(r, "mine", Some(&d.rev), false) {
        Err(StoreError::Conflict { text, .. }) => assert_eq!(text, "written by another app"),
        x => panic!("{x:?}"),
    }
    assert_eq!(t.read(r), "written by another app");
}

#[test]
fn old_encodings_are_kept_before_the_first_save() {
    let t = old_notes();
    fs::write(t.0.join("Physics/Optics/Ansi.txt"), b"caf\xe9").unwrap();
    let s = t.open();
    let r = "Physics/Optics/Ansi.txt";
    assert_eq!(s.read_page(r).unwrap().text, "café");
    s.save_page(r, "café au lait", None, false).unwrap();
    let h = s.history(r).unwrap();
    assert_eq!(fs::read(t.0.join("Physics/Optics/.history/Ansi.txt").join(&h[0].id)).unwrap(), b"caf\xe9");
    assert_eq!(t.read(r), "café au lait");
}

#[test]
fn a_page_and_its_files_stay_together() {
    let t = Tmp::new("rich");
    let mut s = t.open();
    let nb = s.create_notebook("Physics").unwrap();
    let a = s.create_section(&nb, "Waves").unwrap();
    let b = s.create_section(&nb, "Optics").unwrap();
    let p = s.create_page(&a, "What is 5/7?", Kind::Rich, "hello").unwrap();
    assert_eq!((p.r.as_str(), p.title.as_str()), ("Physics/Waves/What is 5-7", "What is 5/7?"));
    s.write_file(&p.r, "wave.png", b"png", false).unwrap();
    assert_eq!(s.write_file(&p.r, "wave.png", b"png2", false).unwrap().name, "wave (2).png");
    let m = s.rename(&p.r, "Fractions: part 1").unwrap();
    assert_eq!(m.to, "Physics/Waves/Fractions part 1");
    let m = s.move_to(&m.to, &b, Some(0)).unwrap();
    assert_eq!(t.read("Physics/Optics/Fractions part 1/files/wave.png"), "png");
    let meta = s.page_meta(&m.to).unwrap();
    assert_eq!((meta.title.as_str(), &meta.id), ("Fractions: part 1", &p.id), "title and link id travel too");
    let c = s.copy_page(&m.to, &a).unwrap();
    assert_eq!(s.files(&c.r).unwrap().len(), 2);
    assert_ne!(c.id, p.id);
    let m = s.rename(&nb, "physics").unwrap();
    assert_eq!(m.to, "physics", "changing only the case is allowed");
    assert_eq!(s.files("physics/Optics/Fractions part 1").unwrap().len(), 2);
}

#[test]
fn trash_brings_back_everything() {
    let t = old_notes();
    let mut s = t.open();
    let r = "Physics/Waves/Wave equation.txt";
    s.save_page(r, "new words", None, false).unwrap();
    s.rename(r, "Equation").unwrap();
    let r = "Physics/Waves/Equation.txt";
    assert_eq!(s.history(r).unwrap().len(), 1, "history follows a rename");
    let item = s.trash(r).unwrap();
    assert!(!t.has(r));
    assert_eq!((item.kind.as_str(), item.title.as_str(), item.from.as_str()), ("page", "Equation", r));
    // Something else took its place meanwhile: nothing is replaced.
    t.put(r, "another");
    let back = s.trash_restore(&item.id).unwrap();
    assert_eq!(back, "Physics/Waves/Equation (2).txt");
    assert_eq!(s.read_page(&back).unwrap().text, "new words");
    assert_eq!(s.history(&back).unwrap().len(), 1);
    // A whole notebook, and a page whose notebook is gone.
    let one = s.trash("Physics/Optics/Lenses.txt").unwrap();
    s.trash("Physics").unwrap();
    assert_eq!(s.trash_restore(&one.id).unwrap(), "Physics/Optics/Lenses.txt");
    // Deleted by the first app, which kept no record.
    let old = s.trash_list().into_iter().find(|i| i.title == "Old idea").unwrap();
    assert_eq!(s.trash_restore(&old.id).unwrap(), "Restored/Pages/Old idea.txt");
    assert!(s.trash_restore(&old.id).is_err());
}

#[test]
fn a_plain_page_can_become_a_folder_without_losing_the_txt() {
    let t = old_notes();
    let mut s = t.open();
    let r = "Physics/Waves/Wave equation.txt";
    assert!(matches!(s.write_file(r, "a.png", b"x", false), Err(StoreError::PlainPage { .. })));
    let id = s.ensure_id(r).unwrap();
    let born = s.page_meta(r).unwrap().created;
    let p = s.make_rich(r, "SHM:\n\n    F = -kx\n").unwrap();
    assert_eq!((p.r.as_str(), p.kind, p.id, p.created), ("Physics/Waves/Wave equation", Kind::Rich, Some(id), born));
    let h = s.history(&p.r).unwrap();
    let v = s.history_read(&p.r, &h[0].id).unwrap();
    assert_eq!((v.text.as_str(), v.format.as_str()), ("SHM:\n    F = -kx\n", "txt"));
    let item = &s.trash_list()[0];
    assert_eq!(fs::read(t.0.join(".trash").join(&item.id)).unwrap(), b"SHM:\r\n    F = -kx\r\n");
}

#[test]
fn big_files_arrive_in_pieces_or_not_at_all() {
    let t = Tmp::new("import");
    let mut s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "").unwrap();
    let id = s.import_begin(&p.r, "C:\\Users\\x\\Lecture 4.MP4").unwrap();
    s.import_chunk(&id, 0, b"abc").unwrap();
    assert!(s.import_chunk(&id, 9, b"zzz").is_err());
    assert!(s.files(&p.r).unwrap().is_empty(), "an unfinished copy is not shown");
    let m = s.rename(&p.r, "Renamed").unwrap();
    s.import_chunk(&id, 3, b"def").unwrap();
    let f = s.import_finish(&id).unwrap();
    assert_eq!((f.name.as_str(), f.size, f.kind.as_str(), f.mime.as_str()), ("Lecture 4.mp4", 6, "video", "video/mp4"));
    let id = s.import_begin(&m.to, "b.png").unwrap();
    s.import_chunk(&id, 0, b"abc").unwrap();
    s.import_cancel(&id);
    assert!(s.import_chunk(&id, 3, b"d").is_err());
    assert_eq!(fs::read_dir(t.0.join("N/S/Renamed/files")).unwrap().count(), 1);
    for bad in ["run.exe", "page.html", "x.js", "noext", "../../evil.bat"] {
        assert!(s.import_begin(&m.to, bad).is_err(), "{bad}");
    }
}

#[test]
fn drawings_keep_their_earlier_versions() {
    let t = Tmp::new("drawing");
    let s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "").unwrap();
    s.write_file(&p.r, "Spring.scene.json", b"{\"v\":1}", true).unwrap();
    s.write_file(&p.r, "Spring.scene.json", b"{\"v\":2}", true).unwrap();
    assert_eq!(t.read("N/S/P/files/Spring.scene.json"), "{\"v\":2}");
    assert_eq!(fs::read_dir(t.0.join("N/S/P/.history/files/Spring.scene.json")).unwrap().count(), 1);
}

#[test]
fn nothing_outside_the_folder_can_be_reached() {
    let t = old_notes();
    let outside = Tmp::new("outside");
    outside.put("S/secret.txt", "secret");
    let s = t.open();
    for r in ["../x", "Physics/../../x", "C:/Windows/win.ini", "Physics/Waves/..", ".trash/x/y", "Physics/.history/Wave equation.txt"] {
        assert!(s.read_page(r).is_err(), "{r}");
        assert!(s.trash(r).is_err(), "{r}");
        assert!(s.file_path(r, "a.png").is_err(), "{r}");
    }
    assert!(s.file_path("Physics/Waves/Wave equation.txt", "../page.md").is_err());
    assert!(s.trash_restore("../Physics").is_err());
    // A junction needs no special rights, so a page folder could hide one.
    #[cfg(windows)]
    {
        let link = t.0.join("Link");
        let ok = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&outside.0).output().unwrap();
        assert!(ok.status.success());
        assert!(s.tree().iter().all(|n| n.title != "Link"));
        assert!(s.read_page("Link/S/secret.txt").is_err());
        fs::remove_dir(link).unwrap();
    }
}

#[test]
fn things_made_in_the_same_moment_stay_in_that_order() {
    let t = Tmp::new("moment");
    let s = Store::open(&t.0).unwrap();
    let names: Vec<String> = (0..30).rev().map(|i| format!("Day {i}")).collect();
    for n in &names {
        s.create_notebook(n).unwrap();
        s.create_section("Day 29", n).unwrap();
        s.create_page("Day 29/Day 29", n, if n.ends_with('5') { Kind::Plain } else { Kind::Rich }, "").unwrap();
    }
    let tree = Store::open(&t.0).unwrap().tree();
    assert_eq!(tree.iter().map(|x| &x.title).collect::<Vec<_>>(), names.iter().collect::<Vec<_>>());
    assert_eq!(tree[0].sections.iter().map(|x| &x.title).collect::<Vec<_>>(), names.iter().collect::<Vec<_>>());
    assert_eq!(tree[0].sections[0].pages.iter().map(|x| &x.title).collect::<Vec<_>>(), names.iter().collect::<Vec<_>>());
}

#[test]
fn order_and_colours_are_remembered_and_optional() {
    let t = old_notes();
    let mut s = t.open();
    s.move_to("Physics/Waves/Doppler effect.txt", "Physics/Waves", Some(0)).unwrap();
    s.set_color("Physics/Waves", Some("violet".into())).unwrap();
    let find = |s: &Store| s.tree()[0].sections.iter().find(|x| x.title == "Waves").unwrap().clone();
    assert_eq!(find(&s).pages[0].title, "Doppler effect");
    assert_eq!(find(&s).color.as_deref(), Some("violet"));
    let p = s.create_page("Physics/Waves", "Newest", Kind::Plain, "").unwrap();
    assert_eq!(find(&s).pages.last().unwrap().r, p.r);
    t.put("Physics/Waves/.scifi.json", "{ damaged");
    assert_eq!(find(&s).pages.len(), 3, "a damaged settings file hides nothing");
    s.ensure_id("Physics/Waves/Newest.txt").unwrap();
    assert!(t.has("Physics/Waves/.scifi.damaged.json"));
}

#[test]
fn a_picture_comes_along_to_another_page_and_a_recording_grows() {
    let t = Tmp::new("along");
    let mut s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let a = s.create_page(&sec, "A", Kind::Rich, "").unwrap().r;
    let b = s.create_page(&sec, "B", Kind::Rich, "").unwrap().r;
    let film: Vec<u8> = (0..9_000_000u32).map(|i| (i % 251) as u8).collect(); // more than one piece
    s.write_file(&a, "film.mp4", &film, false).unwrap();
    s.write_file(&b, "film.mp4", b"another", false).unwrap();
    let id = s.import_begin(&b, "film.mp4").unwrap();
    let (mut done, mut steps) = (0, 0);
    while done < film.len() as u64 {
        let (now, all) = s.import_from(&id, &a, "film.mp4").unwrap();
        assert_eq!(all, film.len() as u64);
        assert!(now > done);
        (done, steps) = (now, steps + 1);
    }
    assert_eq!((steps, s.import_finish(&id).unwrap().name.as_str()), (2, "film (2).mp4"));
    assert!(fs::read(t.0.join("N/S/B/files/film (2).mp4")).unwrap() == film);
    assert_eq!(t.read("N/S/B/files/film.mp4"), "another");
    let id = s.import_begin(&b, "x.png").unwrap();
    for (page, name) in [(a.as_str(), "none.png"), ("N/S/None", "film.mp4"), (a.as_str(), "../page.md"), ("../x/y", "film.mp4")] {
        assert!(s.import_from(&id, page, name).is_err(), "{page} {name}");
    }
    s.import_cancel(&id);

    // Half a file does not go to the trash with its page, also when the whole section goes.
    for gone in [b.as_str(), sec.as_str()] {
        let page = if gone == b { b.clone() } else { s.create_page(&sec, "C", Kind::Rich, "").unwrap().r };
        let id = s.import_begin(&page, "film.mp4").unwrap();
        s.import_chunk(&id, 0, b"half").unwrap();
        let bin = s.trash(gone).unwrap();
        assert!(s.import_chunk(&id, 4, b"more").is_err());
        s.import_cancel(&id);
        assert!(!every_file(&t).iter().any(|f| f.0.to_string_lossy().contains(".part-")), "{gone}");
        s.trash_restore(&bin.id).unwrap();
    }

    s.write_file(&a, "Voice.webm", b"one", false).unwrap();
    assert_eq!(s.append_file(&a, "Voice.webm", 3, b" two").unwrap().size, 7);
    assert!(s.append_file(&a, "Voice.webm", 3, b"late").is_err());
    assert_eq!(t.read("N/S/A/files/Voice.webm"), "one two");
    s.fill_file(&a, "Voice.webm", 4, b"TW").unwrap();
    assert!(s.fill_file(&a, "Voice.webm", 6, b"xx").is_err(), "past the end");
    assert_eq!(t.read("N/S/A/files/Voice.webm"), "one TWo");
    s.write_file(&a, "a.png", b"png", false).unwrap();
    for name in ["a.png", "none.webm", "..\\page.md"] {
        assert!(s.append_file(&a, name, 3, b"x").is_err(), "{name}");
        assert!(s.fill_file(&a, name, 0, b"x").is_err(), "{name}");
    }
}

#[test]
fn one_file_of_a_page_goes_to_the_trash_and_back() {
    let t = Tmp::new("file-trash");
    let s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "words").unwrap().r;
    s.write_file(&p, "film 1.mp4", b"film", false).unwrap();
    let i = s.trash_file(&p, "film 1.mp4").unwrap();
    assert!(s.trash_file_path(&i.id, None).unwrap().is_file());
    for (id, name) in [(i.id.as_str(), Some("film 1.mp4")), ("../Physics", None), ("nothing", None), (".origin.json", None)] {
        assert!(s.trash_file_path(id, name).is_err(), "{id} {name:?}");
    }
    assert_eq!((i.kind.as_str(), i.title.as_str(), i.from.as_str()), ("file", "film 1.mp4", "N/S/P/files/film 1.mp4"));
    assert!(s.files(&p).unwrap().is_empty());
    assert_eq!(s.trash_list().len(), 1);
    s.write_file(&p, "film 1.mp4", b"a newer one", false).unwrap();
    assert_eq!(s.trash_restore(&i.id).unwrap(), p);
    assert_eq!((t.read("N/S/P/files/film 1.mp4").as_str(), t.read("N/S/P/files/film 1 (2).mp4").as_str()), ("a newer one", "film"));
    assert!(s.trash_list().is_empty());
    // The page went to the trash after its file: the file waits until the page is back.
    let i = s.trash_file(&p, "film 1.mp4").unwrap();
    let page = s.trash(&p).unwrap();
    assert!(matches!(s.trash_restore(&i.id), Err(StoreError::NotFound { .. })));
    assert_eq!(s.trash_restore(&page.id).unwrap(), p);
    assert_eq!(s.trash_restore(&i.id).unwrap(), p);
    assert_eq!(t.read("N/S/P/files/film 1.mp4"), "a newer one");
    for (page, name) in [(p.as_str(), "none.png"), (p.as_str(), "../page.md"), (p.as_str(), "page.md"), ("N/S", "x.png")] {
        assert!(s.trash_file(page, name).is_err(), "{page} {name}");
    }
    let i = s.trash_file(&p, "film 1.mp4").unwrap();
    s.trash_delete(&i.id).unwrap();
    assert_eq!(fs::read_dir(t.0.join(".trash")).unwrap().count(), 0);
}

#[test]
fn drawings_with_long_names_never_take_each_others_place() {
    let t = Tmp::new("long-names");
    let s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "").unwrap().r;
    let same = "Ink on How the first steam engines changed the way people worked and travelled in towns";
    for end in [".ink.json", ".scene.json"] {
        // Two names that are the same for as long as a name may be.
        let one = s.write_file(&p, &format!("{same} - page 1{end}"), b"one", false).unwrap().name;
        let two = s.write_file(&p, &format!("{same} - page 2{end}"), b"two", false).unwrap().name;
        assert_ne!(one, two);
        for words in ["two, more", "two, and more again"] {
            assert_eq!(s.write_file(&p, &two, words.as_bytes(), true).unwrap().name, two, "the very file that was named");
        }
        let read = |n: &str| t.read(&format!("{p}/files/{n}"));
        assert_eq!((read(&one).as_str(), read(&two).as_str()), ("one", "two, and more again"));
    }
    for bad in ["../page.md", "a/b.ink.json", ".x.ink.json", "run.exe"] {
        assert!(s.write_file(&p, bad, b"x", true).is_err(), "{bad}");
    }
}

#[test]
fn a_drawing_that_was_emptied_can_be_brought_back() {
    let t = Tmp::new("drawing-past");
    let s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "").unwrap().r;
    let (first, full) = (format!("[{}]", "1,".repeat(300)), format!("[{}]", "1,".repeat(400)));
    for words in [first.as_str(), full.as_str(), "[]"] {
        s.write_file(&p, "House.scene.json", words.as_bytes(), true).unwrap();
    }
    let past = s.file_history(&p, "House.scene.json").unwrap();
    assert_eq!(past.len(), 2, "the one from the start, and the full one from a moment ago");
    assert_eq!(s.file_history_read(&p, "House.scene.json", &past[0].id).unwrap(), full);
    assert!(s.file_history(&p, "None.scene.json").unwrap().is_empty());
    // Bringing one back keeps what is there now, though it is only a moment old, and that is the way back.
    let was = s.file_restore(&p, "House.scene.json", &past[0].id).unwrap().unwrap();
    assert_eq!(t.read(&format!("{p}/files/House.scene.json")), full);
    assert_eq!(s.file_history_read(&p, "House.scene.json", &was).unwrap(), "[]");
    let again = s.file_restore(&p, "House.scene.json", &was).unwrap().unwrap();
    assert_eq!((t.read(&format!("{p}/files/House.scene.json")).as_str(), s.file_history_read(&p, "House.scene.json", &again).unwrap()), ("[]", full.clone()));
    s.trash_file(&p, "House.scene.json").unwrap();
    assert_eq!(s.file_restore(&p, "House.scene.json", &again).unwrap(), None, "its file was gone");
    assert_eq!(t.read(&format!("{p}/files/House.scene.json")), full);
    for (name, id) in [("House.scene.json", "../../page.md"), ("../page.md", past[0].id.as_str()), ("a.png", past[0].id.as_str())] {
        assert!(s.file_history_read(&p, name, id).is_err(), "{name} {id}");
    }
}

#[test]
fn what_was_deleted_finds_its_place_after_renames() {
    let t = Tmp::new("follow");
    let mut s = t.open();
    let nb = s.create_notebook("S").unwrap();
    let sec = s.create_section(&nb, "Coast").unwrap();
    let p = s.create_page(&sec, "Seaside", Kind::Rich, "words").unwrap().r;
    let other = s.create_page(&sec, "Cliffs", Kind::Plain, "high").unwrap().r;
    s.write_file(&p, "sea.png", b"sea", false).unwrap();
    s.write_file(&p, "sand.png", b"sand", false).unwrap();
    let (sea, sand) = (s.trash_file(&p, "sea.png").unwrap(), s.trash_file(&p, "sand.png").unwrap());
    let cliffs = s.trash(&other).unwrap();

    // The page gets another name, and a new page takes the old one. Then the notebook gets another name too.
    let now = s.rename(&p, "Better name").unwrap().to;
    let new = s.create_page(&sec, "Seaside", Kind::Rich, "another page").unwrap().r;
    assert_eq!(s.trash_restore(&sea.id).unwrap(), now);
    assert!(s.files(&new).unwrap().is_empty(), "not into the page that only has the old name");
    s.rename("S", "Sea").unwrap();
    s.rename("Sea/Coast", "Shore").unwrap();
    assert_eq!(s.trash_restore(&cliffs.id).unwrap(), "Sea/Shore/Cliffs.txt");
    assert_eq!(s.tree().len(), 1, "no second notebook was made for it");
    let away = s.create_section("Sea", "Away").unwrap();
    let now = s.move_to("Sea/Shore/Better name", &away, None).unwrap().to;
    assert_eq!(s.trash_restore(&sand.id).unwrap(), now);
    assert_eq!(s.files(&now).unwrap().len(), 2);

    // Its page is in the trash as well, or gone for good: that is said, and the file stays.
    let sea = s.trash_file(&now, "sea.png").unwrap();
    let page = s.trash(&now).unwrap();
    let why = |r: scifi_store::Result<String>| r.unwrap_err().text().to_string();
    assert_eq!(why(s.trash_restore(&sea.id)), "The page this file belongs to is in the trash too. Put back “Better name” first.");
    s.trash_delete(&page.id).unwrap();
    assert_eq!(why(s.trash_restore(&sea.id)), "The page this file belongs to is gone. The file stays in the trash.");
    assert_eq!(s.trash_list().len(), 1);
}

#[test]
fn a_page_called_history_is_in_the_trash_like_any_other() {
    let t = old_notes();
    let s = t.open();
    s.create_page("Physics/Waves", "Browser.history", Kind::Rich, "kept").unwrap();
    s.create_page("Physics/Waves", "Browser", Kind::Rich, "another").unwrap();
    s.save_page("Physics/Waves/Doppler effect.txt", "words with a past", None, true).unwrap();
    let ids: Vec<String> = ["Browser.history", "Browser", "Doppler effect.txt"].iter().map(|n| s.trash(&format!("Physics/Waves/{n}")).unwrap().id).collect();
    let titles: Vec<String> = s.trash_list().into_iter().map(|i| i.title).collect();
    assert_eq!(titles.len(), 4, "with the old idea, and without the versions of the plain page: {titles:?}");
    assert!(titles.iter().any(|x| x == "Browser.history"));
    s.trash_delete(&ids[1]).unwrap();
    assert_eq!(s.trash_restore(&ids[0]).unwrap(), "Physics/Waves/Browser.history", "and deleting “Browser” left it alone");
    assert_eq!(s.trash_restore(&ids[2]).unwrap(), "Physics/Waves/Doppler effect.txt");
    assert_eq!(s.history("Physics/Waves/Doppler effect.txt").unwrap().len(), 1);
}

#[test]
fn a_small_page_that_was_wiped_is_kept_with_the_empty_one_after_it() {
    let t = old_notes();
    let s = t.open();
    let r = "Physics/Waves/Doppler effect.txt";
    for words in ["pitch rises", "", "sirens"] {
        s.save_page(r, words, None, false).unwrap();
    }
    let past = |s: &Store| s.history(r).unwrap().iter().map(|v| s.history_read(r, &v.id).unwrap().text).collect::<Vec<_>>();
    assert_eq!(past(&s), ["", "pitch rises", "pitch"], "the wiped words, and that they were wiped");
    s.save_page(r, "sirens and trains", None, false).unwrap();
    assert_eq!(past(&s).len(), 3, "typing on makes no version");
    // A new page that is still empty has no past.
    let p = s.create_page("Physics/Waves", "New", Kind::Plain, "").unwrap().r;
    s.save_page(&p, "one", None, false).unwrap();
    assert!(s.history(&p).unwrap().is_empty());
}

#[test]
fn the_versions_of_a_drawing_go_to_the_trash_and_come_back_with_it() {
    let t = Tmp::new("versions");
    let mut s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "P", Kind::Rich, "").unwrap().r;
    let name = "Ink drawing.ink.json";
    let past = |s: &Store, p: &str, n: &str| s.file_history(p, n).unwrap().iter().map(|v| s.file_history_read(p, n, &v.id).unwrap()).collect::<Vec<_>>();
    for words in ["[1]", "[1, 2, 3, 4]", r#"{ "strokes": [] }"#] {
        s.write_file(&p, name, words.as_bytes(), true).unwrap();
    }
    assert_eq!(past(&s, &p, name), ["[1, 2, 3, 4]", "[1]"]);
    let gone = s.trash_file(&p, name).unwrap();
    assert!(!t.has(&format!("{p}/.history/files/{name}")), "nothing is left for the next drawing of that name");
    assert_eq!(s.trash_list().len(), 1, "the versions are no thing of their own");
    let lost = |s: &Store, p: &str| s.gone_drawings(p).unwrap().into_iter().map(|d| (d.name, d.trash)).collect::<Vec<_>>();
    assert_eq!((lost(&s, &p), past(&s, &p, name).len()), (vec![(name.to_string(), Some(gone.id.clone()))], 2));
    // Also after the page got another name, and only on that page.
    let p = s.rename(&p, "Q").unwrap().to;
    let other = s.create_page(&sec, "P", Kind::Rich, "").unwrap().r;
    assert_eq!((lost(&s, &p).len(), lost(&s, &other).len()), (1, 0));
    assert!(s.file_history(&other, name).unwrap().is_empty());
    // Nor when that page came from File Explorer and has no id yet.
    fs::remove_dir_all(t.0.join(&other)).unwrap();
    t.put("N/S/P/page.md", "not mine");
    let list = t.read("N/S/.scifi.json");
    assert!(list.contains("\"Q\"") && lost(&s, "N/S/P").is_empty(), "{list}");
    s.write_file(&p, name, b"[7]", false).unwrap();
    assert!(past(&s, &p, name).is_empty() && lost(&s, &p).is_empty(), "a new drawing has no past");
    assert_eq!(s.trash_restore(&gone.id).unwrap(), p);
    assert_eq!(past(&s, &p, "Ink drawing (2).ink.json"), ["[1, 2, 3, 4]", "[1]"]);
    assert_eq!(t.read(&format!("{p}/files/{name}")), "[7]");
    // Deleted for good, they go too.
    let gone = s.trash_file(&p, "Ink drawing (2).ink.json").unwrap();
    s.trash_delete(&gone.id).unwrap();
    assert_eq!(fs::read_dir(t.0.join(".trash")).unwrap().count(), 0);

    // The drawing was deleted in File Explorer, or by an earlier build that left the versions behind: the page still
    // offers them, and a new drawing gets another name.
    s.write_file(&p, name, b"[8]", true).unwrap();
    fs::remove_file(t.0.join(&p).join("files").join(name)).unwrap();
    assert_eq!((lost(&s, &p), past(&s, &p, name)), (vec![(name.to_string(), None)], vec!["[7]".to_string()]));
    assert_eq!(s.write_file(&p, name, b"[9]", false).unwrap().name, "Ink drawing (2).ink.json");
    let id = s.import_begin(&p, name).unwrap();
    s.import_chunk(&id, 0, b"[10]").unwrap();
    assert_eq!(s.import_finish(&id).unwrap().name, "Ink drawing (3).ink.json");
    let v = s.file_history(&p, name).unwrap()[0].id.clone();
    assert_eq!(s.file_restore(&p, name, &v).unwrap(), None);
    assert_eq!(t.read(&format!("{p}/files/{name}")), "[7]");
    // A whole page keeps them in its folder, as before.
    let page = s.trash(&p).unwrap();
    assert_eq!(past(&s, &s.trash_restore(&page.id).unwrap(), name), ["[7]"]);
}

#[test]
fn a_file_goes_back_when_the_list_of_ids_is_gone_or_damaged() {
    for damaged in [false, true] {
        let t = Tmp::new("ids");
        let s = t.open();
        let nb = s.create_notebook("N").unwrap();
        let sec = s.create_section(&nb, "S").unwrap();
        let p = s.create_page(&sec, "Seaside", Kind::Rich, "words").unwrap();
        for n in ["sea.png", "sand.png", "sun.png"] {
            s.write_file(&p.r, n, n.as_bytes(), false).unwrap();
        }
        let (sea, sand) = (s.trash_file(&p.r, "sea.png").unwrap(), s.trash_file(&p.r, "sand.png").unwrap());
        let list = t.0.join("N/S/.scifi.json");
        let was = fs::read(&list).unwrap();
        if damaged { fs::write(&list, &was[..40.min(was.len() / 2)]).unwrap() } else { fs::remove_file(&list).unwrap() }
        // Deleting something more gives the page an id again: the one it had.
        s.trash_file(&p.r, "sun.png").unwrap();
        assert_eq!(s.ensure_id(&p.r).unwrap(), p.id.clone().unwrap());
        fs::remove_file(&list).unwrap();
        assert_eq!(s.trash_restore(&sea.id).unwrap(), p.r);
        assert_eq!(t.read("N/S/Seaside/files/sea.png"), "sea.png");

        // Its page is in the trash, and the list is gone again. A page without an id that lies there now is another one.
        let page = s.trash(&p.r).unwrap();
        fs::remove_file(&list).unwrap();
        t.put("N/S/Seaside/page.md", "not the same page");
        let e = s.trash_restore(&sand.id).unwrap_err().text().to_string();
        assert_eq!(e, "The page this file belongs to is in the trash too. Put back “Seaside” first.");
        assert!(!t.has("N/S/Seaside/files/sand.png"));
        assert_ne!(s.ensure_id("N/S/Seaside").unwrap(), p.id.clone().unwrap());
        // The same when a whole section with it is in the trash.
        let back = s.trash_restore(&page.id).unwrap();
        assert_eq!(back, "N/S/Seaside (2)");
        assert_eq!(s.trash_restore(&sand.id).unwrap(), back);
        let sand = s.trash_file(&back, "sand.png").unwrap();
        s.trash("N/S").unwrap();
        t.put("N/S/Seaside (2)/page.md", "not the same page either");
        assert!(s.trash_restore(&sand.id).is_err());
        assert!(!t.has("N/S/Seaside (2)/files/sand.png"));
    }
}

const UNSURE: &str = "It is not certain which page this file belongs to, so it stays in the trash.";

/// `N` with a page that has a drawing, and the same notebook out of a backup beside it: its pages have the same ids.
fn twins(name: &str) -> (Tmp, Store, PathBuf) {
    let t = Tmp::new(name);
    let s = t.open();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    s.create_page("N/S", "P", Kind::Rich, "words").unwrap();
    s.write_file("N/S/P", "A.ink.json", b"[1]", false).unwrap();
    s.write_file("N/S/P", "sea.png", b"sea", false).unwrap();
    let zip = t.0.with_extension("zip");
    s.backup(&zip, "test", 0, &Default::default()).unwrap();
    s.bring_back(&zip, &["N".into()], "copy", &Default::default()).unwrap();
    assert_eq!(s.ensure_id("N/S/P").unwrap(), s.ensure_id("N (copy)/S/P").unwrap());
    (t, s, zip)
}

#[test]
fn a_page_and_its_twin_from_a_backup_keep_their_own_drawings_in_the_trash() {
    let (t, mut s, zip) = twins("twins");
    let (p, q, a) = ("N/S/P", "N (copy)/S/P", "A.ink.json");
    for (page, one, two) in [(p, "1, 11", "1, 11, 111"), (q, "2, 22", "2, 22, 222")] {
        for lines in [one, "", two] {
            s.write_file(page, a, format!("{{ \"strokes\": [{lines}] }}").as_bytes(), true).unwrap();
        }
    }
    let past = |s: &Store, page: &str| s.file_history(page, a).unwrap().iter().map(|v| s.file_history_read(page, a, &v.id).unwrap()).collect::<Vec<_>>();
    let (own, other) = (past(&s, p), past(&s, q));
    assert_ne!(own, other);
    // Deleted from both, the copy's last.
    let (one, two) = (s.trash_file(p, a).unwrap(), s.trash_file(q, a).unwrap());
    for (page, gone, versions) in [(p, &one, &own), (q, &two, &other)] {
        let g = s.gone_drawings(page).unwrap();
        assert_eq!((g.len(), g[0].trash.as_deref(), &past(&s, page)), (1, Some(gone.id.as_str()), versions), "{page}");
    }
    let v = s.file_history(p, a).unwrap().last().unwrap().id.clone();
    s.file_restore(p, a, &v).unwrap();
    assert_eq!((t.read("N/S/P/files/A.ink.json").as_str(), &past(&s, q)), ("[1]", &other), "nothing was taken from the copy");
    // The copy's page gets another name, and then another section. Its files find it there.
    let sea = s.trash_file(q, "sea.png").unwrap();
    let mine = s.rename(q, "Mine").unwrap().to;
    assert_eq!(s.trash_restore(&two.id).unwrap(), mine);
    assert_eq!(past(&s, &mine), other);
    let away = s.create_section("N (copy)", "Away").unwrap();
    let mine = s.move_to(&mine, &away, None).unwrap().to;
    assert_eq!(s.trash_restore(&sea.id).unwrap(), mine);
    // It comes out of the trash under another name.
    let sea = s.trash_file(&mine, "sea.png").unwrap();
    let page = s.trash(&mine).unwrap();
    assert_eq!(s.trash_restore(&sea.id).unwrap_err().text(), "The page this file belongs to is in the trash too. Put back “Mine” first.");
    s.create_page(&away, "Mine", Kind::Rich, "another").unwrap();
    let back = s.trash_restore(&page.id).unwrap();
    assert_eq!((back.as_str(), s.trash_restore(&sea.id).unwrap().as_str()), ("N (copy)/Away/Mine (2)", back.as_str()));
    // Its page is gone for good. The other one with that id is not its page.
    let sea = s.trash_file(&back, "sea.png").unwrap();
    let page = s.trash(&back).unwrap();
    s.trash_delete(&page.id).unwrap();
    assert_eq!(s.trash_restore(&sea.id).unwrap_err().text(), UNSURE);
    assert!(t.has("N/S/P/files/sea.png") && !t.has("N/S/P/files/sea (2).png"));
    fs::remove_file(zip).unwrap();
}

#[test]
fn a_backup_that_takes_the_place_of_its_notebook_gets_only_its_own_files() {
    let (t, mut s, zip) = twins("place");
    s.trash("N (copy)").unwrap();
    let before = s.trash_file("N/S/P", "sea.png").unwrap();
    let old = s.trash("N").unwrap();
    s.bring_back(&zip, &["N".into()], "copy", &Default::default()).unwrap();
    let after = s.trash_file("N/S/P", "sea.png").unwrap();
    assert_eq!(s.trash_restore(&before.id).unwrap_err().text(), "The page this file belongs to is in the trash too. Put back “N” first.");
    // The files are told apart by when they went, and that is written down to the millisecond.
    assert_eq!(s.trash_restore(&old.id).unwrap(), "N (2)");
    assert_eq!(s.trash_restore(&before.id).unwrap(), "N (2)/S/P");
    s.rename("N", "New").unwrap();
    assert_eq!(s.trash_restore(&after.id).unwrap(), "New/S/P");
    // Without its page it stays, however many others there are, or only one.
    let after = s.trash_file("New/S/P", "sea.png").unwrap();
    fs::remove_dir_all(t.0.join("New")).unwrap();
    assert_eq!(s.trash_restore(&after.id).unwrap_err().text(), UNSURE);
    fs::remove_file(zip).unwrap();
}

#[test]
fn a_lost_list_never_leads_a_file_to_another_page() {
    let t = Tmp::new("lost-list");
    let mut s = t.open();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    let p = s.create_page("N/S", "P", Kind::Rich, "words").unwrap();
    for n in ["sea.png", "sand.png"] {
        s.write_file(&p.r, n, n.as_bytes(), false).unwrap();
    }
    let (sea, sand) = (s.trash_file(&p.r, "sea.png").unwrap(), s.trash_file(&p.r, "sand.png").unwrap());
    // A new page takes the name of the renamed one, and then the list of ids is lost.
    let q = s.rename(&p.r, "Q").unwrap().to;
    s.create_page("N/S", "P", Kind::Rich, "another").unwrap();
    let list = t.0.join("N/S/.scifi.json");
    fs::remove_file(&list).unwrap();
    assert_eq!(s.trash_restore(&sea.id).unwrap(), q);
    assert_eq!(s.ensure_id(&q).unwrap(), p.id.clone().unwrap());
    assert_ne!(s.ensure_id("N/S/P").unwrap(), p.id.unwrap(), "links to the one do not lead to the other");
    // The same done by another program, which tells nobody: now it can't be known, and the file waits.
    fs::remove_file(&list).unwrap();
    fs::rename(t.0.join(&q), t.0.join("N/S/R")).unwrap();
    fs::rename(t.0.join("N/S/P"), t.0.join(&q)).unwrap();
    assert_eq!(s.trash_restore(&sand.id).unwrap_err().text(), UNSURE);
    assert_eq!(s.trash_list().len(), 1);
    assert!(!t.has("N/S/Q/files/sand.png"));
    // A section with another name from outside still has its list, so its pages are known.
    fs::rename(t.0.join("N/S/R"), t.0.join("N/S/P")).unwrap();
    fs::rename(t.0.join(&q), t.0.join("N/S/R")).unwrap();
    fs::rename(t.0.join("N/S/P"), t.0.join(&q)).unwrap();
    s.ensure_id(&q).unwrap();
    fs::rename(t.0.join("N/S"), t.0.join("N/Shore")).unwrap();
    assert_eq!(s.trash_restore(&sand.id).unwrap(), "N/Shore/Q");
}

#[cfg(windows)]
#[test]
fn a_list_of_ids_that_is_in_use_is_not_a_missing_one() {
    use std::os::windows::fs::OpenOptionsExt;
    let t = Tmp::new("busy-ids");
    let mut s = t.open();
    let nb = s.create_notebook("N").unwrap();
    let sec = s.create_section(&nb, "S").unwrap();
    let p = s.create_page(&sec, "Seaside", Kind::Rich, "words").unwrap().r;
    s.write_file(&p, "sea.png", b"sea", false).unwrap();
    let sea = s.trash_file(&p, "sea.png").unwrap();
    s.rename(&p, "Better name").unwrap();
    let new = s.create_page(&sec, "Seaside", Kind::Rich, "another page").unwrap().r;
    let held = fs::OpenOptions::new().read(true).share_mode(0).open(t.0.join("N/S/.scifi.json")).unwrap();
    assert!(s.trash_restore(&sea.id).is_err());
    drop(held);
    assert!(s.files(&new).unwrap().is_empty(), "not into the page that only has the old name");
    assert_eq!(s.trash_restore(&sea.id).unwrap(), "N/S/Better name");
}
