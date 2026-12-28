#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backup;
mod commands;
mod exchange;
#[cfg(windows)]
mod loader;
mod media;
mod permissions;
mod settings;
mod single;
mod system;
mod welcome;
mod windows;

use scifi_store::search::Index;
use scifi_store::store::sweep;
use scifi_store::Store;
use settings::Settings;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::Manager;

pub struct App {
    /// Everything that changes notes goes through here, one at a time.
    store: Mutex<Store>,
    /// The same folder, only for looking: pictures, the page list, search and exports never wait for a save.
    reader: Store,
    index: Mutex<Index>,
    changes: Arc<AtomicU64>,
    exports: Mutex<HashMap<String, exchange::Job>>,
    settings: Mutex<Settings>,
    settings_dir: PathBuf,
    /// Which page each page window shows, by window label.
    pages: Mutex<HashMap<String, String>>,
    quitting: AtomicBool,
    microphone: permissions::Microphone,
    /// `new`, `upgrade` or empty: see `commands::Info`.
    first: &'static str,
    places: backup::Places,
}

impl App {
    pub fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn index(&self) -> MutexGuard<'_, Index> {
        self.index.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn unsaved(&self) -> PathBuf {
        self.settings_dir.join("unsaved")
    }
    pub fn pages(&self) -> MutexGuard<'_, HashMap<String, String>> {
        self.pages.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Where the notes are: what a test or a script says, then what somebody picked in the settings, then the usual place.
fn notes_folder(settings_dir: &std::path::Path) -> PathBuf {
    if let Some(p) = std::env::var_os("SCIFINOTES_HOME") {
        return p.into();
    }
    // A build made for development must never open someone's real notes by accident.
    assert!(!cfg!(debug_assertions), "Set SCIFINOTES_HOME to a throwaway folder before running a development build.");
    settings::picked_notes(settings_dir).unwrap_or_else(settings::usual_notes)
}

/// Two of them: one that changes notes, one that only looks.
fn open(notes: &std::path::Path) -> scifi_store::Result<(Store, Store)> {
    Ok((Store::open(notes)?, Store::open(notes)?))
}

const NO_ENGINE: &str = "This app needs Microsoft Edge WebView2, a part of Windows that is missing on this PC.\n\nOpen Microsoft's page for it now? Get the \"Evergreen\" version there, then start the app again.";

fn main() {
    let settings_dir = settings::dir();
    system::note_panics(&settings_dir);
    let mark = match single::start(&settings_dir) {
        single::Start::Only(m) => m,
        single::Start::Shown => return,
        single::Start::Stuck => return system::message("Sci-fi Notes is open already, but it does not answer.\n\nWait a moment and try again. If that does not help, end it in Task Manager. Everything up to the last second before that is saved."),
    };
    #[cfg(windows)]
    loader::keep_in(&settings_dir);
    if tauri::webview_version().is_err() {
        if system::ask(NO_ENGINE) {
            let _ = system::open_link("https://developer.microsoft.com/microsoft-edge/webview2/");
        }
        return;
    }
    let mut notes = notes_folder(&settings_dir);
    // Without a word the app would just not appear, for example when the notes are on a drive that is not connected.
    let (mut store, reader) = loop {
        let e = match open(&notes) {
            Ok(two) => break two,
            Err(e) => format!("Your notes folder could not be opened.\n\n{}\n\n{}", notes.display(), e.text()),
        };
        let usual = settings::usual_notes();
        if std::env::var_os("SCIFINOTES_HOME").is_some() || notes == usual {
            return system::message(&format!("{e}\n\nCheck that the drive is connected and that you may open this folder, then start the app again."));
        }
        if !system::ask(&format!("{e}\n\nIf it is on a drive that is not connected, press No, connect it and start the app again.\n\nOpen the usual folder instead, this time only?\n{}", usual.display())) {
            return;
        }
        notes = usual;
    };
    let fresh = !settings_dir.join("settings.json").exists();
    let mut now = settings::load(&settings_dir, &notes);
    let empty = store.tree().is_empty();
    let first = match (fresh, empty) {
        (true, true) => "new",
        (true, false) => "upgrade",
        _ => "",
    };
    if first == "new" {
        if let Ok(page) = welcome::begin(&mut store) {
            now.tabs = vec![page.clone()];
            now.active = Some(page);
        }
    }
    settings::save(&settings_dir, &now);
    let root = reader.root().to_path_buf();
    std::thread::spawn(move || sweep(&root));

    let done = tauri::Builder::default()
        .manage(App {
            index: Mutex::new(Index::new(reader.root())),
            changes: store.changes(),
            store: Mutex::new(store),
            reader,
            exports: Mutex::default(),
            settings: Mutex::new(now),
            settings_dir,
            pages: Mutex::default(),
            quitting: AtomicBool::new(false),
            microphone: Default::default(),
            first,
            places: Default::default(),
        })
        .register_asynchronous_uri_scheme_protocol("media", |ctx, req, done| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || done.respond(media::serve(&app.state::<App>().reader, "http://tauri.localhost", &req)));
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::note_problem,
            commands::welcome_pages,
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
            commands::put_back,
            commands::search,
            commands::tags,
            commands::backlinks,
            commands::rescue_put,
            commands::rescue_drop,
            commands::rescue_list,
            commands::open_link,
            exchange::export_pick,
            exchange::export_copy,
            exchange::export_text,
            exchange::export_picture,
            exchange::export_attach,
            exchange::export_bytes,
            exchange::export_finish,
            exchange::export_cancel,
            exchange::export_pdf,
            exchange::export_reveal,
            backup::backup_pick,
            backup::backup_make,
            backup::backup_open,
            backup::backup_bring,
            backup::backup_progress,
            backup::backup_stop,
            backup::backup_reveal,
            backup::folder_pick,
            backup::folder_use,
            commands::ensure_id,
            commands::rename,
            commands::move_to,
            commands::set_order,
            commands::set_color,
            commands::trash,
            commands::trash_file,
            commands::trash_list,
            commands::trash_look,
            commands::trash_restore,
            commands::trash_delete,
            commands::history,
            commands::history_read,
            commands::gone_drawings,
            commands::file_history,
            commands::file_history_read,
            commands::file_restore,
            commands::files,
            commands::write_file,
            commands::import_begin,
            commands::import_chunk,
            commands::import_from,
            commands::append_file,
            commands::import_finish,
            commands::import_cancel,
            commands::reveal,
            commands::reveal_file,
            commands::open_file,
            commands::allow_microphone,
            commands::open_page_window,
            commands::focus_page_window,
        ])
        .on_window_event(windows::on_event)
        .setup(|app| {
            let app = app.handle().clone();
            windows::open_main(&app)?;
            let front = app.clone();
            mark.listen(move || windows::to_front(&front));
            let again = app.state::<App>().settings().windows.clone();
            for w in again {
                if app.state::<App>().store().page_meta(&w.page).is_ok() {
                    windows::open_page(&app, &w.page, w.bounds)?;
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(e) = done {
        system::message(&format!("The window could not be opened.\n\n{e}\n\nStart Windows again and try once more. Your notes are safe in their folder."));
    }
}
