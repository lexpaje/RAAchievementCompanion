//! Everything the app does, without the window.

pub mod card;
pub mod copies;
pub mod emulators;
pub mod hash;
pub mod layouts;
pub mod library;
pub mod maker;
pub mod names;
pub mod net;
pub mod offers;
pub mod patch;
pub mod popular;
pub mod rom;
pub mod scan;
pub mod store;
pub mod systems;
pub mod updates;

use std::sync::atomic::{AtomicBool, Ordering};

/// Lets long work report progress and be stopped.
pub struct Job<'a> {
    pub cancel: &'a AtomicBool,
    pub report: &'a (dyn Fn(usize, usize) + Sync),
}

impl Job<'_> {
    pub fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn check(&self) -> anyhow::Result<()> {
        anyhow::ensure!(!self.cancelled(), "Stopped");
        Ok(())
    }

    pub fn progress(&self, done: usize, total: usize) {
        (self.report)(done, total);
    }
}
