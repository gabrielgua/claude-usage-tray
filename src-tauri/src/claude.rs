//! Read-only access to Claude Code's login and the plan usage endpoint.
//!
//! The access token is read from Claude Code's credentials file and never
//! refreshed or written here: refresh tokens rotate, and refreshing from two
//! programs at once could log the user out of Claude Code.

use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::Duration;

const USAGE_URL: &str = "https://api.anthropic.com/api/oauth/usage";
const OAUTH_BETA: &str = "oauth-2025-04-20";

/// Claude Code's config dir: `$CLAUDE_CONFIG_DIR` or `~/.claude`.
pub fn config_dir() -> PathBuf {
	std::env::var_os("CLAUDE_CONFIG_DIR")
		.map(PathBuf::from)
		.unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join(".claude"))
}

pub fn projects_dirs() -> Vec<PathBuf> {
	let mut dirs = vec![config_dir().join("projects")];
	if let Some(config) = dirs::config_dir() {
		dirs.push(config.join("claude").join("projects"));
	}
	dirs
}

#[derive(Debug, Clone)]
pub struct Credentials {
	pub access_token: String,
	/// Milliseconds since the epoch.
	pub expires_at: Option<i64>,
	pub plan: Option<String>,
}

impl Credentials {
	pub fn is_expired(&self) -> bool {
		self.expires_at.is_some_and(|expires| expires <= chrono::Utc::now().timestamp_millis())
	}
}

#[derive(Deserialize)]
struct CredentialsFile {
	#[serde(rename = "claudeAiOauth")]
	oauth: Option<OauthEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OauthEntry {
	access_token: String,
	expires_at: Option<i64>,
	subscription_type: Option<String>,
	rate_limit_tier: Option<String>,
}

pub fn read_credentials() -> Result<Credentials> {
	let path = config_dir().join(".credentials.json");
	let text = std::fs::read_to_string(&path).with_context(|| format!("reading {}", path.display()))?;
	let file: CredentialsFile = serde_json::from_str(&text).context("parsing the credentials file")?;
	let oauth = file.oauth.ok_or_else(|| anyhow!("no Claude login found; run `claude` and log in"))?;
	Ok(Credentials {
		access_token: oauth.access_token,
		expires_at: oauth.expires_at,
		plan: plan_label(oauth.subscription_type.as_deref(), oauth.rate_limit_tier.as_deref()),
	})
}

/// "Team · Max 5x", "Max 20x", "Pro", ...
fn plan_label(subscription: Option<&str>, tier: Option<&str>) -> Option<String> {
	let multiplier = tier.and_then(|tier| {
		tier.split('_').find(|part| part.ends_with('x') && part[..part.len() - 1].parse::<u32>().is_ok())
	});
	let subscription = subscription.filter(|name| !name.is_empty());
	match (subscription, multiplier) {
		(Some("max"), Some(multiplier)) => Some(format!("Max {multiplier}")),
		(Some(name), Some(multiplier)) => Some(format!("{} · Max {multiplier}", capitalize(name))),
		(Some(name), None) => Some(capitalize(name)),
		(None, Some(multiplier)) => Some(format!("Max {multiplier}")),
		(None, None) => None,
	}
}

fn capitalize(word: &str) -> String {
	let mut chars = word.chars();
	chars.next().map(|first| first.to_uppercase().chain(chars).collect()).unwrap_or_default()
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
	pub utilization: f64,
	pub resets_at: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtraUsage {
	pub enabled: bool,
	/// In currency units (already divided by the API's decimal places).
	pub used_credits: Option<f64>,
	pub monthly_limit: Option<f64>,
	pub currency: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Usage {
	pub session: Option<Limit>,
	pub week: Option<Limit>,
	pub extra: Option<ExtraUsage>,
}

#[derive(Deserialize)]
struct RawWindow {
	utilization: Option<f64>,
	utilization_precise: Option<f64>,
	resets_at: Option<String>,
}

#[derive(Deserialize)]
struct RawExtra {
	is_enabled: Option<bool>,
	monthly_limit: Option<f64>,
	used_credits: Option<f64>,
	currency: Option<String>,
	decimal_places: Option<i32>,
}

#[derive(Deserialize)]
struct RawUsage {
	five_hour: Option<RawWindow>,
	seven_day: Option<RawWindow>,
	extra_usage: Option<RawExtra>,
}

impl From<RawWindow> for Limit {
	fn from(raw: RawWindow) -> Self {
		Limit { utilization: raw.utilization_precise.or(raw.utilization).unwrap_or(0.0), resets_at: raw.resets_at }
	}
}

#[derive(Debug)]
pub enum FetchError {
	/// The token was rejected; Claude Code needs to refresh it.
	Unauthorized,
	/// No connection, DNS failure, timeout.
	Offline(String),
	/// 429: too many requests (the endpoint sends `retry-after: 0`, so we back off ourselves).
	RateLimited,
	Other(String),
}

pub fn http_client() -> reqwest::Client {
	reqwest::Client::builder()
		.timeout(Duration::from_secs(15))
		.user_agent(concat!("claude-usage-tray/", env!("CARGO_PKG_VERSION")))
		.build()
		.expect("building the HTTP client")
}

pub async fn fetch_usage(client: &reqwest::Client, token: &str) -> Result<Usage, FetchError> {
	let response = client
		.get(USAGE_URL)
		.bearer_auth(token)
		.header("anthropic-beta", OAUTH_BETA)
		.send()
		.await
		.map_err(|error| FetchError::Offline(error.to_string()))?;
	let status = response.status();
	if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
		return Err(FetchError::Unauthorized);
	}
	if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
		return Err(FetchError::RateLimited);
	}
	if !status.is_success() {
		return Err(FetchError::Other(format!("usage endpoint returned {status}")));
	}
	let raw: RawUsage = response.json().await.map_err(|error| FetchError::Other(error.to_string()))?;
	Ok(Usage {
		session: raw.five_hour.map(Limit::from),
		week: raw.seven_day.map(Limit::from),
		extra: raw.extra_usage.map(|extra| {
			let scale = 10f64.powi(extra.decimal_places.unwrap_or(2));
			ExtraUsage {
				enabled: extra.is_enabled.unwrap_or(false),
				used_credits: extra.used_credits.map(|value| value / scale),
				monthly_limit: extra.monthly_limit.map(|value| value / scale),
				currency: extra.currency,
			}
		}),
	})
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn plan_labels() {
		assert_eq!(plan_label(Some("team"), Some("default_claude_max_5x")).as_deref(), Some("Team · Max 5x"));
		assert_eq!(plan_label(Some("max"), Some("default_claude_max_20x")).as_deref(), Some("Max 20x"));
		assert_eq!(plan_label(Some("pro"), Some("default")).as_deref(), Some("Pro"));
		assert_eq!(plan_label(None, None), None);
	}
}
