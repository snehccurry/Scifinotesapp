//! The file types a page may hold, and what the media address serves them as. Nothing else is accepted. The same list
//! is in src/core/kinds.ts, and tests/unit/kinds.test.ts compares the two. Some of these cannot be shown by every PC:
//! they are kept with the page, and the app says so.

pub const TABLE: &[(&str, &str, &str)] = &[
    ("png", "image", "image/png"),
    ("jpg", "image", "image/jpeg"),
    ("jpeg", "image", "image/jpeg"),
    ("jfif", "image", "image/jpeg"),
    ("gif", "image", "image/gif"),
    ("webp", "image", "image/webp"),
    ("avif", "image", "image/avif"),
    ("bmp", "image", "image/bmp"),
    ("svg", "image", "image/svg+xml"),
    ("heic", "image", "image/heic"),
    ("heif", "image", "image/heif"),
    ("tif", "image", "image/tiff"),
    ("tiff", "image", "image/tiff"),
    ("mp4", "video", "video/mp4"),
    ("m4v", "video", "video/mp4"),
    ("mov", "video", "video/quicktime"),
    ("webm", "video", "video/webm"),
    ("mkv", "video", "video/x-matroska"),
    ("ogv", "video", "video/ogg"),
    ("avi", "video", "video/x-msvideo"),
    ("wmv", "video", "video/x-ms-wmv"),
    ("mpg", "video", "video/mpeg"),
    ("mpeg", "video", "video/mpeg"),
    ("3gp", "video", "video/3gpp"),
    ("flv", "video", "video/x-flv"),
    ("mp3", "audio", "audio/mpeg"),
    ("m4a", "audio", "audio/mp4"),
    ("aac", "audio", "audio/aac"),
    ("wav", "audio", "audio/wav"),
    ("ogg", "audio", "audio/ogg"),
    ("opus", "audio", "audio/ogg"),
    ("flac", "audio", "audio/flac"),
    ("weba", "audio", "audio/webm"),
    ("wma", "audio", "audio/x-ms-wma"),
    ("aif", "audio", "audio/aiff"),
    ("aiff", "audio", "audio/aiff"),
    ("amr", "audio", "audio/amr"),
    ("glb", "model", "model/gltf-binary"),
    ("obj", "model", "text/plain"),
    ("stl", "model", "model/stl"),
    ("json", "drawing", "application/json"),
    ("vtt", "text", "text/vtt"),
];

pub fn of(name: &str) -> Option<(&'static str, &'static str)> {
    let ext = name.rsplit_once('.')?.1.to_ascii_lowercase();
    TABLE.iter().find(|t| t.0 == ext).map(|t| (t.1, t.2))
}
