//! `.scifi.json` in each folder: order, colour, exact titles and page ids. Losing it loses no notes:
//! without it things sort by age and show their file names, as in the first app.

use crate::error::{Result, StoreError};
use crate::files;
use crate::names::clean_name;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const FILE: &str = ".scifi.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Meta {
    #[serde(default)]
    pub v: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub order: Vec<String>,
    /// Colour of each child notebook or section, by name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub colors: BTreeMap<String, String>,
    /// Exact titles that a file name cannot hold, such as "What is 5/7?".
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub titles: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub ids: BTreeMap<String, String>,
    /// Anything a newer version wrote is kept.
    #[serde(flatten)]
    pub rest: serde_json::Map<String, serde_json::Value>,
    /// This is what the file really says, or there is no file. Only then may it be written over.
    #[serde(skip)]
    sure: bool,
}

/// What travels with one child when it moves to another folder.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Card {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

/// To show things. When the file can't be read, things have their plain names until the next look.
pub fn load(dir: &Path) -> Meta {
    files::read_patient(&dir.join(FILE), files::SHORT).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// To change something and `save` it. A file that is there but can't be read, because another program has it open, is
/// not an empty one: saving over it would lose every title, the order, the colours and the ids that links use. A
/// damaged one is put aside, not thrown away.
pub fn load_to_change(dir: &Path) -> Result<Meta> {
    let p = dir.join(FILE);
    let mut m = match files::read_patient(&p, files::LONG) {
        Ok(b) => match serde_json::from_slice(&b) {
            Ok(m) => m,
            Err(_) => {
                files::rename_retry(&p, &dir.join(".scifi.damaged.json"))?;
                Meta::default()
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Meta::default(),
        Err(_) => return Err(StoreError::io("Another program is using the file “.scifi.json” in this folder, so nothing was changed. Try again in a moment.")),
    };
    m.sure = true;
    Ok(m)
}

pub fn save(dir: &Path, m: &mut Meta) -> Result<()> {
    if !m.sure {
        return Err(StoreError::io("The order and titles in this folder could not be read, so they were not changed."));
    }
    let p = dir.join(FILE);
    m.v = 1;
    // One listing instead of a question for every name: a section can hold thousands of pages.
    let there: std::collections::HashSet<String> = fs::read_dir(dir)?.flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
    let gone = |n: &String| !there.contains(n);
    m.order.retain(|n| !gone(n));
    m.titles.retain(|n, _| !gone(n));
    m.ids.retain(|n, _| !gone(n));
    m.colors.retain(|n, _| !gone(n));
    files::write_atomic(&p, serde_json::to_string_pretty(m).unwrap_or_default().as_bytes())
}

impl Meta {
    pub fn title(&self, name: &str, stem: &str) -> String {
        match self.titles.get(name) {
            Some(t) if stem.starts_with(&clean_name(t)) => t.clone(),
            _ => stem.to_string(),
        }
    }

    pub fn take(&mut self, name: &str) -> (Card, Option<usize>) {
        let at = self.order.iter().position(|n| n == name);
        if let Some(i) = at {
            self.order.remove(i);
        }
        (Card { title: self.titles.remove(name), id: self.ids.remove(name), color: self.colors.remove(name) }, at)
    }

    pub fn put(&mut self, name: &str, c: Card) {
        if let Some(t) = c.title {
            self.titles.insert(name.into(), t);
        }
        if let Some(i) = c.id {
            self.ids.insert(name.into(), i);
        }
        if let Some(x) = c.color {
            self.colors.insert(name.into(), x);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.order.is_empty() && self.titles.is_empty() && self.ids.is_empty() && self.colors.is_empty() && self.rest.is_empty()
    }
}
