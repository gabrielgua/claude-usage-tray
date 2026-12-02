// Mirrors the structs the Rust side serialises (serde, camelCase).

export interface Limit {
	/** Percent used, 0 to 100. */
	utilization: number;
	/** ISO timestamp of the next reset, or null when the window has not started. */
	resetsAt: string | null;
}

export interface ExtraUsage {
	enabled: boolean;
	usedCredits: number | null;
	monthlyLimit: number | null;
	currency: string | null;
}

export interface TokenDay {
	/** Local date, YYYY-MM-DD. */
	date: string;
	tokens: number;
	usd: number;
}

export interface TokenStats {
	/** Last 7 local days, oldest first; the last entry is today. */
	days: TokenDay[];
}

export type Status = 'loading' | 'ok' | 'expired' | 'offline' | 'limited' | 'error';

export interface Snapshot {
	status: Status;
	message: string | null;
	plan: string | null;
	session: Limit | null;
	week: Limit | null;
	extraUsage: ExtraUsage | null;
	tokens: TokenStats;
	/** When the limits were last fetched successfully (ISO), or null. */
	updatedAt: string | null;
}

export interface Settings {
	notifications: boolean;
	notifyNinety: boolean;
	notifyLimit: boolean;
	notifyReset: boolean;
	launchAtLogin: boolean;
	refreshMinutes: 1 | 2 | 5;
}

export type View = 'usage' | 'settings';
