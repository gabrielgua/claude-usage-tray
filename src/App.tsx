import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BorderBeam, GridBackground, Meteors, Spotlight } from './components/Effects';
import { SettingsView } from './components/SettingsView';
import { UsageView } from './components/UsageView';
import * as api from './lib/api';
import type { Settings, Snapshot, View } from './lib/types';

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
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		api.getSnapshot().then(setSnapshot);
		api.getSettings().then(setSettings);
		const unlisteners = [
			api.onSnapshot((next) => {
				setSnapshot(next);
				setRefreshing(false);
			}),
			api.onShown((nextView) => {
				setView(nextView);
				setOpenCount((count) => count + 1);
				api.getSettings().then(setSettings);
			}),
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
		<div ref={rootRef} className="w-[364px] p-3">
			<motion.div
				key={openCount}
				className="relative overflow-hidden rounded-2xl border border-white/10 bg-black p-4 shadow-[0_0_0_1px_rgba(255,255,255,.03),0_24px_60px_-10px_rgba(34,211,238,.22)]"
				initial={{ opacity: 0, y: -10, filter: 'blur(4px)' }}
				animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
				transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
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
