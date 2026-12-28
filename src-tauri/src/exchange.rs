//! Exports. The person picks the place in Windows' own dialog; the interface only ever gets a token for it, so
//! nothing on a page can name another place on the PC.

use crate::commands::{head, raw};
use crate::{system, App};
use scifi_store::export::Writer;
use scifi_store::names::{clean_name, free_name, last_of};
use scifi_store::{files, Result, StoreError};
use std::path::{Path, PathBuf};
use std::sync::MutexGuard;
use std::time::Duration;
use tauri::ipc::Request;
use tauri::{State, WebviewWindow};

type S<'a> = State<'a, App>;

pub struct Job {
    /// The folder that was picked, or the file to write.
    target: PathBuf,
    writer: Option<Writer>,
    /// What to show in File Explorer afterwards.
    made: Option<PathBuf>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Picked {
    pub token: String,
    /// The place as a person reads it.
    pub place: String,
}

impl App {
    fn exports(&self) -> MutexGuard<'_, std::collections::HashMap<String, Job>> {
        self.exports.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// Work on one export. The list is not held meanwhile, only taken from and put back.
    fn job<T>(&self, token: &str, work: impl FnOnce(&mut Job) -> Result<T>) -> Result<T> {
        let mut j = self.exports().remove(token).ok_or(StoreError::Cancelled { message: "The export was cancelled.".into() })?;
        let r = work(&mut j);
        self.exports().insert(token.into(), j);
        r
    }
}

/// `what` is `folder`, `html`, `pdf`, `png`, `svg`, `glb` or `stl`. Nothing when the person closed the dialog.
#[tauri::command(async)]
pub fn export_pick(window: WebviewWindow, s: S, what: &str, name: &str) -> Option<Picked> {
    let kind = match what {
        "html" => Some(("Web page", "html")),
        "pdf" => Some(("PDF", "pdf")),
        "png" => Some(("Picture", "png")),
        "svg" => Some(("Drawing", "svg")),
        "glb" => Some(("3D model", "glb")),
        "stl" => Some(("Model for 3D printing", "stl")),
        _ => None,
    };
    let name = clean_name(name);
    // For tests and scripts: a folder to use instead of asking.
    let target = if let Some(dir) = std::env::var_os("SCIFINOTES_SAVE_TO").map(PathBuf::from) {
        match kind {
            Some((_, ext)) => dir.join(free_name(&dir, &name, &format!(".{ext}"), None)),
            None => dir,
        }
    } else {
        let ask = rfd::FileDialog::new().set_parent(&window);
        match kind {
            Some((label, ext)) => {
                let mut p = ask.set_title("Export").add_filter(label, &[ext]).set_file_name(format!("{name}.{ext}")).save_file()?;
                if !p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)) {
                    p.as_mut_os_string().push(format!(".{ext}"));
                }
                p
            }
            None => ask.set_title("Pick a folder to export to").pick_folder()?,
        }
    };
    let token = files::unique();
    let place = system::plain(&target);
    s.exports().insert(token.clone(), Job { target, writer: None, made: None });
    Some(Picked { token, place })
}

/// Copy a page, section or notebook as it is, with its files. Gives the name it got.
#[tauri::command(async)]
pub fn export_copy(s: S, token: &str, node: &str) -> Result<String> {
    s.job(token, |j| {
        let name = s.reader.export_copy(node, &j.target)?;
        j.made = Some(j.target.join(&name));
        Ok(name)
    })
}

fn writer(j: &mut Job) -> Result<&mut Writer> {
    if j.writer.is_none() {
        j.writer = Some(Writer::new(&j.target)?);
    }
    Ok(j.writer.as_mut().expect("made above"))
}

#[tauri::command(async)]
pub fn export_text(s: S, token: &str, text: &str) -> Result<()> {
    s.job(token, |j| writer(j)?.text(text))
}
/// Put a picture into the document, as text a web page can hold.
#[tauri::command(async)]
pub fn export_picture(s: S, token: &str, page: &str, name: &str) -> Result<()> {
    s.job(token, |j| writer(j)?.picture(&s.reader, page, name))
}
/// Copy a video or sound beside the document. Gives its address from there.
#[tauri::command(async)]
pub fn export_attach(s: S, token: &str, page: &str, name: &str) -> Result<String> {
    s.job(token, |j| writer(j)?.attach(&s.reader, page, name))
}
/// The whole file at once, such as a picture or a 3D model that the interface made.
#[tauri::command(async)]
pub fn export_bytes(s: S, request: Request<'_>) -> Result<()> {
    let token = head(&request, "x-token")?;
    s.job(&token, |j| {
        let mut w = Writer::new(&j.target)?;
        w.bytes(raw(&request)?)?;
        w.finish()?;
        j.made = Some(j.target.clone());
        Ok(())
    })
}
#[tauri::command(async)]
pub fn export_finish(s: S, token: &str) -> Result<()> {
    s.job(token, |j| {
        if let Some(w) = j.writer.take() {
            w.finish()?;
            j.made = Some(j.target.clone());
        }
        Ok(())
    })
}
#[tauri::command(async)]
pub fn export_cancel(s: S, token: &str) {
    s.exports().remove(token);
}
#[tauri::command(async)]
pub fn export_reveal(s: S, token: &str) -> Result<()> {
    let made = s.job(token, |j| Ok(j.made.clone()))?;
    system::reveal(&made.ok_or_else(|| StoreError::missing("Nothing was exported yet."))?)
}

/// Print what the window's print view shows into a PDF. The window itself does not change.
#[tauri::command(async)]
pub fn export_pdf(window: WebviewWindow, s: S, token: &str, paper: &str) -> Result<()> {
    let target = s.job(token, |j| Ok(j.target.clone()))?;
    let dir = target.parent().unwrap_or(Path::new("."));
    // Written beside the target under another name, then put in place whole.
    let tmp = dir.join(free_name(dir, &format!("{} (writing)", clean_name(last_of(&target.file_stem().unwrap_or_default().to_string_lossy()))), ".pdf", None));
    let size = if paper == "letter" { (8.5, 11.0) } else { (8.27, 11.69) };
    let done = print(&window, &tmp, size).and_then(|_| Ok(files::rename_retry(&tmp, &target)?));
    if let Err(e) = done {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    s.job(token, |j| {
        j.made = Some(target);
        Ok(())
    })
}

#[cfg(windows)]
fn print(window: &WebviewWindow, to: &Path, size: (f64, f64)) -> Result<()> {
    use std::sync::mpsc;
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows_core::{Interface, HSTRING};

    let failed = |_| StoreError::io("The PDF could not be made.");
    let (tell, hear) = mpsc::channel::<bool>();
    let path = HSTRING::from(system::plain(to));
    window
        .with_webview(move |w| {
            let start = || -> windows_core::Result<()> {
                // SAFETY: called on the window's own thread, with objects that belong to this window.
                unsafe {
                    let view: ICoreWebView2_7 = w.controller().CoreWebView2()?.cast()?;
                    let set = w.environment().cast::<ICoreWebView2Environment6>()?.CreatePrintSettings()?;
                    set.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                    set.SetPageWidth(size.0)?;
                    set.SetPageHeight(size.1)?;
                    set.SetMarginTop(0.7)?;
                    set.SetMarginBottom(0.7)?;
                    set.SetMarginLeft(0.75)?;
                    set.SetMarginRight(0.75)?;
                    set.SetShouldPrintBackgrounds(true)?;
                    set.SetShouldPrintHeaderAndFooter(false)?;
                    let tell = tell.clone();
                    let done = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
                        let _ = tell.send(result.is_ok() && ok);
                        Ok(())
                    }));
                    view.PrintToPdf(&path, &set, &done)
                }
            };
            if start().is_err() {
                let _ = tell.send(false);
            }
        })
        .map_err(|e| StoreError::io(e.to_string()))?;
    match hear.recv_timeout(Duration::from_secs(600)) {
        Ok(true) => Ok(()),
        Ok(false) => Err(StoreError::io("The PDF could not be written there. Check that the file is not open in another app and that the disk has room.")),
        Err(e) => Err(failed(e)),
    }
}

#[cfg(not(windows))]
fn print(_: &WebviewWindow, _: &Path, _: (f64, f64)) -> Result<()> {
    let _ = Duration::ZERO;
    Err(StoreError::io("PDF export works on Windows only for now."))
}
