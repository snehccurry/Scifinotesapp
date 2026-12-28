//! Words that could not be saved to their page: the disk was full, the folder was read-only, or someone else
//! changed the page and the question has not been answered yet. They wait in the settings folder, outside the
//! notes, so they are still there after a crash or a restart, and are offered at the next start.

use crate::error::Result;
use crate::files;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rescued {
    /// One for each time a page was open, so words from today never replace words still waiting from yesterday.
    pub key: String,
    pub page: String,
    pub title: String,
    pub text: String,
    /// `txt` or `md`.
    pub format: String,
    #[serde(default)]
    pub at: u64,
}

fn file(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{}.json", files::rev(key.as_bytes())))
}

pub fn put(dir: &Path, mut r: Rescued) -> Result<()> {
    fs::create_dir_all(dir)?;
    r.at = files::now_ms();
    files::write_atomic(&file(dir, &r.key), serde_json::to_string_pretty(&r).unwrap_or_default().as_bytes())
}

pub fn drop(dir: &Path, key: &str) {
    let _ = fs::remove_file(file(dir, key));
}

pub fn list(dir: &Path) -> Vec<Rescued> {
    let mut v: Vec<Rescued> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .filter_map(|e| serde_json::from_slice(&fs::read(e.path()).ok()?).ok())
        .collect();
    v.sort_by_key(|r| std::cmp::Reverse(r.at));
    v
}

/// A page was renamed or moved while its words wait.
pub fn follow(dir: &Path, from: &str, to: &str) {
    for mut r in list(dir) {
        let new = match r.page.strip_prefix(from) {
            Some("") => to.to_string(),
            Some(rest) if rest.starts_with('/') => format!("{to}{rest}"),
            _ => continue,
        };
        r.page = new;
        let _ = put(dir, r);
    }
}

#[cfg(test)]
#[test]
fn words_wait_until_they_are_wanted() {
    let dir = std::env::temp_dir().join(format!("scifi-rescue-{}", files::unique()));
    let r = |page: &str, text: &str| Rescued { key: format!("{page} 1"), page: page.into(), title: "P".into(), text: text.into(), format: "md".into(), at: 0 };
    assert!(list(&dir).is_empty());
    put(&dir, r("N/S/P", "one")).unwrap();
    put(&dir, r("N/S/P", "two")).unwrap();
    put(&dir, r("N/S/Q.txt", "q")).unwrap();
    assert_eq!(list(&dir).len(), 2, "the newest words of each page");
    put(&dir, Rescued { key: "N/S/P 2".into(), ..r("N/S/P", "another day") }).unwrap();
    assert_eq!(list(&dir).len(), 3, "words from another day stay beside them");
    drop(&dir, "N/S/P 2");
    follow(&dir, "N/S", "N/T");
    follow(&dir, "N/T/P", "N/T/R");
    let mut left: Vec<(String, String)> = list(&dir).into_iter().map(|r| (r.page, r.text)).collect();
    left.sort();
    assert_eq!(left, [("N/T/Q.txt".to_string(), "q".to_string()), ("N/T/R".into(), "two".into())]);
    drop(&dir, "N/S/P 1");
    fs::write(dir.join("junk.json"), "{").unwrap();
    assert_eq!(list(&dir).len(), 1);
    fs::remove_dir_all(&dir).unwrap();
}
