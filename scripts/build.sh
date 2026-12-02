#!/usr/bin/env bash
# Builds the frontend on the host and the Rust binary inside the Docker build
# image (no system -dev packages or sudo needed on the host).
#   scripts/build.sh          release binary -> src-tauri/target/release/claude-usage-tray
#   scripts/build.sh dev      faster unoptimised build -> src-tauri/target/debug/claude-usage-tray
#   scripts/build.sh test     run the Rust unit tests
#   scripts/build.sh check    cargo check + clippy
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=claude-usage-tray-build
CARGO_CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/claude-usage-tray/cargo"
mkdir -p "$CARGO_CACHE"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
	docker build -t "$IMAGE" docker
fi

run() {
	docker run --rm -u "$(id -u):$(id -g)" \
		-v "$CARGO_CACHE:/cargo" -e CARGO_HOME=/cargo \
		-v "$PWD:/src" -w /src/src-tauri "$IMAGE" "$@"
}

case "${1:-build}" in
	test) run cargo test ;;
	check) run bash -c 'rustup component add clippy >/dev/null 2>&1 || true; cargo clippy --all-targets -- -D warnings' ;;
	dev)
		npm run build
		run cargo build --features custom-protocol
		echo "built: src-tauri/target/debug/claude-usage-tray"
		;;
	build)
		npm run build
		run cargo build --release --features custom-protocol
		echo "built: src-tauri/target/release/claude-usage-tray"
		;;
	*) echo "usage: $0 [build|dev|test|check]" >&2; exit 1 ;;
esac
