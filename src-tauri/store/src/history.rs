//! Earlier versions, as plain files. A plain page keeps them in `Section/.history/Page.txt/`,
//! a page folder in `Page/.history/`.

use crate::error::{Result, StoreError};
use crate::files;
use crate::names::{is_plain, last_of, split_ext};
use crate::store::Store;
use crate::time;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const DIR: &str = ".history";
/// While someone keeps typing, one version is kept for every five minutes.
const GAP: u64 = 5 * 60_000;
const DAY: u64 = 86_400_000;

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
    let mut v: Vec<Version> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_file())
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            Some(Version { at: time::parse(&id)?, size: e.metadata().ok()?.len(), id })
        })
        .collect();
    v.sort_by(|a, b| b.at.cmp(&a.at).then(b.id.cmp(&a.id)));
    v
}

/// Copy the version now on disk into history if enough time has passed, or always with `force`.
pub fn keep(file: &Path, dir: &Path, force: bool) -> Result<()> {
    let at = files::modified(file);
    let all = list(dir);
    let newest = all.first().map(|v| v.at);
    let due = newest.is_none_or(|n| at.saturating_sub(n) >= GAP) || files::now_ms().saturating_sub(at) >= GAP;
    if !force && !due {
        return Ok(());
    }
    let bytes = fs::read(file)?;
    if let Some(n) = all.first() {
        if fs::read(dir.join(&n.id)).is_ok_and(|b| b == bytes) {
            return Ok(());
        }
    }
    fs::create_dir_all(dir)?;
    let ext = file.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut t = at;
    while dir.join(format!("{}{ext}", time::stamp(t))).exists() {
        t += 1;
    }
    files::write_atomic(&dir.join(format!("{}{ext}", time::stamp(t))), &bytes)?;
    thin(dir, files::now_ms());
    Ok(())
}

/// Everything from the last day stays, then one version an hour for a week, then one a day. The first one always stays.
fn thin(dir: &Path, now: u64) {
    let all = list(dir);
    let Some(first) = all.last().map(|v| v.id.clone()) else { return };
    let mut seen = std::collections::HashSet::new();
    for v in &all {
        let age = now.saturating_sub(v.at);
        if age <= DAY || v.id == first {
            continue;
        }
        let slot = if age <= 7 * DAY { (0, v.at / 3_600_000) } else { (1, v.at / DAY) };
        if !seen.insert(slot) {
            let _ = fs::remove_file(dir.join(&v.id));
        }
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
