import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
	return twMerge(clsx(inputs));
}

export type Level = 'calm' | 'amber' | 'red';

/** Warning level for a percent used: amber from 75%, red from 90%. */
export function levelOf(percent: number): Level {
	if (percent >= 90) return 'red';
	if (percent >= 75) return 'amber';
	return 'calm';
}

export function formatTokens(count: number): string {
	if (count < 1_000) return String(count);
	if (count < 1_000_000) return `${Math.round(count / 1_000)}k`;
	return `${(count / 1_000_000).toFixed(1)}M`;
}

export function formatUsd(amount: number): string {
	return amount >= 100 ? `$${Math.round(amount)}` : `$${amount.toFixed(2)}`;
}

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

/** "12:00" today, "Tue 16:00" within a week, "Tue Dec 8, 16:00" with `withDate`. */
export function formatResetTime(iso: string, withDate = false): string {
	const date = new Date(iso);
	const now = new Date();
	const sameDay = date.toDateString() === now.toDateString();
	if (sameDay && !withDate) return time.format(date);
	if (withDate) return `${weekday.format(date)} ${monthDay.format(date)}, ${time.format(date)}`;
	return `${weekday.format(date)} ${time.format(date)}`;
}

/** "1h 48m", "42m", "2d 5h", or "now". */
export function formatCountdown(iso: string): string {
	const minutes = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
	if (minutes < 1) return 'now';
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ${minutes % 60}m`;
	return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** "just now", "20s ago", "3m ago", "2h ago". */
export function formatAgo(iso: string): string {
	const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
	if (seconds < 5) return 'just now';
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	return `${Math.round(minutes / 60)}h ago`;
}

export function dayLabel(isoDate: string): string {
	const [year, month, day] = isoDate.split('-').map(Number);
	const date = new Date(year, month - 1, day);
	return date.toDateString() === new Date().toDateString() ? 'Today' : weekday.format(date);
}
