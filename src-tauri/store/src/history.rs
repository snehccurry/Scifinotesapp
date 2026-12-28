//! Earlier versions, as plain files. A plain page keeps them in `Section/.history/Page.txt/`,
//! a page folder in `Page/.history/`.

use crate::error::{Result, StoreError};
use crate::files;
use crate::names::{is_plain, last_of, split_ext};
use crate::store::Store;
use crate::time;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

pub const DIR: &str = ".history";
/// While someone keeps typing, one version is kept for every five minutes.
const GAP: u64 = 5 * 60_000;
const DAY: u64 = 86_400_000;
/// So much of the end of a drawing says whether there is anything in it.
const END: usize = 4000;
/// So many versions that were lost right after stay for one hour or one day: as many as an hour of writing makes.
const LOSSES: usize = 12;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: String,
    /// When that version was saved, in milliseconds.
    pub at: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionText {
    pub text: String,
    /// `txt` or `md`: a page folder made from a .txt page keeps its first versions as .txt.
    pub format: String,
}

pub fn dir_for(page: &Path, plain: bool) -> PathBuf {
    if plain {
        page.with_file_name(DIR).join(page.file_name().unwrap_or_default())
    } else {
        page.join(DIR)
    }
}

pub fn list(dir: &Path) -> Vec<Version> {
    list_at(dir, files::now_ms())
}

/// The names give the order. When the PC's clock was ahead for a while, a name can say a day that has not come yet:
/// then `at` is when the file itself was written.
fn list_at(dir: &Path, now: u64) -> Vec<Version> {
    let mut v: Vec<(u64, Version)> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_file())
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            let (name, m) = (time::parse(&id)?, e.metadata().ok()?);
            let at = if name <= now { name } else { m.modified().map_or(name, files::ms) };
            Some((name, Version { at, size: m.len(), id }))
        })
        .collect();
    v.sort_by(|(a, x), (b, y)| b.cmp(a).then(y.id.cmp(&x.id)));
    v.into_iter().map(|x| x.1).collect()
}

/// Nothing is in it: a page without a word, or a drawing without a line or a thing. Small drawings are mostly made of
/// what is around their lines and things, so an empty one is known by its words and not by its size.
pub(crate) fn blank(bytes: &[u8]) -> bool {
    let end = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(END)..]);
    ["\"things\": []", "\"strokes\": []"].iter().any(|x| end.contains(x)) || (bytes.len() < END && end.trim().is_empty())
}

/// The same for a file. None when it can't be read just now.
fn blank_file(p: &Path, size: u64) -> Option<bool> {
    if size >= 64 && !p.extension().is_some_and(|e| e.eq_ignore_ascii_case("json")) {
        return Some(false); // an empty page is a few line ends at most
    }
    let (mut f, mut end) = (fs::File::open(p).ok()?, vec![]);
    f.seek(SeekFrom::Start(size.saturating_sub(END as u64))).ok()?;
    f.read_to_end(&mut end).ok()?;
    Some(blank(&end))
}

/// More than a third of it went. Saving a page (`much_less` in store.rs) and thinning ask the same.
pub(crate) fn a_third_less(was: usize, is: usize) -> bool {
    is * 3 < was * 2
}

/// There was something in a version, and what came after it is nothing, or a third of it went. In doubt it is so.
fn lost(before: &Path, was: u64, after: &Path, is: u64) -> bool {
    // A long drawing that grew is not empty, so most need no look inside.
    let nothing = || is < was.max(END as u64) && blank_file(after, is) != Some(false);
    (a_third_less(was as usize, is as usize) || nothing()) && blank_file(before, was) != Some(true)
}

/// Copy the version now on disk into history if enough time has passed, or always with `force`.
pub fn keep(file: &Path, dir: &Path, force: bool) -> Result<()> {
    keep_at(file, dir, force, files::now_ms())
}

fn keep_at(file: &Path, dir: &Path, force: bool, now: u64) -> Result<()> {
    let at = files::modified(file);
    let all = list_at(dir, now);
    let newest = all.first();
    // One that says it was written later than now is from a clock that was ahead: nobody knows how old it is.
    let due = newest.is_none_or(|n| n.at > now || at.saturating_sub(n.at) >= GAP) || now.saturating_sub(at) >= GAP;
    // What is left after a wipe is kept as well, before something else takes its place: only so can `thin` still tell
    // later that the version before it was the last full one.
    let wiped = || {
        let size = fs::metadata(file).map(|m| m.len()).unwrap_or(0);
        newest.is_some_and(|n| lost(&dir.join(&n.id), n.size, file, size) && (n.size > size + 200 || blank_file(file, size) == Some(true)))
    };
    if !force && !due && !wiped() {
        return Ok(());
    }
    let bytes = fs::read(file)?;
    if let Some(n) = newest {
        if fs::read(dir.join(&n.id)).is_ok_and(|b| b == bytes) {
            return Ok(());
        }
    }
    fs::create_dir_all(dir)?;
    let ext = file.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    // A file that another program brought can be older than the last version, and still it came after that one.
    let last = newest.and_then(|n| time::parse(&n.id)).unwrap_or(0);
    let mut t = if at > last { at } else { now.max(last + 1) };
    while dir.join(format!("{}{ext}", time::stamp(t))).exists() {
        t += 1;
    }
    files::write_atomic(&dir.join(format!("{}{ext}", time::stamp(t))), &bytes)?;
    thin(dir, now);
    Ok(())
}

/// Everything from the last day stays. After that one hour keeps only a few for a week, and then one day does: the
/// newest, the largest, and every one that was wiped or lost more than a third after it, at once or little by little.
/// What was left then stays with it, as the sign of that, or the next round would not know any more. Of a great many
/// losses in one hour or day the largest `LOSSES` stay, and the same words only once. The very first version always
/// stays.
fn thin(dir: &Path, now: u64) {
    let all = list_at(dir, now); // the newest first
    let age = |v: &Version| now.saturating_sub(v.at);
    let slot = |v: &Version| if age(v) <= 7 * DAY { (0, v.at / 3_600_000) } else { (1, v.at / DAY) };
    let path = |i: usize| dir.join(&all[i].id);
    let old = all.iter().position(|v| age(v) > DAY).unwrap_or(all.len());
    let mut top = all.len().saturating_sub(1);
    let mut stay = HashSet::from([top]);
    // What was lost, and what was left of it. From the oldest to the newest `top` is the fullest one so far, until too
    // much of it is gone; then it starts again from what was left. The one right before can be other words of nearly
    // the same length, so it counts too.
    let mut losses = vec![];
    let gone = |a: usize, b: usize| lost(&path(a), all[a].size, &path(b), all[b].size);
    for i in (0..top).rev() {
        if top < old {
            break; // the last day stays anyway
        }
        if gone(top, i) {
            losses.push((top, i));
            if i + 1 != top && gone(i + 1, i) {
                losses.push((i + 1, i));
            }
            top = i;
        } else if all[i].size >= all[top].size || blank_file(&path(top), all[top].size) == Some(true) {
            top = i;
        }
    }
    let mut from = old;
    while from < all.len() {
        let to = from + all[from..].iter().take_while(|v| slot(v) == slot(&all[from])).count();
        stay.insert(from);
        stay.extend((from..to).max_by_key(|&i| (all[i].size, all[i].at)));
        let mut full: Vec<(usize, usize)> = losses.iter().copied().filter(|l| (from..to).contains(&l.0)).collect();
        full.sort_by_key(|&(i, _)| (Reverse(all[i].size), i));
        full.dedup_by(|b, a| all[a.0].size == all[b.0].size && fs::read(path(a.0)).is_ok_and(|x| fs::read(path(b.0)).is_ok_and(|y| x == y)));
        stay.extend(full.into_iter().take(LOSSES).flat_map(|(i, left)| [i, left]));
        from = to;
    }
    for i in (old..all.len()).filter(|i| !stay.contains(i)) {
        let _ = fs::remove_file(path(i));
    }
}

pub fn merge(from: &Path, to: &Path) {
    if !from.is_dir() {
        return;
    }
    if !to.exists() {
        if let Some(p) = to.parent() {
            let _ = fs::create_dir_all(p);
        }
        if files::rename_retry(from, to).is_ok() {
            return;
        }
    }
    let _ = fs::create_dir_all(to);
    for e in fs::read_dir(from).into_iter().flatten().flatten() {
        let dest = to.join(e.file_name());
        if !dest.exists() {
            let _ = files::rename_retry(&e.path(), &dest);
        }
    }
    let _ = fs::remove_dir(from); // only succeeds when nothing is left behind
}

impl Store {
    pub fn history(&self, page: &str) -> Result<Vec<Version>> {
        let p = self.page_path(page)?;
        Ok(list(&dir_for(&p, p.is_file())))
    }

    fn version_path(&self, page: &str, id: &str) -> Result<PathBuf> {
        if time::parse(id).is_none() || id.contains(['/', '\\', ':']) || !is_plain(last_of(id)) {
            return Err(StoreError::bad("That is not a saved version."));
        }
        let p = self.page_path(page)?;
        Ok(dir_for(&p, p.is_file()).join(id))
    }

    pub fn history_read(&self, page: &str, id: &str) -> Result<VersionText> {
        let bytes = fs::read(self.version_path(page, id)?)?;
        Ok(VersionText { text: files::decode(&bytes).0, format: split_ext(id).1.trim_start_matches('.').to_ascii_lowercase() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, UNIX_EPOCH};

    const HOUR: u64 = 3_600_000;
    /// A Monday at midnight, long ago. All times here are made up.
    const START: u64 = 1_798_416_000_000;

    /// One page or drawing with its history, played through days that never were.
    struct Play {
        dir: PathBuf,
        file: PathBuf,
        now: u64,
    }
    impl Play {
        fn new(name: &str) -> Play {
            let dir = std::env::temp_dir().join(format!("scifi-history-{}", files::unique()));
            fs::create_dir_all(&dir).unwrap();
            Play { file: dir.join(name), dir, now: START }
        }
        fn past(&self) -> PathBuf {
            self.dir.join("past")
        }
        /// A save at this time, as the store makes one: the old words go to the history first.
        fn save(&mut self, now: u64, text: &str, force: bool) {
            self.now = now;
            let set = |p: &Path| {
                let when = UNIX_EPOCH + Duration::from_millis(now);
                files::set_times(&fs::OpenOptions::new().write(true).open(p).unwrap(), when, when);
            };
            if self.file.exists() {
                let before = self.names();
                keep_at(&self.file, &self.past(), force, now).unwrap();
                self.names().difference(&before).for_each(|n| set(&self.past().join(n))); // written now, by this clock
            }
            fs::write(&self.file, text).unwrap();
            set(&self.file);
        }
        fn names(&self) -> HashSet<String> {
            list(&self.past()).into_iter().map(|v| v.id).collect()
        }
        fn all(&self) -> Vec<String> {
            list(&self.past()).iter().map(|v| fs::read_to_string(self.past().join(&v.id)).unwrap()).collect()
        }
        fn has(&self, text: &str) -> bool {
            self.all().iter().any(|t| t == text)
        }
        /// Look at the history again and again for so many days, as saves would.
        fn wait(&mut self, days: u64) {
            for _ in 0..days * 4 {
                self.now += 6 * HOUR;
                thin(&self.past(), self.now);
            }
        }
    }
    impl Drop for Play {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
    fn ink(lines: usize) -> String {
        let l = vec![r#"    { "tool": "pen", "color": "white", "size": 3, "at": [60, 60, 141, 92] }"#; lines].join(",\n");
        let l = if lines == 0 { "[]".to_string() } else { format!("[\n{l}\n  ]") };
        format!("{{\n  \"v\": 1,\n  \"w\": 860,\n  \"h\": 420,\n  \"paper\": \"clear\",\n  \"lines\": \"plain\",\n  \"strokes\": {l}\n}}\n")
    }

    #[test]
    fn the_full_version_before_a_wipe_outlives_the_empty_one() {
        for (name, first, full, empty, later) in [
            ("page.md", "My\n".to_string(), "My lecture notes. ".repeat(60), "\n".to_string(), "hello\n".to_string()),
            ("Page.txt", "My\n".into(), "Buy milk and bread".into(), String::new(), "hello\n".into()),
            ("A.ink.json", ink(1), ink(9), ink(0), ink(1)),
            ("Small.ink.json", ink(0) + " ", ink(1), ink(0), ink(2)),
        ] {
            let mut p = Play::new(name);
            p.save(START, &first, false);
            p.save(START + 3 * DAY + 10 * HOUR, &full, false);
            p.save(START + 3 * DAY + 10 * HOUR + 15 * 60_000, &empty, true);
            p.save(START + 5 * DAY + 10 * HOUR, &later, false); // the next one, two days later
            assert!(p.has(&full), "{name}: {:?}", p.all());
            p.wait(40);
            assert!(p.has(&full), "{name}, weeks later: {:?}", p.all());
            assert!(p.has(&first), "{name}: the very first one");
        }
    }

    #[test]
    fn a_wipe_is_not_forgotten_when_new_words_grow_longer_than_the_old_ones() {
        let old = "What the teacher said. ".repeat(40);
        let mut p = Play::new("page.md");
        p.save(START, "a", false);
        p.save(START + DAY + 9 * HOUR, &old, false);
        p.save(START + DAY + 9 * HOUR + 60_000, "\n", true);
        for i in 1..30 {
            p.save(START + DAY + 9 * HOUR + 60_000 + i * 50_000, &"Something else. ".repeat(50 + 9 * i as usize), false);
        }
        p.wait(60);
        assert!(p.has(&old), "{:?}", p.all().iter().map(String::len).collect::<Vec<_>>());
    }

    #[test]
    fn one_hour_and_then_one_day_keep_the_newest_and_the_largest() {
        let mut p = Play::new("page.md");
        let words = |n: usize| "x".repeat(n);
        p.save(START, "first", false);
        for (min, n) in [(0, 1000), (10, 1600), (20, 1500), (30, 1200), (60, 900), (70, 800), (120, 700)] {
            p.save(START + 2 * DAY + min * 60_000, &words(n), false);
        }
        p.save(START + 2 * DAY + 3 * HOUR, "now", true);
        let sizes = |p: &Play| p.all().iter().map(String::len).collect::<Vec<_>>();
        assert_eq!(sizes(&p), [700, 800, 900, 1200, 1500, 1600, 1000, 5], "all of the last day");
        p.wait(2);
        assert_eq!(sizes(&p), [700, 800, 900, 1200, 1600, 5], "two an hour");
        p.wait(7);
        // 900 is what was left when more than a third of the 1600 was gone, as `much_less` counts it.
        assert_eq!(sizes(&p), [700, 900, 1600, 5], "two a day, and the sign of a loss");
        p.wait(400);
        assert_eq!(sizes(&p), [700, 900, 1600, 5]);
    }

    #[test]
    fn a_text_that_was_cut_down_slowly_stays_as_well() {
        let words = |what: &str, n: usize| (0..n).map(|i| format!("{what} line {i:03} with words of its own.\n")).collect::<String>();
        for steps in [[60, 36, 21, 12, 7, 2], [90, 80, 70, 65, 20, 10]] {
            let mut p = Play::new("page.md");
            p.save(START, "Title\n", false);
            let nine = START + 2 * DAY + 9 * HOUR;
            // A long text, then another one, and that one is taken away bit by bit in the same hour.
            p.save(nine, &words("Morning", 160), false);
            p.save(nine + 6 * 60_000, &words("Evening", 100), false);
            for (i, n) in steps.into_iter().enumerate() {
                p.save(nine + (12 + 6 * i as u64) * 60_000, &words("Evening", n), false);
            }
            p.save(nine + 50 * 60_000, "x", true);
            for days in [2, 8, 60] {
                p.wait(days);
                assert!(p.has(&words("Morning", 160)) && p.has(&words("Evening", 100)), "{steps:?}, {days} days: {:?}", p.all().iter().map(String::len).collect::<Vec<_>>());
            }
        }
        // Another text of nearly the same length, wiped: the one that was wiped is not the longest of that hour.
        let mut p = Play::new("page.md");
        p.save(START, "Title\n", false);
        for (min, text) in [(0, words("Morning", 100)), (6, words("Evening", 80)), (12, "\n".into()), (18, "x".into())] {
            p.save(START + 2 * DAY + min * 60_000, &text, false);
        }
        p.wait(30);
        assert!(p.has(&words("Morning", 100)) && p.has(&words("Evening", 80)));
    }

    #[test]
    fn a_clock_that_was_ahead_does_not_stop_the_versions() {
        let words = |n: u64| "A line of words.\n".repeat(20 + n as usize);
        // A year ahead for two saves and then right again; and an empty clock battery, which says it is long ago.
        for clock in [START + 2 * HOUR, START - 4000 * DAY] {
            let mut p = Play::new("page.md");
            p.save(START, "Title\n", false);
            p.save(START + HOUR, &words(0), false);
            p.save(START + 365 * DAY, &words(1), false);
            p.save(START + 365 * DAY + 6 * 60_000, &words(2), false);
            let had = p.names().len();
            for i in 0..720 {
                p.save(clock + i * 5000, &words(3 + i / 6), false); // an hour of steady writing
            }
            let all = list_at(&p.past(), p.now);
            assert!((11..=14).contains(&(all.len() - had)), "{} new ones", all.len() - had);
            let sizes: Vec<u64> = all.iter().map(|v| v.size).collect();
            assert!(sizes.is_sorted_by(|a, b| a >= b), "the newest first: {sizes:?}");
            assert!(all[..11].iter().all(|v| (clock..=p.now).contains(&v.at)), "and with the time they were written");
            // Days later they are thinned like all others, and do not stay for a year.
            p.now += 3 * DAY;
            p.save(p.now, "x", true);
            assert!(p.names().len() <= 9, "{}", p.names().len());
        }
    }

    #[test]
    fn many_wipes_in_a_row_keep_what_was_lost_and_do_not_grow_without_end() {
        // Ten different pages of words, each wiped: none of them may go.
        let mut p = Play::new("page.md");
        let words = |i: u64| format!("Page {i}. {}", "Words that matter. ".repeat(20 + i as usize));
        p.save(START, "first", false);
        for i in 0..10 {
            p.save(START + 2 * DAY + i * 5 * 60_000, &words(i), false);
            p.save(START + 2 * DAY + i * 5 * 60_000 + 60_000, "\n", true);
        }
        p.save(START + 2 * DAY + HOUR, "after", false);
        p.wait(30);
        for i in 0..10 {
            assert!(p.has(&words(i)), "{i} of {}", p.all().len());
        }
        // The same words wiped and brought back again and again are kept once.
        let mut p = Play::new("page.md");
        p.save(START, "first", false);
        for i in 0..40 {
            p.save(START + 2 * DAY + i * 20_000, &words(3), true);
            p.save(START + 2 * DAY + i * 20_000 + 10_000, "\n", true);
        }
        p.save(START + 2 * DAY + HOUR, "after", true);
        p.wait(30);
        assert!(p.has(&words(3)));
        assert!(p.all().len() <= 4, "{}", p.all().len());
        // Very many different ones in one hour: the longest stay.
        let mut p = Play::new("page.md");
        p.save(START, "first", false);
        for i in 0..60 {
            p.save(START + 2 * DAY + i * 20_000, &words(i), true);
            p.save(START + 2 * DAY + i * 20_000 + 10_000, "\n", true);
        }
        p.save(START + 2 * DAY + HOUR, "after", true);
        p.wait(30);
        assert!(p.has(&words(59)) && p.has(&words(50)));
        assert!(p.all().len() <= 3 + 2 * LOSSES, "{}", p.all().len());
        // Wiped every day for months: a few for each day.
        let mut p = Play::new("page.md");
        for i in 0..40 {
            p.save(START + i * DAY + 9 * HOUR, &words(i % 30), true);
            p.save(START + i * DAY + 17 * HOUR, "\n", true);
        }
        assert!(p.all().len() <= 40 * 2 + 10, "{}", p.all().len());
        assert!((0..30).all(|i| p.has(&words(i))));
    }

    /// Weeks of writing, wiping and cutting by chance. Whatever was wiped or cut to less than half is still there.
    #[test]
    fn whatever_happens_the_last_full_version_before_a_loss_stays() {
        let mut dice = 7u64;
        let mut roll = |n: u64| {
            dice = dice.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            (dice >> 33) % n
        };
        for name in ["page.md", "A.ink.json"] {
            let mut p = Play::new(name);
            let (mut n, mut now, mut lost_ones) = (3usize, START, vec![]);
            let text = |n: usize, i: u64| if name == "page.md" { if n == 0 { "\n".into() } else { format!("{i} {}", "word ".repeat(n * 12)) } } else { ink(n).replace("860", &format!("{}", 800 + i)) };
            let mut last = text(n, 0);
            p.save(now, &last, false);
            for i in 1..250 {
                now += match roll(12) { 0 => roll(3 * DAY), 1..=3 => roll(3 * HOUR), _ => 10_000 + roll(4 * 60_000) };
                let before = n;
                n = match roll(14) { 0 | 1 => 0, 2 => n / 3, _ => n + 1 + roll(4) as usize };
                let next = text(n, i);
                let gone = before > 0 && (n == 0 || next.len() * 2 < last.len());
                p.save(now, &next, gone);
                if gone {
                    lost_ones.push(last);
                }
                last = next;
            }
            p.wait(20);
            let there: HashSet<String> = p.all().into_iter().collect();
            let missing = lost_ones.iter().filter(|t| !there.contains(*t)).count();
            assert_eq!(missing, 0, "{name}: of {} that were lost, with {} kept", lost_ones.len(), there.len());
        }
    }

    #[test]
    fn a_file_with_an_old_date_is_the_newest_version_all_the_same() {
        // A program that keeps files the same on two PCs gives them back with their own, older dates.
        let mut p = Play::new("page.md");
        p.save(START, "first", false);
        for (min, n) in [(10, 900), (20, 800), (50, 1000)] {
            p.save(START + 2 * DAY + min * 60_000, &"x".repeat(n), true);
        }
        p.save(START + 2 * DAY + 55 * 60_000, "y", true);
        let from_elsewhere = "z".repeat(700);
        fs::write(&p.file, &from_elsewhere).unwrap();
        let when = UNIX_EPOCH + Duration::from_millis(START + 2 * DAY + 5 * 60_000);
        files::set_times(&fs::OpenOptions::new().write(true).open(&p.file).unwrap(), when, when);
        p.save(START + 5 * DAY, "", true);
        assert_eq!(p.all()[0], from_elsewhere);
        p.save(START + 9 * DAY, "again", true);
        assert!(p.has(&from_elsewhere));
    }
}
