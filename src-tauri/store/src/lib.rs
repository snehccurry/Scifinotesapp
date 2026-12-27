//! The notes folder. See docs/DESIGN.md, "On disk".

pub mod error;
pub mod files;
pub mod history;
pub mod kinds;
pub mod meta;
pub mod names;
pub mod store;
pub mod time;
pub mod trash;
pub mod transfer;

pub use error::{Result, StoreError};
pub use store::Store;
