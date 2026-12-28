//! What the web side may ask for. Every reference is checked by the store before it becomes a path.

use crate::windows;
use scifi_store::rescue::{self, Rescued};
use scifi_store::search::{Backlink, Query, Results, TagCount};
use std::sync::atomic::Ordering;
use crate::App;
use scifi_store::store::{Kind, Moved, NotebookNode, PageDoc, PageMeta, Saved};
use scifi_store::trash::{TrashItem, TrashLook};
use scifi_store::{history::Version, history::VersionText, transfer::FileInfo, transfer::GoneDrawing, Result, Store, StoreError};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::sync::MutexGuard;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State};

type S<'a> = State<'a, App>;

impl App {
    pub fn store(&self) -> MutexGuard<'_, Store> {
        self.store.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    version: String,
    notes_folder: String,
    /// `new` when there were no notes at all, `upgrade` when the first app's notes were found, else empty.
    first: &'static str,
    /// The notes are in the folder everybody starts with.
    usual_folder: bool,
}

#[tauri::command(async)]
pub fn app_info(app: AppHandle, s: S) -> Info {
    let folder = s.store().root().to_string_lossy().trim_start_matches(r"\\?\").to_string();
    Info { version: app.package_info().version.to_string(), notes_folder: folder, first: s.first, usual_folder: s.settings().folder.is_none() }
}

/// Something went wrong in the interface: into `problems.txt` beside the settings, and nowhere else.
#[tauri::command(async)]
pub fn note_problem(s: S, what: &str) {
    crate::system::note_problem(&s.settings_dir, what);
}

/// The first pages again, in a section of their own. Gives the first page.
#[tauri::command(async)]
pub fn welcome_pages(s: S, notebook: &str) -> Result<String> {
    Ok(crate::welcome::pages(&mut s.store(), notebook)?.1)
}

#[tauri::command(async)]
pub fn settings_get(s: S) -> crate::settings::Settings {
    s.settings().clone()
}

#[tauri::command(async)]
pub fn settings_set(app: AppHandle, patch: Map<String, Value>) {
    windows::change_settings(&app, |old| old.merge(patch));
}

#[tauri::command(async)]
pub fn tree(s: S) -> Result<Vec<NotebookNode>> {
    // Without this a drive that was pulled out would look like notes that are gone.
    if !s.reader.root().is_dir() {
        return Err(StoreError::io("Your notes folder can’t be reached. If it is on another drive, connect it again."));
    }
    Ok(s.store().tree())
}
#[tauri::command(async)]
pub fn peek(s: S, pages: Vec<String>) -> Result<HashMap<String, String>> {
    s.reader.peek(&pages)
}
#[tauri::command(async)]
pub fn create_notebook(s: S, title: &str) -> Result<String> {
    s.store().create_notebook(title)
}
#[tauri::command(async)]
pub fn create_section(s: S, notebook: &str, title: &str) -> Result<String> {
    s.store().create_section(notebook, title)
}
#[tauri::command(async)]
pub fn create_page(s: S, section: &str, title: &str, kind: &str, text: &str) -> Result<PageMeta> {
    s.store().create_page(section, title, if kind == "plain" { Kind::Plain } else { Kind::Rich }, text)
}
#[tauri::command(async)]
pub fn copy_page(s: S, page: &str, section: &str) -> Result<PageMeta> {
    s.store().copy_page(page, section)
}
#[tauri::command(async)]
pub fn make_rich(app: AppHandle, s: S, page: &str, md: &str) -> Result<PageMeta> {
    let p = s.store().make_rich(page, md)?;
    windows::follow(&app, page, &p.r);
    rescue::follow(&s.unsaved(), page, &p.r);
    Ok(p)
}
#[tauri::command(async)]
pub fn read_page(s: S, page: &str) -> Result<PageDoc> {
    s.store().read_page(page)
}
#[tauri::command(async)]
pub fn save_page(s: S, page: &str, text: &str, base: Option<String>, keep: bool) -> Result<Saved> {
    s.store().save_page(page, text, base.as_deref(), keep)
}
#[tauri::command(async)]
pub fn put_back(s: S, page: &str, text: &str) -> Result<PageMeta> {
    s.store().put_back(page, text)
}
#[tauri::command(async)]
pub fn search(s: S, q: Query) -> Result<Results> {
    s.index().search(&q, s.changes.load(Ordering::SeqCst))
}
#[tauri::command(async)]
pub fn tags(s: S) -> Vec<TagCount> {
    s.index().tags(s.changes.load(Ordering::SeqCst))
}
#[tauri::command(async)]
pub fn backlinks(s: S, page: &str) -> Vec<Backlink> {
    s.index().backlinks(page, s.changes.load(Ordering::SeqCst))
}

/// Words that could not be saved wait in the settings folder. True when they are safely there.
#[tauri::command(async)]
pub fn rescue_put(s: S, words: Rescued) -> bool {
    rescue::put(&s.unsaved(), words).is_ok()
}
#[tauri::command(async)]
pub fn rescue_drop(s: S, key: &str) {
    rescue::drop(&s.unsaved(), key)
}
#[tauri::command(async)]
pub fn rescue_list(s: S) -> Vec<Rescued> {
    rescue::list(&s.unsaved())
}

#[tauri::command(async)]
pub fn ensure_id(s: S, page: &str) -> Result<String> {
    s.store().ensure_id(page)
}
#[tauri::command(async)]
pub fn rename(app: AppHandle, s: S, node: &str, title: &str) -> Result<Moved> {
    let m = s.store().rename(node, title)?;
    windows::follow(&app, &m.from, &m.to);
    rescue::follow(&s.unsaved(), &m.from, &m.to);
    Ok(m)
}
#[tauri::command(async)]
pub fn move_to(app: AppHandle, s: S, node: &str, parent: &str, index: Option<usize>) -> Result<Moved> {
    let m = s.store().move_to(node, parent, index)?;
    windows::follow(&app, &m.from, &m.to);
    rescue::follow(&s.unsaved(), &m.from, &m.to);
    Ok(m)
}
#[tauri::command(async)]
pub fn set_order(s: S, parent: &str, names: Vec<String>) -> Result<()> {
    s.store().set_order(parent, names)
}
#[tauri::command(async)]
pub fn set_color(s: S, node: &str, color: Option<String>) -> Result<()> {
    s.store().set_color(node, color)
}
#[tauri::command(async)]
pub fn trash(s: S, node: &str) -> Result<TrashItem> {
    s.store().trash(node)
}
/// One picture, video or sound of a page.
#[tauri::command(async)]
pub fn trash_file(s: S, page: &str, name: &str) -> Result<TrashItem> {
    s.store().trash_file(page, name)
}
#[tauri::command(async)]
pub fn trash_list(s: S) -> Vec<TrashItem> {
    s.store().trash_list()
}
#[tauri::command(async)]
pub fn trash_look(s: S, id: &str) -> Result<TrashLook> {
    s.reader.trash_look(id)
}
#[tauri::command(async)]
pub fn trash_restore(s: S, id: &str) -> Result<String> {
    s.store().trash_restore(id)
}
#[tauri::command(async)]
pub fn trash_delete(s: S, id: &str) -> Result<()> {
    s.store().trash_delete(id)
}
#[tauri::command(async)]
pub fn history(s: S, page: &str) -> Result<Vec<Version>> {
    s.store().history(page)
}
#[tauri::command(async)]
pub fn history_read(s: S, page: &str, id: &str) -> Result<VersionText> {
    s.store().history_read(page, id)
}
#[tauri::command(async)]
pub fn gone_drawings(s: S, page: &str) -> Result<Vec<GoneDrawing>> {
    s.reader.gone_drawings(page)
}
/// The earlier versions of a drawing on a page, and one of them as text.
#[tauri::command(async)]
pub fn file_history(s: S, page: &str, name: &str) -> Result<Vec<Version>> {
    s.reader.file_history(page, name)
}
#[tauri::command(async)]
pub fn file_history_read(s: S, page: &str, name: &str, id: &str) -> Result<String> {
    s.reader.file_history_read(page, name, id)
}
#[tauri::command(async)]
pub fn file_restore(s: S, page: &str, name: &str, id: &str) -> Result<Option<String>> {
    s.store().file_restore(page, name, id)
}
#[tauri::command(async)]
pub fn files(s: S, page: &str) -> Result<Vec<FileInfo>> {
    s.store().files(page)
}

// File contents travel as raw bytes, with the names beside them in (escaped) headers.
pub fn raw<'a>(r: &'a Request<'_>) -> Result<&'a [u8]> {
    match r.body() {
        InvokeBody::Raw(b) => Ok(b),
        _ => Err(StoreError::bad("Expected the bytes of a file.")),
    }
}
pub fn head(r: &Request<'_>, name: &str) -> Result<String> {
    let v = r.headers().get(name).and_then(|v| v.to_str().ok()).and_then(crate::media::unescape);
    v.ok_or_else(|| StoreError::bad(format!("Missing {name}.")))
}

#[tauri::command(async)]
pub fn write_file(s: S, request: Request<'_>) -> Result<FileInfo> {
    let (page, name) = (head(&request, "x-page")?, head(&request, "x-name")?);
    let (replace, keep) = (head(&request, "x-replace")? == "1", head(&request, "x-keep")? == "1");
    s.store().write_file_keeping(&page, &name, raw(&request)?, replace, keep)
}
#[tauri::command(async)]
pub fn import_begin(s: S, page: &str, name: &str) -> Result<String> {
    s.store().import_begin(page, name)
}
#[tauri::command(async)]
pub fn import_chunk(s: S, request: Request<'_>) -> Result<u64> {
    let at = head(&request, "x-offset")?.parse().map_err(|_| StoreError::bad("Bad offset."))?;
    s.store().import_chunk(&head(&request, "x-import")?, at, raw(&request)?)
}
/// The next piece of a file that another page has. Gives how much is there, and how much there will be.
#[tauri::command(async)]
pub fn import_from(s: S, id: &str, page: &str, name: &str) -> Result<(u64, u64)> {
    s.store().import_from(id, page, name)
}
#[tauri::command(async)]
pub fn append_file(s: S, request: Request<'_>) -> Result<FileInfo> {
    let (page, name) = (head(&request, "x-page")?, head(&request, "x-name")?);
    let at = head(&request, "x-offset")?.parse().map_err(|_| StoreError::bad("Bad offset."))?;
    let store = s.store();
    if request.headers().contains_key("x-fill") { store.fill_file(&page, &name, at, raw(&request)?) } else { store.append_file(&page, &name, at, raw(&request)?) }
}
#[tauri::command(async)]
pub fn import_finish(s: S, id: &str) -> Result<FileInfo> {
    s.store().import_finish(id)
}
#[tauri::command(async)]
pub fn import_cancel(s: S, id: &str) {
    s.store().import_cancel(id)
}

/// Show something in File Explorer. Only things inside the notes folder can be named.
#[tauri::command(async)]
pub fn reveal(s: S, node: &str) -> Result<()> {
    // Nothing named: the notes folder itself.
    let p = if node.is_empty() { s.reader.root().to_path_buf() } else { s.reader.path(node)? };
    if !p.exists() {
        return Err(StoreError::missing("That is no longer there."));
    }
    crate::system::reveal(&p)
}

/// Show one of a page's files in File Explorer.
#[tauri::command(async)]
pub fn reveal_file(s: S, page: &str, name: &str) -> Result<()> {
    crate::system::reveal(&s.reader.file_path(page, name)?)
}
/// Open a picture, video or sound in the app Windows has for it. Only ever after a click on it.
#[tauri::command(async)]
pub fn open_file(s: S, page: &str, name: &str) -> Result<()> {
    crate::system::open_media(&s.reader.file_path(page, name)?)
}
/// Someone pressed Record. The microphone may be used if the page asks for it within the next seconds.
#[tauri::command(async)]
pub fn allow_microphone(s: S) {
    s.microphone.allow();
}

/// Open a web or mail address in Windows' own browser or mail app. Only ever after a click on it.
#[tauri::command(async)]
pub fn open_link(url: &str) -> Result<()> {
    crate::system::open_link(url)
}

#[tauri::command(async)]
pub fn open_page_window(app: AppHandle, s: S, page: &str) -> Result<()> {
    s.store().page_meta(page)?;
    windows::open_page(&app, page, None).map_err(|e| StoreError::io(e.to_string()))
}
#[tauri::command(async)]
pub fn focus_page_window(app: AppHandle, page: &str) -> bool {
    windows::focus_page(&app, page)
}
