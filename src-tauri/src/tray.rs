//! The top-bar item: a ring that fills with the 5-hour session plus a "62%"
//! label (StatusNotifierItem via ksni; Tauri's own tray gets no clicks on
//! Linux). Left click toggles the popover, right click opens a small menu.

use crate::popover;
use ksni::menu::{MenuItem, StandardItem};
use std::f32::consts::PI;
use tauri::AppHandle;
use tiny_skia::{Color, GradientStop, LineCap, LinearGradient, Paint, PathBuilder, Pixmap, Point, SpreadMode, Stroke, Transform};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum RingState {
	/// Percent used of the 5-hour session.
	Usage(f64),
	/// No fresh data (expired login, offline, not loaded yet).
	Unknown,
}

pub struct UsageTray {
	pub app: AppHandle,
	pub ring: RingState,
	pub label: String,
	pub tooltip: String,
	/// True while the companion GNOME extension shows the ring instead.
	pub hidden: bool,
}

impl ksni::Tray for UsageTray {
	fn id(&self) -> String {
		"claude-usage-tray".into()
	}

	fn title(&self) -> String {
		"Claude usage".into()
	}

	fn status(&self) -> ksni::Status {
		if self.hidden {
			ksni::Status::Passive
		} else {
			ksni::Status::Active
		}
	}

	fn icon_pixmap(&self) -> Vec<ksni::Icon> {
		[22, 32, 48].into_iter().map(|size| draw_ring(size, self.ring)).collect()
	}

	fn x_ayatana_label(&self) -> String {
		self.label.clone()
	}

	fn tool_tip(&self) -> ksni::ToolTip {
		ksni::ToolTip { title: "Claude usage".into(), description: self.tooltip.clone(), ..Default::default() }
	}

	fn activate(&mut self, _x: i32, _y: i32) {
		popover::set_anchor(&self.app, 0);
		popover::toggle(&self.app, popover::View::Usage);
	}

	fn menu(&self) -> Vec<MenuItem<Self>> {
		vec![
			StandardItem {
				label: "Refresh".into(),
				activate: Box::new(|tray: &mut Self| crate::request_refresh(&tray.app)),
				..Default::default()
			}
			.into(),
			StandardItem {
				label: "Settings…".into(),
				activate: Box::new(|tray: &mut Self| popover::show(&tray.app, popover::View::Settings)),
				..Default::default()
			}
			.into(),
			MenuItem::Separator,
			StandardItem {
				label: "Quit".into(),
				activate: Box::new(|tray: &mut Self| tray.app.exit(0)),
				..Default::default()
			}
			.into(),
		]
	}
}

fn rgba(hex: u32, alpha: f32) -> Color {
	let [_, r, g, b] = hex.to_be_bytes();
	Color::from_rgba(r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, alpha).unwrap()
}

/// Draws the ring at `size`px and returns it as ARGB32 in network byte order.
pub fn draw_ring(size: u32, state: RingState) -> ksni::Icon {
	let mut pixmap = Pixmap::new(size, size).expect("non-zero icon size");
	let s = size as f32;
	let width = s * 0.15;
	let radius = s / 2.0 - width / 2.0 - s * 0.06;
	let center = s / 2.0;

	let stroke = Stroke { width, line_cap: LineCap::Round, ..Default::default() };
	let mut track = Paint::default();
	track.anti_alias = true;
	track.set_color(rgba(0xffffff, 0.25));
	if let Some(circle) = PathBuilder::from_circle(center, center, radius) {
		pixmap.stroke_path(&circle, &track, &stroke, Transform::identity(), None);
	}

	if let RingState::Usage(percent) = state {
		let fraction = (percent / 100.0).clamp(0.0, 1.0) as f32;
		if fraction > 0.0 {
			let mut paint = Paint::default();
			paint.anti_alias = true;
			if percent >= 90.0 {
				paint.set_color(rgba(0xf87171, 1.0));
			} else if percent >= 75.0 {
				paint.set_color(rgba(0xfbbf24, 1.0));
			} else if let Some(shader) = LinearGradient::new(
				Point::from_xy(0.0, 0.0),
				Point::from_xy(s, s),
				vec![GradientStop::new(0.0, rgba(0x2dd4bf, 1.0)), GradientStop::new(1.0, rgba(0x22d3ee, 1.0))],
				SpreadMode::Pad,
				Transform::identity(),
			) {
				paint.shader = shader;
			}
			if let Some(arc) = arc_path(center, radius, fraction) {
				pixmap.stroke_path(&arc, &paint, &stroke, Transform::identity(), None);
			}
		}
	}

	let mut data = Vec::with_capacity((size * size * 4) as usize);
	for pixel in pixmap.pixels() {
		let color = pixel.demultiply();
		data.extend_from_slice(&[color.alpha(), color.red(), color.green(), color.blue()]);
	}
	ksni::Icon { width: size as i32, height: size as i32, data }
}

/// Clockwise arc from 12 o'clock covering `fraction` of the circle.
fn arc_path(center: f32, radius: f32, fraction: f32) -> Option<tiny_skia::Path> {
	let mut builder = PathBuilder::new();
	let steps = (64.0 * fraction).ceil().max(2.0) as usize;
	for step in 0..=steps {
		let angle = -PI / 2.0 + 2.0 * PI * fraction * (step as f32 / steps as f32);
		let (x, y) = (center + radius * angle.cos(), center + radius * angle.sin());
		if step == 0 {
			builder.move_to(x, y);
		} else {
			builder.line_to(x, y);
		}
	}
	builder.finish()
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn icon_has_argb_bytes() {
		let icon = draw_ring(32, RingState::Usage(62.0));
		assert_eq!(icon.data.len(), 32 * 32 * 4);
		assert!(icon.data.chunks(4).any(|px| px[0] > 0), "something is drawn");
	}
}
