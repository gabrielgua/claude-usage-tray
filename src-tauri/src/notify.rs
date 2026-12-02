//! Desktop notifications at 90%, at the limit, and when a limit you hit has
//! reset. Each fires once per window; the state is kept on disk so a restart
//! doesn't repeat them.

use crate::claude::Limit;
use crate::settings::{app_config_dir, Settings};
use serde::{Deserialize, Serialize};

#[derive(Default, Serialize, Deserialize)]
struct WindowState {
	/// The window's `resets_at`, or "none" when no window is running.
	key: String,
	fired_ninety: bool,
	fired_limit: bool,
}

#[derive(Default, Serialize, Deserialize)]
pub struct NotifyState {
	session: WindowState,
	week: WindowState,
}

#[derive(Clone, Copy)]
pub enum Kind {
	Session,
	Week,
}

impl Kind {
	fn name(self) -> &'static str {
		match self {
			Kind::Session => "5-hour session",
			Kind::Week => "weekly limit",
		}
	}
}

pub struct Message {
	pub summary: String,
	pub body: String,
}

fn state_path() -> std::path::PathBuf {
	app_config_dir().join("notify-state.json")
}

impl NotifyState {
	pub fn load() -> Self {
		std::fs::read_to_string(state_path())
			.ok()
			.and_then(|text| serde_json::from_str(&text).ok())
			.unwrap_or_default()
	}

	fn save(&self) {
		let _ = std::fs::create_dir_all(app_config_dir());
		if let Ok(text) = serde_json::to_string(self) {
			let _ = std::fs::write(state_path(), text);
		}
	}

	/// Updates the state with fresh limits and returns the messages to show.
	pub fn check(&mut self, settings: &Settings, session: Option<&Limit>, week: Option<&Limit>) -> Vec<Message> {
		let mut messages = Vec::new();
		let mut changed = false;
		for (kind, limit) in [(Kind::Session, session), (Kind::Week, week)] {
			let Some(limit) = limit else { continue };
			let state = match kind {
				Kind::Session => &mut self.session,
				Kind::Week => &mut self.week,
			};
			changed |= check_window(kind, state, limit, settings, &mut messages);
		}
		if changed {
			self.save();
		}
		if settings.notifications {
			messages
		} else {
			Vec::new()
		}
	}
}

fn check_window(kind: Kind, state: &mut WindowState, limit: &Limit, settings: &Settings, out: &mut Vec<Message>) -> bool {
	let key = limit.resets_at.clone().unwrap_or_else(|| "none".into());
	let mut changed = false;
	if state.key != key {
		// A new window started. If the previous one ran out, you're back.
		if state.fired_limit && !state.key.is_empty() && settings.notify_reset {
			out.push(Message {
				summary: format!("You're back · fresh {}", kind.name()),
				body: "Your Claude usage limit has reset.".into(),
			});
		}
		*state = WindowState { key, ..Default::default() };
		changed = true;
	}
	let reset_text = limit.resets_at.as_deref().map(reset_phrase).unwrap_or_default();
	if limit.utilization >= 100.0 && !state.fired_limit {
		state.fired_limit = true;
		state.fired_ninety = true;
		changed = true;
		if settings.notify_limit {
			out.push(Message { summary: format!("Claude {} reached", kind.name()), body: reset_text });
		}
	} else if limit.utilization >= 90.0 && !state.fired_ninety {
		state.fired_ninety = true;
		changed = true;
		if settings.notify_ninety {
			out.push(Message {
				summary: format!("Claude {} at {}%", kind.name(), limit.utilization.round()),
				body: reset_text,
			});
		}
	}
	changed
}

fn reset_phrase(iso: &str) -> String {
	chrono::DateTime::parse_from_rfc3339(iso)
		.map(|time| format!("Resets at {}", time.with_timezone(&chrono::Local).format("%a %H:%M")))
		.unwrap_or_default()
}

pub fn show(messages: Vec<Message>) {
	if messages.is_empty() {
		return;
	}
	std::thread::spawn(move || {
		for message in messages {
			if let Err(error) = notify_rust::Notification::new()
				.appname("Claude usage")
				.summary(&message.summary)
				.body(&message.body)
				.icon("claude-usage-tray")
				.show()
			{
				log::warn!("notification failed: {error}");
			}
		}
	});
}

#[cfg(test)]
mod tests {
	use super::*;

	fn limit(utilization: f64, resets_at: &str) -> Limit {
		Limit { utilization, resets_at: Some(resets_at.into()) }
	}

	#[test]
	fn fires_each_threshold_once_and_back_after_reset() {
		let settings = Settings::default();
		let mut state = WindowState::default();
		let mut out = Vec::new();
		check_window(Kind::Session, &mut state, &limit(50.0, "A"), &settings, &mut out);
		assert!(out.is_empty());
		check_window(Kind::Session, &mut state, &limit(91.0, "A"), &settings, &mut out);
		check_window(Kind::Session, &mut state, &limit(95.0, "A"), &settings, &mut out);
		assert_eq!(out.len(), 1);
		check_window(Kind::Session, &mut state, &limit(100.0, "A"), &settings, &mut out);
		check_window(Kind::Session, &mut state, &limit(100.0, "A"), &settings, &mut out);
		assert_eq!(out.len(), 2);
		check_window(Kind::Session, &mut state, &limit(3.0, "B"), &settings, &mut out);
		assert_eq!(out.len(), 3);
		assert!(out[2].summary.starts_with("You're back"));
	}
}
