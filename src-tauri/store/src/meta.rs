//! `.scifi.json` in each folder: order, colour, exact titles and page ids. Losing it loses no notes:
//! without it things sort by age and show their file names, as in the first app.

use crate::error::Result;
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

pub fn load(dir: &Path) -> Meta {
    fs::read(dir.join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(dir: &Path, m: &mut Meta) -> Result<()> {
    let p = dir.join(FILE);
    if let Ok(old) = fs::read(&p) {
        if serde_json::from_slice::<Meta>(&old).is_err() {
            let _ = fs::rename(&p, dir.join(".scifi.damaged.json"));
        }
    }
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
