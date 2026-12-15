import type { Unit } from './types';

export function money(value: number, forceCents = false): string {
	const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
	const hasCents = Math.abs(rounded % 1) > 0.0001;
	return rounded.toLocaleString('en-US', {
		style: 'currency',
		currency: 'USD',
		minimumFractionDigits: forceCents || hasCents ? 2 : 0,
		maximumFractionDigits: 2,
	});
}

export function num(value: number, maxDecimals = 2): string {
	return value.toLocaleString('en-US', {
		maximumFractionDigits: maxDecimals,
		minimumFractionDigits: 0,
	});
}

/** Format a measured quantity with its unit, e.g. "7.56 kg" or "180 g". */
export function qty(value: number, unit: Unit | string): string {
	const decimals = unit === 'pcs' ? 2 : unit === 'g' || unit === 'ml' ? 1 : 2;
	return `${num(value, decimals)} ${unit}`;
}

export function parseLocalDate(date: string, time = '12:00'): Date {
	return new Date(`${date}T${time.length === 5 ? time : '12:00'}:00`);
}

export function formatDateShort(date: string): string {
	if (!date) return '—';
	return parseLocalDate(date).toLocaleDateString('en-US', {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
	});
}

export function formatDateLong(date: string): string {
	if (!date) return '—';
	return parseLocalDate(date).toLocaleDateString('en-US', {
		weekday: 'long',
		month: 'long',
		day: 'numeric',
		year: 'numeric',
	});
}

export function formatDateMonthDay(date: string): { month: string; day: string; weekday: string } {
	const d = parseLocalDate(date);
	return {
		month: d.toLocaleDateString('en-US', { month: 'short' }),
		day: d.toLocaleDateString('en-US', { day: 'numeric' }),
		weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
	};
}

export function formatTime(time: string): string {
	if (!time) return '—';
	const [h, m] = time.split(':').map(Number);
	const suffix = h >= 12 ? 'PM' : 'AM';
	const hour = h % 12 || 12;
	return `${hour}:${String(m ?? 0).padStart(2, '0')} ${suffix}`;
}

export function relativeTime(iso: string, now = Date.now()): string {
	const diff = now - new Date(iso).getTime();
	const mins = Math.round(diff / 60000);
	if (mins < 1) return 'just now';
	if (mins < 60) return `${mins}m ago`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.round(hours / 24);
	if (days === 1) return 'yesterday';
	if (days < 7) return `${days}d ago`;
	return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function todayISO(offsetDays = 0): string {
	const d = new Date();
	d.setHours(12, 0, 0, 0);
	d.setDate(d.getDate() + offsetDays);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysUntil(date: string): number {
	const target = parseLocalDate(date);
	const today = new Date();
	today.setHours(0, 0, 0, 0);
	target.setHours(0, 0, 0, 0);
	return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function countdownLabel(date: string): string {
	const days = daysUntil(date);
	if (days < 0) return `${Math.abs(days)}d ago`;
	if (days === 0) return 'Today';
	if (days === 1) return 'Tomorrow';
	return `In ${days} days`;
}

export function initials(name: string): string {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase() ?? '')
		.join('');
}

export function titleCase(value: string): string {
	return value.replace(/\b\w/g, (c) => c.toUpperCase());
}
