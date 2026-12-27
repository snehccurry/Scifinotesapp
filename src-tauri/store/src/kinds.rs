//! The file types a page may hold, and what the media address serves them as. Nothing else is accepted.

pub const TABLE: &[(&str, &str, &str)] = &[
    ("png", "image", "image/png"),
    ("jpg", "image", "image/jpeg"),
    ("jpeg", "image", "image/jpeg"),
    ("gif", "image", "image/gif"),
    ("webp", "image", "image/webp"),
    ("avif", "image", "image/avif"),
    ("bmp", "image", "image/bmp"),
    ("svg", "image", "image/svg+xml"),
    ("mp4", "video", "video/mp4"),
    ("m4v", "video", "video/mp4"),
    ("mov", "video", "video/quicktime"),
    ("webm", "video", "video/webm"),
    ("mkv", "video", "video/x-matroska"),
    ("ogv", "video", "video/ogg"),
    ("mp3", "audio", "audio/mpeg"),
    ("m4a", "audio", "audio/mp4"),
    ("aac", "audio", "audio/aac"),
    ("wav", "audio", "audio/wav"),
    ("ogg", "audio", "audio/ogg"),
    ("opus", "audio", "audio/ogg"),
    ("flac", "audio", "audio/flac"),
    ("weba", "audio", "audio/webm"),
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
