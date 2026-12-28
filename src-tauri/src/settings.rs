//! settings.json, kept outside the notes folder. The web side has the same shape in src/core/settings.ts.

use scifi_store::files::{read_patient, write_atomic, LONG};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageWindow {
    pub page: String,
    #[serde(default)]
    pub bounds: Option<Bounds>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub look: String,
    pub opacity: f64,
    pub opacity_dark: f64,
    pub opacity_glass: f64,
    pub pinned: bool,
    pub text_size: f64,
    pub click_new_tab: bool,
    pub new_page: String,
    pub motion: String,
    pub sidebar: bool,
    pub left_width: f64,
    pub mid_width: f64,
    pub section: Option<String>,
    pub tabs: Vec<String>,
    pub active: Option<String>,
    pub windows: Vec<PageWindow>,
    pub bounds: Option<Bounds>,
    /// The notes folder somebody picked. None is the usual one. Only ever written here in Rust.
    pub folder: Option<String>,
    pub more: Map<String, Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            look: "dark".into(),
            opacity: 88.0,
            opacity_dark: 88.0,
            opacity_glass: 72.0,
            pinned: false,
            text_size: 16.0,
            click_new_tab: false,
            new_page: "rich".into(),
            motion: "system".into(),
            sidebar: true,
            left_width: 220.0,
            mid_width: 220.0,
            section: None,
            tabs: vec![],
            active: None,
            windows: vec![],
            bounds: None,
            folder: None,
            more: Map::new(),
        }
    }
}

impl Settings {
    fn tidy(mut self) -> Self {
        let one_of = |v: &str, ok: &[&str]| if ok.contains(&v) { v.to_string() } else { ok[0].to_string() };
        self.look = one_of(&self.look, &["dark", "glass"]);
        self.new_page = one_of(&self.new_page, &["rich", "plain"]);
        self.motion = one_of(&self.motion, &["system", "less", "full"]);
        for o in [&mut self.opacity, &mut self.opacity_dark, &mut self.opacity_glass] {
            *o = o.clamp(15.0, 100.0).round();
        }
        self.text_size = self.text_size.clamp(11.0, 48.0).round();
        self.left_width = self.left_width.clamp(150.0, 480.0);
        self.mid_width = self.mid_width.clamp(150.0, 480.0);
        self
    }

    /// Apply a change from a window. Window positions are only ever written here in Rust.
    pub fn merge(&self, patch: Map<String, Value>) -> Settings {
        let mut all = serde_json::to_value(self).unwrap_or_default();
        if let Some(m) = all.as_object_mut() {
            for (k, v) in patch {
                if m.contains_key(&k) && !["windows", "bounds", "folder"].contains(&k.as_str()) {
                    let mut next = m.clone();
                    match (k.as_str(), next.get_mut(&k), v) {
                        // Each name in here belongs to one feature, and two windows may change different ones.
                        ("more", Some(Value::Object(old)), Value::Object(new)) => old.extend(new),
                        (_, _, v) => drop(next.insert(k, v)),
                    }
                    // A value of the wrong type is dropped by itself, not with the rest.
                    if serde_json::from_value::<Settings>(Value::Object(next.clone())).is_ok() {
                        *m = next;
                    }
                }
            }
        }
        serde_json::from_value::<Settings>(all).unwrap_or_else(|_| self.clone()).tidy()
    }
}

pub fn dir() -> PathBuf {
    if let Some(d) = std::env::var_os("SCIFINOTES_SETTINGS") {
        return d.into();
    }
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    base.join("SciFiNotes")
}

/// The same folder the first app uses, so its notebooks are simply there.
pub fn usual_notes() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default();
    home.join("Documents").join("SciFiNotes")
}

/// The notes folder somebody picked in the settings, if any.
pub fn picked_notes(dir: &Path) -> Option<PathBuf> {
    let all: Value = serde_json::from_slice(&read_patient(&dir.join("settings.json"), LONG).ok()?).ok()?;
    all.get("folder").and_then(Value::as_str).filter(|f| !f.trim().is_empty()).map(PathBuf::from)
}

pub fn load(dir: &Path, notes: &Path) -> Settings {
    match read_patient(&dir.join("settings.json"), LONG) {
        Ok(b) => match serde_json::from_slice::<Value>(&b) {
            Ok(Value::Object(m)) => {
                let mut s = Settings::default().merge(m.clone());
                s.windows = m.get("windows").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default();
                s.bounds = m.get("bounds").and_then(|v| serde_json::from_value(v.clone()).ok()).flatten();
                s.folder = m.get("folder").and_then(Value::as_str).map(String::from);
                s
            }
            _ => Settings::default(),
        },
        Err(_) => from_first_app(notes).unwrap_or_default(),
    }
}

pub fn save(dir: &Path, s: &Settings) {
    let _ = std::fs::create_dir_all(dir);
    let _ = write_atomic(&dir.join("settings.json"), serde_json::to_string_pretty(s).unwrap_or_default().as_bytes());
}

/// The first app kept `.settings.json` in the notes folder. It is read once and never changed.
fn from_first_app(notes: &Path) -> Option<Settings> {
    let old: Value = serde_json::from_slice(&std::fs::read(notes.join(".settings.json")).ok()?).ok()?;
    let mut s = Settings::default();
    let num = |k: &str| old.get(k).and_then(Value::as_f64);
    let flag = |k: &str| old.get(k).and_then(Value::as_bool).unwrap_or(false);
    let to_ref = |v: &Value| {
        let full = v.as_str()?.replace('\\', "/");
        let root = notes.to_string_lossy().replace("\\\\?\\", "").replace('\\', "/");
        let tail = full.get(root.len()..).filter(|_| full.to_lowercase().starts_with(&root.to_lowercase()))?;
        let r = tail.trim_start_matches('/').to_string();
        scifi_store::names::parts(&r).ok().map(|_| r.clone())
    };
    let refs = |k: &str| old.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(to_ref).collect::<Vec<_>>()).unwrap_or_default();
    if old.get("theme").and_then(Value::as_str) == Some("glass") {
        s.look = "glass".into();
    }
    s.opacity = num("opacity").unwrap_or(88.0);
    s.opacity_dark = num("opacity_solid").unwrap_or(if s.look == "dark" { s.opacity } else { 88.0 });
    s.pinned = flag("topmost");
    s.click_new_tab = flag("click_new_tab");
    s.text_size = num("font_size").unwrap_or(12.0) * 4.0 / 3.0; // the first app counted in points
    s.left_width = num("w_left").unwrap_or(s.left_width);
    s.mid_width = num("w_mid").unwrap_or(s.mid_width);
    s.section = old.get("section").and_then(to_ref);
    s.active = old.get("active").and_then(to_ref);
    s.tabs = refs("tabs");
    s.windows = refs("windows").into_iter().map(|page| PageWindow { page, bounds: None }).collect();
    s.bounds = old.get("geometry").and_then(Value::as_str).and_then(|g| {
        let n: Vec<i32> = g.replace('x', "+").split('+').filter_map(|p| p.parse().ok()).collect();
        (n.len() == 4).then(|| Bounds { w: n[0].max(360) as u32, h: n[1].max(320) as u32, x: n[2], y: n[3], maximized: false })
    });
    Some(s.tidy())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bad_value_does_not_undo_the_others() {
        let p = serde_json::json!({ "folder": "C:/elsewhere", "opacity": 3, "textSize": "big", "look": "glass", "unknown": 1, "bounds": { "x": 1 } });
        let s = Settings::default().merge(p.as_object().unwrap().clone());
        assert_eq!((s.opacity, s.text_size, s.look.as_str(), s.bounds, s.folder), (15.0, 16.0, "glass", None, None));
    }

    #[test]
    fn small_things_of_features_stand_beside_each_other() {
        let s = Settings::default().merge(serde_json::json!({ "more": { "a": 1, "b": 1 } }).as_object().unwrap().clone());
        let s = s.merge(serde_json::json!({ "more": { "b": 2 } }).as_object().unwrap().clone());
        assert_eq!(serde_json::to_value(&s.more).unwrap(), serde_json::json!({ "a": 1, "b": 2 }));
    }

    #[test]
    fn the_first_apps_settings_carry_over() {
        let d = std::env::temp_dir().join(format!("scifi-old-settings-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let page = d.join("Physics").join("Waves").join("SHM.txt");
        let old = serde_json::json!({ "geometry": "1200x760+40+30", "opacity": 64, "topmost": true, "font_size": 12, "theme": "glass",
            "opacity_solid": 90, "tabs": [page, "C:/elsewhere/x.txt"], "active": page, "section": page.parent(), "click_new_tab": true });
        std::fs::write(d.join(".settings.json"), old.to_string()).unwrap();
        let s = load(&d.join("none"), &d);
        assert_eq!((s.look.as_str(), s.opacity, s.opacity_dark, s.pinned, s.text_size), ("glass", 64.0, 90.0, true, 16.0));
        assert_eq!((s.tabs, s.section.as_deref()), (vec!["Physics/Waves/SHM.txt".to_string()], Some("Physics/Waves")));
        assert_eq!(s.bounds, Some(Bounds { x: 40, y: 30, w: 1200, h: 760, maximized: false }));
        std::fs::remove_dir_all(&d).unwrap();
    }
}
