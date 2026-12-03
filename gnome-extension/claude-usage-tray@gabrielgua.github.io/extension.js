// Companion extension for claude-usage-tray.
//
// Ubuntu's tray extension only forwards double clicks to tray apps (a single
// click opens their menu). This draws the same ring + label as a native
// top-bar button instead: left click toggles the app's popover, right click
// opens a small menu, middle click refreshes, and hovering shows a small
// peek card with the session and the week. The button only exists while
// the app is running; the app hides its own tray icon while we're registered.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Cairo from 'cairo';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const BUS_NAME = 'io.github.gabrielgua.ClaudeUsageTray';
const OBJECT_PATH = '/io/github/gabrielgua/ClaudeUsageTray';

const AppProxy = Gio.DBusProxy.makeProxyWrapper(`
<node>
	<interface name="io.github.gabrielgua.ClaudeUsageTray">
		<method name="Toggle"><arg type="i" direction="in" name="x"/></method>
		<method name="Hide"/>
		<method name="ShowSettings"><arg type="i" direction="in" name="x"/></method>
		<method name="Refresh"/>
		<method name="Quit"/>
		<method name="GetState"><arg type="s" direction="out" name="state"/></method>
		<method name="RegisterIndicator"/>
		<method name="UnregisterIndicator"/>
		<signal name="StateChanged"><arg type="s" name="state"/></signal>
		<signal name="PopoverChanged"><arg type="b" name="open"/></signal>
	</interface>
</node>`);

// Aurora palette and warning colours, as in the app.
const TEAL = [0x2d / 255, 0xd4 / 255, 0xbf / 255];
const CYAN = [0x22 / 255, 0xd3 / 255, 0xee / 255];
const AMBER = [0xfb / 255, 0xbf / 255, 0x24 / 255];
const RED = [0xf8 / 255, 0x71 / 255, 0x71 / 255];

const PEEK_DELAY_MS = 300;
/** The popover's X11 WM_CLASS (or Wayland app id), to find its window. */
const POPOVER_CLASS = 'claude-usage-tray';
const BAR_WIDTH = 200;

/** "13:50" today, "Tue 16:00" on another day. */
function formatReset(iso) {
	if (!iso)
		return '';
	const time = GLib.DateTime.new_from_iso8601(iso, null)?.to_local();
	if (!time)
		return '';
	const now = GLib.DateTime.new_now_local();
	const sameDay = time.get_year() === now.get_year() && time.get_day_of_year() === now.get_day_of_year();
	// English weekday like the rest of the UI (GLib's %a follows the system locale).
	const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][time.get_day_of_week() - 1];
	return `resets ${sameDay ? time.format('%H:%M') : `${weekday} ${time.format('%H:%M')}`}`;
}

function levelOf(percent) {
	if (percent >= 90)
		return 'red';
	if (percent >= 75)
		return 'amber';
	return 'calm';
}

/** Small card under the button on hover: session and week at a glance. */
const PeekCard = GObject.registerClass(
class PeekCard extends St.BoxLayout {
	_init() {
		super._init({
			style_class: 'claude-usage-peek',
			orientation: Clutter.Orientation.VERTICAL,
			reactive: false,
			opacity: 0,
			visible: false,
		});
		this._session = this._addRow('Session', 'session');
		this._week = this._addRow('Week', 'week');
		this._note = new St.Label({style_class: 'claude-usage-peek-note', visible: false});
		this.add_child(this._note);
	}

	_addRow(title, kind) {
		const header = new St.BoxLayout({style_class: 'claude-usage-peek-row'});
		header.add_child(new St.Label({text: title, style_class: 'claude-usage-peek-title', x_expand: true}));
		const value = new St.Label({style_class: 'claude-usage-peek-value'});
		header.add_child(value);
		const track = new St.Widget({style_class: 'claude-usage-bar', style: `width: ${BAR_WIDTH}px;`});
		const fill = new St.Widget({style_class: `claude-usage-fill ${kind}`});
		track.add_child(fill);
		this.add_child(header);
		this.add_child(track);
		return {header, value, track, fill, kind};
	}

	update(state) {
		for (const [row, limit] of [[this._session, state.session], [this._week, state.week]]) {
			row.header.visible = row.track.visible = !!limit;
			if (!limit)
				continue;
			const percent = Math.max(0, Math.min(100, limit.utilization));
			const reset = formatReset(limit.resetsAt);
			row.value.text = `${Math.round(percent)}%${reset ? ` · ${reset}` : ''}`;
			const level = levelOf(percent);
			row.fill.style_class = `claude-usage-fill ${level === 'calm' ? row.kind : level}`;
			const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
			row.fill.set_width(Math.round(BAR_WIDTH * scale * percent / 100));
		}
		this._note.text = state.note ?? '';
		this._note.visible = !!state.note;
	}

	showUnder(button) {
		const [bx, by] = button.get_transformed_position();
		const [bw, bh] = button.get_transformed_size();
		this.visible = true;
		const [, width] = this.get_preferred_width(-1);
		const monitor = Main.layoutManager.findMonitorForActor(button) ?? Main.layoutManager.primaryMonitor;
		const x = Math.max(monitor.x + 6, Math.min(bx + bw / 2 - width / 2, monitor.x + monitor.width - width - 6));
		this.set_position(Math.round(x), Math.round(by + bh + 6));
		this.translation_y = -4;
		this.ease({opacity: 255, translation_y: 0, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
	}

	hideNow() {
		this.remove_all_transitions();
		this.ease({
			opacity: 0, duration: 100, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
			onComplete: () => {
				this.visible = false;
			},
		});
	}
});

const UsageButton = GObject.registerClass(
class UsageButton extends PanelMenu.Button {
	_init(proxy) {
		super._init(0.5, 'Claude usage', false);
		// GNOME 49+ toggles the menu through a click gesture; we route clicks ourselves.
		this._clickGesture?.set_enabled(false);

		this._proxy = proxy;
		this._state = {percent: null, label: '–', level: 'unknown'};

		const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
		this._ring = new St.DrawingArea({style_class: 'claude-usage-ring', y_align: Clutter.ActorAlign.CENTER});
		this._ring.connect('repaint', area => this._paintRing(area));
		this._label = new St.Label({text: '–', style_class: 'claude-usage-label', y_align: Clutter.ActorAlign.CENTER});
		box.add_child(this._ring);
		box.add_child(this._label);
		this.add_child(box);

		this.menu.addAction('Refresh', () => this._call('RefreshAsync'));
		this.menu.addAction('Settings…', () => this._call('ShowSettingsAsync', this._centerX()));
		this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
		this.menu.addAction('Quit', () => this._call('QuitAsync'));

		this._peek = new PeekCard();
		Main.layoutManager.addTopChrome(this._peek);
		this.connect('notify::hover', () => this._onHover());
		this.menu.connect('open-state-changed', (_menu, open) => {
			if (open)
				this._hidePeek();
		});
		this.connect('destroy', () => {
			this._cancelPeekTimer();
			this._stopWatchingPopover();
			Main.layoutManager.removeChrome(this._peek);
			this._peek.destroy();
		});
	}

	_onHover() {
		this._cancelPeekTimer();
		if (!this.hover) {
			// A click hides the peek until the pointer leaves the button.
			this._peekSuppressed = false;
			this._hidePeek();
			return;
		}
		if (this.menu.isOpen || this._peekSuppressed || this._popoverOpen)
			return;
		this._peekTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PEEK_DELAY_MS, () => {
			this._peekTimer = 0;
			this._peek.update(this._state);
			this._peek.showUnder(this);
			return GLib.SOURCE_REMOVE;
		});
	}

	_cancelPeekTimer() {
		if (this._peekTimer) {
			GLib.source_remove(this._peekTimer);
			this._peekTimer = 0;
		}
	}

	_hidePeek() {
		this._cancelPeekTimer();
		if (this._peek.visible)
			this._peek.hideNow();
	}

	vfunc_button_press_event(event) {
		switch (event.get_button()) {
		case Clutter.BUTTON_PRIMARY:
			this._peekSuppressed = true;
			this._hidePeek();
			this.menu.close();
			this._call('ToggleAsync', this._centerX());
			return Clutter.EVENT_STOP;
		case Clutter.BUTTON_SECONDARY:
			this._peekSuppressed = true;
			if (this._popoverOpen)
				this._call('HideAsync');
			this.menu.toggle();
			return Clutter.EVENT_STOP;
		case Clutter.BUTTON_MIDDLE:
			this._call('RefreshAsync');
			return Clutter.EVENT_STOP;
		default:
			return Clutter.EVENT_PROPAGATE;
		}
	}

	vfunc_touch_event(event) {
		if (event.type() === Clutter.EventType.TOUCH_BEGIN) {
			this._call('ToggleAsync', this._centerX());
			return Clutter.EVENT_STOP;
		}
		return Clutter.EVENT_PROPAGATE;
	}

	/**
	 * While the popover is open: no hover card (it shows the same data), and
	 * the shell gives the popover focus and closes it on any click outside.
	 * The app can't do either reliably itself: GNOME's focus-stealing
	 * prevention often refuses focus to a window opened right after a click
	 * in the top bar, and without focus the app never sees a click outside.
	 */
	setPopoverOpen(open) {
		this._popoverOpen = open;
		this._stopWatchingPopover();
		if (!open)
			return;
		this._hidePeek();
		this._captureId = global.stage.connect('captured-event', (_stage, event) => this._onStageEvent(event));
		// The window maps a moment after the signal: activate it once it's there.
		let tries = 0;
		this._focusTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
			const window = this._popoverWindow();
			if (window) {
				Main.activateWindow(window);
			} else if (++tries < 30) {
				return GLib.SOURCE_CONTINUE;
			}
			this._focusTimer = 0;
			return GLib.SOURCE_REMOVE;
		});
	}

	_stopWatchingPopover() {
		if (this._captureId) {
			global.stage.disconnect(this._captureId);
			this._captureId = 0;
		}
		if (this._focusTimer) {
			GLib.source_remove(this._focusTimer);
			this._focusTimer = 0;
		}
	}

	_popoverWindow() {
		return global.get_window_actors()
			.map(actor => actor.meta_window)
			.find(window => {
				const id = (window.get_wm_class() ?? window.get_gtk_application_id() ?? '').toLowerCase();
				return id.endsWith(POPOVER_CLASS) && window.showing_on_its_workspace();
			}) ?? null;
	}

	_onStageEvent(event) {
		const type = event.type();
		if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
			return Clutter.EVENT_PROPAGATE;
		const [x, y] = event.get_coords();
		const inside = (rx, ry, rw, rh) => x >= rx && x < rx + rw && y >= ry && y < ry + rh;
		// Our own button toggles the popover itself.
		const [bx, by] = this.get_transformed_position();
		const [bw, bh] = this.get_transformed_size();
		if (inside(bx, by, bw, bh))
			return Clutter.EVENT_PROPAGATE;
		const rect = this._popoverWindow()?.get_frame_rect();
		if (rect && inside(rect.x, rect.y, rect.width, rect.height))
			return Clutter.EVENT_PROPAGATE;
		this._call('HideAsync');
		return Clutter.EVENT_PROPAGATE;
	}

	setState(state) {
		this._state = state;
		this._label.text = state.label;
		this._ring.queue_repaint();
		if (this._peek.visible)
			this._peek.update(state);
	}

	_centerX() {
		const [x] = this.get_transformed_position();
		const [width] = this.get_transformed_size();
		return Math.round(x + width / 2);
	}

	_call(method, ...args) {
		this._proxy[method](...args).catch(error =>
			console.warn(`claude-usage-tray: ${method} failed: ${error.message}`));
	}

	_paintRing(area) {
		const cr = area.get_context();
		const [width, height] = area.get_surface_size();
		const size = Math.min(width, height);
		const lineWidth = size * 0.15;
		const radius = size / 2 - lineWidth / 2 - size * 0.06;
		const [cx, cy] = [width / 2, height / 2];

		cr.setLineCap(Cairo.LineCap.ROUND);
		cr.setLineWidth(lineWidth);
		cr.setSourceRGBA(1, 1, 1, 0.25);
		cr.arc(cx, cy, radius, 0, 2 * Math.PI);
		cr.stroke();

		const {percent, level} = this._state;
		if (percent !== null && percent > 0) {
			if (level === 'red') {
				cr.setSourceRGBA(...RED, 1);
			} else if (level === 'amber') {
				cr.setSourceRGBA(...AMBER, 1);
			} else {
				const gradient = new Cairo.LinearGradient(0, 0, width, height);
				gradient.addColorStopRGBA(0, ...TEAL, 1);
				gradient.addColorStopRGBA(1, ...CYAN, 1);
				cr.setSource(gradient);
			}
			const start = -Math.PI / 2;
			cr.arc(cx, cy, radius, start, start + 2 * Math.PI * Math.min(1, percent / 100));
			cr.stroke();
		}
		cr.$dispose();
	}
});

export default class ClaudeUsageTrayExtension extends Extension {
	enable() {
		this._watchId = Gio.bus_watch_name(
			Gio.BusType.SESSION, BUS_NAME, Gio.BusNameWatcherFlags.NONE,
			() => this._onAppAppeared(),
			() => this._removeButton(false));
	}

	disable() {
		if (this._watchId) {
			Gio.bus_unwatch_name(this._watchId);
			this._watchId = null;
		}
		this._removeButton(true);
	}

	_onAppAppeared() {
		if (this._proxy)
			return;
		new AppProxy(Gio.DBus.session, BUS_NAME, OBJECT_PATH, (proxy, error) => {
			if (error) {
				console.warn(`claude-usage-tray: could not reach the app: ${error.message}`);
				return;
			}
			if (!this._watchId || this._proxy)
				return; // disabled meanwhile, or already set up
			try {
				const button = new UsageButton(proxy);
				// Forget it if the shell destroys it first (e.g. while shutting down).
				button.connect('destroy', () => {
					if (this._button === button)
						this._button = null;
				});
				this._button = button;
				Main.panel.addToStatusArea(this.uuid, button, 0, 'right');
			} catch (buildError) {
				console.error(`claude-usage-tray: could not create the top-bar button: ${buildError}`);
				this._button?.destroy();
				this._button = null;
				return;
			}
			this._proxy = proxy;
			this._signalId = proxy.connectSignal('StateChanged', (_proxy, _sender, [json]) => this._applyState(json));
			this._popoverSignalId = proxy.connectSignal('PopoverChanged', (_proxy, _sender, [open]) =>
				this._button?.setPopoverOpen(open));
			proxy.GetStateAsync().then(([json]) => this._applyState(json)).catch(() => {});
			proxy.RegisterIndicatorAsync().catch(() => {});
		}, null, Gio.DBusProxyFlags.DO_NOT_AUTO_START);
	}

	_applyState(json) {
		try {
			this._button?.setState(JSON.parse(json));
		} catch (error) {
			console.warn(`claude-usage-tray: bad state: ${error.message}`);
		}
	}

	_removeButton(tellApp) {
		if (this._proxy) {
			if (tellApp)
				this._proxy.UnregisterIndicatorAsync().catch(() => {});
			if (this._signalId)
				this._proxy.disconnectSignal(this._signalId);
			if (this._popoverSignalId)
				this._proxy.disconnectSignal(this._popoverSignalId);
		}
		this._proxy = null;
		this._signalId = null;
		this._popoverSignalId = null;
		this._button?.destroy();
		this._button = null;
	}
}
