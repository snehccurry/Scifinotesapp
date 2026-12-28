//! One writer at a time, also when two copies of the app have the same notes folder open. Without it both could
//! read a page, and the later save would silently win over the earlier one.
//!
//! The lock is an empty file in the PC's own temporary folder, never in the notes folder. It only holds back
//! other copies of this app: programs such as Notepad are caught by the look just before a page is replaced.

use std::fs::{File, OpenOptions};
use std::path::Path;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// A copy that hangs while saving must not stop everyone else for longer than this.
const PATIENCE: Duration = Duration::from_secs(5);

struct Inner {
    file: Option<File>,
    /// Calls inside calls: only the outermost one takes the lock.
    depth: AtomicU32,
    /// Goes up after everything this app changes, so the search index knows when to look again.
    changes: Arc<AtomicU64>,
}

pub struct Lock(Arc<Inner>);
pub struct Guard(Arc<Inner>, bool);

impl Lock {
    pub fn new(root: &Path) -> Lock {
        let key = crate::files::rev(root.to_string_lossy().to_lowercase().as_bytes());
        let path = std::env::temp_dir().join(format!("scifi-notes-{key}.lock"));
        Lock(Arc::new(Inner { file: OpenOptions::new().create(true).write(true).truncate(false).open(path).ok(), depth: AtomicU32::new(0), changes: Arc::default() }))
    }

    pub fn changes(&self) -> Arc<AtomicU64> {
        self.0.changes.clone()
    }

    pub fn hold(&self) -> Guard {
        let first = self.0.depth.fetch_add(1, SeqCst) == 0;
        let mut locked = false;
        if let Some(f) = self.0.file.as_ref().filter(|_| first) {
            let start = Instant::now();
            loop {
                match f.try_lock() {
                    Ok(()) => {
                        locked = true;
                        break;
                    }
                    Err(std::fs::TryLockError::WouldBlock) if start.elapsed() < PATIENCE => std::thread::sleep(Duration::from_millis(4)),
                    Err(_) => break,
                }
            }
        }
        Guard(self.0.clone(), locked)
    }
}

impl Drop for Guard {
    fn drop(&mut self) {
        self.0.depth.fetch_sub(1, SeqCst);
        self.0.changes.fetch_add(1, SeqCst);
        if let Some(f) = self.0.file.as_ref().filter(|_| self.1) {
            let _ = f.unlock();
        }
    }
}
