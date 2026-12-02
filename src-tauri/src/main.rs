//! claude-usage-tray: Claude Code plan usage in the GNOME top bar.

mod claude;
mod indicator;
mod notify;
mod popover;
mod prices;
mod settings;
mod tokens;
mod tray;

use claude::{ExtraUsage, FetchError, Limit};
use serde::Serialize;
use settings::Settings;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tokio::sync::Notify;
use tokens::{TokenCache, TokenStats};

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
	Loading,
	Ok,
	Expired,
	Offline,
	Error,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
	status: Status,
	message: Option<String>,
	plan: Option<String>,
	session: Option<Limit>,
	week: Option<Limit>,
	extra_usage: Option<ExtraUsage>,
	tokens: TokenStats,
	updated_at: Option<String>,
}

impl Default for Snapshot {
	fn default() -> Self {
		Self {
			status: Status::Loading,
			message: None,
			plan: None,
			session: None,
			week: None,
			extra_usage: None,
			tokens: TokenStats::default(),
			updated_at: None,
		}
	}
}

pub struct AppState {
	snapshot: Mutex<Snapshot>,
	settings: Mutex<Settings>,
	notify_state: Mutex<notify::NotifyState>,
	token_cache: Mutex<TokenCache>,
	tray: Mutex<Option<ksni::Handle<tray::UsageTray>>>,
	refresh: Notify,
	last_fetch: Mutex<Option<Instant>>,
	last_hidden: Mutex<Option<Instant>>,
	popover_height: Mutex<f64>,
	anchor_x: Mutex<i32>,
	indicator: Mutex<indicator::IndicatorState>,
	external_indicator: AtomicBool,
	dbus: Mutex<Option<zbus::Connection>>,
}

/// Wakes the refresh loop now instead of at the next interval.
pub fn request_refresh(app: &AppHandle) {
	app.state::<Arc<AppState>>().refresh.notify_one();
}

async fn refresh_loop(app: AppHandle, state: Arc<AppState>) {
	let client = claude::http_client();
	loop {
		refresh_once(&app, &state, &client).await;
		let minutes = state.settings.lock().unwrap().refresh_minutes;
		tokio::select! {
			_ = tokio::time::sleep(Duration::from_secs(minutes * 60)) => {}
			_ = state.refresh.notified() => {}
		}
	}
}

async fn refresh_once(app: &AppHandle, state: &Arc<AppState>, client: &reqwest::Client) {
	// Tokens: parse local logs off the async runtime.
	let token_state = state.clone();
	let tokens = tokio::task::spawn_blocking(move || {
		token_state.token_cache.lock().unwrap().collect(&claude::projects_dirs())
	})
	.await
	.unwrap_or_default();

	let mut next = state.snapshot.lock().unwrap().clone();
	next.tokens = tokens;
	next.message = None;

	match claude::read_credentials() {
		Err(error) => {
			next.status = Status::Error;
			next.message = Some(format!("{error:#}"));
		}
		Ok(credentials) => {
			next.plan = credentials.plan.clone();
			if credentials.is_expired() {
				next.status = Status::Expired;
			} else {
				match claude::fetch_usage(client, &credentials.access_token).await {
					Ok(usage) => {
						next.status = Status::Ok;
						next.session = usage.session;
						next.week = usage.week;
						next.extra_usage = usage.extra;
						next.updated_at = Some(chrono::Utc::now().to_rfc3339());
						*state.last_fetch.lock().unwrap() = Some(Instant::now());
					}
					Err(FetchError::Unauthorized) => next.status = Status::Expired,
					Err(FetchError::Offline(error)) => {
						log::info!("usage fetch failed: {error}");
						next.status = Status::Offline;
					}
					Err(FetchError::Other(error)) => {
						log::warn!("usage fetch failed: {error}");
						next.status = Status::Error;
						next.message = Some(error);
					}
				}
			}
		}
	}

	if next.status == Status::Ok {
		let settings = state.settings.lock().unwrap().clone();
		let messages = state.notify_state.lock().unwrap().check(&settings, next.session.as_ref(), next.week.as_ref());
		notify::show(messages);
	}

	*state.snapshot.lock().unwrap() = next.clone();
	update_tray(state, &next).await;
	let _ = app.emit("snapshot", &next);
}

async fn update_tray(state: &Arc<AppState>, snapshot: &Snapshot) {
	let fresh = snapshot.status == Status::Ok;
	let (ring, label) = match (&snapshot.session, fresh) {
		(Some(session), true) if session.utilization >= 100.0 => {
			let countdown = session.resets_at.as_deref().map(countdown).unwrap_or_else(|| "100%".into());
			(tray::RingState::Usage(100.0), countdown)
		}
		(Some(session), true) => (tray::RingState::Usage(session.utilization), format!("{}%", session.utilization.round())),
		(Some(session), false) => (tray::RingState::Unknown, format!("{}%", session.utilization.round())),
		(None, _) => (tray::RingState::Unknown, "–".into()),
	};
	let tooltip = tooltip_text(snapshot);

	let indicator = indicator::IndicatorState {
		percent: match ring {
			tray::RingState::Usage(percent) => Some(percent),
			tray::RingState::Unknown => None,
		},
		label: label.clone(),
		level: match ring {
			tray::RingState::Usage(percent) if percent >= 90.0 => "red",
			tray::RingState::Usage(percent) if percent >= 75.0 => "amber",
			tray::RingState::Usage(_) => "calm",
			tray::RingState::Unknown => "unknown",
		},
	};
	*state.indicator.lock().unwrap() = indicator.clone();
	let connection = state.dbus.lock().unwrap().clone();
	if let Some(connection) = connection {
		indicator::emit_state(&connection, &indicator).await;
	}

	let handle = state.tray.lock().unwrap().clone();
	let Some(handle) = handle else { return };
	let hidden = state.external_indicator.load(Ordering::SeqCst);
	handle
		.update(move |tray| {
			tray.ring = ring;
			tray.label = label;
			tray.tooltip = tooltip;
			tray.hidden = hidden;
		})
		.await;
}

fn countdown(iso: &str) -> String {
	let Ok(at) = chrono::DateTime::parse_from_rfc3339(iso) else { return String::new() };
	let minutes = (at.timestamp() - chrono::Utc::now().timestamp()).max(0) / 60;
	if minutes >= 60 {
		format!("{}h {}m", minutes / 60, minutes % 60)
	} else {
		format!("{minutes}m")
	}
}

fn tooltip_text(snapshot: &Snapshot) -> String {
	let line = |name: &str, limit: &Option<Limit>| {
		limit.as_ref().map(|limit| {
			let reset = limit
				.resets_at
				.as_deref()
				.and_then(|iso| chrono::DateTime::parse_from_rfc3339(iso).ok())
				.map(|at| format!(" · resets {}", at.with_timezone(&chrono::Local).format("%a %H:%M")))
				.unwrap_or_default();
			format!("{name} {}%{reset}", limit.utilization.round())
		})
	};
	let mut lines: Vec<String> = [line("Session", &snapshot.session), line("Week", &snapshot.week)]
		.into_iter()
		.flatten()
		.collect();
	match snapshot.status {
		Status::Expired => lines.push("Login expired · open Claude Code".into()),
		Status::Offline => lines.push("Offline · showing last data".into()),
		_ => {}
	}
	lines.join("\n")
}

// ---- commands called from the popover ----

#[tauri::command]
fn get_snapshot(state: tauri::State<'_, Arc<AppState>>) -> Snapshot {
	state.snapshot.lock().unwrap().clone()
}

#[tauri::command]
fn refresh_now(app: AppHandle) {
	request_refresh(&app);
}

#[tauri::command]
fn get_settings(state: tauri::State<'_, Arc<AppState>>) -> Settings {
	state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn save_settings(app: AppHandle, state: tauri::State<'_, Arc<AppState>>, mut settings: Settings) -> Result<(), String> {
	settings.refresh_minutes = settings::sanitize_minutes(settings.refresh_minutes);
	let interval_changed = state.settings.lock().unwrap().refresh_minutes != settings.refresh_minutes;
	settings::save(&settings).map_err(|error| format!("{error:#}"))?;
	*state.settings.lock().unwrap() = settings;
	if interval_changed {
		request_refresh(&app);
	}
	Ok(())
}

#[tauri::command]
fn hide_popover(app: AppHandle) {
	popover::hide(&app);
}

#[tauri::command]
fn set_popover_height(app: AppHandle, height: f64) {
	popover::set_height(&app, height);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
	app.exit(0);
}

fn main() {
	env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

	// GNOME on Wayland doesn't let apps place their own windows; under
	// XWayland the popover can sit right under the top bar.
	if std::env::var_os("GDK_BACKEND").is_none() {
		std::env::set_var("GDK_BACKEND", "x11");
	}

	let settings = settings::load();
	if let Err(error) = settings::set_autostart(settings.launch_at_login) {
		log::warn!("autostart: {error:#}");
	}
	let state = Arc::new(AppState {
		snapshot: Mutex::new(Snapshot::default()),
		settings: Mutex::new(settings),
		notify_state: Mutex::new(notify::NotifyState::load()),
		token_cache: Mutex::new(TokenCache::default()),
		tray: Mutex::new(None),
		refresh: Notify::new(),
		last_fetch: Mutex::new(None),
		last_hidden: Mutex::new(None),
		popover_height: Mutex::new(480.0),
		anchor_x: Mutex::new(0),
		indicator: Mutex::new(indicator::IndicatorState { percent: None, label: "–".into(), level: "unknown" }),
		external_indicator: AtomicBool::new(false),
		dbus: Mutex::new(None),
	});

	tauri::Builder::default()
		.plugin_single_instance_guard()
		.manage(state.clone())
		.invoke_handler(tauri::generate_handler![
			get_snapshot,
			refresh_now,
			get_settings,
			save_settings,
			hide_popover,
			set_popover_height,
			quit_app
		])
		.on_window_event(|window, event| {
			if let WindowEvent::Focused(false) = event {
				if window.label() == popover::LABEL {
					popover::hide(window.app_handle());
				}
			}
		})
		.setup(move |app| {
			let handle = app.handle().clone();
			let tray_state = state.clone();
			tauri::async_runtime::spawn(async move {
				use ksni::TrayMethods;
				let usage_tray = tray::UsageTray {
					app: handle.clone(),
					ring: tray::RingState::Unknown,
					label: "–".into(),
					tooltip: "Loading…".into(),
					hidden: false,
				};
				match indicator::start(handle.clone()).await {
					Ok(connection) => *tray_state.dbus.lock().unwrap() = Some(connection),
					Err(error) => log::warn!("D-Bus service for the GNOME extension: {error}"),
				}
				match usage_tray.spawn().await {
					Ok(tray_handle) => *tray_state.tray.lock().unwrap() = Some(tray_handle),
					Err(error) => log::error!("could not create the tray icon: {error}"),
				}
				refresh_loop(handle, tray_state).await;
			});
			Ok(())
		})
		.run(tauri::generate_context!())
		.expect("error while running claude-usage-tray");
}

/// Exits when another instance already owns the tray, so autostart plus a
/// manual launch doesn't put two rings in the bar.
trait SingleInstance {
	fn plugin_single_instance_guard(self) -> Self;
}

impl<R: tauri::Runtime> SingleInstance for tauri::Builder<R> {
	fn plugin_single_instance_guard(self) -> Self {
		use std::os::unix::net::UnixListener;
		let path = std::env::temp_dir().join(format!("claude-usage-tray-{}.sock", unsafe { libc_getuid() }));
		if std::os::unix::net::UnixStream::connect(&path).is_ok() {
			log::info!("already running; exiting");
			std::process::exit(0);
		}
		let _ = std::fs::remove_file(&path);
		match UnixListener::bind(&path) {
			// Keep the listener alive for the life of the process.
			Ok(listener) => {
				std::thread::spawn(move || for _ in listener.incoming() {});
			}
			Err(error) => log::warn!("single-instance socket: {error}"),
		}
		self
	}
}

extern "C" {
	#[link_name = "getuid"]
	fn libc_getuid() -> u32;
}
