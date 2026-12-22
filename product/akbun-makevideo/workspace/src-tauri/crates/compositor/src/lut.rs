use std::fs;

#[derive(Clone, Debug)]
pub struct Lut {
    size: usize,
    domain_min: [f32; 3],
    domain_max: [f32; 3],
    values: Vec<[f32; 4]>,
}

impl Lut {
    pub fn identity() -> Lut {
        Lut {
            size: 2,
            domain_min: [0.0, 0.0, 0.0],
            domain_max: [1.0, 1.0, 1.0],
            values: vec![
                [0.0, 0.0, 0.0, 1.0],
                [1.0, 0.0, 0.0, 1.0],
                [0.0, 1.0, 0.0, 1.0],
                [1.0, 1.0, 0.0, 1.0],
                [0.0, 0.0, 1.0, 1.0],
                [1.0, 0.0, 1.0, 1.0],
                [0.0, 1.0, 1.0, 1.0],
                [1.0, 1.0, 1.0, 1.0],
            ],
        }
    }
    /// A clip's colour correction as a table, on top of `base` when the clip
    /// has a LUT of its own.
    ///
    /// Both backends already sample a table per source, so handing them one
    /// that has the correction baked in is the whole implementation: no second
    /// shader stage, and no second place where the CPU and the GPU could round
    /// differently. Each grid point is the base LUT's answer for that colour,
    /// put through the correction.
    ///
    /// The correction is linear between its clamps, so trilinear sampling
    /// reproduces it exactly wherever a cell does not straddle a clamp. 33
    /// points a side keeps the cells that do down to a thirty-second of the
    /// range.
    pub fn graded(base: Option<&Lut>, picture: &makevideo_render::ClipPicture) -> Lut {
        const SIZE: usize = 33;
        let step = 1.0 / (SIZE - 1) as f32;
        let mut values = Vec::with_capacity(SIZE * SIZE * SIZE);
        for blue in 0..SIZE {
            for green in 0..SIZE {
                for red in 0..SIZE {
                    let colour = [red as f32 * step, green as f32 * step, blue as f32 * step];
                    let looked = base.map_or(colour, |lut| lut.sample(colour));
                    let [r, g, b] = picture.grade(looked);
                    values.push([r, g, b, 1.0]);
                }
            }
        }
        Lut {
            size: SIZE,
            domain_min: [0.0, 0.0, 0.0],
            domain_max: [1.0, 1.0, 1.0],
            values,
        }
    }

    /// The table a clip is drawn through: its LUT, its colour correction, both
    /// or neither. A LUT file that cannot be read is skipped, as it always has
    /// been, and the correction still applies.
    pub fn for_clip(lut_path: Option<&str>, picture: &makevideo_render::ClipPicture) -> Option<Lut> {
        let base = lut_path.and_then(|path| Lut::from_cube_file(path).ok());
        if picture.has_colour() {
            Some(Lut::graded(base.as_ref(), picture))
        } else {
            base
        }
    }

    pub fn from_cube_file(path: &str) -> Result<Lut, String> {
        let text =
            fs::read_to_string(path).map_err(|error| format!("cannot read LUT {path}: {error}"))?;
        Lut::from_cube(&text)
    }

    pub fn from_cube(text: &str) -> Result<Lut, String> {
        let mut size = None;
        let mut domain_min = [0.0, 0.0, 0.0];
        let mut domain_max = [1.0, 1.0, 1.0];
        let mut values = Vec::new();
        for raw in text.lines() {
            let line = raw.split('#').next().unwrap_or("").trim();
            if line.is_empty() || line.starts_with("TITLE") {
                continue;
            }
            let words: Vec<&str> = line.split_whitespace().collect();
            match words.first().copied() {
                Some("LUT_3D_SIZE") => {
                    if words.len() != 2 {
                        return Err("LUT_3D_SIZE needs one value".into());
                    }
                    size = Some(
                        words[1]
                            .parse::<usize>()
                            .map_err(|_| "LUT_3D_SIZE is not a number")?,
                    );
                }
                Some("DOMAIN_MIN") => domain_min = triplet(&words[1..], "DOMAIN_MIN")?,
                Some("DOMAIN_MAX") => domain_max = triplet(&words[1..], "DOMAIN_MAX")?,
                Some(word) if word.parse::<f32>().is_ok() => {
                    let sample = triplet(&words, "LUT sample")?;
                    values.push([sample[0], sample[1], sample[2], 1.0]);
                }
                Some(word) => return Err(format!("unsupported cube directive {word}")),
                _ => {}
            }
        }
        let size = size.ok_or("cube LUT has no LUT_3D_SIZE")?;
        if size < 2 {
            return Err("LUT_3D_SIZE must be at least 2".into());
        }
        if domain_min
            .iter()
            .zip(domain_max)
            .any(|(min, max)| min >= &max)
        {
            return Err("LUT domain maximum must exceed its minimum".into());
        }
        let expected = size.checked_pow(3).ok_or("LUT_3D_SIZE is too large")?;
        if values.len() != expected {
            return Err(format!(
                "cube LUT needs {expected} samples, got {}",
                values.len()
            ));
        }
        Ok(Lut {
            size,
            domain_min,
            domain_max,
            values,
        })
    }

    pub fn sample(&self, colour: [f32; 3]) -> [f32; 3] {
        let mut points = [(0usize, 0usize, 0.0); 3];
        for index in 0..3 {
            let normalized = ((colour[index] - self.domain_min[index])
                / (self.domain_max[index] - self.domain_min[index]))
                .clamp(0.0, 1.0);
            let value = normalized * (self.size - 1) as f32;
            let low = value.floor() as usize;
            points[index] = (low, (low + 1).min(self.size - 1), value - low as f32);
        }
        let mut output = [0.0; 3];
        for z in 0..2 {
            for y in 0..2 {
                for x in 0..2 {
                    let weight = axis(points[0].2, x) * axis(points[1].2, y) * axis(points[2].2, z);
                    let sample = self.values[self.index(points[0], points[1], points[2], x, y, z)];
                    for channel in 0..3 {
                        output[channel] += sample[channel] * weight;
                    }
                }
            }
        }
        output
    }

    pub fn size(&self) -> u32 {
        self.size as u32
    }

    pub fn domain_min(&self) -> [f32; 3] {
        self.domain_min
    }

    pub fn domain_max(&self) -> [f32; 3] {
        self.domain_max
    }

    pub fn texture_bytes(&self) -> &[u8] {
        // Arrays of four f32 values are contiguous and have no padding.
        unsafe {
            std::slice::from_raw_parts(
                self.values.as_ptr().cast::<u8>(),
                self.values.len() * std::mem::size_of::<[f32; 4]>(),
            )
        }
    }

    fn index(
        &self,
        x: (usize, usize, f32),
        y: (usize, usize, f32),
        z: (usize, usize, f32),
        xi: usize,
        yi: usize,
        zi: usize,
    ) -> usize {
        let x = if xi == 0 { x.0 } else { x.1 };
        let y = if yi == 0 { y.0 } else { y.1 };
        let z = if zi == 0 { z.0 } else { z.1 };
        z * self.size * self.size + y * self.size + x
    }
}

fn axis(value: f32, high: usize) -> f32 {
    if high == 0 {
        1.0 - value
    } else {
        value
    }
}

fn triplet(words: &[&str], name: &str) -> Result<[f32; 3], String> {
    if words.len() != 3 {
        return Err(format!("{name} needs three values"));
    }
    let values = [
        words[0]
            .parse()
            .map_err(|_| format!("{name} has an invalid number"))?,
        words[1]
            .parse()
            .map_err(|_| format!("{name} has an invalid number"))?,
        words[2]
            .parse()
            .map_err(|_| format!("{name} has an invalid number"))?,
    ];
    if values.iter().any(|value: &f32| !value.is_finite()) {
        return Err(format!("{name} must contain finite numbers"));
    }
    Ok(values)
}

#[cfg(test)]
mod tests {
    use super::*;
    use makevideo_render::ClipPicture;

    fn close(left: [f32; 3], right: [f32; 3]) -> bool {
        left.iter().zip(right).all(|(a, b)| (a - b).abs() < 1e-4)
    }

    #[test]
    fn a_graded_table_matches_the_correction_between_its_clamps() {
        let picture = ClipPicture {
            brightness: 0.1,
            contrast: 0.2,
            saturation: -0.3,
            ..ClipPicture::default()
        };
        let lut = Lut::graded(None, &picture);
        for colour in [[0.31, 0.47, 0.52], [0.5, 0.5, 0.5], [0.42, 0.61, 0.38]] {
            assert!(
                close(lut.sample(colour), picture.grade(colour)),
                "{colour:?}: {:?} against {:?}",
                lut.sample(colour),
                picture.grade(colour)
            );
        }
    }

    #[test]
    fn no_saturation_leaves_only_luma() {
        let picture = ClipPicture {
            saturation: -1.0,
            ..ClipPicture::default()
        };
        let [r, g, b] = Lut::graded(None, &picture).sample([0.8, 0.2, 0.4]);
        assert!((r - g).abs() < 1e-4 && (g - b).abs() < 1e-4, "{r} {g} {b}");
    }

    #[test]
    fn the_correction_sits_on_top_of_the_clip_lut() {
        // A LUT that sends everything to mid grey, then a brightness lift: the
        // answer is the lifted grey whatever went in.
        let grey = Lut::from_cube(
            "LUT_3D_SIZE 2\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n0.5 0.5 0.5\n",
        )
        .unwrap();
        let picture = ClipPicture {
            brightness: 0.2,
            ..ClipPicture::default()
        };
        let lut = Lut::graded(Some(&grey), &picture);
        assert!(close(lut.sample([0.9, 0.1, 0.3]), [0.6, 0.6, 0.6]));
    }

    #[test]
    fn a_clip_with_neither_a_lut_nor_a_correction_has_no_table() {
        assert!(Lut::for_clip(None, &ClipPicture::default()).is_none());
        let flipped = ClipPicture {
            flip_h: true,
            ..ClipPicture::default()
        };
        assert!(Lut::for_clip(None, &flipped).is_none());
    }

    #[test]
    fn parses_and_interpolates_a_cube() {
        let lut = Lut::from_cube(
            "LUT_3D_SIZE 2\n0e0 0e0 0e0\n1e0 0e0 0e0\n0e0 1e0 0e0\n1e0 1e0 0e0\n0e0 0e0 1e0\n1e0 0e0 1e0\n0e0 1e0 1e0\n1e0 1e0 1e0\n",
        )
        .unwrap();
        assert_eq!(lut.sample([0.25, 0.5, 0.75]), [0.25, 0.5, 0.75]);
    }
}
