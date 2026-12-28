//! Backups and the notes folder: everything that needs a place outside the notes. As with exports, the person picks
//! the place in Windows' own dialog and the interface only gets a token for it.

use crate::exchange::Picked;
use crate::{settings, single, system, windows, App};
use scifi_store::backup::{Back, Contents, Made, Progress};
use scifi_store::names::{clean_name, free_name};
use scifi_store::{files, Result, Store, StoreError};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

type S<'a> = State<'a, App>;

#[derive(Clone)]
pub struct Place {
    path: PathBuf,
    progress: Arc<Progress>,
}
#[derive(Default)]
pub struct Places(Mutex<HashMap<String, Place>>);

impl Places {
    fn all(&self) -> MutexGuard<'_, HashMap<String, Place>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn add(&self, path: PathBuf) -> Picked {
        let (token, place) = (files::unique(), system::plain(&path));
        self.all().insert(token.clone(), Place { path, progress: Arc::default() });
        Picked { token, place }
    }
    fn get(&self, token: &str) -> Result<Place> {
        self.all().get(token).cloned().ok_or(StoreError::Cancelled { message: "That is no longer open. Start again.".into() })
    }
}

/// For tests: answers the dialogs that open something.
fn answer() -> Option<PathBuf> {
    std::env::var_os("SCIFINOTES_OPEN").map(PathBuf::from)
}

/// Where to put a new backup. Nothing when the person closed the dialog.
#[tauri::command(async)]
pub fn backup_pick(window: WebviewWindow, s: S, name: &str) -> Option<Picked> {
    let name = clean_name(name);
    let to = if let Some(dir) = std::env::var_os("SCIFINOTES_SAVE_TO").map(PathBuf::from) {
        dir.join(free_name(&dir, &name, ".zip", None))
    } else {
        let mut p = rfd::FileDialog::new().set_parent(&window).set_title("Where to keep the backup").add_filter("Backup", &["zip"]).set_file_name(format!("{name}.zip")).save_file()?;
        if !p.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
            p.as_mut_os_string().push(".zip");
        }
        p
    };
    Some(s.places.add(to))
}

#[tauri::command(async)]
pub fn backup_make(app: AppHandle, s: S, token: &str, east: i64) -> Result<Made> {
    let p = s.places.get(token)?;
    s.reader.backup(&p.path, &app.package_info().version.to_string(), east, &p.progress)
}

#[derive(serde::Serialize)]
pub struct Opened {
    #[serde(flatten)]
    at: Picked,
    inside: Contents,
}
/// Pick a backup and say what is in it.
#[tauri::command(async)]
pub fn backup_open(window: WebviewWindow, s: S) -> Result<Option<Opened>> {
    let Some(file) = answer().or_else(|| rfd::FileDialog::new().set_parent(&window).set_title("Pick a backup").add_filter("Backup", &["zip"]).pick_file()) else { return Ok(None) };
    let inside = s.reader.look_into(&file)?;
    Ok(Some(Opened { at: s.places.add(file), inside }))
}

#[tauri::command(async)]
pub fn backup_bring(s: S, token: &str, names: Vec<String>, mark: &str) -> Result<Back> {
    let p = s.places.get(token)?;
    let r = s.reader.bring_back(&p.path, &names, mark, &p.progress);
    s.changes.fetch_add(1, Relaxed); // the search looks again
    r
}

/// Bytes done, and bytes in all.
#[tauri::command(async)]
pub fn backup_progress(s: S, token: &str) -> (u64, u64) {
    s.places.get(token).map_or((0, 0), |p| (p.progress.done.load(Relaxed), p.progress.all.load(Relaxed)))
}
#[tauri::command(async)]
pub fn backup_stop(s: S, token: &str) {
    if let Ok(p) = s.places.get(token) {
        p.progress.stop.store(true, Relaxed);
    }
}
#[tauri::command(async)]
pub fn backup_reveal(s: S, token: &str) -> Result<()> {
    system::reveal(&s.places.get(token)?.path)
}

// ---------------------------------------------------------- the notes folder ---

#[derive(serde::Serialize)]
pub struct Folder {
    #[serde(flatten)]
    at: Picked,
    notebooks: usize,
    pages: usize,
}

/// May this folder hold the notes? It must be somewhere else than now, and files can be written there.
fn fit(now: &Path, new: &Path) -> Result<()> {
    let new = std::fs::canonicalize(new)?;
    if new == now {
        return Err(StoreError::bad("Your notes are in this folder already."));
    }
    if new.starts_with(now) || now.starts_with(&new) {
        return Err(StoreError::bad("Pick a folder that is not inside your notes folder and not around it."));
    }
    if new.parent().is_none() || std::env::var_os("SystemRoot").and_then(|w| std::fs::canonicalize(w).ok()).is_some_and(|w| new.starts_with(w)) {
        return Err(StoreError::bad("Pick an ordinary folder, not a whole drive or a folder of Windows."));
    }
    let probe = files::temp_beside(&new.join("x"));
    std::fs::write(&probe, b"").map_err(|_| StoreError::io("The app may not write in this folder. Pick another one."))?;
    Ok(std::fs::remove_file(probe)?)
}

/// Pick another folder for the notes. Nothing changes yet.
#[tauri::command(async)]
pub fn folder_pick(window: WebviewWindow, s: S) -> Result<Option<Folder>> {
    let Some(new) = answer().or_else(|| rfd::FileDialog::new().set_parent(&window).set_title("Pick a folder for your notes").pick_folder()) else { return Ok(None) };
    fit(s.reader.root(), &new)?;
    let tree = Store::open(&new)?.tree();
    Ok(Some(Folder { notebooks: tree.len(), pages: tree.iter().flat_map(|n| &n.sections).map(|x| x.pages.len()).sum(), at: s.places.add(new) }))
}

/// Start again with the picked folder, or with the usual one when there is no token. The window has saved everything.
#[tauri::command(async)]
pub fn folder_use(app: AppHandle, s: S, token: Option<&str>) -> Result<()> {
    let new = token.map(|t| s.places.get(t)).transpose()?.map(|p| p.path);
    let kept = new.as_deref().map(system::plain);
    windows::change_settings(&app, |old| {
        let mut n = old.clone();
        // What was open belongs to the other folder.
        (n.folder, n.tabs, n.active, n.section, n.windows) = (kept.clone(), vec![], None, None, vec![]);
        n
    });
    let mut next = std::process::Command::new(std::env::current_exe()?);
    next.env(single::AFTER, "1");
    // Started for a test or a script on a folder of its own: it stays in charge of which one.
    if std::env::var_os("SCIFINOTES_HOME").is_some() {
        next.env("SCIFINOTES_HOME", new.unwrap_or_else(settings::usual_notes));
    }
    next.spawn()?;
    s.quitting.store(true, Relaxed);
    let _ = app.emit("quit", ());
    if let Some(w) = app.get_webview_window(windows::MAIN) {
        let _ = w.destroy();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_notes_folder_is_never_inside_another_and_never_windows_itself() {
        let base = std::env::temp_dir().join(format!("scifi-folder-{}", files::unique()));
        for d in ["now/N/S", "other", "around/now"] {
            std::fs::create_dir_all(base.join(d)).unwrap();
        }
        let now = std::fs::canonicalize(base.join("now")).unwrap();
        assert!(fit(&now, &base.join("other")).is_ok());
        assert_eq!(std::fs::read_dir(base.join("other")).unwrap().count(), 0);
        for bad in [now.clone(), base.join("now/N"), base.clone(), base.join("missing"), PathBuf::from("C:\\"), PathBuf::from("C:\\Windows\\Temp")] {
            assert!(fit(&now, &bad).is_err(), "{}", bad.display());
        }
        std::fs::remove_dir_all(&base).unwrap();
    }
}
