import {
	expiringBatches,
	fmtDate,
	invoiceBalance,
	lowStockProducts,
	overdueCustomers,
	overdueDays,
	peso,
	resetDemoData,
	type AppState,
} from './store';
import { getValidSession, logout, touchSession } from './auth';
import { appPath } from './routes';

export function icon(name: string, cls = ''): string {
	return `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

let uiBound = false;

function ensureToastRoot(): HTMLElement {
	let root = document.getElementById('toast-root');
	if (!root) {
		root = document.createElement('div');
		root.id = 'toast-root';
		root.className = 'toast-root';
		root.setAttribute('aria-live', 'polite');
		document.body.appendChild(root);
	}
	return root;
}

function ensureModalRoot(): HTMLElement {
	let root = document.getElementById('modal-root');
	if (!root) {
		root = document.createElement('div');
		root.id = 'modal-root';
		root.className = 'modal-root';
		root.hidden = true;
		document.body.appendChild(root);
	}
	return root;
}

function bindUI(): void {
	if (uiBound) return;
	uiBound = true;
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			if (document.body.classList.contains('modal-open')) closeModal();
			document.querySelectorAll<HTMLElement>('.popover').forEach((p) => closePopover(p.id));
		}
	});
	document.addEventListener('click', (e) => {
		const target = e.target as HTMLElement;
		if (target.closest('[data-modal-close]')) {
			closeModal();
			return;
		}
		if (!target.closest('[data-bell]') && !target.closest('#bell-pop')) closePopover('bell-pop');
		if (!target.closest('[data-menu-toggle]') && !target.closest('#sidebar') && !target.closest('.sidebar-scrim')) {
			document.body.classList.remove('nav-open');
		}
	});
}

export function toast(message: string, tone: 'success' | 'info' | 'warn' | 'error' = 'success'): void {
	bindUI();
	const root = ensureToastRoot();
	const el = document.createElement('div');
	el.className = `toast toast-${tone}`;
	const ico = tone === 'success' ? 'check' : tone === 'error' ? 'alert' : tone === 'warn' ? 'alert' : 'info';
	el.innerHTML = `<span class="toast-icon">${icon(ico)}</span><span>${message}</span>`;
	el.addEventListener('click', () => el.remove());
	root.appendChild(el);
	window.setTimeout(() => {
		el.classList.add('toast-out');
		window.setTimeout(() => el.remove(), 260);
	}, 3800);
}

export function openModal(html: string, opts: { className?: string; label?: string } = {}): void {
	bindUI();
	const root = ensureModalRoot();
	root.innerHTML = `<div class="modal-backdrop" data-modal-close></div>
		<div class="modal-panel ${opts.className ?? ''}" role="dialog" aria-modal="true" aria-label="${opts.label ?? 'Dialog'}">
			<button class="modal-x no-print" type="button" data-modal-close aria-label="Close dialog">${icon('x')}</button>
			${html}
		</div>`;
	root.hidden = false;
	document.body.classList.add('modal-open');
	const panel = root.querySelector('.modal-panel') as HTMLElement | null;
	if (panel) {
		panel.scrollTop = 0;
		const focusable = panel.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), select, textarea, button:not([data-modal-close])');
		window.setTimeout(() => focusable?.focus(), 40);
	}
}

export function closeModal(): void {
	const root = document.getElementById('modal-root');
	if (!root || root.hidden) return;
	root.hidden = true;
	root.innerHTML = '';
	document.body.classList.remove('modal-open');
}

export function closePopover(id: string): void {
	const el = document.getElementById(id);
	if (el) el.hidden = true;
	const trigger = document.querySelector<HTMLElement>(`[data-popover="${id}"]`);
	if (trigger) trigger.setAttribute('aria-expanded', 'false');
}

export function togglePopover(id: string): void {
	const el = document.getElementById(id);
	if (!el) return;
	const willOpen = el.hidden;
	document.querySelectorAll<HTMLElement>('.popover').forEach((p) => (p.hidden = true));
	el.hidden = !willOpen;
	const trigger = document.querySelector<HTMLElement>(`[data-popover="${id}"]`);
	if (trigger) trigger.setAttribute('aria-expanded', String(willOpen));
}

export function openConfirm(opts: { title: string; message: string; confirmLabel?: string; cancelLabel?: string; tone?: 'danger' | 'primary'; onConfirm: () => void }): void {
	const actionId = 'confirm-action-' + Math.random().toString(36).slice(2, 8);
	openModal(
		`<div class="modal-head"><div><p class="eyebrow">Please confirm</p><h2>${opts.title}</h2></div></div>
		<div class="modal-body"><p class="modal-lead">${opts.message}</p></div>
		<div class="modal-foot">
			<button class="btn btn-ghost" type="button" data-modal-close>${opts.cancelLabel ?? 'Cancel'}</button>
			<button class="btn ${opts.tone === 'danger' ? 'btn-danger' : 'btn-primary'}" type="button" id="${actionId}">${opts.confirmLabel ?? 'Confirm'}</button>
		</div>`,
		{ label: opts.title, className: 'modal-sm' },
	);
	document.getElementById(actionId)?.addEventListener('click', () => {
		closeModal();
		opts.onConfirm();
	});
}

/* ------------------------------------------------------------------ */
/* App shell: sidebar badges, notification bell, mobile nav, reset     */
/* ------------------------------------------------------------------ */

interface ShellAlert {
	icon: string;
	tone: string;
	title: string;
	sub: string;
	href: string;
}

function buildAlerts(state: AppState): ShellAlert[] {
	const alerts: ShellAlert[] = [];
	for (const p of lowStockProducts(state).slice(0, 3)) {
		const left = p.kind === 'dual' ? `${p.sacks} sacks + ${p.looseKg} kg loose` : `${p.stock} ${p.unitLabel}s`;
		alerts.push({ icon: 'box', tone: 'warn', title: `Low stock · ${p.shortName}`, sub: `${left} left — reorder point is ${p.reorderPoint}${p.kind === 'dual' ? ' kg' : ''}`, href: appPath('/inventory') });
	}
	for (const b of expiringBatches(state, 30).slice(0, 2)) {
		alerts.push({ icon: 'clock', tone: 'danger', title: `Expiring · ${b.product.shortName}`, sub: `Lot ${b.batch.lot} — ${b.batch.qty} ${b.product.unitLabel}${b.batch.qty === 1 ? '' : 's'}, ${b.label.toLowerCase()}`, href: appPath('/inventory?tab=expiry') });
	}
	for (const c of overdueCustomers(state).slice(0, 2)) {
		const overdue = state.invoices
			.filter((i) => i.customerId === c.id && invoiceBalance(i) > 0 && overdueDays(i, state.demoDate) > 0)
			.reduce((s, i) => s + invoiceBalance(i), 0);
		alerts.push({ icon: 'book', tone: 'danger', title: `Overdue utang · ${c.name}`, sub: `${peso(overdue)} past due`, href: appPath(`/credit?customer=${c.id}`) });
	}
	for (const po of state.purchaseOrders.filter((x) => x.status !== 'Received').slice(0, 2)) {
		alerts.push({ icon: 'truck', tone: 'info', title: `${po.id} · ${po.status}`, sub: `Expected ${fmtDate(po.expectedDate)}`, href: appPath('/procurement') });
	}
	for (const d of state.deliveries.filter((x) => x.status === 'Out for delivery').slice(0, 2)) {
		const c = state.customers.find((x) => x.id === d.customerId);
		alerts.push({ icon: 'route', tone: 'info', title: `On the road · ${d.id}`, sub: `${c?.name ?? 'Customer'} · ${d.driver}`, href: appPath('/dispatch') });
	}
	return alerts;
}

function initialsOf(name: string, fallback: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (!words.length) return fallback;
	return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function storeInitialsOf(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (!words.length) return 'ST';
	if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
	return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function shiftLabel(): string {
	const h = new Date().getHours();
	return h < 12 ? 'Morning shift' : h < 18 ? 'Afternoon shift' : 'Evening shift';
}

/** Keep the sidebar, topbar and profile chip in sync with the editable store profile. */
function updateChrome(state: AppState): void {
	const s = state.settings;
	const setText = (selector: string, text: string) => {
		document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
			el.textContent = text;
		});
	};
	setText('[data-store-name]', s.storeName || 'My Poultry Supply');
	setText('[data-store-short]', s.shortName || s.storeName || 'My Poultry');
	setText('[data-store-location]', s.location || s.address || 'Set up your store profile');
	setText('[data-store-avatar]', storeInitialsOf(s.shortName || s.storeName));
	setText('[data-owner-name]', s.owner || 'Store Owner');
	setText('[data-owner-initials]', initialsOf(s.owner, 'OW'));
	setText('[data-shift-line]', `${shiftLabel()} · ${s.cashier || s.owner || 'Owner'}`);
}

export function updateShell(state: AppState): void {
	updateChrome(state);
	const low = lowStockProducts(state).length;
	const overdue = overdueCustomers(state).length;
	const openPo = state.purchaseOrders.filter((p) => p.status !== 'Received').length;
	const out = state.deliveries.filter((d) => d.status === 'Out for delivery').length;
	const badges: Record<string, number> = { inventory: low, credit: overdue, procurement: openPo, dispatch: out };
	document.querySelectorAll<HTMLElement>('[data-badge]').forEach((el) => {
		const n = badges[el.dataset.badge ?? ''] ?? 0;
		el.textContent = String(n);
		el.hidden = n === 0;
	});
	document.querySelectorAll<HTMLElement>('[data-today-label]').forEach((el) => {
		el.textContent = fmtDate(state.demoDate, { weekday: true });
	});
	const alerts = buildAlerts(state);
	const countEl = document.querySelector<HTMLElement>('[data-bell-count]');
	if (countEl) {
		countEl.textContent = String(alerts.length);
		countEl.hidden = alerts.length === 0;
	}
	const list = document.getElementById('bell-list');
	if (list) {
		list.innerHTML = alerts.length
			? alerts.map((a) => `<a class="bell-item" href="${a.href}">
					<span class="bell-ico tone-${a.tone}">${icon(a.icon)}</span>
					<span><strong>${a.title}</strong><small>${a.sub}</small></span>
				</a>`).join('')
			: `<div class="empty-mini">${icon('check')}<span>All clear — nothing needs attention right now.</span></div>`;
	}
}

let sessionWatchStarted = false;

function startSessionWatch(): void {
	if (sessionWatchStarted) return;
	sessionWatchStarted = true;
	const bump = () => touchSession();
	for (const evt of ['click', 'keydown', 'pointerdown', 'scroll']) {
		window.addEventListener(evt, bump, { passive: true });
	}
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') touchSession();
	});
	window.setInterval(() => {
		if (!getValidSession()) {
			logout();
			const next = window.location.pathname + window.location.search;
			window.location.replace(appPath(`/login?reason=expired&next=${encodeURIComponent(next)}`));
		}
	}, 15_000);
}

export function initShell(state: AppState): void {
	bindUI();
	updateShell(state);
	startSessionWatch();
	touchSession(true);

	const body = document.body;
	document.querySelectorAll<HTMLElement>('[data-menu-toggle]').forEach((btn) => {
		if (btn.dataset.bound) return;
		btn.dataset.bound = '1';
		btn.addEventListener('click', () => body.classList.toggle('nav-open'));
	});
	document.querySelectorAll<HTMLElement>('.sidebar-scrim, .sidebar a').forEach((el) => {
		el.addEventListener('click', () => body.classList.remove('nav-open'));
	});
	document.querySelectorAll<HTMLElement>('[data-popover]').forEach((btn) => {
		if (btn.dataset.bound) return;
		btn.dataset.bound = '1';
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			togglePopover(btn.dataset.popover ?? '');
		});
	});
	const loadSample = document.getElementById('load-sample');
	if (loadSample && !loadSample.dataset.bound) {
		loadSample.dataset.bound = '1';
		loadSample.addEventListener('click', () => {
			openConfirm({
				title: 'Load the sample store?',
				message: 'This replaces all products, stock, farm accounts, utang, purchase orders, deliveries and today’s sales with the full demo dataset, and switches the store profile to the sample store (San Isidro Feeds &amp; Vet Supply · Rosa Mendoza). Your login stays the same.',
				confirmLabel: 'Load sample data',
				tone: 'danger',
				onConfirm: () => {
					resetDemoData();
					window.location.href = appPath('/');
				},
			});
		});
	}
	const signOut = document.getElementById('sign-out');
	if (signOut && !signOut.dataset.bound) {
		signOut.dataset.bound = '1';
		signOut.addEventListener('click', () => {
			openConfirm({
				title: 'Sign out of HIKARI Supply OS?',
				message: 'Your data stays saved in this browser. You will need your username and password to get back in.',
				confirmLabel: 'Sign out',
				tone: 'danger',
				onConfirm: () => {
					logout();
					window.location.href = appPath('/login?reason=signout');
				},
			});
		});
	}
}
