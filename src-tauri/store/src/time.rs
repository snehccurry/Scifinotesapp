//! Time stamps in file names: `20261228-101530-123`, always UTC.

const DAY: i64 = 86_400_000;

pub fn stamp(ms: u64) -> String {
    let ms = ms as i64;
    let (y, m, d) = civil(ms.div_euclid(DAY));
    let t = ms.rem_euclid(DAY);
    format!("{y:04}{m:02}{d:02}-{:02}{:02}{:02}-{:03}", t / 3_600_000, t / 60_000 % 60, t / 1000 % 60, t % 1000)
}

pub fn parse(s: &str) -> Option<u64> {
    let b = s.as_bytes();
    if b.len() < 19 || b[8] != b'-' || b[15] != b'-' {
        return None;
    }
    let n = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (y, m, d) = (n(0..4)?, n(4..6)?, n(6..8)?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    Some((days(y, m, d) * DAY + n(9..11)? * 3_600_000 + n(11..13)? * 60_000 + n(13..15)? * 1000 + n(16..19)?).max(0) as u64)
}

// Howard Hinnant's calendar formulas.
fn civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, doy - (153 * mp + 2) / 5 + 1)
}

fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

#[cfg(test)]
#[test]
fn stamps_go_both_ways() {
    assert_eq!(stamp(0), "19700101-000000-000");
    assert_eq!(stamp(1_798_452_930_123), "20261228-101530-123");
    for t in [0, 951_782_400_000, 1_709_164_800_001, 1_798_452_930_123, 4_102_444_799_999] {
        assert_eq!(parse(&stamp(t)), Some(t));
    }
    assert_eq!(parse("not-a-stamp-at-all!"), None);
}
