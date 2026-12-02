import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BorderBeam, GridBackground, Meteors, Spotlight } from './components/Effects';
import { SettingsView } from './components/SettingsView';
import { UsageView } from './components/UsageView';
import * as api from './lib/api';
import type { Settings, Snapshot, View } from './lib/types';

/** Window width: the 340px card plus 14px each side for its shadow (popover.rs WIDTH). */
const WINDOW_WIDTH = 368;
const SIDE_MARGIN = 14;

const emptySnapshot: Snapshot = {
	status: 'loading',
	message: null,
	plan: null,
	session: null,
	week: null,
	extraUsage: null,
	tokens: { days: [] },
	updatedAt: null,
};

export function App() {
	const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
	const [settings, setSettings] = useState<Settings | null>(null);
	const [view, setView] = useState<View>('usage');
	const [refreshing, setRefreshing] = useState(false);
	// Bumped each time the popover opens, so the entrance animations replay.
	const [openCount, setOpenCount] = useState(0);
	// Where the button that opened the popover sits, so it grows out of it.
	const [originX, setOriginX] = useState(WINDOW_WIDTH - 48);
	const [closing, setClosing] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		api.getSnapshot().then(setSnapshot);
		api.getSettings().then(setSettings);
		const unlisteners = [
			api.onSnapshot((next) => {
				setSnapshot(next);
				setRefreshing(false);
			}),
			api.onShown(({ view: nextView, originX: nextOrigin }) => {
				setView(nextView);
				setOriginX(nextOrigin);
				setClosing(false);
				api.getSettings().then(setSettings);
				// requestAnimationFrame doesn't run while the window is hidden, so this
				// starts the opening animation on the first frame actually on screen.
				requestAnimationFrame(() => setOpenCount((count) => count + 1));
			}),
			api.onHiding(() => setClosing(true)),
		];
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') api.hidePopover();
		};
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
			unlisteners.forEach((promise) => promise.then((unlisten) => unlisten()));
		};
	}, []);

	// Keep the native window exactly as tall as the popover.
	useLayoutEffect(() => {
		const element = rootRef.current;
		if (!element) return;
		const observer = new ResizeObserver(() => api.setPopoverHeight(Math.ceil(element.getBoundingClientRect().height)));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	const refresh = useCallback(() => {
		setRefreshing(true);
		api.refreshNow().finally(() => {
			if (!api.inTauri) setTimeout(() => setRefreshing(false), 600);
		});
	}, []);

	const changeSettings = useCallback((next: Settings) => {
		setSettings(next);
		api.saveSettings(next);
	}, []);

	return (
		// The shadow must stay inside the window's transparent margin, or the
		// window edge clips it into a visible rectangle: it reaches at most
		// 14px to the sides, 26px down and 2px up (padding: 8px top, 28px bottom).
		<div ref={rootRef} className="px-3.5 pt-2 pb-7" style={{ width: WINDOW_WIDTH }}>
			<motion.div
				key={openCount}
				className="relative overflow-hidden rounded-2xl border border-white/10 bg-black p-4 shadow-[0_0_0_1px_rgba(255,255,255,.03),0_12px_28px_-14px_rgba(34,211,238,.35)]"
				style={{ transformOrigin: `${originX - SIDE_MARGIN}px 0px` }}
				initial={{ opacity: 0, scale: 0.86, y: -18 }}
				animate={closing ? { opacity: 0, scale: 0.96, y: -6 } : { opacity: 1, scale: 1, y: 0 }}
				transition={
					closing
						? { duration: 0.1, ease: 'easeIn' }
						: { type: 'spring', stiffness: 380, damping: 30, mass: 0.8, opacity: { duration: 0.15 } }
				}
			>
				<GridBackground />
				<Spotlight />
				<Meteors />
				<BorderBeam />
				<div className="relative">
					<AnimatePresence mode="wait" initial={false}>
						<motion.div
							key={view}
							initial={{ opacity: 0, x: view === 'settings' ? 16 : -16 }}
							animate={{ opacity: 1, x: 0 }}
							exit={{ opacity: 0, x: view === 'settings' ? -16 : 16 }}
							transition={{ duration: 0.18 }}
						>
							{view === 'settings' && settings ? (
								<SettingsView
									settings={settings}
									onChange={changeSettings}
									onBack={() => setView('usage')}
									onQuit={api.quitApp}
								/>
							) : (
								<UsageView
									snapshot={snapshot}
									refreshing={refreshing}
									onRefresh={refresh}
									onOpenSettings={() => setView('settings')}
								/>
							)}
						</motion.div>
					</AnimatePresence>
				</div>
			</motion.div>
		</div>
	);
}
