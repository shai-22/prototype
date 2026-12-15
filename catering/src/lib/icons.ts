const paths = {
	bag: '<path d="M6 8h12l1.2 12H4.8L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
	'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
	'arrow-up-right': '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
	'arrow-left': '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	minus: '<path d="M5 12h14"/>',
	x: '<path d="m6 6 12 12M18 6 6 18"/>',
	check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
	calendar:
		'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
	truck:
		'<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
	store:
		'<path d="M4 10 5.5 5h13L20 10"/><path d="M5 10v10h14V10"/><path d="M9.5 20v-5.5h5V20"/><path d="M4 10a2.6 2.6 0 0 0 5.3 0 2.6 2.6 0 0 0 5.4 0 2.6 2.6 0 0 0 5.3 0"/>',
	search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
	'chevron-down': '<path d="m6 9 6 6 6-6"/>',
	'chevron-right': '<path d="m9 6 6 6-6 6"/>',
	leaf: '<path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15"/><path d="M5 19c2-5 5-8 10-10"/>',
	sparkle:
		'<path d="m12 3 1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3Z"/><path d="m19 16 .7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z"/>',
	star: '<path fill="currentColor" stroke="none" d="m12 2.6 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8L12 2.6Z"/>',
	users:
		'<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 6.8"/><path d="M17 14c2.3.6 4 2.6 4 5"/>',
	receipt:
		'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
	book: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1V5Z"/><path d="M12 6v14"/>',
	box: '<path d="m21 8-9-5-9 5 9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
	list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
	basket:
		'<path d="M5 9h14l-1.5 11h-11L5 9Z"/><path d="m8 9 2-5M16 9l-2-5"/><path d="M9.5 13v3.5M14.5 13v3.5"/>',
	alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.5h.01"/>',
	trash:
		'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
	printer:
		'<path d="M6 9V3h12v6"/><path d="M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>',
	refresh:
		'<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 8.2A7 7 0 0 1 19 11"/><path d="M17.9 15.8A7 7 0 0 1 5 13"/>',
	trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
	grid:
		'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
	chef: '<path d="M7 14a5 5 0 1 1 3-9 5 5 0 0 1 8 2 4 4 0 0 1-2 7H7Z"/><path d="M7 14v5h10v-5"/><path d="M9 19v2h6v-2"/>',
	flame:
		'<path d="M12 22c4 0 7-2.7 7-6.5 0-3-2-5-3.5-6.5C14 7.5 13 5 13 3c-2 2-3 4-3 6-1.5-.5-2.2-1.5-2.5-2.5C6 8.5 5 10.8 5 13.5 5 19 8 22 12 22Z"/>',
	phone:
		'<path d="M5 3h4l2 5-2.5 1.5a13 13 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2Z"/>',
	mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
	pin: '<path d="M12 21s7-5.8 7-11.5a7 7 0 1 0-14 0C5 15.2 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
	info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
	edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
	sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h7M15 18h5"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="18" r="2"/>',
	'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16 9.5"/>',
	minus_circle: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
	'trending-up': '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
	'circle': '<circle cx="12" cy="12" r="9"/>',
	'clock-arrow': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
} as const;

export type IconName = keyof typeof paths;

export function icon(name: IconName, size = 18, className = ''): string {
	const body = paths[name] ?? '';
	return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
