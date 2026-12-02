//! Token totals from Claude Code's local session logs
//! (`~/.claude/projects/**/*.jsonl`), per local day for the last 7 days.
//!
//! Each assistant message can appear in several log lines (and in several
//! files when a session is resumed), so entries are deduplicated by the
//! message id plus request id. Files are re-parsed only when they change.

use crate::prices;
use chrono::{DateTime, Duration, Local, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

pub const DAYS: i64 = 7;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenDay {
	pub date: String,
	pub tokens: u64,
	pub usd: f64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenStats {
	pub days: Vec<TokenDay>,
}

#[derive(Deserialize)]
struct Line {
	timestamp: Option<String>,
	#[serde(rename = "requestId")]
	request_id: Option<String>,
	message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
	id: Option<String>,
	model: Option<String>,
	usage: Option<Usage>,
}

#[derive(Deserialize, Default)]
struct Usage {
	#[serde(default)]
	input_tokens: u64,
	#[serde(default)]
	output_tokens: u64,
	#[serde(default)]
	cache_creation_input_tokens: u64,
	#[serde(default)]
	cache_read_input_tokens: u64,
	cache_creation: Option<CacheCreation>,
}

#[derive(Deserialize, Default)]
struct CacheCreation {
	#[serde(default)]
	ephemeral_5m_input_tokens: u64,
	#[serde(default)]
	ephemeral_1h_input_tokens: u64,
}

#[derive(Clone)]
struct Entry {
	key: String,
	day: NaiveDate,
	tokens: u64,
	usd: f64,
}

struct CachedFile {
	modified: SystemTime,
	len: u64,
	entries: Vec<Entry>,
}

/// Keeps parsed entries per file between refreshes.
#[derive(Default)]
pub struct TokenCache {
	files: HashMap<PathBuf, CachedFile>,
}

impl TokenCache {
	pub fn collect(&mut self, roots: &[PathBuf]) -> TokenStats {
		let today = Local::now().date_naive();
		let first_day = today - Duration::days(DAYS - 1);
		let cutoff = SystemTime::now() - std::time::Duration::from_secs((DAYS as u64 + 1) * 86_400);

		let mut seen_paths = HashSet::new();
		for root in roots {
			for path in jsonl_files(root) {
				let Ok(meta) = fs::metadata(&path) else { continue };
				let Ok(modified) = meta.modified() else { continue };
				if modified < cutoff {
					continue;
				}
				seen_paths.insert(path.clone());
				let fresh = self
					.files
					.get(&path)
					.is_some_and(|cached| cached.modified == modified && cached.len == meta.len());
				if !fresh {
					let entries = parse_file(&path, first_day);
					self.files.insert(path, CachedFile { modified, len: meta.len(), entries });
				}
			}
		}
		self.files.retain(|path, _| seen_paths.contains(path));

		let mut totals: HashMap<NaiveDate, (u64, f64)> = HashMap::new();
		let mut seen_keys = HashSet::new();
		for entry in self.files.values().flat_map(|file| &file.entries) {
			if entry.day < first_day || !seen_keys.insert(entry.key.as_str()) {
				continue;
			}
			let total = totals.entry(entry.day).or_default();
			total.0 += entry.tokens;
			total.1 += entry.usd;
		}

		let days = (0..DAYS)
			.map(|offset| {
				let day = first_day + Duration::days(offset);
				let (tokens, usd) = totals.get(&day).copied().unwrap_or_default();
				TokenDay { date: day.format("%Y-%m-%d").to_string(), tokens, usd }
			})
			.collect();
		TokenStats { days }
	}
}

fn jsonl_files(root: &Path) -> Vec<PathBuf> {
	let mut files = Vec::new();
	let mut stack = vec![root.to_path_buf()];
	while let Some(dir) = stack.pop() {
		let Ok(entries) = fs::read_dir(&dir) else { continue };
		for entry in entries.flatten() {
			let path = entry.path();
			match entry.file_type() {
				Ok(kind) if kind.is_dir() => stack.push(path),
				Ok(kind) if kind.is_file() && path.extension().is_some_and(|ext| ext == "jsonl") => files.push(path),
				_ => {}
			}
		}
	}
	files
}

fn parse_file(path: &Path, first_day: NaiveDate) -> Vec<Entry> {
	let Ok(file) = fs::File::open(path) else { return Vec::new() };
	let mut entries = Vec::new();
	for line in BufReader::new(file).lines().map_while(Result::ok) {
		// Cheap filter before parsing: most lines carry no usage block.
		if !line.contains("\"usage\"") {
			continue;
		}
		if let Some(entry) = parse_line(&line, first_day) {
			entries.push(entry);
		}
	}
	entries
}

fn parse_line(line: &str, first_day: NaiveDate) -> Option<Entry> {
	let parsed: Line = serde_json::from_str(line).ok()?;
	let message = parsed.message?;
	let usage = message.usage?;
	let model = message.model.unwrap_or_default();
	if model.starts_with('<') {
		return None; // "<synthetic>" placeholder messages
	}
	let day = parsed
		.timestamp
		.as_deref()
		.and_then(|ts| DateTime::parse_from_rfc3339(ts).ok())
		.map(|ts| ts.with_timezone(&Utc).with_timezone(&Local).date_naive())?;
	if day < first_day {
		return None;
	}
	let key = format!("{}:{}", message.id.unwrap_or_default(), parsed.request_id.unwrap_or_default());

	let tokens =
		usage.input_tokens + usage.output_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens;
	let usd = prices::for_model(&model).map_or(0.0, |price| {
		let (write_5m, write_1h) = match &usage.cache_creation {
			Some(split) if split.ephemeral_5m_input_tokens + split.ephemeral_1h_input_tokens > 0 => {
				(split.ephemeral_5m_input_tokens, split.ephemeral_1h_input_tokens)
			}
			_ => (usage.cache_creation_input_tokens, 0),
		};
		(usage.input_tokens as f64 * price.input
			+ usage.output_tokens as f64 * price.output
			+ write_5m as f64 * price.cache_write_5m()
			+ write_1h as f64 * price.cache_write_1h()
			+ usage.cache_read_input_tokens as f64 * price.cache_read)
			/ 1_000_000.0
	});
	Some(Entry { key, day, tokens, usd })
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn parses_a_usage_line() {
		let today = Local::now();
		let line = format!(
			r#"{{"timestamp":"{}","requestId":"req_1","message":{{"id":"msg_1","model":"claude-opus-5-5","usage":{{"input_tokens":1000,"output_tokens":2000,"cache_creation_input_tokens":0,"cache_read_input_tokens":1000000}}}}}}"#,
			today.with_timezone(&Utc).to_rfc3339()
		);
		let entry = parse_line(&line, today.date_naive()).unwrap();
		assert_eq!(entry.tokens, 1_003_000);
		// 1k in * $4 + 2k out * $20 + 1M cache read * $0.20, per million
		assert!((entry.usd - (0.004 + 0.04 + 0.20)).abs() < 1e-9);
		assert_eq!(entry.key, "msg_1:req_1");
	}

	#[test]
	fn skips_synthetic_and_old_lines() {
		let today = Local::now().date_naive();
		let synthetic = r#"{"timestamp":"2099-01-01T00:00:00Z","message":{"model":"<synthetic>","usage":{"input_tokens":1}}}"#;
		assert!(parse_line(synthetic, today).is_none());
		let old = r#"{"timestamp":"2001-01-01T00:00:00Z","message":{"model":"claude-opus-5-5","usage":{"input_tokens":1}}}"#;
		assert!(parse_line(old, today).is_none());
	}
}
