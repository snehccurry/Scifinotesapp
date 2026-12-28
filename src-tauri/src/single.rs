//! One running copy for each settings folder. A second start brings the first window to the front and leaves.
//! The mark is a locked file, so it is gone the moment the first copy ends, however it ends.

use std::fs::{File, OpenOptions};
use std::path::Path;
use std::time::{Duration, Instant};

/// Set for a copy that takes over from this one: it waits until this one is gone.
pub const AFTER: &str = "SCIFINOTES_AFTER";

pub enum Start {
    /// The only copy. Keep it as long as the app runs.
    Only(Mark),
    /// Another copy is open, and has come to the front.
    Shown,
    /// Another copy holds the place but gives no answer.
    Stuck,
}

pub struct Mark {
    _file: Option<File>,
    #[cfg(windows)]
    call: signal::Signal,
    #[cfg(windows)]
    heard: signal::Signal,
}

pub fn start(settings: &Path) -> Start {
    let _ = std::fs::create_dir_all(settings);
    // Without a file to lock, such as on a read-only disk, the app still opens.
    let Ok(file) = OpenOptions::new().create(true).write(true).truncate(false).open(settings.join("running.lock")) else { return Start::Only(Mark::new(settings, None)) };
    let taking_over = std::env::var_os(AFTER).is_some();
    let begin = Instant::now();
    let mut mark = Mark::new(settings, None);
    let mut asked = false;
    loop {
        match file.try_lock() {
            Err(std::fs::TryLockError::WouldBlock) => {}
            _ => {
                mark._file = Some(file);
                return Start::Only(mark);
            }
        }
        if !taking_over && !asked {
            mark.ask();
            asked = true;
        }
        if mark.answered(Duration::from_millis(100)) && !taking_over {
            return Start::Shown;
        }
        // A copy that is just closing saves first, which can take a few seconds. Then this one takes its place.
        if begin.elapsed() > Duration::from_secs(12) {
            return Start::Stuck;
        }
    }
}

#[cfg(windows)]
impl Mark {
    fn new(settings: &Path, file: Option<File>) -> Mark {
        let key = scifi_store::files::rev(std::fs::canonicalize(settings).unwrap_or_else(|_| settings.to_path_buf()).to_string_lossy().to_lowercase().as_bytes());
        Mark { _file: file, call: signal::Signal::new(&format!("Local\\scifi-notes-call-{key}")), heard: signal::Signal::new(&format!("Local\\scifi-notes-heard-{key}")) }
    }
    fn ask(&self) {
        signal::let_others_in_front();
        self.call.set();
    }
    fn answered(&self, wait: Duration) -> bool {
        self.heard.wait(Some(wait))
    }
    /// Wait for a second start. `show` brings the window to the front, or says no when the app is closing.
    pub fn listen(self, show: impl Fn() -> bool + Send + 'static) {
        std::thread::spawn(move || {
            let all = self; // the whole of it: a closure takes only the fields it names, and the lock would end here
            loop {
                if !all.call.wait(None) {
                    std::thread::sleep(Duration::from_secs(5)); // no signal could be made: never busy
                } else if show() {
                    all.heard.set();
                }
            }
        });
    }
}

#[cfg(not(windows))]
impl Mark {
    fn new(_: &Path, file: Option<File>) -> Mark {
        Mark { _file: file }
    }
    fn ask(&self) {}
    fn answered(&self, wait: Duration) -> bool {
        std::thread::sleep(wait);
        true
    }
    pub fn listen(self, _: impl Fn() -> bool + Send + 'static) {
        std::mem::forget(self);
    }
}

#[cfg(windows)]
mod signal {
    use std::ffi::c_void;
    use std::time::Duration;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateEventW(security: *mut c_void, manual: i32, on: i32, name: *const u16) -> *mut c_void;
        fn SetEvent(event: *mut c_void) -> i32;
        fn WaitForSingleObject(event: *mut c_void, ms: u32) -> u32;
        fn CloseHandle(event: *mut c_void) -> i32;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn AllowSetForegroundWindow(process: u32) -> i32;
    }

    /// An event that Windows knows by name, so two copies of the app share it.
    pub struct Signal(*mut c_void);
    // SAFETY: a handle to an event may be used from any thread.
    unsafe impl Send for Signal {}

    impl Signal {
        pub fn new(name: &str) -> Signal {
            let name: Vec<u16> = name.encode_utf16().chain([0]).collect();
            // SAFETY: the name ends in a zero and lives until the call returns. A failure gives null, which is checked.
            Signal(unsafe { CreateEventW(std::ptr::null_mut(), 0, 0, name.as_ptr()) })
        }
        pub fn set(&self) {
            if !self.0.is_null() {
                // SAFETY: the handle is open until this is dropped.
                unsafe { SetEvent(self.0) };
            }
        }
        /// True when it was set. `None` waits for as long as it takes.
        pub fn wait(&self, most: Option<Duration>) -> bool {
            // SAFETY: as above.
            !self.0.is_null() && unsafe { WaitForSingleObject(self.0, most.map_or(u32::MAX, |d| d.as_millis() as u32)) } == 0
        }
    }
    impl Drop for Signal {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: closed once, here.
                unsafe { CloseHandle(self.0) };
            }
        }
    }
    /// The copy that was just started has the right to bring a window to the front, and hands it on.
    pub fn let_others_in_front() {
        // SAFETY: no pointers. u32::MAX means any program.
        unsafe { AllowSetForegroundWindow(u32::MAX) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
    use std::sync::Arc;

    fn folder() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("scifi-single-{}", scifi_store::files::unique()))
    }

    #[test]
    fn a_second_copy_calls_the_first() {
        let dir = folder();
        let Start::Only(first) = start(&dir) else { panic!("the first copy must start") };
        let shown = Arc::new(AtomicU32::new(0));
        let s = shown.clone();
        first.listen(move || s.fetch_add(1, SeqCst) < 100);
        assert!(matches!(start(&dir), Start::Shown));
        assert!(matches!(start(&dir), Start::Shown));
        assert_eq!(shown.load(SeqCst), 2);
    }

    #[test]
    fn a_copy_that_is_closing_is_waited_for() {
        let dir = folder();
        let Start::Only(first) = start(&dir) else { panic!("the first copy must start") };
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            drop(first);
        });
        assert!(matches!(start(&dir), Start::Only(_)));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
