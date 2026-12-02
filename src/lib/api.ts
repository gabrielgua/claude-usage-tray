import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { mockSettings, mockSnapshot } from './mock';
import type { Settings, Snapshot, View } from './types';

// Thin wrapper over the Rust commands. Outside Tauri (plain `npm run dev` in a
// browser) it serves mock data so the UI can be worked on without the backend.

export const inTauri = '__TAURI_INTERNALS__' in window;

let browserSettings = { ...mockSettings };

export async function getSnapshot(): Promise<Snapshot> {
	return inTauri ? invoke<Snapshot>('get_snapshot') : mockSnapshot();
}

export async function refreshNow(): Promise<void> {
	if (inTauri) await invoke('refresh_now');
}

export async function getSettings(): Promise<Settings> {
	return inTauri ? invoke<Settings>('get_settings') : { ...browserSettings };
}

export async function saveSettings(settings: Settings): Promise<void> {
	if (inTauri) await invoke('save_settings', { settings });
	else browserSettings = { ...settings };
}

export async function hidePopover(): Promise<void> {
	if (inTauri) await invoke('hide_popover');
}

export async function setPopoverHeight(height: number): Promise<void> {
	if (inTauri) await invoke('set_popover_height', { height });
}

export async function quitApp(): Promise<void> {
	if (inTauri) await invoke('quit_app');
}

export async function onSnapshot(handler: (snapshot: Snapshot) => void): Promise<UnlistenFn> {
	if (!inTauri) return () => {};
	return listen<Snapshot>('snapshot', (event) => handler(event.payload));
}

export interface Shown {
	view: View;
	/** x of the button that opened the popover, inside the window (px). */
	originX: number;
}

/** Fired by Rust just before the window hides; the page fades out. */
export async function onHiding(handler: () => void): Promise<UnlistenFn> {
	if (!inTauri) return () => {};
	return listen('popover-hiding', () => handler());
}

/** Fired by Rust each time the popover is shown. */
export async function onShown(handler: (shown: Shown) => void): Promise<UnlistenFn> {
	if (!inTauri) return () => {};
	return listen<Shown>('popover-shown', (event) => handler(event.payload));
}
