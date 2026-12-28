//! The hard cases: the app is killed while saving, the folder is read-only, two copies of the app or another
//! program write to one page, names are long and odd, and a section has thousands of pages.

use scifi_store::export::Writer;
use scifi_store::search::{Index, Query};
use scifi_store::store::{Kind, Store};
use scifi_store::{files, StoreError};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

struct Tmp(PathBuf);
impl Tmp {
    fn new(name: &str) -> Tmp {
        let p = std::env::temp_dir().join(format!("scifi-safe-{name}-{}", files::unique()));
        fs::create_dir_all(&p).unwrap();
        Tmp(p)
    }
}
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(format!(r"\\?\{}", self.0.display()));
        let _ = fs::remove_dir_all(&self.0);
    }
}

const PAGE: &str = "N/S/P";
/// Every version is one letter many times and its own length at the end, so a mixed or cut-off file shows.
fn version(i: usize) -> String {
    let c = (b'a' + (i % 26) as u8) as char;
    format!("{}\n{}\n", c.to_string().repeat(200_000 + i * 7), i)
}
fn whole(text: &str) -> bool {
    let Some(i) = text.lines().nth(1).and_then(|l| l.parse().ok()) else { return false };
    text == version(i)
}

/// Not a test by itself: the other process of the test below. It saves as fast as it can until it is killed.
#[test]
fn child_that_keeps_saving() {
    let Some(home) = std::env::var_os("SCIFI_SAFE_CHILD") else { return };
    let s = Store::open(Path::new(&home)).unwrap();
    for i in 0.. {
        s.save_page(PAGE, &version(i), None, i % 5 == 0).unwrap();
    }
}

fn child(home: &Path) -> std::process::Child {
    Command::new(std::env::current_exe().unwrap())
        .args(["child_that_keeps_saving", "--exact"])
        .env("SCIFI_SAFE_CHILD", home)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap()
}

#[test]
fn killed_while_saving_the_page_is_always_whole() {
    let t = Tmp::new("kill");
    let s = Store::open(&t.0).unwrap();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    s.create_page("N/S", "P", Kind::Rich, &version(0)).unwrap();
    let mut seen = vec![];
    for round in 0..14 {
        let mut c = child(&t.0);
        let first = seen.last().cloned();
        let start = Instant::now();
        // Wait until it is really saving, then stop it at a different moment each time.
        while start.elapsed() < Duration::from_secs(10) && s.read_page(PAGE).ok().map(|d| d.rev) == first {
            std::thread::sleep(Duration::from_millis(5));
        }
        std::thread::sleep(Duration::from_millis(round * 7 % 40));
        c.kill().unwrap();
        c.wait().unwrap();
        let d = s.read_page(PAGE).unwrap();
        assert!(whole(&d.text), "round {round}: a cut-off page of {} letters", d.text.len());
        for v in s.history(PAGE).unwrap() {
            assert!(whole(&s.history_read(PAGE, &v.id).unwrap().text), "round {round}: a cut-off version");
        }
        assert_eq!(s.tree()[0].sections[0].pages.len(), 1, "leftovers are not pages");
        // The next save works straight away: the dead process holds no lock.
        let again = Instant::now();
        s.save_page(PAGE, &version(1000 + round as usize), Some(&d.rev), false).unwrap();
        assert!(again.elapsed() < Duration::from_secs(4));
        seen.push(s.read_page(PAGE).unwrap().rev);
    }
}

#[test]
fn two_copies_of_the_app_never_overwrite_each_other() {
    let t = Tmp::new("two");
    let s = Store::open(&t.0).unwrap();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    let p = s.create_page("N/S", "P", Kind::Plain, "0").unwrap().r;
    // Each writer adds one line at a time to what it read. If a save ever won over another, a line would be gone.
    std::thread::scope(|scope| {
        for who in ["a", "b", "c"] {
            let (root, p) = (&t.0, &p);
            scope.spawn(move || {
                let s = Store::open(root).unwrap();
                for i in 0..25 {
                    loop {
                        let d = s.read_page(p).unwrap();
                        match s.save_page(p, &format!("{}\n{who}{i}", d.text), Some(&d.rev), false) {
                            Ok(_) => break,
                            Err(StoreError::Conflict { .. }) => continue,
                            Err(e) => panic!("{e}"),
                        }
                    }
                }
            });
        }
    });
    let text = s.read_page(&p).unwrap().text;
    assert_eq!(text.lines().count(), 76, "{text}");
    // The side notes of a section are shared too: nobody's id or title may vanish.
    std::thread::scope(|scope| {
        for who in ["x?", "y?", "z?"] {
            let root = &t.0;
            scope.spawn(move || {
                let s = Store::open(root).unwrap();
                for i in 0..12 {
                    s.create_page("N/S", &format!("{who}{i}"), Kind::Plain, "").unwrap();
                }
            });
        }
    });
    let pages = s.tree()[0].sections[0].pages.clone();
    assert_eq!(pages.len(), 37);
    assert!(pages.iter().skip(1).all(|p| p.title.contains('?') && p.id.is_some()), "{pages:?}");
}

#[test]
fn another_program_saving_at_the_same_moment_is_noticed() {
    let t = Tmp::new("race");
    let s = Store::open(&t.0).unwrap();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    let p = s.create_page("N/S", "P", Kind::Plain, "start").unwrap().r;
    let file = t.0.join("N/S/P.txt");
    let d = s.read_page(&p).unwrap();
    // After the save has read and compared the page, but before it is replaced.
    let r = files::write_checked(&file, b"ours", None, || {
        fs::write(&file, "theirs").unwrap();
        let now = fs::read(&file)?;
        if files::rev(&now) != d.rev { Err(StoreError::io("changed")) } else { Ok(()) }
    });
    assert!(r.is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), "theirs");
    assert_eq!(fs::read_dir(t.0.join("N/S")).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(".~")).count(), 0);
}

#[cfg(windows)]
mod read_only {
    use super::*;

    /// Take away, or give back, the right to write in our own throwaway folder. The last step also runs on failure.
    struct Shut(PathBuf);
    fn icacls(dir: &Path, how: &[&str]) {
        let ok = Command::new("icacls").arg(dir).args(how).output().unwrap();
        assert!(ok.status.success(), "{}", String::from_utf8_lossy(&ok.stdout));
    }
    impl Shut {
        fn new(dir: &Path) -> Shut {
            icacls(dir, &["/deny", "*S-1-1-0:(OI)(CI)(WD,AD,WEA,WA,DC,DE)"]);
            Shut(dir.to_path_buf())
        }
    }
    impl Drop for Shut {
        fn drop(&mut self) {
            icacls(&self.0, &["/remove:d", "*S-1-1-0", "/T", "/C", "/Q"]);
        }
    }

    #[test]
    fn everything_can_be_read_and_nothing_pretends_to_be_saved() {
        let t = Tmp::new("readonly");
        let s = Store::open(&t.0).unwrap();
        s.create_notebook("N").unwrap();
        s.create_section("N", "S").unwrap();
        let p = s.create_page("N/S", "P", Kind::Rich, "words #tag").unwrap().r;
        let q = s.create_page("N/S", "Q", Kind::Plain, "plain").unwrap().r;
        {
            let _shut = Shut::new(&t.0);
            let mut again = Store::open(&t.0).unwrap();
            assert_eq!(again.tree()[0].sections[0].pages.len(), 2);
            for r in [&p, &q] {
                let d = again.read_page(r).unwrap();
                match again.save_page(r, "new", Some(&d.rev), false) {
                    Err(StoreError::Io { message }) => assert!(message.starts_with("Windows did not allow it."), "{message}"),
                    x => panic!("{x:?}"),
                }
                assert_eq!(again.read_page(r).unwrap().text, d.text);
                assert!(again.trash(r).is_err());
                assert!(again.rename(r, "Other").is_err());
            }
            assert!(again.create_page("N/S", "R", Kind::Plain, "x").is_err());
            assert!(again.create_page("N/S", "R", Kind::Rich, "x").is_err());
            assert!(again.make_rich(&q, "plain").is_err());
            assert_eq!(Index::new(again.root()).tags(0).len(), 1);
        }
        s.save_page(&p, "new", None, false).unwrap();
        // One file that is read-only by itself.
        let f = t.0.join("N/S/Q.txt");
        let mut right = fs::metadata(&f).unwrap().permissions();
        right.set_readonly(true);
        fs::set_permissions(&f, right.clone()).unwrap();
        assert!(s.save_page(&q, "new", None, false).is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "plain");
        #[allow(clippy::permissions_set_readonly_false)]
        right.set_readonly(false);
        fs::set_permissions(&f, right).unwrap();
        s.save_page(&q, "new", None, false).unwrap();
    }

    #[test]
    fn a_txt_that_another_app_holds_open_stays_the_page() {
        use std::os::windows::fs::OpenOptionsExt;
        let t = Tmp::new("held");
        let mut s = Store::open(&t.0).unwrap();
        s.create_notebook("N").unwrap();
        s.create_section("N", "S").unwrap();
        let q = s.create_page("N/S", "Q", Kind::Plain, "plain").unwrap();
        let held = fs::OpenOptions::new().read(true).share_mode(1).open(t.0.join("N/S/Q.txt")).unwrap(); // others may only read
        assert!(s.make_rich(&q.r, "plain").is_err());
        let pages = s.tree()[0].sections[0].pages.clone();
        assert_eq!((pages.len(), &pages[0].r, &pages[0].id), (1, &q.r, &q.id), "no second page appeared");
        assert!(s.save_page(&q.r, "x", None, false).is_err());
        drop(held);
        s.save_page(&q.r, "x", None, false).unwrap();
        assert_eq!(s.make_rich(&q.r, "x").unwrap().kind, Kind::Rich);
    }
}

#[test]
fn long_and_odd_names_go_all_the_way_round() {
    let t = Tmp::new("names");
    let mut s = Store::open(&t.0).unwrap();
    let long = "Everything I know about waves ".repeat(6);
    let nb = s.create_notebook(&long).unwrap();
    let a = s.create_section(&nb, &format!("{long}A")).unwrap();
    let b = s.create_section(&nb, &format!("{long}B")).unwrap();
    let titles = [
        long.as_str(), "🧪".repeat(80).as_str(), "CON", "nul.txt", "a/b\\c:d*e?f\"g<h>i|j", "  .hidden. ", "...", "तरंगें और ध्वनि", "مرحبا بالعالم", "波の方程式",
        "e\u{301}te\u{301}", "tab\there", "100% [done] #1 & 'more' (x)", "v1.2", "page.md", "files", "name.txt", "O’Brien; rm -rf",
    ]
    .map(str::to_string);
    for title in &titles {
        for kind in [Kind::Rich, Kind::Plain] {
            let p = s.create_page(&a, title, kind, title).unwrap();
            assert_eq!(s.read_page(&p.r).unwrap().text.trim_end(), title.trim_end(), "{title}");
            let saved = s.save_page(&p.r, &format!("{title}\nmore"), None, true).unwrap();
            assert!(saved.changed);
            assert_eq!(s.history(&p.r).unwrap().len(), 1, "{title}");
            if kind == Kind::Rich {
                s.write_file(&p.r, &format!("{title}.png"), b"x", false).unwrap();
            }
            let m = s.move_to(&p.r, &b, None).unwrap();
            assert_eq!(s.page_meta(&m.to).unwrap().title, p.title, "the title moves along");
            let gone = s.trash(&m.to).unwrap();
            let back = s.trash_restore(&gone.id).unwrap();
            assert_eq!(back, m.to);
            assert_eq!(s.history(&back).unwrap().len(), 1, "{title}: history comes back too");
            if kind == Kind::Rich {
                assert_eq!(s.files(&back).unwrap().len(), 1);
            }
        }
    }
    let all: Vec<String> = s.tree()[0].sections.iter().find(|x| x.r == b).unwrap().pages.iter().map(|p| p.title.clone()).collect();
    assert_eq!(all.len(), titles.len() * 2);
    assert!(all.contains(&"a/b\\c:d*e?f\"g<h>i|j".to_string()), "exact titles are kept");
    // Two that are the same but for the case of letters are two pages.
    let one = s.create_page(&a, "Same", Kind::Rich, "1").unwrap();
    let two = s.create_page(&a, "SAME", Kind::Rich, "2").unwrap();
    assert_ne!(one.r.to_lowercase(), two.r.to_lowercase());
    // Files with names this app would never make, put there by hand, neither break the list nor get touched.
    let dir = s.path(&a).unwrap();
    for odd in ["ends with dot.", "aux.txt", "no extension", "picture.png", "UPPER.TXT", " space first.txt"] {
        fs::write(dir.join(odd), odd).unwrap();
    }
    let shown: Vec<String> = s.tree()[0].sections.iter().find(|x| x.r == a).unwrap().pages.iter().map(|p| p.title.clone()).collect();
    assert!(shown.contains(&"UPPER".into()) && shown.contains(&" space first".into()), "{shown:?}");
    assert!(!shown.contains(&"picture".into()));
    assert_eq!(fs::read_to_string(dir.join("ends with dot.")).unwrap(), "ends with dot.");
}

#[test]
fn thousands_of_pages_stay_quick() {
    let t = Tmp::new("many");
    let many = 3000;
    for i in 0..many {
        let sec = t.0.join(format!("Big/{}", if i < 2500 { "One" } else { "Two" }));
        fs::create_dir_all(&sec).unwrap();
        let text = format!("Page {i}\nabout waves and #tag{} numbers {}\n", i % 7, i * 13);
        if i % 3 == 0 {
            fs::create_dir(sec.join(format!("Rich {i}"))).unwrap();
            fs::write(sec.join(format!("Rich {i}/page.md")), text).unwrap();
        } else {
            fs::write(sec.join(format!("Plain {i}.txt")), text).unwrap();
        }
    }
    let mut s = Store::open(&t.0).unwrap();
    let time = |what: &str, limit: u64, f: &mut dyn FnMut()| {
        let start = Instant::now();
        f();
        println!("{what}: {} ms", start.elapsed().as_millis());
        assert!(start.elapsed() < Duration::from_millis(limit), "{what} took {:?}", start.elapsed());
    };
    time("list", 4000, &mut || assert_eq!(s.tree()[0].sections[0].pages.len(), 2500));
    time("list again", 2500, &mut || assert_eq!(s.tree()[0].sections[1].pages.len(), 500));
    let mut index = Index::new(s.root());
    let q = |text: &str| Query { text: text.into(), ..Default::default() };
    time("first search", 20_000, &mut || assert_eq!(index.search(&q("waves"), 0).unwrap().total, many));
    time("next search", 1500, &mut || assert_eq!(index.search(&q("\"page 1234\""), 0).unwrap().total, 1));
    time("tags", 2500, &mut || assert_eq!(index.tags(0).len(), 7));
    time("rename one", 2500, &mut || assert_eq!(s.rename("Big/One/Rich 0", "First?").unwrap().to, "Big/One/First"));
    time("put it at the top", 4000, &mut || {
        s.move_to("Big/One/First", "Big/One", Some(0)).unwrap();
        assert_eq!(s.tree()[0].sections[0].pages[0].title, "First?");
    });
    time("make one", 2500, &mut || {
        s.create_page("Big/One", "Newest", Kind::Rich, "x").unwrap();
    });
    time("trash and back", 5000, &mut || {
        let i = s.trash("Big/One/Newest").unwrap();
        s.trash_restore(&i.id).unwrap();
    });
}

fn library() -> (Tmp, Store) {
    let t = Tmp::new("library");
    let s = Store::open(&t.0).unwrap();
    s.create_notebook("Physics").unwrap();
    s.create_section("Physics", "Waves").unwrap();
    s.create_section("Physics", "Optics").unwrap();
    (t, s)
}

#[test]
fn search_finds_words_titles_and_tags() {
    let (_t, s) = library();
    let a = s.create_page("Physics/Waves", "Wave equation", Kind::Rich, "## Speed\n\nA **wave** moves at speed `v`. #exam\n\n![Wave tank](files/w.png)<!--scifi {\"width\":60}-->\n").unwrap();
    let b = s.create_page("Physics/Optics", "Lenses", Kind::Plain, "light is a wave\n    f = 5\nwave wave").unwrap();
    s.create_page("Physics/Optics", "Nothing", Kind::Plain, "example #example").unwrap();
    let changes = s.changes();
    let mut i = Index::new(s.root());
    let mut find = |text: &str, inside: Option<&str>| i.search(&Query { text: text.into(), inside: inside.map(Into::into), ..Default::default() }, changes.load(Ordering::SeqCst)).unwrap();
    let r = find("wave", None);
    assert_eq!(r.hits.iter().map(|h| (h.r.as_str(), h.count)).collect::<Vec<_>>(), [(a.r.as_str(), 2), (b.r.as_str(), 3)], "titles first");
    assert_eq!(r.hits[0].title, [("Wave".to_string(), true), (" equation".into(), false)]);
    assert_eq!((r.hits[1].lines[1].word.as_str(), r.hits[1].lines[1].n), ("wave", 1));
    assert_eq!(find("wave speed", None).total, 1, "every word must be there");
    assert_eq!(find("scifi", None).total + find("png", None).total, 0, "the app's own notes are not words");
    assert_eq!(find("#exam", None).total, 1);
    assert_eq!(find("wave", Some("Physics/Optics")).total, 1);
    assert_eq!(find("wave", Some("Physics/Opt")).total, 0);
    assert_eq!(find("  ", None).total, 0);
    s.save_page(&b.r, "now about glass", None, false).unwrap();
    assert_eq!(find("glass", None).total, 1, "a save is found at once");
}

#[test]
fn links_are_known_from_the_other_side() {
    let (_t, mut s) = library();
    let a = s.create_page("Physics/Waves", "Wave equation", Kind::Rich, "").unwrap();
    let id = a.id.clone().unwrap();
    let by_id = s.create_page("Physics/Waves", "By id", Kind::Rich, &format!("[x](../Old%20name/page.md#p={id})")).unwrap();
    s.create_page("Physics/Optics", "By place", Kind::Rich, "[x](../../Waves/Wave%20equation/page.md)").unwrap();
    s.create_page("Physics/Optics", "By title", Kind::Plain, "see [[wave equation]]").unwrap();
    s.create_page("Physics/Optics", "Not at all", Kind::Rich, "[x](https://example.org/Waves/Wave%20equation)").unwrap();
    let changes = s.changes();
    let mut i = Index::new(s.root());
    let mut from = |r: &str| i.backlinks(r, changes.load(Ordering::SeqCst)).into_iter().map(|b| b.title).collect::<Vec<_>>();
    assert_eq!(from(&a.r), ["By id", "By place", "By title"]);
    assert_eq!(from(&by_id.r), Vec::<String>::new());
    let m = s.rename(&a.r, "Wave law").unwrap();
    assert_eq!(from(&m.to), ["By id"], "only the id survives a rename");
}

#[test]
fn exports_are_whole_and_leave_the_app_s_own_files_behind() {
    let (t, s) = library();
    let p = s.create_page("Physics/Waves", "Wave equation", Kind::Rich, "![a](files/a.png)").unwrap();
    s.write_file(&p.r, "a.png", b"picture", false).unwrap();
    s.write_file(&p.r, "b.mp4", b"film", false).unwrap();
    s.save_page(&p.r, "![a](files/a.png)\n\nmore", None, true).unwrap();
    s.create_page("Physics/Waves", "Doppler", Kind::Plain, "a\nb").unwrap();
    let only = s.create_page("Physics/Waves", "Only words", Kind::Rich, "# Hi").unwrap();
    let out = Tmp::new("out");
    let list = |d: &Path| {
        fn walk(d: &Path, top: &Path, v: &mut Vec<String>) {
            for e in fs::read_dir(d).unwrap().flatten() {
                if e.path().is_dir() { walk(&e.path(), top, v) } else { v.push(e.path().strip_prefix(top).unwrap().to_string_lossy().replace('\\', "/")) }
            }
        }
        let mut v = vec![];
        walk(d, d, &mut v);
        v.sort();
        v
    };
    assert_eq!(s.export_copy("Physics", &out.0).unwrap(), "Physics");
    assert_eq!(
        list(&out.0),
        ["Physics/Waves/Doppler.txt", "Physics/Waves/Only words/page.md", "Physics/Waves/Wave equation/files/a.png", "Physics/Waves/Wave equation/files/b.mp4", "Physics/Waves/Wave equation/page.md"]
    );
    assert_eq!(s.export_copy(&only.r, &out.0).unwrap(), "Only words.md");
    assert_eq!(s.export_copy(&only.r, &out.0).unwrap(), "Only words (2).md");
    assert!(s.export_copy("Physics", &t.0.join("Physics")).is_err(), "not into the notes themselves");
    let mut w = Writer::new(&out.0.join("Rocket.glb")).unwrap();
    w.bytes(&[0x67, 0x6c, 0, 255]).unwrap();
    assert!(!out.0.join("Rocket.glb").exists(), "nothing is there before it is whole");
    w.finish().unwrap();
    assert_eq!(fs::read(out.0.join("Rocket.glb")).unwrap(), [0x67, 0x6c, 0, 255]);

    let mut w = Writer::new(&out.0.join("Page.html")).unwrap();
    w.text("<img src=\"").unwrap();
    w.picture(&s, &p.r, "a.png").unwrap();
    w.text("\"><video src=\"").unwrap();
    assert_eq!(w.attach(&s, &p.r, "b.mp4").unwrap(), "Page files/b.mp4");
    assert_eq!(w.attach(&s, &p.r, "b.mp4").unwrap(), "Page files/b.mp4");
    assert!(w.picture(&s, &p.r, "../page.md").is_err());
    assert!(!out.0.join("Page.html").exists(), "not there until it is complete");
    w.finish().unwrap();
    assert_eq!(fs::read_to_string(out.0.join("Page.html")).unwrap(), "<img src=\"data:image/png;base64,cGljdHVyZQ==\"><video src=\"");
    assert_eq!(fs::read(out.0.join("Page files/b.mp4")).unwrap(), b"film");
}

/// Names Windows once kept for devices. The first app makes files with them on Windows 11, and lists them.
#[test]
fn old_pages_with_the_names_of_devices_are_shown_opened_and_backed_up() {
    let t = Tmp::new("devices");
    let root = PathBuf::from(format!(r"\\?\{}", t.0.display()));
    let pages = ["English/Grammar/Aux. verbs.txt", "English/Grammar/Con.txt", "English/Grammar/COM1.txt", "English/Grammar/Nul. hypothesis.txt", "English/Aux/a.txt", "Prn/Notes/b.txt"];
    for p in pages {
        let p = root.join(p.replace('/', "\\"));
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, "words").unwrap();
    }
    let mut s = Store::open(&t.0).unwrap();
    let tree = s.tree();
    let mut seen: Vec<String> = tree.iter().flat_map(|n| &n.sections).flat_map(|x| &x.pages).map(|p| p.r.clone()).collect();
    seen.sort();
    let mut all = pages.map(String::from).to_vec();
    all.sort();
    assert_eq!(seen, all);
    for p in pages {
        assert_eq!(s.read_page(p).unwrap().text, "words", "{p}");
        s.save_page(p, "more words", None, true).unwrap();
        assert_eq!(s.history(p).unwrap().len(), 1, "{p}");
    }
    let out = Tmp::new("devices-out");
    let zip = out.0.join("b.zip");
    let made = s.backup(&zip, "test", 0, &Default::default()).unwrap();
    assert_eq!((made.notebooks, made.pages), (2, 6), "nothing is left out without a word");
    let back = s.bring_back(&zip, &["Prn".into(), "English".into()], "backup", &Default::default()).unwrap();
    assert_eq!((back.notebooks.len(), back.damaged.len()), (2, 0));
    assert_eq!(s.read_page("English (backup)/Grammar/Con.txt").unwrap().text, "more words");
    // The trash and a new name work too, and new things get names every program can open.
    let item = s.trash("English/Grammar/Con.txt").unwrap();
    assert_eq!(s.trash_restore(&item.id).unwrap(), "English/Grammar/Con.txt");
    assert_eq!(s.rename("English/Aux", "Helping verbs").unwrap().to, "English/Helping verbs");
    assert_eq!(s.create_page("English/Grammar", "Con", Kind::Rich, "").unwrap().r, "English/Grammar/Con_");
}

/// Another program has the list of titles open and shares it with nobody.
#[cfg(windows)]
#[test]
fn a_list_of_titles_that_is_in_use_is_not_an_empty_one() {
    use std::os::windows::fs::OpenOptionsExt;
    let t = Tmp::new("in-use");
    let mut s = Store::open(&t.0).unwrap();
    s.create_notebook("N").unwrap();
    s.create_section("N", "S").unwrap();
    for title in ["Why: a/b?", "What is 5/7?"] {
        s.create_page("N/S", title, Kind::Rich, "").unwrap();
    }
    s.move_to("N/S/What is 5-7", "N/S", Some(0)).unwrap();
    s.set_color("N/S", Some("rose".into())).unwrap();
    let list = t.0.join("N/S/.scifi.json");
    let titles = |s: &Store| s.tree()[0].sections[0].pages.iter().map(|p| p.title.clone()).collect::<Vec<_>>();
    let before = fs::read(&list).unwrap();
    let hold = |ms: u64| {
        let f = fs::OpenOptions::new().read(true).share_mode(4).open(&list).unwrap(); // only deleting is shared
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(ms));
            drop(f);
        })
    };
    // For a moment: the app waits.
    let h = hold(900);
    let new = s.create_page("N/S", "How: 1/2?", Kind::Rich, "words").unwrap();
    h.join().unwrap();
    assert_eq!(titles(&s), ["What is 5/7?", "Why: a/b?", "How: 1/2?"]);
    assert!(new.id.is_some());
    // For longer: nothing is changed, and that is said. A new page is made all the same, under a plain name.
    let after = fs::read(&list).unwrap();
    assert!(after.len() > before.len());
    let h = hold(14_000);
    for r in [s.rename("N/S/Why a-b", "Because").map(|_| ()), s.set_order("N/S", vec![]), s.trash("N/S/Why a-b").map(|_| ())] {
        assert!(r.unwrap_err().text().contains("Another program is using"));
    }
    assert_eq!(s.create_page("N/S", "Now: 3/4?", Kind::Plain, "kept").unwrap().r, "N/S/Now 3-4.txt");
    h.join().unwrap();
    assert_eq!(fs::read(&list).unwrap(), after);
    assert_eq!(titles(&s), ["What is 5/7?", "Why: a/b?", "How: 1/2?", "Now 3-4"]);
    s.rename("N/S/Why a-b", "Because").unwrap();
    assert_eq!(titles(&s)[1], "Because");
}
