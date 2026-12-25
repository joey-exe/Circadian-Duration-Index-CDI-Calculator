//! JavaScript-compatible numeric helpers so Rust matches v3.3.0 bit-for-bit
//! on rounding, remainder, and the Mulberry32 PRNG (`Math.imul`).

/// `Math.round`: nearest integer, ties toward +Infinity.
#[inline]
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// `Math.floor`.
#[inline]
pub fn js_floor(x: f64) -> f64 {
    x.floor()
}

/// JavaScript `%` (remainder, truncated toward zero).
#[inline]
pub fn js_mod(a: f64, n: f64) -> f64 {
    if n == 0.0 {
        f64::NAN
    } else {
        a - n * (a / n).trunc()
    }
}

/// `Math.imul` — 32-bit signed integer multiply.
#[inline]
pub fn js_imul(a: u32, b: u32) -> u32 {
    (a as i32).wrapping_mul(b as i32) as u32
}

/// Unsigned 32-bit right shift as in JS `>>>`.
#[inline]
pub fn js_ushr(value: u32, bits: u32) -> u32 {
    value.wrapping_shr(bits)
}
