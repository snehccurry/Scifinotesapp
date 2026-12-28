//! What can be read on a page, without the Markdown around it, plus its tags and its links to other pages.
//! Used for search only: nothing here is ever written back. `src/core/words.ts` does the same for the
//! interface, and both are checked with `tests/shared/words.json`.

#[derive(Debug, Clone, PartialEq)]
pub enum Link {
    /// `[words](../Title/page.md#p=<id>)`: the page id if there is one, and the unescaped path.
    Page { id: Option<String>, path: String },
    /// `[[Title]]`
    Title(String),
}

#[derive(Debug, Default)]
pub struct Words {
    pub text: String,
    pub tags: Vec<String>,
    pub links: Vec<Link>,
}

/// `#include` and friends at the start of a line are code, not tags.
const CODE: [&str; 7] = ["include", "define", "ifdef", "ifndef", "endif", "pragma", "undef"];

fn tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-' || c == '/' || is_mark(c)
}

/// Vowel signs and accents that sit on the letter before them, which many languages need inside a word.
fn is_mark(c: char) -> bool {
    matches!(c as u32, 0x300..=0x36F | 0x483..=0x487 | 0x591..=0x5BD | 0x610..=0x61A | 0x64B..=0x65F | 0x93A..=0x94D | 0x981..=0x9D7
        | 0xA01..=0xA4D | 0xA81..=0xACD | 0xB01..=0xB57 | 0xB82..=0xBCD | 0xC00..=0xC56 | 0xC81..=0xCD6 | 0xD00..=0xD57 | 0xE31..=0xE4E
        | 0xEB1..=0xECE | 0x102B..=0x103E | 0x17B4..=0x17D3) && !c.is_ascii()
}

/// The tag that starts at `#`, if one does. `before` is the letter in front of it.
fn tag_at(rest: &[char], before: Option<char>, line_start: bool) -> Option<String> {
    if rest.first() != Some(&'#') || before.is_some_and(|c| !(c.is_whitespace() || matches!(c, '(' | '[' | '"' | '\'' | '“' | ',' | ';'))) {
        return None;
    }
    let mut t: String = rest[1..].iter().take_while(|c| tag_char(**c)).collect();
    while t.ends_with(['-', '/']) {
        t.pop();
    }
    let hex = matches!(t.len(), 3 | 4 | 6 | 8) && t.bytes().all(|b| b.is_ascii_hexdigit()) && t.bytes().any(|b| b.is_ascii_digit());
    let real = t.chars().any(char::is_alphabetic) && !t.starts_with(['-', '/']) && t.chars().count() <= 60;
    (real && !hex && !(line_start && CODE.contains(&t.as_str()))).then_some(t)
}

/// `&#116;` and how long it is.
fn number(c: &[char]) -> Option<(char, usize)> {
    let digits: String = c.strip_prefix(&['&', '#'])?.iter().take_while(|d| d.is_ascii_digit()).collect();
    let end = digits.len() + 2;
    let ok = (1..=7).contains(&digits.len()) && c.get(end) == Some(&';');
    let letter = char::from_u32(digits.parse().ok()?).filter(|l| *l != '\0')?;
    ok.then_some((letter, end + 1))
}

/// Where the formula ends that begins at this `$`, or 0. Its `*` and `_` are its own: `src/format/kept.ts` has the whole rule.
fn formula(c: &[char], at: usize, row: bool) -> usize {
    let n = if c.get(at + 1) == Some(&'$') { 2 } else { 1 };
    let from = at + n;
    let gap = |i: usize| c.get(i).is_none_or(|x| x.is_whitespace());
    if (at > 0 && c[at - 1] == '$') || c.get(from) == Some(&'$') || (n == 1 && gap(from)) {
        return 0;
    }
    let mut i = from;
    while i < c.len() {
        if c[i] == '\\' {
            i += 2;
            continue;
        }
        if row && c[i] == '|' {
            return 0;
        }
        if c[i] == '$' && (n == 1 || c.get(i + 1) == Some(&'$')) {
            let end = i + n;
            let words: String = c[at..end].iter().collect();
            let no = c.get(end) == Some(&'$') || (n == 1 && (gap(i - 1) || c.get(end).is_some_and(char::is_ascii_digit)));
            return if no || ["`", "**", "~~", "](", "<br"].iter().any(|x| words.contains(x)) { 0 } else { end };
        }
        i += 1;
    }
    0
}

impl Words {
    fn tag(&mut self, t: String) {
        if !self.tags.contains(&t) {
            self.tags.push(t);
        }
    }

    pub fn of(text: &str, md: bool) -> Words {
        if md { Self::markdown(text) } else { Self::plain(text) }
    }

    fn plain(text: &str) -> Words {
        let mut w = Words { text: text.trim_end().to_string(), ..Default::default() };
        for line in text.lines() {
            if line.contains('#') {
                let c: Vec<char> = line.chars().collect();
                for i in 0..c.len() {
                    if let Some(t) = tag_at(&c[i..], i.checked_sub(1).map(|p| c[p]), i == 0) {
                        w.tag(t);
                    }
                }
            }
            for (at, _) in line.match_indices("[[") {
                if let Some((t, _)) = line[at + 2..].split_once("]]") {
                    w.links.push(Link::Title(t.split('|').next().unwrap_or(t).trim().to_string()));
                }
            }
        }
        w
    }

    fn markdown(text: &str) -> Words {
        let mut w = Words::default();
        let mut fence: Option<(char, usize)> = None;
        let mut comment = false;
        let lines: Vec<&str> = without_front(text).lines().collect();
        let bare = |n: usize| lines.get(n).map_or("", |l| l.trim_start_matches(|c: char| c.is_whitespace() || c == '>').trim_end());
        let mut math = 0; // the line after a formula that has more than one
        for (n, &line) in lines.iter().enumerate() {
            if n < math {
                w.text.push_str(bare(n));
                w.text.push('\n');
                continue;
            }
            let body = line.trim_start();
            let mark = body.chars().next().filter(|c| matches!(c, '`' | '~'));
            let run = mark.map_or(0, |m| body.chars().take_while(|c| *c == m).count());
            if let Some((m, n)) = fence {
                if mark == Some(m) && run >= n && body[run..].trim().is_empty() {
                    fence = None;
                } else {
                    w.text.push_str(line);
                    w.text.push('\n');
                }
                continue;
            }
            let rest = strip_marks(body);
            let inner = rest.chars().next().filter(|c| matches!(c, '`' | '~'));
            let run = inner.map_or(0, |m| rest.chars().take_while(|c| *c == m).count());
            if run >= 3 && !rest[run..].contains('`') {
                fence = inner.map(|m| (m, run));
                continue;
            }
            if rest.starts_with("$$") && !rest[2..].contains("$$") {
                let mut end = n + 1;
                while !bare(end).is_empty() && !lines[end].contains("$$") {
                    end += 1;
                }
                if !bare(end).is_empty() {
                    math = end + 1;
                    w.text.push_str(rest.trim_end());
                    w.text.push('\n');
                    continue;
                }
            }
            let row = rest.starts_with('|');
            if row && rest.chars().all(|c| matches!(c, '|' | '-' | ':' | ' ')) {
                continue;
            }
            let c: Vec<char> = if row { rest.trim_end().trim_start_matches('|').trim_end_matches('|').trim().chars().collect() } else { rest.trim_end().chars().collect() };
            w.inline(&c, row, &mut comment);
            while w.text.ends_with(' ') {
                w.text.pop();
            }
            w.text.push('\n');
        }
        w.text.truncate(w.text.trim_end().len());
        w
    }

    fn inline(&mut self, c: &[char], row: bool, comment: &mut bool) {
        let at = |i: usize| c.get(i).copied();
        let find = |from: usize, s: &str| {
            let s: Vec<char> = s.chars().collect();
            (from..c.len()).find(|i| c[*i..].starts_with(&s))
        };
        let mut i = 0;
        while i < c.len() {
            if *comment {
                let Some(end) = find(i, "-->") else { return };
                *comment = false;
                i = end + 3;
                continue;
            }
            let ch = c[i];
            let before = i.checked_sub(1).map(|p| c[p]);
            match ch {
                '\\' => {
                    match at(i + 1) {
                        Some(n) if n.is_ascii_punctuation() => self.text.push(n),
                        Some(n) => self.text.extend(['\\', n]),
                        None => {}
                    }
                    i += 2;
                }
                '`' => {
                    let n = c[i..].iter().take_while(|x| **x == '`').count();
                    let mut j = i + n;
                    let mut end = None;
                    while j < c.len() {
                        let m = c[j..].iter().take_while(|x| **x == '`').count();
                        if m == n {
                            end = Some(j);
                            break;
                        }
                        j += m.max(1);
                    }
                    match end {
                        Some(e) => {
                            let code: String = c[i + n..e].iter().collect();
                            self.text.push_str(&if row { code.replace("\\|", "|") } else { code });
                            i = e + n;
                        }
                        None => {
                            self.text.extend(&c[i..i + n]);
                            i += n;
                        }
                    }
                }
                '$' if formula(c, i, row) > 0 => {
                    let end = formula(c, i, row);
                    let it: String = c[i..end].iter().collect();
                    self.text.push_str(&if row { it.replace("\\|", "|") } else { it });
                    i = end;
                }
                '<' if c[i..].starts_with(&['<', '!', '-', '-']) => {
                    *comment = true;
                    i += 4;
                }
                '<' if at(i + 1).is_some_and(|n| n.is_ascii_alphabetic() || n == '/') => match find(i, ">") {
                    Some(e) => {
                        let tag: String = c[i + 1..e].iter().collect();
                        if tag.contains("://") {
                            self.text.push_str(&tag);
                        } else if tag.starts_with("br") {
                            self.text.push(' ');
                        }
                        i = e + 1;
                    }
                    None => {
                        self.text.push('<');
                        i += 1;
                    }
                },
                // A letter written as its number, so that nothing reads it as a sign.
                '&' if number(&c[i..]).is_some() => {
                    let (letter, used) = number(&c[i..]).unwrap_or((' ', 1));
                    self.text.push(letter);
                    i += used;
                }
                '!' if at(i + 1) == Some('[') && target(c, i + 1).is_some() => i += 1,
                '[' if at(i + 1) == Some('[') && find(i, "]]").is_some() => {
                    let e = find(i, "]]").unwrap_or(i);
                    let whole: String = c[i + 2..e].iter().collect();
                    let (title, shown) = whole.split_once('|').unwrap_or((&whole, &whole));
                    self.links.push(Link::Title(title.trim().to_string()));
                    self.text.push_str(shown.trim());
                    i = e + 2;
                }
                '[' => match target(c, i) {
                    Some((close, href, end)) => {
                        self.inline(&c[i + 1..close], row, comment);
                        if !(i > 0 && c[i - 1] == '!') {
                            self.link(&href);
                        }
                        i = end;
                    }
                    None => {
                        self.text.push('[');
                        i += 1;
                    }
                },
                '|' if row => {
                    while self.text.ends_with(' ') {
                        self.text.pop();
                    }
                    self.text.push_str("  ");
                    i += 1;
                    while at(i) == Some(' ') {
                        i += 1;
                    }
                }
                '*' | '_' | '~' => {
                    let n = c[i..].iter().take_while(|x| **x == ch).count();
                    let after = at(i + n);
                    let word = |x: Option<char>| x.is_some_and(char::is_alphanumeric);
                    let literal = match ch {
                        '~' => n != 2,
                        '_' => word(before) && word(after),
                        _ => before.is_none_or(char::is_whitespace) && after.is_none_or(char::is_whitespace),
                    };
                    if literal {
                        self.text.extend(&c[i..i + n]);
                    }
                    i += n;
                }
                '#' => {
                    let before = if i == 0 { None } else { before };
                    if let Some(t) = tag_at(&c[i..], before, false) {
                        self.tag(t);
                    }
                    self.text.push('#');
                    i += 1;
                }
                _ => {
                    self.text.push(ch);
                    i += 1;
                }
            }
        }
    }

    fn link(&mut self, href: &str) {
        let first = href.split(['/', '?', '#']).next().unwrap_or("");
        if first.contains(':') || href.starts_with("//") || href.starts_with("files/") {
            return; // a website, or one of the page's own files
        }
        let (path, tail) = href.split_once('#').unwrap_or((href, ""));
        let id = tail.strip_prefix("p=").filter(|x| !x.is_empty()).map(str::to_string);
        self.links.push(Link::Page { id, path: unescape(path) });
    }
}

/// `[words](address "title")` at `[`: where the words end, the address, and the first letter after it all.
fn target(c: &[char], open: usize) -> Option<(usize, String, usize)> {
    let (mut depth, mut i) = (0, open);
    let close = loop {
        match *c.get(i)? {
            '\\' => i += 1,
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    break i;
                }
            }
            _ => {}
        }
        i += 1;
    };
    if c.get(close + 1) != Some(&'(') {
        return None;
    }
    let end = (close + 2..c.len()).find(|i| c[*i] == ')')?;
    let inside: String = c[close + 2..end].iter().collect();
    let href = inside.trim();
    let href = match href.strip_prefix('<') {
        Some(h) => h.split('>').next().unwrap_or(h),
        None => href.split_whitespace().next().unwrap_or(""),
    };
    Some((close, href.to_string(), end + 1))
}

/// Take off quote marks, list marks, boxes and heading marks at the start of a line.
fn strip_marks(line: &str) -> &str {
    let mut s = line;
    loop {
        s = s.trim_start();
        if let Some(r) = s.strip_prefix('>') {
            s = r;
            continue;
        }
        let digits = s.bytes().take_while(u8::is_ascii_digit).count();
        let after = &s[digits..];
        let item = if digits == 0 { s.strip_prefix(['-', '*', '+']) } else if digits < 10 { after.strip_prefix(['.', ')']) } else { None };
        if let Some(r) = item.filter(|r| r.is_empty() || r.starts_with(' ')) {
            s = r.trim_start();
            for b in ["[ ] ", "[x] ", "[X] "] {
                s = s.strip_prefix(b).unwrap_or(s);
            }
            continue;
        }
        let n = s.bytes().take_while(|b| *b == b'#').count();
        if (1..=6).contains(&n) && s[n..].starts_with(' ') {
            return s[n..].trim_start();
        }
        return s;
    }
}

fn without_front(text: &str) -> &str {
    let Some(rest) = text.strip_prefix("---\n") else { return text };
    match rest.find("\n---") {
        Some(i) if rest[..i].lines().any(|l| l.split_once(':').is_some_and(|(k, _)| !k.is_empty() && !k.contains(' '))) => rest[i + 4..].trim_start_matches('\n'),
        _ => text,
    }
}

pub fn unescape(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten();
        out.push(hex.unwrap_or(b[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agrees_with_the_interface() {
        let all: serde_json::Value = serde_json::from_str(include_str!("../../../tests/shared/words.json")).unwrap();
        for c in all["cases"].as_array().unwrap() {
            let (src, md) = c["md"].as_str().map(|s| (s, true)).unwrap_or_else(|| (c["txt"].as_str().unwrap(), false));
            let w = Words::of(src, md);
            assert_eq!(w.text, c["text"].as_str().unwrap(), "{src}");
            assert_eq!(serde_json::json!(w.tags), c["tags"], "{src}");
        }
    }

    #[test]
    fn finds_links_to_pages_only() {
        let w = Words::of("[a](../Wave%20equation/page.md#p=18f) ![p](files/p.png) [m](files/x.mp4#t=3) [w](https://a.b) [m](mailto:a@b.c) [[Optics|x]] [b](../Doppler.txt)", true);
        assert_eq!(
            w.links,
            [
                Link::Page { id: Some("18f".into()), path: "../Wave equation/page.md".into() },
                Link::Title("Optics".into()),
                Link::Page { id: None, path: "../Doppler.txt".into() }
            ]
        );
    }

    #[test]
    fn survives_anything() {
        for s in ["", "[", "[[", "`", "```", "<!--", "\\", "[](", "![](", "![[x", "|", "| |", "---\n", "---\na: b", "#", "\u{202e}#x", "[a](<b", "*", "~~", "<"] {
            Words::of(s, true);
            Words::of(s, false);
        }
    }
}
