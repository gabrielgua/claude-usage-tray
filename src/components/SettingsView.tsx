import { motion } from 'motion/react';
import { cn } from '../lib/format';
import type { Settings } from '../lib/types';
import { GlowCard } from './Effects';
import { IconButton } from './UsageView';

interface Props {
	settings: Settings;
	onChange: (settings: Settings) => void;
	onBack: () => void;
	onQuit: () => void;
}

export function SettingsView({ settings, onChange, onBack, onQuit }: Props) {
	const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });

	return (
		<>
			<div className="flex items-center gap-1.5 text-[13px] font-semibold">
				<IconButton label="Back" onClick={onBack}>
					<svg
						viewBox="0 0 24 24"
						className="size-3.5"
						fill="none"
						stroke="currentColor"
						strokeWidth="2.2"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<path d="m15 18-6-6 6-6" />
					</svg>
				</IconButton>
				Settings
			</div>

			<GlowCard className="mt-3.5">
				<Row title="Notifications" hint="Desktop alerts for the session and the week">
					<Toggle on={settings.notifications} onChange={(value) => set('notifications', value)} />
				</Row>
				<div className={cn('mt-2.5 flex flex-col gap-2 pl-0.5', !settings.notifications && 'pointer-events-none opacity-40')}>
					<Check label="At 90% used" on={settings.notifyNinety} onChange={(value) => set('notifyNinety', value)} />
					<Check label="When a limit is reached" on={settings.notifyLimit} onChange={(value) => set('notifyLimit', value)} />
					<Check
						label="When you're back after a reset"
						on={settings.notifyReset}
						onChange={(value) => set('notifyReset', value)}
					/>
				</div>
			</GlowCard>

			<GlowCard className="mt-2.5">
				<Row title="Launch at login">
					<Toggle on={settings.launchAtLogin} onChange={(value) => set('launchAtLogin', value)} />
				</Row>
			</GlowCard>

			<GlowCard className="mt-2.5">
				<Row title="Refresh every">
					<div className="flex rounded-lg bg-white/5 p-0.5 text-[11px]">
						{([1, 2, 5] as const).map((minutes) => (
							<button
								key={minutes}
								type="button"
								onClick={() => set('refreshMinutes', minutes)}
								className={cn(
									'relative rounded-md px-2.5 py-1 transition',
									settings.refreshMinutes === minutes ? 'text-black' : 'text-muted hover:text-white',
								)}
							>
								{settings.refreshMinutes === minutes && (
									<motion.span
										layoutId="refresh-pill"
										className="from-session-1 to-session-2 absolute inset-0 rounded-md bg-gradient-to-r"
										transition={{ type: 'spring', stiffness: 400, damping: 30 }}
									/>
								)}
								<span className="relative font-medium">{minutes} min</span>
							</button>
						))}
					</div>
				</Row>
			</GlowCard>

			<div className="text-muted mt-3 flex items-center justify-between border-t border-white/8 pt-2.5 text-[11px]">
				<span>claude-usage-tray {__APP_VERSION__}</span>
				<button type="button" onClick={onQuit} className="hover:text-red transition">
					Quit
				</button>
			</div>
		</>
	);
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-3">
			<div>
				<div className="text-xs font-semibold">{title}</div>
				{hint && <div className="text-muted mt-0.5 text-[11px]">{hint}</div>}
			</div>
			{children}
		</div>
	);
}

function Toggle({ on, onChange }: { on: boolean; onChange: (value: boolean) => void }) {
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			onClick={() => onChange(!on)}
			className={cn(
				'relative h-5 w-9 shrink-0 rounded-full transition-colors',
				on ? 'from-session-1 to-session-2 bg-gradient-to-r shadow-[0_0_12px_rgba(45,212,191,.45)]' : 'bg-white/12',
			)}
		>
			<motion.span
				className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow"
				animate={{ x: on ? 16 : 0 }}
				transition={{ type: 'spring', stiffness: 500, damping: 32 }}
			/>
		</button>
	);
}

function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (value: boolean) => void }) {
	return (
		<button type="button" onClick={() => onChange(!on)} className="flex items-center gap-2 text-left text-xs">
			<span
				className={cn(
					'grid size-4 place-items-center rounded border transition',
					on ? 'border-session-1 bg-session-1/20 text-session-1' : 'border-white/20',
				)}
			>
				{on && (
					<svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
						<path d="m5 12 5 5 9-10" />
					</svg>
				)}
			</span>
			<span className={on ? 'text-white' : 'text-muted'}>{label}</span>
		</button>
	);
}
