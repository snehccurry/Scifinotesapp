//! The notes folder. See docs/DESIGN.md, "On disk".

pub mod backup;
pub mod error;
pub mod export;
pub mod files;
pub mod history;
pub mod kinds;
pub mod lock;
pub mod meta;
pub mod names;
pub mod rescue;
pub mod search;
pub mod store;
pub mod time;
pub mod trash;
pub mod transfer;
pub mod words;

#[cfg(test)]
mod full_disk;

pub use error::{Result, StoreError};
pub use store::Store;
