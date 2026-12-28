//! Search over every page, tags, and links that point at a page.
//!
//! The words of each page are kept in memory and read again only when the file's time or size changed, so a
//! search over thousands of pages answers while someone types. Needs only the folder: it never holds up a save.

use crate::error::Result;
use crate::files;
use crate::names::{join_ref, parent_of};
use crate::store::{pages_of, sections_of, Kind, PageMeta, PAGE_FILE};
use crate::words::{Link, Words};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

/// Past this the words of further pages are read from disk for every search instead of being kept.
const KEEP: usize = 96 * 1024 * 1024;
const PAGES: usize = 100;
const LINES: usize = 4;
/// Other programs do not tell us when they change a page, so look again after this long.
const STALE: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Query {
    pub text: String,
    pub match_case: bool,
    pub whole_words: bool,
    /// Only inside this notebook or section.
    pub inside: Option<String>,
}

/// Words, and whether they are what was looked for.
pub type Part = (String, bool);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub parts: Vec<Part>,
    /// To jump there: the `n`th place (from 0) where the page says `word`.
    pub word: String,
    pub n: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageHit {
    #[serde(rename = "ref")]
    pub r: String,
    pub title: Vec<Part>,
    pub kind: Kind,
    /// How often the page says any of the words.
    pub count: usize,
    pub lines: Vec<Line>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Results {
    pub hits: Vec<PageHit>,
    /// How many pages match. `hits` has the first 100 of them.
    pub total: usize,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TagCount {
    pub tag: String,
    pub count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    #[serde(rename = "ref")]
    pub r: String,
    pub title: String,
    pub kind: Kind,
}

struct Entry {
    meta: PageMeta,
    path: PathBuf,
    stamp: (SystemTime, u64),
    /// Not kept when memory is short: then it is read again when needed.
    text: Option<String>,
    tags: Vec<String>,
    links: Vec<Link>,
}

/// None when another program has the file open just now.
fn read(path: &Path) -> Option<Words> {
    let md = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"));
    files::read_patient(path, files::SHORT).ok().map(|b| Words::of(&files::decode(&b).0, md))
}

pub struct Index {
    root: PathBuf,
    pages: Vec<Entry>,
    seen: Option<(Instant, u64)>,
}

impl Index {
    pub fn new(root: &Path) -> Index {
        Index { root: root.to_path_buf(), pages: vec![], seen: None }
    }

    /// Bring the index up to date. `changes` counts what this app has changed itself.
    fn refresh(&mut self, changes: u64) {
        if self.seen.is_some_and(|(t, c)| c == changes && t.elapsed() < STALE) {
            return;
        }
        let mut old: HashMap<PathBuf, Entry> = self.pages.drain(..).map(|e| (e.path.clone(), e)).collect();
        let mut fresh: Vec<Entry> = vec![];
        for (_, nb, _, sections) in sections_of(&self.root) {
            for s in sections {
                let dir = self.root.join(&nb).join(&s.name);
                for (meta, f) in pages_of(&join_ref(&nb, &s.name), &dir) {
                    let path = if f.rich { dir.join(&f.name).join(PAGE_FILE) } else { dir.join(&f.name) };
                    let stamp = (f.modified, f.len);
                    fresh.push(match old.remove(&path).filter(|e| e.stamp == stamp) {
                        Some(e) => Entry { meta, ..e },
                        None => Entry { meta, path, stamp, text: None, tags: vec!["\n".into()], links: vec![] },
                    });
                }
            }
        }
        // The first time that is every page, so a few are read at once.
        let mut new: Vec<&mut Entry> = fresh.iter_mut().filter(|e| e.tags.first().is_some_and(|t| t == "\n")).collect();
        let each = new.len().div_ceil(4).max(1);
        std::thread::scope(|s| {
            for some in new.chunks_mut(each) {
                s.spawn(move || {
                    for e in some {
                        let w = read(&e.path);
                        if w.is_none() {
                            e.stamp.1 = u64::MAX; // no file has this size, so it is read again next time
                        }
                        let w = w.unwrap_or_default();
                        (e.text, e.tags, e.links) = (Some(w.text), w.tags, w.links);
                    }
                });
            }
        });
        let mut room = KEEP;
        for e in &mut fresh {
            let len = e.text.as_ref().map_or(0, String::len);
            if len > room {
                e.text = None;
            } else {
                room -= len;
            }
        }
        self.pages = fresh;
        self.seen = Some((Instant::now(), changes));
    }

    pub fn search(&mut self, q: &Query, changes: u64) -> Result<Results> {
        self.refresh(changes);
        let terms = terms(&q.text, q.match_case);
        if terms.is_empty() {
            return Ok(Results::default());
        }
        let find = |text: &str, t: &Term| t.find(text, q.match_case, q.whole_words);
        let inside = |r: &str| q.inside.as_deref().is_none_or(|i| i.is_empty() || r.strip_prefix(i).is_some_and(|x| x.starts_with('/')));
        let mut found: Vec<((u8, u64), PageHit)> = vec![];
        for e in self.pages.iter().filter(|e| inside(&e.meta.r)) {
            let again;
            let text = match &e.text {
                Some(t) => t,
                None => {
                    again = read(&e.path).unwrap_or_default().text;
                    &again
                }
            };
            let in_title: Vec<bool> = terms.iter().map(|t| !find(&e.meta.title, t).is_empty()).collect();
            let mut in_text = vec![false; terms.len()];
            let mut count = 0;
            let mut before = vec![0; terms.len()];
            let mut lines: Vec<(usize, usize, Line)> = vec![]; // how many of the words, place, line
            for (at, line) in text.lines().enumerate() {
                let hits: Vec<Vec<(usize, usize)>> = terms.iter().map(|t| find(line, t)).collect();
                let kinds = hits.iter().filter(|h| !h.is_empty()).count();
                if kinds > 0 {
                    let first = hits.iter().enumerate().filter(|(_, h)| !h.is_empty()).min_by_key(|(_, h)| h[0].0).map_or(0, |(i, _)| i);
                    if lines.len() < 200 {
                        let all: Vec<(usize, usize)> = hits.iter().flatten().copied().collect();
                        lines.push((kinds, at, Line { parts: cut(line, all), word: terms[first].shown.clone(), n: before[first] }));
                    }
                }
                for (i, h) in hits.iter().enumerate() {
                    in_text[i] |= !h.is_empty();
                    before[i] += h.len();
                    count += h.len();
                }
            }
            if !(0..terms.len()).all(|i| in_title[i] || in_text[i]) {
                continue;
            }
            lines.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
            lines.truncate(LINES);
            lines.sort_by_key(|l| l.1);
            let rank = if in_title.iter().all(|x| *x) { 2 } else { u8::from(in_title.iter().any(|x| *x)) };
            let title = cut_all(&e.meta.title, terms.iter().flat_map(|t| find(&e.meta.title, t)).collect());
            let hit = PageHit { r: e.meta.r.clone(), title, kind: e.meta.kind, count, lines: lines.into_iter().map(|l| l.2).collect() };
            found.push(((rank, e.meta.modified), hit));
        }
        found.sort_by_key(|f| std::cmp::Reverse(f.0));
        Ok(Results { total: found.len(), hits: found.into_iter().take(PAGES).map(|f| f.1).collect() })
    }

    /// Every tag and how many pages have it, most used first. `#Exam` and `#exam` are one tag.
    pub fn tags(&mut self, changes: u64) -> Vec<TagCount> {
        self.refresh(changes);
        let mut all: HashMap<String, (String, usize)> = HashMap::new();
        for e in &self.pages {
            let mut mine: Vec<String> = e.tags.iter().map(|t| t.to_lowercase()).collect();
            mine.sort();
            mine.dedup();
            for low in mine {
                let shown = e.tags.iter().find(|t| t.to_lowercase() == low).cloned().unwrap_or_default();
                all.entry(low).or_insert((shown, 0)).1 += 1;
            }
        }
        let mut v: Vec<TagCount> = all.into_values().map(|(tag, count)| TagCount { tag, count }).collect();
        v.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.to_lowercase().cmp(&b.tag.to_lowercase())));
        v
    }

    /// Pages with a link to this one: by its id, by its place, or by its title.
    pub fn backlinks(&mut self, r: &str, changes: u64) -> Vec<Backlink> {
        self.refresh(changes);
        let Some(me) = self.pages.iter().find(|e| e.meta.r == r) else { return vec![] };
        let (id, title) = (me.meta.id.clone(), me.meta.title.to_lowercase());
        let known = |id: &str| self.pages.iter().any(|e| e.meta.id.as_deref() == Some(id));
        let points = |e: &Entry, l: &Link| match l {
            Link::Title(t) => t.to_lowercase() == title,
            // As when the link is followed: the path only counts when no page has that id any more.
            Link::Page { id: Some(x), .. } if id.as_ref() == Some(x) => true,
            Link::Page { id: Some(x), .. } if known(x) => false,
            Link::Page { path, .. } => resolve(&e.meta, path).is_some_and(|p| p.to_lowercase() == r.to_lowercase()),
        };
        self.pages
            .iter()
            .filter(|e| e.meta.r != r && e.links.iter().any(|l| points(e, l)))
            .map(|e| Backlink { r: e.meta.r.clone(), title: e.meta.title.clone(), kind: e.meta.kind })
            .collect()
    }
}

/// The page a relative address leads to, as a reference.
fn resolve(from: &PageMeta, path: &str) -> Option<String> {
    let start = if from.kind == Kind::Rich { from.r.as_str() } else { parent_of(&from.r) };
    let mut at: Vec<&str> = start.split('/').collect();
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." => {
                at.pop()?;
            }
            p => at.push(p),
        }
    }
    if at.len() == 4 && at[3].eq_ignore_ascii_case(PAGE_FILE) {
        at.pop();
    }
    (at.len() == 3).then(|| at.join("/"))
}

// --------------------------------------------------------------- the words ---

struct Term {
    folded: Vec<char>,
    shown: String,
    /// `#exam` finds the tag and `#exam/2026`, not `#example`.
    tag: bool,
}

fn fold(c: char) -> char {
    if c.is_ascii() { c.to_ascii_lowercase() } else { c.to_lowercase().next().unwrap_or(c) }
}

/// Words apart from each other, and "words in quotes" together. All of them must be on the page.
fn terms(q: &str, match_case: bool) -> Vec<Term> {
    let mut out: Vec<String> = vec![];
    for (i, part) in q.replace(['“', '”'], "\"").split('"').enumerate() {
        if i % 2 == 1 {
            out.push(part.trim().to_string());
        } else {
            out.extend(part.split_whitespace().map(str::to_string));
        }
    }
    out.retain(|t| !t.is_empty());
    out.truncate(12);
    out.into_iter()
        .map(|t| Term { folded: t.chars().map(|c| if match_case { c } else { fold(c) }).collect(), tag: t.starts_with('#') && t.chars().count() > 1, shown: t })
        .collect()
}

impl Term {
    fn find(&self, text: &str, match_case: bool, whole: bool) -> Vec<(usize, usize)> {
        let same = |a: char, b: char| if match_case { a == b } else { fold(a) == b };
        let word = |c: char| c.is_alphanumeric() || c == '_';
        let (mut out, mut from) = (vec![], 0);
        let mut before: Option<char> = None;
        for (i, c) in text.char_indices() {
            let last = before.replace(c);
            if i < from || !same(c, self.folded[0]) {
                continue;
            }
            let mut rest = text[i..].chars();
            if !self.folded.iter().all(|t| rest.next().is_some_and(|x| same(x, *t))) {
                continue;
            }
            let end = text.len() - rest.as_str().len();
            let next = rest.next();
            let edges = |c: Option<char>| c.is_some_and(word);
            if self.tag && next.is_some_and(|c| word(c) || c == '-') || whole && !self.tag && (edges(last) || edges(next)) {
                continue;
            }
            out.push((i, end));
            from = end;
        }
        out
    }
}

/// A line as marked and unmarked parts. Long lines are cut around the first find.
fn cut(line: &str, hits: Vec<(usize, usize)>) -> Vec<Part> {
    const AROUND: usize = 60;
    const LONG: usize = 220;
    let indent = line.len() - line.trim_start().len();
    let first = hits.iter().map(|h| h.0).min().unwrap_or(0);
    let back = line[..first].char_indices().rev().nth(AROUND).map(|(i, _)| i);
    // Start at a word, not in the middle of one.
    let start = match back {
        Some(b) if b > indent => line[b..first].find(' ').map(|i| b + i + 1).unwrap_or(b),
        _ => indent.min(first),
    };
    let end = line[start..].char_indices().nth(LONG).map(|(i, _)| start + i).unwrap_or(line.len());
    let kept = hits.into_iter().filter(|h| h.1 <= end).map(|h| (h.0 - start, h.1 - start)).collect();
    let mut parts = cut_all(&line[start..end], kept);
    if start > indent {
        parts.insert(0, ("…".into(), false));
    }
    if end < line.len() {
        parts.push(("…".into(), false));
    }
    parts
}

fn cut_all(text: &str, mut hits: Vec<(usize, usize)>) -> Vec<Part> {
    hits.sort();
    let (mut out, mut at): (Vec<Part>, usize) = (vec![], 0);
    for (a, b) in hits {
        if a < at {
            continue; // two of the words overlap
        }
        if a > at {
            out.push((text[at..a].to_string(), false));
        }
        out.push((text[a..b].to_string(), true));
        at = b;
    }
    if at < text.len() || out.is_empty() {
        out.push((text[at..].to_string(), false));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(q: &str, text: &str, case: bool, whole: bool) -> Vec<(usize, usize)> {
        terms(q, case).iter().flat_map(|t| t.find(text, case, whole)).collect()
    }

    #[test]
    fn words_quotes_case_and_whole_words() {
        assert_eq!(terms("wave “per second” x", false).iter().map(|t| t.shown.as_str()).collect::<Vec<_>>(), ["wave", "per second", "x"]);
        assert_eq!(found("wave", "Wave waves", false, false), [(0, 4), (5, 9)]);
        assert_eq!(found("wave", "Wave waves", true, false), [(5, 9)]);
        assert_eq!(found("wave", "Wave waves", false, true), [(0, 4)]);
        assert_eq!(found("größe", "GRÖSSE Größe", false, true), [(8, 15)]);
        assert_eq!(found("#exam", "#example #exam/1 #Exam", false, false), [(9, 14), (17, 22)]);
        assert_eq!(found("aa", "aaaa", false, false), [(0, 2), (2, 4)]);
    }

    #[test]
    fn long_lines_are_cut_at_a_word() {
        let line = format!("    {} needle {}", "word ".repeat(60), "more ".repeat(100));
        let at = line.find("needle").unwrap();
        let p = cut(&line, vec![(at, at + 6)]);
        assert_eq!(p.first().unwrap().0, "…");
        assert_eq!(p.last().unwrap().0, "…");
        assert!(p[1].0.starts_with("word "));
        assert_eq!(p[2], ("needle".into(), true));
        let p = cut("    F = -kx", vec![(8, 11)]);
        assert_eq!(p, [("F = ".to_string(), false), ("-kx".to_string(), true)]);
    }
}
