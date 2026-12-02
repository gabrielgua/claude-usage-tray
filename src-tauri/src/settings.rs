//! User settings (~/.config/claude-usage-tray/settings.json) and the
//! "launch at login" autostart entry.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
	pub notifications: bool,
	pub notify_ninety: bool,
	pub notify_limit: bool,
	pub notify_reset: bool,
	pub launch_at_login: bool,
	pub refresh_minutes: u64,
}

impl Default for Settings {
	fn default() -> Self {
		Self {
			notifications: true,
			notify_ninety: true,
			notify_limit: true,
			notify_reset: true,
			launch_at_login: true,
			refresh_minutes: 1,
		}
	}
}

pub fn app_config_dir() -> PathBuf {
	dirs::config_dir().unwrap_or_default().join("claude-usage-tray")
}

fn settings_path() -> PathBuf {
	app_config_dir().join("settings.json")
}

/// Loads the settings; on first run, saves the defaults and applies autostart.
pub fn load() -> Settings {
	match std::fs::read_to_string(settings_path()) {
		Ok(text) => {
			let mut settings: Settings = serde_json::from_str(&text).unwrap_or_default();
			settings.refresh_minutes = sanitize_minutes(settings.refresh_minutes);
			settings
		}
		Err(_) => {
			let settings = Settings::default();
			if let Err(error) = save(&settings) {
				log::warn!("could not save default settings: {error:#}");
			}
			settings
		}
	}
}

pub fn save(settings: &Settings) -> Result<()> {
	std::fs::create_dir_all(app_config_dir())?;
	std::fs::write(settings_path(), serde_json::to_string_pretty(settings)?)?;
	set_autostart(settings.launch_at_login)
}

pub fn sanitize_minutes(minutes: u64) -> u64 {
	match minutes {
		1 | 2 | 5 => minutes,
		_ => 1,
	}
}

fn autostart_path() -> PathBuf {
	dirs::config_dir().unwrap_or_default().join("autostart").join("claude-usage-tray.desktop")
}

/// Writes or removes ~/.config/autostart/claude-usage-tray.desktop.
pub fn set_autostart(enabled: bool) -> Result<()> {
	let path = autostart_path();
	if !enabled {
		if path.exists() {
			std::fs::remove_file(&path).context("removing the autostart entry")?;
		}
		return Ok(());
	}
	// An AppImage runs from a temporary mount; point at the AppImage file instead.
	let exec = std::env::var("APPIMAGE")
		.map(PathBuf::from)
		.or_else(|_| std::env::current_exe())
		.context("finding the executable path")?;
	let entry = format!(
		"[Desktop Entry]\nType=Application\nName=Claude usage\nComment=Claude Code plan usage in the top bar\nExec=\"{}\"\nIcon=claude-usage-tray\nTerminal=false\nX-GNOME-Autostart-enabled=true\nX-GNOME-Autostart-Delay=3\n",
		exec.display()
	);
	std::fs::create_dir_all(path.parent().unwrap())?;
	std::fs::write(&path, entry).context("writing the autostart entry")
}
