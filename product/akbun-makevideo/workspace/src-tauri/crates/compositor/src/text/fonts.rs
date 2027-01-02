//! Which font file draws a piece of text.

use super::*;
use fontdb::{Database, Family, Query, Style};
use fontdue::{Font, FontSettings};
use std::borrow::Cow;
use std::collections::BTreeMap;

pub(super) static FONT_DATABASE: OnceLock<Database> = OnceLock::new();
static FONTS: OnceLock<Mutex<HashMap<String, Option<Arc<Font>>>>> = OnceLock::new();

/// Where letters come from when the chosen font does not have them, in order.
/// The default font on a Mac is Arial, which has no Korean at all.
const FALLBACKS: [&str; 5] = [
    "Apple SD Gothic Neo",
    "Hiragino Sans",
    "PingFang SC",
    "Noto Sans CJK KR",
    "Malgun Gothic",
];

/// The fonts a project asks for that this machine does not have. Their text is
/// drawn with a substitute, which nobody should have to find out by looking.
pub fn missing_fonts(project: &Project) -> Vec<String> {
    let mut names = std::collections::BTreeSet::new();
    for track in &project.tracks {
        for item in &track.visual_items {
            if let VisualContent::Text { style, .. } = &item.content {
                names.insert(&track.subtitle_style.as_ref().unwrap_or(style).font_family);
            }
        }
    }
    names
        .into_iter()
        .filter(|name| load_font(name).is_none())
        .cloned()
        .collect()
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct FontFace {
    /// What `font_family` in a text style has to hold to get this face.
    pub value: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct FontFamily {
    pub name: String,
    pub faces: Vec<FontFace>,
}

/// Every family the system offers with its weights, for the font pickers. The
/// face a family name alone resolves to keeps that name as its value, and the
/// others go by PostScript name.
pub fn font_faces() -> Vec<FontFamily> {
    let database = FONT_DATABASE.get_or_init(load_font_database);
    let mut families: BTreeMap<&str, Vec<&fontdb::FaceInfo>> = BTreeMap::new();
    for face in database.faces() {
        // A leading dot is the system's own interface fonts.
        if let Some((name, _)) = face.families.first().filter(|(name, _)| !name.starts_with('.')) {
            families.entry(name).or_default().push(face);
        }
    }
    families
        .into_iter()
        .map(|(name, mut faces)| {
            let plain = requested_font_id(database, name);
            faces.sort_by_key(|face| (face.style != Style::Normal, face.weight));
            faces.dedup_by_key(|face| &face.post_script_name);
            let faces = faces
                .into_iter()
                .map(|face| FontFace {
                    value: if Some(face.id) == plain { name.into() } else { face.post_script_name.clone() },
                    label: face_label(face),
                })
                .collect();
            FontFamily { name: name.into(), faces }
        })
        .collect()
}

/// `Pretendard-SemiBold` reads as SemiBold; a name with no suffix is Regular.
fn face_label(face: &fontdb::FaceInfo) -> String {
    match face.post_script_name.split_once('-') {
        Some((_, style)) if !style.is_empty() => style.into(),
        _ => "Regular".into(),
    }
}

/// The font asked for, followed by the fallbacks when it lacks some letter.
pub(super) fn fonts_for(family: &str, text: &str) -> Vec<Arc<Font>> {
    let mut fonts: Vec<Arc<Font>> = load_font(family)
        .or_else(|| load_font("sans-serif"))
        .into_iter()
        .collect();
    for fallback in FALLBACKS {
        if text.chars().all(|letter| fonts.iter().any(|font| has_glyph(font, letter))) {
            break;
        }
        fonts.extend(load_font(fallback));
    }
    fonts
}

pub(super) fn has_glyph(font: &Font, letter: char) -> bool {
    letter.is_control() || font.lookup_glyph_index(letter) != 0
}

/// The text cut into pieces that each come from one font: the first that has
/// the letter, or font 0 when none does.
pub(super) fn font_runs(
    text: &str,
    fonts: usize,
    has: impl Fn(usize, char) -> bool,
) -> Vec<(&str, usize)> {
    let mut runs: Vec<(&str, usize)> = Vec::new();
    let mut start = 0;
    let mut current = None;
    for (at, letter) in text.char_indices() {
        let font = (0..fonts).find(|font| has(*font, letter)).unwrap_or(0);
        if let Some(previous) = current.filter(|previous| *previous != font) {
            runs.push((&text[start..at], previous));
            start = at;
        }
        current = Some(font);
    }
    runs.extend(current.map(|font| (&text[start..], font)));
    runs
}

/// The font file with every character map that is not Unicode pointed at one
/// that is. fontdue merges all the maps in a file, so the old Mac Korean map in
/// AppleMyungjo overwrote part of Hangul and "시험" came out as other letters.
fn unicode_only(data: &[u8], index: u32) -> Cow<'_, [u8]> {
    fn patched(data: &[u8], index: u32) -> Option<Vec<u8>> {
        let u16_at = |at: usize| Some(u16::from_be_bytes(data.get(at..at + 2)?.try_into().ok()?));
        let u32_at = |at: usize| Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?));
        let face = match data.get(..4)? {
            b"ttcf" => u32_at(12 + 4 * index as usize)? as usize,
            _ => 0,
        };
        let cmap = (0..u16_at(face + 4)? as usize)
            .map(|table| face + 12 + 16 * table)
            .find(|at| data.get(*at..*at + 4) == Some(b"cmap"))
            .and_then(|at| u32_at(at + 8))? as usize;
        let records: Vec<usize> =
            (0..u16_at(cmap + 2)? as usize).map(|record| cmap + 4 + 8 * record).collect();
        // Platform 0 is Unicode but for 5, variation selectors; so are two of Windows'.
        let unicode = |at: &usize| match (u16_at(*at), u16_at(*at + 2)) {
            (Some(0), Some(encoding)) => encoding != 5,
            (Some(3), Some(encoding)) => encoding == 1 || encoding == 10,
            _ => false,
        };
        let good = data.get(records.iter().find(|at| unicode(at))? + 4..)?.get(..4)?;
        let mut fixed = None;
        for at in records.iter().filter(|at| !unicode(at) && u16_at(**at) != Some(0)) {
            fixed
                .get_or_insert_with(|| data.to_vec())
                .get_mut(at + 4..at + 8)?
                .copy_from_slice(good);
        }
        fixed
    }
    patched(data, index).map_or(Cow::Borrowed(data), Cow::Owned)
}

fn load_font(family: &str) -> Option<Arc<Font>> {
    let cache = FONTS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(font) = cache.lock().unwrap().get(family) {
        return font.clone();
    }
    let database = FONT_DATABASE.get_or_init(load_font_database);
    let font = requested_font_id(database, family)
        .and_then(|id| {
            database.with_face_data(id, |data, index| {
                let settings = FontSettings { collection_index: index, ..FontSettings::default() };
                Font::from_bytes(unicode_only(data, index).as_ref(), settings).ok()
            })
        })
        .flatten()
        .map(Arc::new);
    cache.lock().unwrap().insert(family.into(), font.clone());
    font
}

pub(super) fn load_font_database() -> Database {
    let mut database = Database::new();
    database.load_system_fonts();
    database
}

pub(super) fn requested_font_id(database: &Database, family: &str) -> Option<fontdb::ID> {
    let generic = match family {
        "serif" => Family::Serif,
        "sans-serif" => Family::SansSerif,
        "cursive" => Family::Cursive,
        "fantasy" => Family::Fantasy,
        "monospace" => Family::Monospace,
        _ => {
            return database
                .query(&Query {
                    families: &[Family::Name(family)],
                    ..Query::default()
                })
                .or_else(|| {
                    database
                        .faces()
                        .find(|face| face.post_script_name == family)
                        .map(|face| face.id)
                });
        }
    };
    database.query(&Query {
        families: &[generic],
        ..Query::default()
    })
}

