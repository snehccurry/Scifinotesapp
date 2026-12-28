//! The first pages somebody sees: a few words, a picture with ink on it, a short clip, a 3D drawing and a plain page.
//! All of it was made by `tools/welcome.mjs`, and is ordinary pages like any other.

use scifi_store::store::Kind;
use scifi_store::{Result, Store};

macro_rules! file {
    ($name:literal) => {
        ($name, include_bytes!(concat!("../welcome/", $name)).as_slice())
    };
}
type Page = (&'static str, Kind, &'static str, &'static [(&'static str, &'static [u8])]);
const PAGES: [Page; 4] = [
    ("Welcome", Kind::Rich, include_str!("../welcome/Welcome.md"), &[file!("sea.png"), file!("Ink on sea.ink.json"), file!("Ink on sea.ink.svg")]),
    ("Clips and ink", Kind::Rich, include_str!("../welcome/Clips and ink.md"), &[file!("pendulum.webm"), file!("Swing.ink.json"), file!("Swing.ink.svg")]),
    ("A 3D drawing", Kind::Rich, include_str!("../welcome/A 3D drawing.md"), &[file!("Spring and weight.scene.json"), file!("Spring and weight.scene.png")]),
    ("A plain page", Kind::Plain, include_str!("../welcome/A plain page.txt"), &[]),
];

/// Put the pages in a new section. Gives the section and the first page.
pub fn pages(store: &mut Store, notebook: &str) -> Result<(String, String)> {
    let section = store.create_section(notebook, "First steps")?;
    let mut first = None;
    for (title, kind, text, files) in PAGES {
        let page = store.create_page(&section, title, kind, text)?;
        for (name, bytes) in files {
            store.write_file(&page.r, name, bytes, false)?;
        }
        first.get_or_insert(page.r);
    }
    Ok((section, first.unwrap_or_default()))
}

/// A folder without any notes: a notebook with a section to write in, and the first pages.
pub fn begin(store: &mut Store) -> Result<String> {
    let nb = store.create_notebook("My notebook")?;
    store.create_section(&nb, "Quick notes")?;
    Ok(pages(store, &nb)?.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_file_the_pages_name_is_there_and_nothing_else() {
        let dir = std::env::temp_dir().join(format!("scifi-welcome-{}", scifi_store::files::unique()));
        let mut s = Store::open(&dir).unwrap();
        begin(&mut s).unwrap();
        let tree = s.tree();
        assert_eq!(tree[0].sections.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), ["Quick notes", "First steps"]);
        for p in &tree[0].sections[1].pages {
            let text = s.read_page(&p.r).unwrap().text;
            let have: Vec<String> = s.files(&p.r).unwrap_or_default().into_iter().map(|f| f.name).collect();
            for name in &have {
                let as_link = name.replace(' ', "%20");
                assert!(text.contains(name) || text.contains(&as_link) || have.iter().any(|h| h.ends_with(".json") && name.starts_with(h.trim_end_matches(".json"))), "{name} is not used on {}", p.title);
            }
            for part in text.split("](files/").skip(1) {
                let name = part.split([')', '#']).next().unwrap().replace("%20", " ");
                assert!(have.contains(&name), "{name} is missing on {}", p.title);
            }
            for part in text.split("](../").skip(1) {
                let r = part.split(')').next().unwrap().replace("%20", " ");
                assert!(dir.join("My notebook/First steps").join(&r).is_file(), "{r}");
            }
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
