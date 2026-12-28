use serde::Serialize;

/// Every failure the app can show. `code` is stable and the web side switches on it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum StoreError {
    /// The name or reference is not one we accept (bad characters, `..`, hidden names, wrong depth).
    BadRef { message: String },
    NotFound { message: String },
    /// The file changed on disk since it was read. `text` and `rev` are what is on disk now.
    Conflict { message: String, text: String, rev: String },
    /// Pictures, videos and drawings need a page folder; a plain .txt page has nowhere to put them.
    PlainPage { message: String },
    Cancelled { message: String },
    Io { message: String },
}

pub type Result<T> = std::result::Result<T, StoreError>;

impl StoreError {
    pub fn bad(m: impl Into<String>) -> Self {
        StoreError::BadRef { message: m.into() }
    }
    pub fn missing(m: impl Into<String>) -> Self {
        StoreError::NotFound { message: m.into() }
    }
    /// What to tell a person.
    pub fn text(&self) -> &str {
        match self {
            Self::BadRef { message } | Self::NotFound { message } | Self::Conflict { message, .. } => message,
            Self::PlainPage { message } | Self::Cancelled { message } | Self::Io { message } => message,
        }
    }
    pub fn io(m: impl Into<String>) -> Self {
        StoreError::Io { message: m.into() }
    }
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for StoreError {}

impl From<std::io::Error> for StoreError {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind::*;
        let m = match e.kind() {
            NotFound => return StoreError::missing("That file is no longer there."),
            PermissionDenied => "Windows did not allow it. The file may be open in another app or read-only.".to_string(),
            StorageFull => "The disk is full.".to_string(),
            _ => e.to_string(),
        };
        StoreError::io(m)
    }
}
