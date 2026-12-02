import { useMemo } from 'react';

// Background effects in the spirit of Aceternity UI (spotlight, grid, meteors)
// and Magic UI (border beam), written as small CSS-driven components.

export function GridBackground() {
	return <div className="grid-bg" aria-hidden />;
}

export function Spotlight() {
	return <div className="spotlight" aria-hidden />;
}

export function BorderBeam() {
	return <div className="border-beam" aria-hidden />;
}

export function Meteors({ count = 4 }: { count?: number }) {
	const meteors = useMemo(
		() =>
			Array.from({ length: count }, (_, index) => ({
				left: 180 + Math.round(Math.random() * 200),
				delay: (index * 1.3 + Math.random()).toFixed(2),
				duration: (3 + Math.random() * 3).toFixed(2),
			})),
		[count],
	);
	return (
		<>
			{meteors.map((meteor, index) => (
				<span
					key={index}
					className="meteor"
					aria-hidden
					style={{ left: meteor.left, animationDelay: `${meteor.delay}s`, animationDuration: `${meteor.duration}s` }}
				/>
			))}
		</>
	);
}

/** Card that lights up under the mouse (Aceternity "card spotlight"). */
export function GlowCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
	return (
		<div
			className={`relative rounded-xl border border-white/8 px-3 py-2.5 ${className}`}
			style={{
				background:
					'radial-gradient(160px circle at var(--mx, -200px) var(--my, -200px), color-mix(in srgb, var(--color-session-1) 16%, transparent), transparent 70%), rgba(255,255,255,.02)',
			}}
			onMouseMove={(event) => {
				const rect = event.currentTarget.getBoundingClientRect();
				event.currentTarget.style.setProperty('--mx', `${event.clientX - rect.left}px`);
				event.currentTarget.style.setProperty('--my', `${event.clientY - rect.top}px`);
			}}
			onMouseLeave={(event) => {
				event.currentTarget.style.setProperty('--mx', '-200px');
				event.currentTarget.style.setProperty('--my', '-200px');
			}}
		>
			{children}
		</div>
	);
}
