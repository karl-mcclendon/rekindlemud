use super::{Grid, Player, Tile};

pub(super) struct Viewport {
    across: f64,
    down: f64,
}

impl Viewport {
    pub(super) fn new(width: u16, height: u16) -> Self {
        let (width, height) = (f64::from(width), f64::from(height));
        const REFERENCE_ZOOM: f64 = 1.62;
        let responsive = (width / 870.0)
            .min(height / 562.0)
            .clamp(0.9, REFERENCE_ZOOM);
        let scale = (width / 1920.0).max(height / 1080.0);
        let zoom = responsive.max(REFERENCE_ZOOM * scale);
        let tile = 44.0 * zoom;
        Self {
            across: width / tile + 2.0,
            down: height / tile + 2.0,
        }
    }

    fn contains(&self, dx: f64, dz: f64, rise: f64) -> bool {
        (dx - dz).abs() <= self.across
            && (dx + dz - std::f64::consts::SQRT_2 * rise).abs() <= self.down
    }

    pub(super) fn sees(&self, grid: &Grid, from: Tile, target: Tile) -> bool {
        grid.bounds().contains(target)
            && grid.same_floor(from, target)
            && self.contains(
                f64::from(target.x - from.x),
                f64::from(target.z - from.z),
                grid.elevation(target) - grid.elevation(from),
            )
    }
}

impl Player {
    pub(super) fn sees(&self, grid: &Grid, target: Tile) -> bool {
        self.viewport.sees(grid, self.position(), target)
    }
}

#[cfg(test)]
mod tests {
    use super::Viewport;

    #[test]
    fn larger_windows_cannot_extend_sight_past_the_padded_1080p_view() {
        for (width, height) in [(1920, 1080), (2560, 1440), (3840, 2160), (7680, 4320)] {
            let view = Viewport::new(width, height);
            for sign in [-1.0, 1.0] {
                assert!(view.contains(14.0 * sign, -14.0 * sign, 0.0));
                assert!(!view.contains(15.0 * sign, -15.0 * sign, 0.0));
                assert!(view.contains(8.0 * sign, 8.0 * sign, 0.0));
                assert!(!view.contains(9.0 * sign, 9.0 * sign, 0.0));
            }
        }
        let largest = Viewport::new(u16::MAX, u16::MAX);
        assert!(!largest.contains(15.0, -15.0, 0.0));
        assert!(!largest.contains(9.0, 9.0, 0.0));
    }

    #[test]
    fn a_wide_or_tall_window_shows_less_on_the_shorter_axis() {
        let wide = Viewport::new(5120, 1440);
        assert!(wide.contains(14.0, -14.0, 0.0));
        assert!(!wide.contains(15.0, -15.0, 0.0));
        assert!(wide.contains(4.0, 4.0, 0.0));
        assert!(!wide.contains(5.0, 5.0, 0.0));
        let tall = Viewport::new(390, 844);
        assert!(tall.contains(4.0, -4.0, 0.0));
        assert!(!tall.contains(5.0, -5.0, 0.0));
        assert!(tall.contains(8.0, 8.0, 0.0));
        assert!(!tall.contains(9.0, 9.0, 0.0));
    }

    #[test]
    fn a_projected_tile_pads_each_edge() {
        let view = Viewport::new(1440, 900);
        for sign in [-1.0, 1.0] {
            assert!(view.contains(11.0 * sign, -11.0 * sign, 0.0));
            assert!(!view.contains(12.0 * sign, -12.0 * sign, 0.0));
            assert!(view.contains(7.0 * sign, 7.0 * sign, 0.0));
            assert!(!view.contains(8.0 * sign, 8.0 * sign, 0.0));
            assert!(view.contains(8.0 * sign, 8.0 * sign, sign));
            assert!(!view.contains(7.0 * sign, 7.0 * sign, -sign));
        }
    }
}
