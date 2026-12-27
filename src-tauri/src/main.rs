#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod media;
mod settings;
mod windows;

use scifi_store::store::Kind;
use scifi_store::Store;
use settings::Settings;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, MutexGuard};
use tauri::Manager;

pub struct App {
    store: Mutex<Store>,
    settings: Mutex<Settings>,
    settings_dir: PathBuf,
    /// Which page each page window shows, by window label.
    pages: Mutex<HashMap<String, String>>,
    quitting: AtomicBool,
    first_run: bool,
}

impl App {
    pub fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn pages(&self) -> MutexGuard<'_, HashMap<String, String>> {
        self.pages.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// The same folder the first app uses, so its notebooks are simply there.
fn notes_folder() -> PathBuf {
    if let Some(p) = std::env::var_os("SCIFINOTES_HOME") {
        return p.into();
    }
    // A build made for development must never open someone's real notes by accident.
    assert!(!cfg!(debug_assertions), "Set SCIFINOTES_HOME to a throwaway folder before running a development build.");
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default();
    home.join("Documents").join("SciFiNotes")
}

const WELCOME: &str = include_str!("welcome.md");

fn main() {
    let notes = notes_folder();
    let store = Store::open(&notes).unwrap_or_else(|e| panic!("Could not open {}: {e}", notes.display()));
    let settings_dir = settings::dir();
    let mut now = settings::load(&settings_dir, &notes);
    let first_run = store.tree().is_empty();
    if first_run {
        let page = store
            .create_notebook("My notebook")
            .and_then(|nb| store.create_section(&nb, "Quick notes"))
            .and_then(|s| store.create_page(&s, "Welcome", Kind::Rich, WELCOME));
        if let Ok(p) = page {
            now.tabs = vec![p.r.clone()];
            now.active = Some(p.r);
        }
    }
    settings::save(&settings_dir, &now);

    tauri::Builder::default()
        .manage(App {
            store: Mutex::new(store),
            settings: Mutex::new(now),
            settings_dir,
            pages: Mutex::default(),
            quitting: AtomicBool::new(false),
            first_run,
        })
        .register_asynchronous_uri_scheme_protocol("media", |ctx, req, done| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || done.respond(media::serve(&app.state::<App>().store, "http://tauri.localhost", &req)));
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::settings_get,
            commands::settings_set,
            commands::tree,
            commands::peek,
            commands::create_notebook,
            commands::create_section,
            commands::create_page,
            commands::copy_page,
            commands::make_rich,
            commands::read_page,
            commands::save_page,
            commands::ensure_id,
            commands::rename,
            commands::move_to,
            commands::set_order,
            commands::set_color,
            commands::trash,
            commands::trash_list,
            commands::trash_restore,
            commands::trash_delete,
            commands::history,
            commands::history_read,
            commands::files,
            commands::write_file,
            commands::import_begin,
            commands::import_chunk,
            commands::import_finish,
            commands::import_cancel,
            commands::reveal,
            commands::open_page_window,
            commands::focus_page_window,
        ])
        .on_window_event(windows::on_event)
        .setup(|app| {
            let app = app.handle().clone();
            windows::open_main(&app)?;
            let again = app.state::<App>().settings().windows.clone();
            for w in again {
                if app.state::<App>().store().page_meta(&w.page).is_ok() {
                    windows::open_page(&app, &w.page, w.bounds)?;
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}
