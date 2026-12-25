//! Seeded PRNG (Mulberry32) matching `src/ml/prng.js` for Isolation Forest / k-means.

use crate::domain::{js_imul, js_ushr};

pub const DEFAULT_ML_SEED: u32 = 42;

#[derive(Clone, Debug)]
pub struct Mulberry32 {
    a: u32,
}

impl Mulberry32 {
    pub fn new(seed: u32) -> Self {
        Self { a: seed }
    }

    /// Next `Math.random()`-shaped value in `[0, 1)`.
    pub fn next_f64(&mut self) -> f64 {
        self.a = self.a.wrapping_add(0x6d2b79f5);
        let mut t = self.a;
        t = js_imul(t ^ js_ushr(t, 15), t | 1);
        let added = t.wrapping_add(js_imul(t ^ js_ushr(t, 7), t | 61));
        t ^= added;
        f64::from(t ^ js_ushr(t, 14)) / 4_294_967_296.0
    }
}
