//! First-party API prices per million tokens, used only for the
//! "API-equivalent value" estimate. Cache writes are priced from the input
//! price (1.25x for the 5-minute TTL, 2x for the 1-hour TTL).

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Price {
	pub input: f64,
	pub output: f64,
	pub cache_read: f64,
}

impl Price {
	const fn new(input: f64, output: f64, cache_read: f64) -> Self {
		Self { input, output, cache_read }
	}

	pub fn cache_write_5m(&self) -> f64 {
		self.input * 1.25
	}

	pub fn cache_write_1h(&self) -> f64 {
		self.input * 2.0
	}
}

/// Most specific patterns first: "opus-5-5" must win over "opus-5".
const TABLE: &[(&[&str], Price)] = &[
	(&["fable-5-2", "mythos-5-2"], Price::new(8.0, 40.0, 0.20)),
	(&["fable-5-1", "mythos-5-1"], Price::new(10.0, 50.0, 0.25)),
	(&["fable-5", "mythos-5"], Price::new(10.0, 50.0, 1.00)),
	(&["opus-5-5"], Price::new(4.0, 20.0, 0.20)),
	(&["opus-5"], Price::new(5.0, 25.0, 0.50)),
	(&["opus-4-8", "opus-4-7", "opus-4-6", "opus-4-5"], Price::new(5.0, 25.0, 0.50)),
	(&["opus-4"], Price::new(15.0, 75.0, 1.50)),
	(&["sonnet-5-5"], Price::new(2.0, 10.0, 0.10)),
	(&["sonnet-5"], Price::new(2.0, 10.0, 0.20)),
	(&["sonnet-4", "sonnet-3-7"], Price::new(3.0, 15.0, 0.30)),
	(&["haiku-5-5"], Price::new(0.10, 0.50, 0.01)),
	(&["haiku-4-5"], Price::new(1.0, 5.0, 0.10)),
	(&["haiku-3-5"], Price::new(0.80, 4.0, 0.08)),
];

/// Price for a model id such as `claude-opus-5-5`, or None when unknown.
pub fn for_model(model: &str) -> Option<Price> {
	TABLE
		.iter()
		.find(|(patterns, _)| patterns.iter().any(|pattern| model.contains(pattern)))
		.map(|(_, price)| *price)
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn picks_the_most_specific_match() {
		assert_eq!(for_model("claude-opus-5-5").unwrap().input, 4.0);
		assert_eq!(for_model("claude-opus-5").unwrap().input, 5.0);
		assert_eq!(for_model("claude-fable-5-2").unwrap().cache_read, 0.20);
		assert_eq!(for_model("claude-fable-5").unwrap().cache_read, 1.00);
		assert_eq!(for_model("claude-haiku-4-5-20251001").unwrap().input, 1.0);
		assert!(for_model("<synthetic>").is_none());
	}
}
