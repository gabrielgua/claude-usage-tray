import { useEffect, useState } from 'react';
import { cn, formatAgo, formatCountdown, formatResetTime, formatTokens, formatUsd, levelOf } from '../lib/format';
import type { Snapshot } from '../lib/types';
import { GlowCard } from './Effects';
import { CountUp, GlowBar, Sparkline, WeekRing } from './Meters';

interface Props {
	snapshot: Snapshot;
	refreshing: boolean;
	onRefresh: () => void;
	onOpenSettings: () => void;
}

/** Re-renders every 15s so countdowns and "updated ago" stay current. */
function useTicker(intervalMs = 15_000) {
	const [, setTick] = useState(0);
	useEffect(() => {
		const id = setInterval(() => setTick((tick) => tick + 1), intervalMs);
		return () => clearInterval(id);
	}, [intervalMs]);
}

const leftColor = { calm: 'text-left', amber: 'text-amber', red: 'text-red' } as const;

export function UsageView({ snapshot, refreshing, onRefresh, onOpenSettings }: Props) {
	useTicker();
	const { session, week, tokens } = snapshot;
	const today = tokens.days.at(-1);
	const sessionLevel = session ? levelOf(session.utilization) : 'calm';

	return (
		<>
			<Header plan={snapshot.plan} refreshing={refreshing} onRefresh={onRefresh} onOpenSettings={onOpenSettings} />
			<StatusLine snapshot={snapshot} />

			{session ? (
				<>
					<div className="mt-3.5 flex items-center justify-between">
						<div>
							<div className="gradient-number num text-[52px] leading-[0.9] font-extrabold tracking-[-2px]">
								<CountUp value={session.utilization} />%
							</div>
							<div className="text-muted mt-1.5 text-xs">used in this 5-hour session</div>
						</div>
						{week && (
							<div className="flex flex-col items-center gap-0.5">
								<WeekRing percent={week.utilization} />
								{week.resetsAt && (
									<small className="text-muted text-[11px]">resets {formatResetTime(week.resetsAt)}</small>
								)}
							</div>
						)}
					</div>
					<GlowBar percent={session.utilization} />
					<div className="flex items-baseline justify-between text-xs">
						<span className={cn('font-medium', leftColor[sessionLevel])}>
							{Math.max(0, Math.round(100 - session.utilization))}% left
						</span>
						{session.resetsAt ? (
							<span className="text-muted">
								Resets at <b className="font-semibold text-white">{formatResetTime(session.resetsAt)}</b> · in{' '}
								{formatCountdown(session.resetsAt)}
							</span>
						) : (
							<span className="text-muted">Window starts with your next message</span>
						)}
					</div>
				</>
			) : (
				<div className="text-muted my-8 text-center text-sm">
					{snapshot.status === 'loading' ? 'Loading usage…' : 'No usage data yet'}
				</div>
			)}

			{today && (
				<GlowCard className="mt-3">
					<div className="flex items-baseline justify-between text-xs">
						<span className="font-semibold">Tokens today</span>
						<span className="num text-[13px] font-semibold">{formatTokens(today.tokens)}</span>
					</div>
					<Sparkline days={tokens.days} />
					<div className="mt-2 flex items-baseline justify-between border-t border-dashed border-white/8 pt-2 text-xs">
						<span className="text-muted">API-equivalent value</span>
						<b className="text-left num text-sm">≈ {formatUsd(today.usd)}</b>
					</div>
				</GlowCard>
			)}

			<div className="text-muted mt-3 flex justify-between border-t border-white/8 pt-2.5 text-[11px]">
				<span>{snapshot.updatedAt ? `Updated ${formatAgo(snapshot.updatedAt)}` : 'Not updated yet'}</span>
				<span>{extraUsageLabel(snapshot)}</span>
			</div>
		</>
	);
}

function extraUsageLabel(snapshot: Snapshot): string {
	const extra = snapshot.extraUsage;
	if (!extra?.enabled) return 'Extra usage off';
	if (extra.usedCredits != null && extra.monthlyLimit != null) {
		return `Extra usage ${formatUsd(extra.usedCredits)} of ${formatUsd(extra.monthlyLimit)}`;
	}
	return 'Extra usage on';
}

function StatusLine({ snapshot }: { snapshot: Snapshot }) {
	const text =
		snapshot.status === 'expired'
			? 'Login token expired · open Claude Code to refresh'
			: snapshot.status === 'offline'
				? "Couldn't reach Anthropic · showing last data"
				: snapshot.status === 'error' || snapshot.status === 'limited'
					? (snapshot.message ?? 'Something went wrong')
					: null;
	if (!text) return null;
	return (
		<div className="mt-3 rounded-lg border border-amber/25 bg-amber/8 px-2.5 py-1.5 text-[11px] text-amber">{text}</div>
	);
}

function Header({
	plan,
	refreshing,
	onRefresh,
	onOpenSettings,
}: {
	plan: string | null;
	refreshing: boolean;
	onRefresh: () => void;
	onOpenSettings: () => void;
}) {
	return (
		<div className="flex items-center gap-2 text-[13px] font-semibold">
			Claude usage
			{plan && (
				<span className="border-session-1/40 text-left bg-session-1/10 rounded-full border px-2 py-px text-[11px] font-medium">
					{plan}
				</span>
			)}
			<span className="ml-auto flex items-center gap-1">
				<IconButton label="Refresh" onClick={onRefresh}>
					<svg
						viewBox="0 0 24 24"
						className={cn('size-3.5', refreshing && 'animate-spin')}
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<path d="M21 12a9 9 0 1 1-2.64-6.36" />
						<path d="M21 3v6h-6" />
					</svg>
				</IconButton>
				<IconButton label="Settings" onClick={onOpenSettings}>
					<svg
						viewBox="0 0 24 24"
						className="size-3.5"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<circle cx="12" cy="12" r="3" />
						<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
					</svg>
				</IconButton>
			</span>
		</div>
	);
}

export function IconButton({
	label,
	onClick,
	children,
}: {
	label: string;
	onClick: () => void;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			title={label}
			aria-label={label}
			onClick={onClick}
			className="grid size-6 place-items-center rounded-md text-white/55 transition hover:bg-white/8 hover:text-white"
		>
			{children}
		</button>
	);
}
