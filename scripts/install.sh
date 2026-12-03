#!/usr/bin/env bash
# Per-user install (no sudo): the app in ~/.local/bin, its icons, launcher
# and the companion GNOME extension under ~/.local/share.
#
# Runs from the repo (after scripts/build.sh) or from an unpacked release
# tarball (see scripts/package.sh and get.sh).
#   install.sh              install or update, then (re)start the app
#   install.sh --uninstall  remove everything it installed
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
EXT_UUID=claude-usage-tray@gabrielgua.github.io

if [ -d "$HERE/../src-tauri" ]; then
	ROOT="$(cd "$HERE/.." && pwd)" # repo checkout
	BIN="$ROOT/src-tauri/target/release/claude-usage-tray"
	ICONS="$ROOT/src-tauri/icons"
else
	ROOT="$HERE" # release tarball
	BIN="$ROOT/bin/claude-usage-tray"
	ICONS="$ROOT/icons"
fi
EXT_SRC="$ROOT/gnome-extension/$EXT_UUID"

APP_BIN="$HOME/.local/bin/claude-usage-tray"
DESKTOP="$HOME/.local/share/applications/claude-usage-tray.desktop"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
ICON_DIRS=("$HOME/.local/share/icons/hicolor/128x128/apps" "$HOME/.local/share/icons/hicolor/512x512/apps")

have_shell_settings() {
	command -v gsettings >/dev/null && gsettings list-schemas 2>/dev/null | grep -qx org.gnome.shell
}

stop_app() {
	pkill -x claude-usage-tr 2>/dev/null || true
	sleep 1
}

if [ "${1:-}" = "--uninstall" ]; then
	stop_app
	if have_shell_settings; then
		enabled=$(gsettings get org.gnome.shell enabled-extensions)
		if [[ "$enabled" == *"'$EXT_UUID'"* ]]; then
			# Drop our uuid from the list, keeping the others.
			next=$(printf '%s' "$enabled" | sed -E "s/'$EXT_UUID'(, )?//; s/, \]/]/")
			gsettings set org.gnome.shell enabled-extensions "$next"
		fi
	fi
	rm -f -- "$APP_BIN" "$DESKTOP" "$HOME/.config/autostart/claude-usage-tray.desktop" \
		"${ICON_DIRS[0]}/claude-usage-tray.png" "${ICON_DIRS[1]}/claude-usage-tray.png"
	rm -rf -- "$EXT_DIR"
	echo "claude-usage-tray removed (settings in ~/.config/claude-usage-tray and the cache in"
	echo "~/.cache/claude-usage-tray were kept; delete them too if you want)"
	exit 0
fi

[ -x "$BIN" ] || { echo "no app binary at $BIN (in the repo, run scripts/build.sh first)" >&2; exit 1; }

stop_app
install -Dm755 "$BIN" "$APP_BIN"
install -Dm644 "$ICONS/128x128.png" "${ICON_DIRS[0]}/claude-usage-tray.png"
install -Dm644 "$ICONS/icon.png" "${ICON_DIRS[1]}/claude-usage-tray.png"
mkdir -p "$(dirname "$DESKTOP")"
cat > "$DESKTOP" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Claude usage
Comment=Claude Code plan usage in the top bar
Exec=$APP_BIN
Icon=claude-usage-tray
Terminal=false
Categories=Utility;
DESKTOP

# Companion GNOME Shell extension: single-click top-bar button.
mkdir -p "$EXT_DIR"
cp "$EXT_SRC"/* "$EXT_DIR/"
if have_shell_settings; then
	enabled=$(gsettings get org.gnome.shell enabled-extensions)
	if [[ "$enabled" != *"'$EXT_UUID'"* ]]; then
		if [[ "$enabled" == "@as []" || "$enabled" == "[]" ]]; then
			gsettings set org.gnome.shell enabled-extensions "['$EXT_UUID']"
		else
			gsettings set org.gnome.shell enabled-extensions "${enabled%]*}, '$EXT_UUID']"
		fi
		echo "enabled the GNOME extension; log out and back in once to load it"
	fi
fi

# Start it in its own systemd scope (like apps launched from GNOME), so it
# outlives this shell and whatever terminal or tool ran the installer.
if command -v systemd-run >/dev/null && systemd-run --user --scope --quiet --collect \
	--unit="app-claude-usage-tray-$(date +%s)" -- true 2>/dev/null; then
	systemd-run --user --scope --quiet --collect --unit="app-claude-usage-tray-$(date +%s%N)" \
		-- "$APP_BIN" >/dev/null 2>&1 &
else
	setsid nohup "$APP_BIN" >/dev/null 2>&1 &
fi
echo "installed to ~/.local/bin/claude-usage-tray and started"
