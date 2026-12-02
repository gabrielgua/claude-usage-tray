import type { Settings, Snapshot, TokenDay } from './types';

// Browser-only preview data. Pick a state with ?state=calm|amber|red|expired|offline.

function days(values: number[]): TokenDay[] {
	const today = new Date();
	return values.map((millions, index) => {
		const date = new Date(today);
		date.setDate(today.getDate() - (values.length - 1 - index));
		const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
		return { date: iso, tokens: Math.round(millions * 1_000_000), usd: millions * 1.33 };
	});
}

function inMinutes(minutes: number): string {
	return new Date(Date.now() + minutes * 60_000).toISOString();
}

export function mockSnapshot(): Snapshot {
	const state = new URLSearchParams(window.location.search).get('state') ?? 'calm';
	const session = { calm: 62, amber: 82, red: 96, expired: 62, offline: 62 }[state] ?? 62;
	const week = { calm: 31, amber: 31, red: 93, expired: 31, offline: 31 }[state] ?? 31;
	const resetIn = { calm: 108, amber: 42, red: 9 }[state] ?? 108;
	return {
		status: state === 'expired' ? 'expired' : state === 'offline' ? 'offline' : state === 'limited' ? 'limited' : 'ok',
		message: state === 'limited' ? 'Usage checks are rate-limited · retrying at 14:32' : null,
		plan: 'Team · Max 5x',
		session: { utilization: session, resetsAt: inMinutes(resetIn) },
		week: { utilization: week, resetsAt: inMinutes(60 * 24 * 5 + 230) },
		extraUsage: { enabled: false, usedCredits: null, monthlyLimit: null, currency: null },
		tokens: { days: days([2.9, 4.6, 1.3, 0.6, 3.8, 5.1, 4.2]) },
		updatedAt: new Date(Date.now() - 20_000).toISOString(),
	};
}

export const mockSettings: Settings = {
	notifications: true,
	notifyNinety: true,
	notifyLimit: true,
	notifyReset: true,
	launchAtLogin: true,
	refreshMinutes: 1,
};
