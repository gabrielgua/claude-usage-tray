//! D-Bus service for the companion GNOME Shell extension.
//!
//! Ubuntu's tray extension only forwards double clicks to tray apps (a single
//! click opens their menu), so the companion extension draws the ring itself
//! as a native top-bar button and calls into the app here. While it is
//! registered, the StatusNotifierItem goes Passive so only one ring shows.

use crate::claude::Limit;
use crate::{popover, AppState};
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use zbus::object_server::SignalEmitter;

pub const BUS_NAME: &str = "io.github.gabrielgua.ClaudeUsageTray";
pub const OBJECT_PATH: &str = "/io/github/gabrielgua/ClaudeUsageTray";

/// What the extension needs to draw the button.
#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndicatorState {
	/// Session percent used, or None when there is no fresh data.
	pub percent: Option<f64>,
	pub label: String,
	/// "calm", "amber", "red" or "unknown".
	pub level: &'static str,
	/// For the hover card: last known limits (even when stale) and a status note.
	pub session: Option<Limit>,
	pub week: Option<Limit>,
	pub note: Option<String>,
}

struct Service {
	app: AppHandle,
}

#[zbus::interface(name = "io.github.gabrielgua.ClaudeUsageTray")]
impl Service {
	/// Opens or closes the popover. `x` is the button's horizontal centre in
	/// screen pixels (0 = default top-right placement).
	fn toggle(&self, x: i32) {
		popover::set_anchor(&self.app, x);
		popover::toggle(&self.app, popover::View::Usage);
	}

	/// Closes the popover (the extension calls this on a click outside it).
	fn hide(&self) {
		popover::hide(&self.app);
	}

	fn show_settings(&self, x: i32) {
		popover::set_anchor(&self.app, x);
		popover::show(&self.app, popover::View::Settings);
	}

	fn refresh(&self) {
		crate::request_refresh(&self.app);
	}

	fn quit(&self) {
		self.app.exit(0);
	}

	fn get_state(&self) -> String {
		let state = self.app.state::<Arc<AppState>>();
		let indicator = state.indicator.lock().unwrap().clone();
		serde_json::to_string(&indicator).unwrap_or_default()
	}

	/// Called by the extension when it starts showing the button.
	async fn register_indicator(&self) {
		set_external(&self.app, true).await;
	}

	async fn unregister_indicator(&self) {
		set_external(&self.app, false).await;
	}

	#[zbus(signal)]
	async fn state_changed(emitter: &SignalEmitter<'_>, state: &str) -> zbus::Result<()>;

	/// The popover was shown (true) or started hiding (false); the extension
	/// keeps its hover card away while the popover is open.
	#[zbus(signal)]
	async fn popover_changed(emitter: &SignalEmitter<'_>, open: bool) -> zbus::Result<()>;
}

async fn set_external(app: &AppHandle, active: bool) {
	let state = app.state::<Arc<AppState>>().inner().clone();
	state.external_indicator.store(active, Ordering::SeqCst);
	log::info!("companion extension {}", if active { "registered" } else { "unregistered" });
	let handle = state.tray.lock().unwrap().clone();
	if let Some(handle) = handle {
		handle.update(move |tray| tray.hidden = active).await;
	}
}

pub async fn start(app: AppHandle) -> zbus::Result<zbus::Connection> {
	zbus::connection::Builder::session()?
		.name(BUS_NAME)?
		.serve_at(OBJECT_PATH, Service { app })?
		.build()
		.await
}

pub async fn emit_state(connection: &zbus::Connection, indicator: &IndicatorState) {
	let Ok(json) = serde_json::to_string(indicator) else { return };
	match SignalEmitter::new(connection, OBJECT_PATH) {
		Ok(emitter) => {
			if let Err(error) = Service::state_changed(&emitter, &json).await {
				log::warn!("StateChanged signal failed: {error}");
			}
		}
		Err(error) => log::warn!("signal emitter: {error}"),
	}
}

/// Tells the extension whether the popover is open (fire and forget).
pub fn emit_popover(app: &AppHandle, open: bool) {
	let connection = app.state::<Arc<AppState>>().dbus.lock().unwrap().clone();
	let Some(connection) = connection else { return };
	tauri::async_runtime::spawn(async move {
		match SignalEmitter::new(&connection, OBJECT_PATH) {
			Ok(emitter) => {
				if let Err(error) = Service::popover_changed(&emitter, open).await {
					log::warn!("PopoverChanged signal failed: {error}");
				}
			}
			Err(error) => log::warn!("signal emitter: {error}"),
		}
	});
}
