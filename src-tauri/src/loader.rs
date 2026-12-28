//! The small library from Microsoft that finds and starts WebView2 (`WebView2Loader.dll`). It normally has to lie beside
//! the exe. Here it is carried inside, so the app is one file: it is written to the settings folder and loaded from there
//! by its full path. The functions below have the names the rest of the program asks for, so the linker takes them and
//! the exe itself needs no such file to start.

use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

static DLL: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/WebView2Loader.dll"));
static FOLDER: OnceLock<PathBuf> = OnceLock::new();
static LIBRARY: OnceLock<usize> = OnceLock::new();
const FAILED: i32 = 0x8000_4005_u32 as i32;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(name: *const u16, file: *mut c_void, how: u32) -> *mut c_void;
    fn GetProcAddress(library: *mut c_void, name: *const u8) -> *mut c_void;
}
/// Look for what the library itself needs in Windows' own folder only.
const SYSTEM_ONLY: u32 = 0x800;

/// Where the library is kept. To be said once, before the first window.
pub fn keep_in(settings: &Path) {
    let _ = FOLDER.set(settings.join("engine"));
}

/// The file on the disk is always exactly the one inside the exe: anything else is replaced first.
fn file() -> scifi_store::Result<PathBuf> {
    let dir = FOLDER.get().cloned().unwrap_or_else(|| std::env::temp_dir().join("scifi-notes-engine"));
    std::fs::create_dir_all(&dir)?;
    let p = std::fs::canonicalize(&dir)?.join("WebView2Loader.dll");
    if std::fs::read(&p).ok().as_deref() != Some(DLL) {
        scifi_store::files::write_atomic(&p, DLL)?;
    }
    Ok(p)
}

fn function(name: &std::ffi::CStr) -> Option<*mut c_void> {
    let lib = *LIBRARY.get_or_init(|| {
        let Ok(p) = file() else { return 0 };
        let wide: Vec<u16> = std::os::windows::ffi::OsStrExt::encode_wide(p.as_os_str()).chain([0]).collect();
        // SAFETY: a full path that ends in a zero, to a file with known contents.
        unsafe { LoadLibraryExW(wide.as_ptr(), std::ptr::null_mut(), SYSTEM_ONLY) as usize }
    });
    if lib == 0 {
        return None;
    }
    // SAFETY: the library stays loaded for as long as the program runs, and the name ends in a zero.
    let f = unsafe { GetProcAddress(lib as *mut c_void, name.as_ptr().cast()) };
    (!f.is_null()).then_some(f)
}

macro_rules! passed_on {
    ($($name:ident($($arg:ident),*);)*) => {$(
        /// Passed on to the function with this name in the library.
        #[unsafe(no_mangle)]
        #[allow(non_snake_case)]
        unsafe extern "system" fn $name($($arg: *const c_void),*) -> i32 {
            const NAME: &std::ffi::CStr = match std::ffi::CStr::from_bytes_with_nul(concat!(stringify!($name), "\0").as_bytes()) { Ok(n) => n, Err(_) => panic!() };
            let Some(f) = function(NAME) else { return FAILED };
            // SAFETY: Microsoft's header gives this function exactly these arguments, all of them the size of a pointer.
            let f: unsafe extern "system" fn($(passed_on!(@ $arg)),*) -> i32 = unsafe { std::mem::transmute(f) };
            unsafe { f($($arg),*) }
        }
    )*};
    (@ $arg:ident) => { *const c_void };
}
passed_on! {
    CreateCoreWebView2EnvironmentWithOptions(browser_folder, user_folder, options, done);
    CreateCoreWebView2Environment(done);
    GetAvailableCoreWebView2BrowserVersionString(browser_folder, version);
    GetAvailableCoreWebView2BrowserVersionStringWithOptions(browser_folder, options, version);
    CompareBrowserVersions(a, b, result);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_engine_is_found_through_the_library_inside() {
        let dir = std::env::temp_dir().join(format!("scifi-engine-{}", scifi_store::files::unique()));
        std::fs::create_dir_all(dir.join("engine")).unwrap();
        std::fs::write(dir.join("engine/WebView2Loader.dll"), b"something else").unwrap();
        keep_in(&dir);
        assert!(!tauri::webview_version().unwrap().is_empty());
        assert_eq!(std::fs::read(dir.join("engine/WebView2Loader.dll")).unwrap(), DLL);
    }
}
