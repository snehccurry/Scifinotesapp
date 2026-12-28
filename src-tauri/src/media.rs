//! `http://media.localhost/<notebook>/<section>/<page>/files/<name>`: the only way pictures, sound and
//! video reach the page. Read-only, one page's `files/` at a time, with byte ranges so video can seek.
//! `/.trash/<id>/files/<name>` and `/.trash/<id>` are the same for things in the trash.

use scifi_store::{kinds, Store};
use std::io::{Read, Seek, SeekFrom};
use tauri::http::{header, Request, Response, StatusCode};

const PIECE: u64 = 4 * 1024 * 1024;

pub fn unescape(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            out.push(u8::from_str_radix(s.get(i + 1..i + 3)?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[derive(Debug, PartialEq)]
enum Target {
    Page(String, String),
    Trash(String, Option<String>),
}

/// Split the address before decoding, so an escaped slash can never make a new path part.
fn target(path: &str) -> Option<Target> {
    let p: Vec<String> = path.trim_start_matches('/').split('/').map(unescape).collect::<Option<_>>()?;
    if p.iter().any(|x| x.contains(['/', '\\'])) {
        return None;
    }
    match p.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [".trash", id] => Some(Target::Trash(id.into(), None)),
        [".trash", id, "files", name] => Some(Target::Trash(id.into(), Some(name.into()))),
        [n, s, page, "files", name] => Some(Target::Page([n, s, page].join("/"), name.into())),
        _ => None,
    }
}

fn range(h: Option<&str>, len: u64) -> Option<(u64, u64)> {
    let (a, b) = h?.strip_prefix("bytes=")?.split(',').next()?.split_once('-')?;
    let (from, to) = match (a.parse::<u64>().ok(), b.parse::<u64>().ok()) {
        (Some(a), b) => (a, b.unwrap_or(len.saturating_sub(1))),
        (None, Some(last)) => (len.saturating_sub(last), len.saturating_sub(1)),
        _ => return None,
    };
    Some((from, to.min(len.saturating_sub(1)).min(from.saturating_add(PIECE - 1))))
}

fn plain(code: StatusCode) -> Response<Vec<u8>> {
    let mut r = Response::new(vec![]);
    *r.status_mut() = code;
    r
}

pub fn serve(store: &Store, origin: &str, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = match target(req.uri().path()) {
        Some(Target::Page(page, name)) => store.file_path(&page, &name),
        Some(Target::Trash(id, name)) => store.trash_file_path(&id, name.as_deref()),
        None => return plain(StatusCode::BAD_REQUEST),
    };
    let Ok(path) = path else { return plain(StatusCode::NOT_FOUND) };
    let Ok(mut f) = std::fs::File::open(&path) else { return plain(StatusCode::NOT_FOUND) };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let asked = range(req.headers().get(header::RANGE).and_then(|v| v.to_str().ok()), len);
    let (from, to) = asked.unwrap_or((0, len.saturating_sub(1)));
    let mut body = vec![];
    if len > 0 {
        if from >= len {
            return plain(StatusCode::RANGE_NOT_SATISFIABLE);
        }
        if f.seek(SeekFrom::Start(from)).is_err() || f.take(to - from + 1).read_to_end(&mut body).is_err() {
            return plain(StatusCode::INTERNAL_SERVER_ERROR);
        }
    }
    let mime = path.file_name().and_then(|n| n.to_str()).and_then(kinds::of).map(|k| k.1).unwrap_or("application/octet-stream");
    let mut r = Response::builder()
        .status(if asked.is_some() { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK })
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        // An .svg opened by itself still cannot run or load anything.
        .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox")
        // Lets the app's own page copy a video frame or a picture onto a canvas.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin)
        .header(header::VARY, "Origin");
    if asked.is_some() {
        r = r.header(header::CONTENT_RANGE, format!("bytes {from}-{to}/{len}"));
    }
    r.body(body).unwrap_or_else(|_| plain(StatusCode::INTERNAL_SERVER_ERROR))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert_eq!(target("/Physics/Waves/My%20page/files/a%20b.png"), Some(Target::Page("Physics/Waves/My page".into(), "a b.png".into())));
        assert_eq!(target("/.trash/20260101-101010%20P/files/a.png"), Some(Target::Trash("20260101-101010 P".into(), Some("a.png".into()))));
        assert_eq!(target("/.trash/20260101-101010%20a.png"), Some(Target::Trash("20260101-101010 a.png".into(), None)));
        for bad in ["/a/b/c/page.md", "/a/b/c/.history/x.png", "/a/b%2F..%2Fc/d/files/x.png", "/a/b/c/files/..%5Cx.png", "/a/b/c/files/%zz.png", "/", "/.trash", "/.trash/x/page.md", "/.trash/..%2Fa/files/x.png"] {
            assert_eq!(target(bad), None, "{bad}");
        }
    }

    #[test]
    fn ranges() {
        assert_eq!(range(Some("bytes=0-"), 10), Some((0, 9)));
        assert_eq!(range(Some("bytes=2-5"), 10), Some((2, 5)));
        assert_eq!(range(Some("bytes=-3"), 10), Some((7, 9)));
        assert_eq!(range(Some("bytes=0-"), PIECE * 3), Some((0, PIECE - 1)));
        assert_eq!(range(None, 10), None);
    }
}
