# claude-usage-tray

Your Claude Code plan usage in the GNOME top bar: a ring that fills as the
5-hour session is used, plus a popover with the session, the week, and today's
tokens.

- **Top bar:** ring + session % (amber from 75%, red from 90%). It switches to
  a reset countdown once you hit the limit.
- **Popover (left click):** session % used and left, the exact reset time, a
  weekly ring, today's tokens with a 7-day sparkline, and an API-equivalent $
  estimate.
- **Notifications:** at 90%, when a limit is reached, and when you're back
  after a reset. Each one can be turned off in Settings (⚙ in the popover).
- **Right click:** Refresh, Settings, Quit. **Middle click:** refresh.

### Why there's a small GNOME extension

Ubuntu's tray extension (`ubuntu-appindicators`) opens a tray app's menu on a
single click and only passes a double click to the app itself. To open the
popover with one click, `scripts/install.sh` also installs a tiny companion
GNOME Shell extension
(`gnome-extension/claude-usage-tray@gabrielgua.github.io`). It draws the same
ring as a native top-bar button and talks to the app over D-Bus. While the
extension is active, the app hides its regular tray icon. Without the
extension, the app falls back to the tray icon (double-click to open). GNOME
on Wayland loads new extensions only at login, so log out and back in once
after installing.

It shows the same numbers as `/usage` in Claude Code.

## How it works

- **Limits** come from the endpoint Claude Code's `/usage` calls, using the
  login Claude Code already stores in `~/.claude/.credentials.json`. The app
  only **reads** that file. It never refreshes or writes the token, so it
  can't log you out. When the token has expired, the popover keeps the last
  numbers and asks you to open Claude Code.
- **Tokens** are counted from Claude Code's local logs
  (`~/.claude/projects/**/*.jsonl`), deduplicated by message. The $ figure is
  what those tokens would cost at public API prices. On a subscription, that's
  not what you pay.
- Settings live in `~/.config/claude-usage-tray/settings.json`. "Launch at
  login" manages `~/.config/autostart/claude-usage-tray.desktop`.

## Requirements

- GNOME with the AppIndicator extension (enabled by default on Ubuntu as
  `ubuntu-appindicators`), or another StatusNotifierItem host.
- WebKitGTK 4.1 and GTK 3 at runtime (preinstalled on Ubuntu 24.04+).
- Claude Code, logged in with a Claude subscription.

## Install

One line, no sudo. It installs the latest release (the app and the GNOME
extension) under `~/.local` and starts it:

```sh
curl -fsSL https://raw.githubusercontent.com/gabrielgua/claude-usage-tray/main/get.sh | sh
```

Then log out and back in once so GNOME loads the extension. Run the same
line again to update. To uninstall:

```sh
curl -fsSL https://raw.githubusercontent.com/gabrielgua/claude-usage-tray/main/get.sh | sh -s -- --uninstall
```

From source instead (needs Docker and Node, still no sudo):

```sh
git clone https://github.com/gabrielgua/claude-usage-tray && cd claude-usage-tray
npm install
scripts/build.sh && scripts/install.sh   # scripts/install.sh --uninstall to remove
```

Each [release](https://github.com/gabrielgua/claude-usage-tray/releases) also
has a `.deb` and an AppImage. Those contain only the app (tray icon,
double-click to open). For single-click opening, also copy
`gnome-extension/claude-usage-tray@gabrielgua.github.io` to
`~/.local/share/gnome-shell/extensions/` and enable it.

## Develop

The UI is React + Vite + Tailwind + Motion, and the core is Rust (Tauri 2,
`ksni` for the tray, `tiny-skia` for the icon).

```sh
npm install
npm run dev               # popover in the browser with mock data
                          # (?state=calm|amber|red|expired|offline)
scripts/build.sh          # release binary, built in Docker
scripts/build.sh test     # Rust unit tests
scripts/package.sh        # release tarball for get.sh, in release/
scripts/test-extension.sh # GNOME extension in a headless GNOME Shell (no logout);
                          # screenshots in .tmp/ext-test/
```

`scripts/build.sh` compiles inside an `ubuntu:26.04` container, so the host
needs only Docker and Node. No `-dev` packages or sudo are required. If you
have the Tauri build dependencies installed locally, `npm run tauri dev` works
too.

The popover runs under XWayland (`GDK_BACKEND=x11`), because GNOME on Wayland
doesn't let apps position their own windows.

The background effects are inspired by [Aceternity UI](https://ui.aceternity.com)
(spotlight, grid, meteors, card spotlight) and [Magic UI](https://magicui.design)
(border beam).
