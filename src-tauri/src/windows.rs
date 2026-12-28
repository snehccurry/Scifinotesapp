//! The main window and the page windows: how they are made, where they were, and closing down in order.

use crate::settings::{self, Bounds, PageWindow, Settings};
use crate::App;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

pub const MAIN: &str = "main";
static NEXT: AtomicU32 = AtomicU32::new(1);

/// The browser engine gets no network at all: every host name but our own fails to resolve.
const BROWSER_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection ",
    "--disable-background-networking --disable-component-update --disable-domain-reliability --no-pings ",
    "--host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE *.localhost , EXCLUDE localhost\""
);

fn build(app: &AppHandle, label: &str, url: String, title: &str, size: (f64, f64), bounds: Option<Bounds>) -> tauri::Result<WebviewWindow> {
    let s = app.state::<App>();
    let pinned = s.settings().pinned;
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title(title)
        .inner_size(size.0, size.1)
        .min_inner_size(360.0, 320.0)
        .decorations(false)
        .transparent(true)
        // Without this the area behind the glass is painted white. Checked with real screen captures.
        .no_redirection_bitmap(true)
        .background_color(tauri::window::Color(0, 0, 0, 0))
        .shadow(true)
        .always_on_top(pinned)
        .visible(false)
        .focused(std::env::var_os("SCIFINOTES_NO_FOCUS").is_none())
        // Lets pages, tabs and files be dragged inside the page. Dropped files arrive as bytes, never as paths.
        .disable_drag_drop_handler()
        .data_directory(s.settings_dir.join("webview"))
        .additional_browser_args(BROWSER_ARGS)
        .on_navigation(|u| matches!(u.host_str(), Some("tauri.localhost")) || (cfg!(debug_assertions) && u.host_str() == Some("127.0.0.1")))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    crate::permissions::guard(&w);
    if let Some(b) = bounds.filter(|b| on_screen(app, b)) {
        w.set_position(PhysicalPosition::new(b.x, b.y))?;
        w.set_size(PhysicalSize::new(b.w, b.h))?;
        if b.maximized {
            w.maximize()?;
        }
    }
    w.show()?;
    Ok(w)
}

/// A window remembered on a screen that is no longer there would open where nobody can reach it.
fn on_screen(app: &AppHandle, b: &Bounds) -> bool {
    app.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        b.x + (b.w as i32) > p.x + 80 && b.x < p.x + s.width as i32 - 80 && b.y >= p.y - 8 && b.y < p.y + s.height as i32 - 60
    })
}

pub fn open_main(app: &AppHandle) -> tauri::Result<()> {
    let b = app.state::<App>().settings().bounds;
    build(app, MAIN, "index.html".into(), "Sci-fi Notes", (1200.0, 760.0), b)?;
    Ok(())
}

fn escape(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

pub fn open_page(app: &AppHandle, page: &str, bounds: Option<Bounds>) -> tauri::Result<()> {
    if focus_page(app, page) {
        return Ok(());
    }
    let label = format!("page-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let s = app.state::<App>();
    s.pages().insert(label.clone(), page.to_string());
    let title = s.store().page_meta(page).map(|m| m.title).unwrap_or_default();
    build(app, &label, format!("index.html?page={}", escape(page)), &title, (780.0, 660.0), bounds)?;
    remember(app);
    Ok(())
}

pub fn focus_page(app: &AppHandle, page: &str) -> bool {
    let label = app.state::<App>().pages().iter().find(|(_, p)| *p == page).map(|(l, _)| l.clone());
    let Some(w) = label.and_then(|l| app.get_webview_window(&l)) else { return false };
    let _ = w.unminimize();
    let _ = w.set_focus();
    true
}

/// Somebody started the app again. False when it is closing: then the new copy takes over.
pub fn to_front(app: &AppHandle) -> bool {
    let closing = app.state::<App>().quitting.load(Ordering::Relaxed);
    let Some(w) = app.get_webview_window(MAIN).filter(|_| !closing) else { return false };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    true
}

/// Page windows keep showing the same page after it, its section or its notebook is renamed or moved.
pub fn follow(app: &AppHandle, from: &str, to: &str) {
    if from == to {
        return;
    }
    for p in app.state::<App>().pages().values_mut() {
        if p == from {
            *p = to.to_string();
        } else if let Some(rest) = p.strip_prefix(&format!("{from}/")) {
            *p = format!("{to}/{rest}");
        }
    }
    remember(app);
}

pub fn change_settings(app: &AppHandle, change: impl FnOnce(&Settings) -> Settings) {
    let s = app.state::<App>();
    let (old, new) = {
        let mut now = s.settings();
        let old = now.clone();
        *now = change(&old);
        (old, now.clone())
    };
    if old == new {
        return;
    }
    settings::save(&s.settings_dir, &new);
    if old.pinned != new.pinned {
        for w in app.webview_windows().values() {
            let _ = w.set_always_on_top(new.pinned);
        }
    }
    let _ = app.emit("settings", &new);
}

fn bounds_of(w: &WebviewWindow) -> Option<Bounds> {
    if w.is_minimized().unwrap_or(false) {
        return None;
    }
    let (p, s) = (w.outer_position().ok()?, w.inner_size().ok()?);
    Some(Bounds { x: p.x, y: p.y, w: s.width, h: s.height, maximized: w.is_maximized().unwrap_or(false) })
}

/// Write down where every window is.
fn remember(app: &AppHandle) {
    let s = app.state::<App>();
    let pages: Vec<(String, String)> = s.pages().iter().map(|(l, p)| (l.clone(), p.clone())).collect();
    let main = app.get_webview_window(MAIN).as_ref().and_then(bounds_of);
    let windows: Vec<PageWindow> =
        pages.into_iter().map(|(l, page)| PageWindow { bounds: app.get_webview_window(&l).as_ref().and_then(bounds_of), page }).collect();
    change_settings(app, |old| {
        let mut n = old.clone();
        n.bounds = match (main, old.bounds) {
            // Keep the size from before it was maximized, so un-maximizing next time goes back to it.
            (Some(m), Some(o)) if m.maximized => Some(Bounds { maximized: true, ..o }),
            (Some(m), _) => Some(m),
            (None, o) => o,
        };
        n.windows = windows;
        n
    });
}

pub fn on_event(w: &Window, e: &WindowEvent) {
    let app = w.app_handle();
    let s = app.state::<App>();
    match e {
        WindowEvent::Focused(false) | WindowEvent::CloseRequested { .. } => {
            if !s.quitting.load(Ordering::Relaxed) {
                remember(app);
            }
        }
        WindowEvent::Destroyed if w.label() == MAIN => {
            // Closing the main window closes the rest. Each one saves first; none can keep the app alive.
            s.quitting.store(true, Ordering::Relaxed);
            let _ = app.emit("quit", ());
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(5));
                app.exit(0);
            });
        }
        WindowEvent::Destroyed => {
            s.pages().remove(w.label());
            if !s.quitting.load(Ordering::Relaxed) {
                remember(app);
            }
        }
        _ => {}
    }
}
