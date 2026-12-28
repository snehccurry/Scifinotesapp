//! What the browser engine may ask Windows for. Everything is refused without a question on the screen, with one
//! exception: the microphone, for a few seconds after someone pressed Record. The answer is never remembered, so
//! nothing on a page can switch the microphone on later by itself.

use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::WebviewWindow;

const SOON: Duration = Duration::from_secs(20);

#[derive(Default)]
pub struct Microphone(Mutex<Option<Instant>>);

impl Microphone {
    pub fn allow(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
    /// Good for one question only.
    fn take(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take().is_some_and(|t| t.elapsed() < SOON)
    }
}

#[cfg(windows)]
pub fn guard(w: &WebviewWindow) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PermissionRequestedEventHandler;
    use windows_core::Interface;

    let app = w.app_handle().clone();
    let _ = w.with_webview(move |v| {
        let answer = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            // SAFETY: `args` belongs to this call, which runs on the window's own thread.
            unsafe {
                args.PermissionKind(&mut kind)?;
                if kind == COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY {
                    return Ok(());
                }
                let yes = kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE && app.state::<crate::App>().microphone.take();
                if let Ok(a) = args.cast::<ICoreWebView2PermissionRequestedEventArgs3>() {
                    a.SetSavesInProfile(false)?;
                }
                args.SetState(if yes { COREWEBVIEW2_PERMISSION_STATE_ALLOW } else { COREWEBVIEW2_PERMISSION_STATE_DENY })
            }
        }));
        let mut token = 0;
        // SAFETY: called on the window's own thread, with an object that belongs to this window.
        let _ = unsafe { v.controller().CoreWebView2().and_then(|c| c.add_PermissionRequested(&answer, &mut token)) };
    });
}
#[cfg(not(windows))]
pub fn guard(_: &WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_press_of_record_is_one_yes() {
        let m = Microphone::default();
        assert!(!m.take(), "nobody pressed Record");
        m.allow();
        assert!(m.take());
        assert!(!m.take(), "a second question needs a second press");
    }
}
