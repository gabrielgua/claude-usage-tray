import { animate, motion } from 'motion/react';
import { useEffect, useId, useState } from 'react';
import { dayLabel, formatTokens, formatUsd, levelOf, type Level } from '../lib/format';
import type { TokenDay } from '../lib/types';

const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 0.9 } as const;

const levelColor: Record<Level, string | null> = { calm: null, amber: 'var(--color-amber)', red: 'var(--color-red)' };

/** Number that counts up from 0 when it mounts or changes. */
export function CountUp({ value, decimals = 0 }: { value: number; decimals?: number }) {
	const [shown, setShown] = useState(0);
	useEffect(() => {
		const controls = animate(0, value, { duration: 1, ease: [0.22, 1, 0.36, 1], onUpdate: setShown });
		return () => controls.stop();
	}, [value]);
	return <>{shown.toFixed(decimals)}</>;
}

/** The glowing session bar under the big number. */
export function GlowBar({ percent }: { percent: number }) {
	const warn = levelColor[levelOf(percent)];
	return (
		<div className="relative mt-3 mb-1 h-2 rounded-full bg-white/6">
			<motion.div
				className="absolute inset-y-0 left-0 rounded-full"
				style={{
					background: warn ?? 'linear-gradient(90deg, var(--color-session-1), var(--color-session-2))',
					boxShadow: `0 0 14px ${warn ?? 'rgba(45,212,191,.6)'}`,
				}}
				initial={{ width: 0 }}
				animate={{ width: `${Math.min(100, percent)}%` }}
				transition={{ ...spring, delay: 0.15 }}
			/>
		</div>
	);
}

/** Small violet ring for the weekly limit. */
export function WeekRing({ percent, size = 78, stroke = 8 }: { percent: number; size?: number; stroke?: number }) {
	const id = useId();
	const radius = size / 2 - stroke / 2 - 2;
	const circumference = 2 * Math.PI * radius;
	const warn = levelColor[levelOf(percent)];
	const center = size / 2;
	return (
		<svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
			<defs>
				<linearGradient id={`${id}-arc`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="var(--color-week-1)" />
					<stop offset="1" stopColor="var(--color-week-2)" />
				</linearGradient>
				<linearGradient id={`${id}-text`} x1="0" y1="0" x2="0" y2="1">
					<stop offset=".2" stopColor="#fff" />
					<stop offset="1" stopColor="#8a8a8a" />
				</linearGradient>
			</defs>
			<circle cx={center} cy={center} r={radius} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth={stroke} />
			<motion.circle
				cx={center}
				cy={center}
				r={radius}
				fill="none"
				stroke={warn ?? `url(#${id}-arc)`}
				strokeWidth={stroke}
				strokeLinecap="round"
				strokeDasharray={circumference}
				transform={`rotate(-90 ${center} ${center})`}
				style={{ filter: `drop-shadow(0 0 6px ${warn ?? 'rgba(192,132,252,.7)'})` }}
				initial={{ strokeDashoffset: circumference }}
				animate={{ strokeDashoffset: circumference * (1 - Math.min(100, percent) / 100) }}
				transition={{ ...spring, delay: 0.25 }}
			/>
			<text
				x={center}
				y={center + 4}
				textAnchor="middle"
				fontSize={size * 0.24}
				fontWeight={800}
				fill={`url(#${id}-text)`}
				className="num"
			>
				{Math.round(percent)}%
			</text>
			<text x={center} y={center + 16} textAnchor="middle" fontSize={10} fill="var(--color-muted)">
				week
			</text>
		</svg>
	);
}

/** Last 7 days of tokens; hovering a bar shows that day's numbers. */
export function Sparkline({ days }: { days: TokenDay[] }) {
	const [hovered, setHovered] = useState<number | null>(null);
	const max = Math.max(1, ...days.map((day) => day.tokens));
	const active = hovered === null ? null : days[hovered];
	return (
		<div className="relative mt-2">
			<div className="flex h-[34px] items-end gap-1" onMouseLeave={() => setHovered(null)}>
				{days.map((day, index) => {
					const today = index === days.length - 1;
					return (
						<motion.i
							key={day.date}
							className="block flex-1 origin-bottom rounded-t-[3px] rounded-b-[1px]"
							style={{
								height: `${Math.max(6, (day.tokens / max) * 100)}%`,
								background: 'linear-gradient(var(--color-session-1), color-mix(in srgb, var(--color-session-1) 10%, transparent))',
								opacity: today || hovered === index ? 1 : 0.5,
								boxShadow: today ? '0 0 10px rgba(45,212,191,.6)' : undefined,
							}}
							initial={{ scaleY: 0 }}
							animate={{ scaleY: 1 }}
							transition={{ ...spring, delay: 0.3 + index * 0.04 }}
							onMouseEnter={() => setHovered(index)}
						/>
					);
				})}
			</div>
			{active && (
				<div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 rounded-md bg-black/90 px-2 py-0.5 text-[11px] whitespace-nowrap ring-1 ring-white/10">
					{dayLabel(active.date)} · {formatTokens(active.tokens)} tokens · ≈ {formatUsd(active.usd)}
				</div>
			)}
		</div>
	);
}
