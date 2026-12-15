import {
	agingSummary,
	customerBalance,
	deliveryItemsSummary,
	esc,
	expectedCash,
	expiringBatches,
	fmtKg,
	fmtTime,
	invoiceBalance,
	loadState,
	lowStockProducts,
	overdueCustomers,
	overdueDays,
	parseISO,
	peso,
	reconcileDrawer,
	salesSummary,
	stockHealth,
	stockUnits,
	todaySales,
	weekSeries,
	type AppState,
	type Category,
	type Sale,
	type Delivery,
} from '../lib/store';
import { icon, initShell, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

const state: AppState = loadState();
let chartMetric: 'sales' | 'profit' = 'sales';

const $ = (id: string) => document.getElementById(id)!;

function categoryIcon(cat: Category): { cls: string; icon: string } {
	if (cat === 'Feeds') return { cls: 'cat-feed', icon: 'leaf' };
	if (cat === 'Vet Supplies') return { cls: 'cat-vet', icon: 'shield' };
	return { cls: 'cat-equip', icon: 'tool' };
}

function shortPeso(n: number): string {
	if (n >= 1000) {
		const k = n / 1000;
		return `₱${Number.isInteger(k) ? k : k.toFixed(1)}k`;
	}
	return `₱${Math.round(n)}`;
}

function trendChip(pct: number): string {
	const dir = pct > 0.2 ? 'up' : pct < -0.2 ? 'down' : 'flat';
	const ico = dir === 'up' ? 'trend-up' : dir === 'down' ? 'trend-down' : 'minus';
	return `<span class="trend ${dir}">${icon(ico)}${Math.abs(pct).toFixed(1)}%</span>`;
}

function shortItemName(name: string): string {
	return name
		.replace('Farmwell ', '')
		.replace('AgriVet ', '')
		.replace(' 50 kg', '')
		.replace(' 1,000 doses', '')
		.replace(' (10 pcs)', '');
}

function greeting(): string {
	const h = new Date().getHours();
	return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/* ------------------------------- Header ------------------------------ */

function renderHeader(): void {
	const dateEl = $('dash-date');
	dateEl.textContent = parseISO(state.demoDate).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' });
	const firstName = state.settings.owner.trim().split(/\s+/)[0];
	$('dash-greeting').textContent = firstName ? `${greeting()}, ${firstName}.` : `${greeting()}.`;
	$('dash-sub').textContent = `Here’s what’s moving at ${state.settings.storeName} today — counter sales, utang, stock health and the cash drawer in one view.`;
}

/* ------------------------------- Alert ------------------------------- */

function renderAlert(): void {
	const expiring = expiringBatches(state, 30).length;
	const low = lowStockProducts(state).length;
	const overdueFarms = overdueCustomers(state).length;
	const overdueTotal = agingSummary(state).total - agingSummary(state).current;
	const overdueInvoices = state.invoices.filter((i) => invoiceBalance(i) > 0 && overdueDays(i, state.demoDate) > 0).length;
	const el = $('dash-alert');

	// Fresh store: guide the owner through the first setup steps instead of an "all clear".
	if (!state.products.length && !state.customers.length) {
		el.innerHTML = `<div class="dash-alert" style="background:var(--green-50);border-color:rgba(42,107,78,.16)">
			<span class="dash-alert-ico" style="background:var(--green-100);color:var(--green-700)">${icon('sparkle')}</span>
			<div class="dash-alert-copy"><strong>Welcome to your new store</strong><span>This store starts from zero — no products, farm accounts or sales yet. Add a few products and customers in Settings, or load the sample store to explore every module right away.</span></div>
			<a class="btn btn-sm btn-primary" href="${appPath('/settings?tab=products')}">Set up products ${icon('arrow-right')}</a>
			<a class="btn btn-sm btn-ghost" href="${appPath('/settings?tab=data')}">Load sample data</a>
		</div>`;
		return;
	}

	if (expiring + low + overdueInvoices === 0) {
		el.innerHTML = `<div class="dash-alert" style="background:var(--green-50);border-color:rgba(42,107,78,.16)">
			<span class="dash-alert-ico" style="background:var(--green-100);color:var(--green-700)">${icon('check')}</span>
			<div class="dash-alert-copy"><strong>All clear today</strong><span>No expiring batches, low-stock items or past-due utang need attention.</span></div>
		</div>`;
		return;
	}

	el.innerHTML = `<div class="dash-alert">
		<span class="dash-alert-ico">${icon('alert')}</span>
		<div class="dash-alert-copy">
			<strong>Things to keep an eye on today</strong>
			<span>${expiring} batch${expiring === 1 ? '' : 'es'} expiring within 30 days · ${low} item${low === 1 ? '' : 's'} below reorder point${overdueFarms > 0 ? ` · ${peso(overdueTotal)} past due across ${overdueFarms} farm${overdueFarms === 1 ? '' : 's'}` : ''}</span>
		</div>
		<a class="btn btn-sm btn-ghost" href="${expiring ? '/inventory?tab=expiry' : '/inventory'}">Review stock ${icon('arrow-right')}</a>
	</div>`;
}

/* -------------------------------- KPIs ------------------------------- */

function renderKpis(): void {
	const t = salesSummary(state, todaySales(state));
	const yesterday = state.history[state.history.length - 1] ?? { sales: 0, profit: 0 };
	const salesPct = yesterday.sales ? ((t.total - yesterday.sales) / yesterday.sales) * 100 : 0;
	const profitPct = yesterday.profit ? ((t.profit - yesterday.profit) / yesterday.profit) * 100 : 0;
	const margin = t.total ? (t.profit / t.total) * 100 : 0;

	const aging = agingSummary(state);
	const pastDue = aging.total - aging.current;
	const pastDuePct = aging.total ? Math.round((pastDue / aging.total) * 100) : 0;
	const overdueFarms = overdueCustomers(state).length;

	const low = lowStockProducts(state).length;
	const expiring = expiringBatches(state, 30).length;
	const watch = expiringBatches(state, 60).length - expiring;

	$('dash-kpis').innerHTML = `
		<article class="kpi-card kpi-hero">
			<div class="kpi-top">
				<span class="kpi-ico">${icon('cash')}</span>
				<span class="kpi-label">Counter sales today</span>
				<a class="kpi-link" href="${appPath('/pos')}" aria-label="Open the counter POS">${icon('arrow-up-right')}</a>
			</div>
			<div class="kpi-value">${peso(t.total)}</div>
			<div class="kpi-foot">
				${trendChip(salesPct)} <span>vs yesterday (${peso(yesterday.sales)})</span>
				<span class="sep"></span><span>${t.count} receipt${t.count === 1 ? '' : 's'}</span>
			</div>
		</article>

		<article class="kpi-card">
			<div class="kpi-top">
				<span class="kpi-ico ico-green">${icon('trend-up')}</span>
				<span class="kpi-label">Gross profit today</span>
			</div>
			<div class="kpi-value">${peso(t.profit)}</div>
			<div class="kpi-foot">
				${trendChip(profitPct)} <span>vs yesterday</span>
				<span class="sep"></span><span>${margin.toFixed(1)}% margin</span>
			</div>
		</article>

		<article class="kpi-card">
			<div class="kpi-top">
				<span class="kpi-ico ico-terra">${icon('book')}</span>
				<span class="kpi-label">Utang receivable</span>
				<a class="kpi-link" href="${appPath('/credit')}" aria-label="Open the credit ledger">${icon('arrow-up-right')}</a>
			</div>
			<div class="kpi-value">${peso(aging.total)}</div>
			<div class="kpi-foot">
				<span class="trend ${pastDue > 0 ? 'warn' : 'up'}">${pastDue > 0 ? icon('clock') : icon('check')}${peso(pastDue)} past due</span>
				<span>${pastDuePct}% of book</span>
				<span class="sep"></span><span>${overdueFarms} farm${overdueFarms === 1 ? '' : 's'} overdue</span>
			</div>
		</article>

		<article class="kpi-card">
			<div class="kpi-top">
				<span class="kpi-ico ico-amber">${icon('box')}</span>
				<span class="kpi-label">Stock &amp; expiry alerts</span>
				<a class="kpi-link" href="${appPath('/inventory')}" aria-label="Open inventory">${icon('arrow-up-right')}</a>
			</div>
			<div class="kpi-value">${low}<span class="kpi-value-note">item${low === 1 ? '' : 's'} low on stock</span></div>
			<div class="kpi-foot">
				<span class="trend ${expiring > 0 ? 'warn' : 'up'}">${icon('clock')}${expiring} expiring soon</span>
				<span>≤ 30 days</span>${watch > 0 ? `<span class="sep"></span><span>${watch} more within 60 days</span>` : ''}
			</div>
		</article>`;
}

/* -------------------------------- Chart ------------------------------ */

function renderChart(): void {
	const series = weekSeries(state).map((p, i, arr) => ({ ...p, isToday: i === arr.length - 1 }));
	const metric = chartMetric;
	const vals = series.map((p) => p[metric]);
	const rawMax = Math.max(...vals, 1);
	const step = metric === 'sales' ? 5000 : 1000;
	const yMax = Math.ceil((rawMax * 1.04) / step) * step;
	const total = vals.reduce((s, v) => s + v, 0);

	$('chart-sub').textContent = metric === 'sales' ? 'Counter sales, last 7 days' : 'Gross profit, last 7 days';
	$('chart-total').textContent = `7-day total ${peso(total)}`;

	// Bars and x labels live in separate flex rows, so build them separately.
	const barHtml = series.map((p, i) => {
		const h = Math.max(2, Math.round((vals[i] / yMax) * 86));
		return `<div class="bar-col${p.isToday ? ' today' : ''}" style="--h:${h}%">
				<div class="bar-tip">${peso(vals[i])}</div>
				<div class="bar"></div>
			</div>`;
	}).join('');

	const xHtml = series.map((p) => {
		const d = parseISO(p.date);
		const dayLabel = p.isToday ? 'Today' : d.toLocaleDateString('en-PH', { weekday: 'short' });
		const dateLabel = d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
		return `<div class="${p.isToday ? 'is-today' : ''}"><strong>${dayLabel}</strong><small>${dateLabel}</small></div>`;
	}).join('');

	$('chart-body').innerHTML = `<div class="chart" role="img" aria-label="${metric === 'sales' ? 'Daily counter sales' : 'Daily gross profit'} for the last seven days, totalling ${peso(total)}">
		<div class="chart-y"><span>${shortPeso(yMax)}</span><span>${shortPeso(yMax / 2)}</span><span>₱0</span></div>
		<div class="chart-plot">
			<div class="chart-gridlines"><i></i><i></i><i></i></div>
			<div class="chart-bars">${barHtml}</div>
		</div>
		<div class="chart-x">${xHtml}</div>
	</div>`;
}

/* ----------------------------- Recent sales -------------------------- */

function paymentBadge(sale: Sale): string {
	if (sale.paymentMethod === 'cash') return `<span class="badge badge-neutral"><span class="pill-dot" style="background:#4e9573"></span>Cash</span>`;
	if (sale.paymentMethod === 'gcash') return `<span class="badge badge-info"><span class="pill-dot"></span>GCash</span>`;
	if (sale.paymentMethod === 'split') return `<span class="badge badge-warn"><span class="pill-dot"></span>Split</span>`;
	return `<span class="badge badge-danger"><span class="pill-dot"></span>Utang</span>`;
}

function renderRecent(): void {
	const sales = todaySales(state);
	$('recent-sub').textContent = `${sales.length} receipt${sales.length === 1 ? '' : 's'} today · newest first`;

	if (!sales.length) {
		$('recent-sales').innerHTML = `<div class="empty-state"><span class="empty-ico">${icon('cart')}</span><strong>No counter sales yet</strong><p>Ring up the first order of the day from the Counter POS.</p></div>`;
		return;
	}

	const rows = sales.slice(0, 6).map((s) => {
		const first = s.items[0];
		const extra = s.items.length - 1;
		const itemsText = `${fmtQty(first.qty)}× ${esc(shortItemName(first.name))}${extra > 0 ? ` <small>+${extra} more</small>` : ''}`;
		return `<tr>
			<td><div class="cell-main"><strong>${esc(s.id)}</strong><small>${fmtTime(s.at)}</small></div></td>
			<td><div class="cell-main"><strong>${esc(s.customerName === 'Walk-in customer' ? 'Walk-in' : s.customerName)}</strong><small>${esc(s.cashier)}</small></div></td>
			<td class="sale-items-cell">${itemsText}</td>
			<td>${paymentBadge(s)}</td>
			<td class="num strong">${peso(s.total)}</td>
		</tr>`;
	}).join('');

	$('recent-sales').innerHTML = `<table class="table">
		<thead><tr><th>Receipt</th><th>Customer</th><th>Items</th><th>Payment</th><th class="num">Total</th></tr></thead>
		<tbody>${rows}</tbody>
	</table>`;
}

function fmtQty(q: number): string {
	return Number.isInteger(q) ? String(q) : q.toFixed(1);
}

/* ---------------------------- Cash drawer ---------------------------- */

function renderDrawer(): void {
	const cash = expectedCash(state);
	const eod = state.eod;
	const counted = eod.counted;
	const expectedAtCount = eod.expectedAtCount;
	const activityChanged = counted !== null && Math.abs(cash.expected - (expectedAtCount ?? cash.expected)) > 0.005;
	const variance = counted !== null && expectedAtCount !== null ? counted - expectedAtCount : 0;

	let chip = `<span class="drawer-state">${icon('clock')}Open · not yet counted</span>`;
	let result = `<div class="drawer-result info">${icon('info')}<span>Count the physical drawer at closing. Totals update automatically as sales, collections and payouts are posted.</span></div>`;
	if (counted !== null) {
		if (activityChanged) {
			chip = `<span class="drawer-state warn">${icon('alert')}Recount needed</span>`;
			result = `<div class="drawer-result warn">${icon('alert')}<span>New cash activity since the last count. The drawer should now hold <strong>${peso(cash.expected)}</strong> — recount to close today.</span></div>`;
		} else if (Math.abs(variance) < 0.005) {
			chip = `<span class="drawer-state ok">${icon('check')}Balanced</span>`;
			result = `<div class="drawer-result ok">${icon('check')}<span>Counted ${peso(counted)} matches expected. Drawer reconciled at ${eod.reconciledAt ? fmtTime(eod.reconciledAt) : 'closing'}.</span></div>`;
		} else if (variance > 0) {
			chip = `<span class="drawer-state warn">${icon('alert')}Over by ${peso(variance)}</span>`;
			result = `<div class="drawer-result warn">${icon('alert')}<span>Drawer is over by <strong>${peso(variance)}</strong>. Counted ${peso(counted)} against ${peso(expectedAtCount ?? 0)} expected.</span></div>`;
		} else {
			chip = `<span class="drawer-state bad">${icon('alert')}Short by ${peso(Math.abs(variance))}</span>`;
			result = `<div class="drawer-result bad">${icon('alert')}<span>Drawer is short by <strong>${peso(Math.abs(variance))}</strong>. Counted ${peso(counted)} against ${peso(expectedAtCount ?? 0)} expected.</span></div>`;
		}
	}

	const sales = todaySales(state);
	const cashSaleCount = sales.filter((s) => s.cash > 0).length;
	const cashCollections = state.payments.filter((p) => p.date.slice(0, 10) === state.demoDate && p.method === 'cash');
	const payoutLines = cash.payouts.map((p) => `<div class="drawer-line negative">
			<span>Cash out <small>${esc(p.label)}</small></span>
			<strong>−${peso(Math.abs(p.amount))}</strong>
		</div>`).join('');

	$('drawer-card').innerHTML = `
		<div class="drawer-head">
			<div>
				<p class="eyebrow">End-of-day cash</p>
				<h2>Counter drawer</h2>
			</div>
			${chip}
		</div>
		<div class="drawer-expected">
			<span>Expected in drawer</span>
			<strong>${peso(cash.expected)}</strong>
		</div>
		<div class="drawer-breakdown">
			<div class="drawer-line"><span>Opening float</span><strong>+${peso(cash.opening)}</strong></div>
			<div class="drawer-line"><span>Cash sales <small>${cashSaleCount} receipt${cashSaleCount === 1 ? '' : 's'}</small></span><strong>+${peso(cash.cashSales)}</strong></div>
			<div class="drawer-line"><span>Utang collections <small>${cashCollections.length} cash payment${cashCollections.length === 1 ? '' : 's'}</small></span><strong>+${peso(cash.collections)}</strong></div>
			${payoutLines || `<div class="drawer-line"><span>Cash out</span><strong>−₱0</strong></div>`}
		</div>
		<form class="drawer-form" id="drawer-form" novalidate>
			<div class="drawer-form-top">
				<label for="drawer-count">Actual cash counted</label>
				<button type="button" class="drawer-fill" data-fill-expected>Use expected amount</button>
			</div>
			<div class="drawer-row">
				<div class="input-affix" style="flex:1;min-width:0">
					<span>₱</span>
					<input class="input" id="drawer-count" name="counted" type="number" min="0" step="0.01" inputmode="decimal" placeholder="${cash.expected.toFixed(2)}" value="${counted !== null ? counted : ''}" aria-label="Actual cash counted" />
				</div>
				<button class="btn btn-amber" type="submit">${counted !== null ? 'Recount' : 'Reconcile'}</button>
			</div>
			${result}
		</form>`;
}

/* ------------------------------- Aging ------------------------------- */

function renderAging(): void {
	const aging = agingSummary(state);
	const total = aging.total;
	const pastDue = total - aging.current;
	const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
	const width = (n: number) => (total ? Math.max(1.5, (n / total) * 100) : 0);
	const accounts = state.customers.filter((c) => customerBalance(state, c.id) > 0).length;

	const buckets: { key: 'current' | '1-15' | '16-30' | '31+'; label: string; cls: string }[] = [
		{ key: 'current', label: 'Current', cls: 'seg-current' },
		{ key: '1-15', label: '1–15 days', cls: 'seg-1' },
		{ key: '16-30', label: '16–30 days', cls: 'seg-2' },
		{ key: '31+', label: '31+ days', cls: 'seg-3' },
	];

	$('aging-card').innerHTML = `
		<div class="aging-head">
			<div>
				<h2>Receivables aging</h2>
				<p>Utang across ${accounts} active farm account${accounts === 1 ? '' : 's'}</p>
			</div>
			<a class="text-link" href="${appPath('/credit')}">Open ledger ${icon('arrow-right')}</a>
		</div>
		<div class="aging-total">
			<strong>${peso(total)}</strong>
			<span>outstanding</span>
		</div>
		<div class="aging-bar" aria-hidden="true">
			${buckets.filter((b) => aging[b.key] > 0).map((b) => `<i class="${b.cls}" style="width:${width(aging[b.key])}%"></i>`).join('')}
		</div>
		<div class="aging-legend">
			${buckets.map((b) => `<div class="aging-legend-item">
				<span class="dot ${b.cls}"></span>
				<div>
					<small>${b.label}</small>
					<strong>${peso(aging[b.key])}</strong>
					<em>${pct(aging[b.key])}% of book</em>
				</div>
			</div>`).join('')}
		</div>
		<div class="aging-foot">
			<span><strong>${peso(pastDue)}</strong> past due · ${pct(pastDue)}% of receivables</span>
			<a class="text-link" href="${appPath('/credit')}">View farms ${icon('arrow-right')}</a>
		</div>`;
}

/* ---------------------------- Stock watch ---------------------------- */

function renderStockWatch(): void {
	const low = [...lowStockProducts(state)].sort((a, b) => stockHealth(a) - stockHealth(b));

	const rows = low.map((p) => {
		const ci = categoryIcon(p.category);
		const onHand = p.kind === 'dual' ? fmtKg(stockUnits(p)) : `${p.stock} ${p.unitLabel}${p.stock === 1 ? '' : 's'}`;
		const reorder = p.kind === 'dual' ? fmtKg(p.reorderPoint) : `${p.reorderPoint} ${p.unitLabel}s`;
		return `<a class="watch-row" href="${appPath('/inventory')}">
			<span class="cat-ico ${ci.cls}">${icon(ci.icon)}</span>
			<span class="watch-info">
				<span class="watch-info-top"><strong>${esc(p.shortName)}</strong><span>${onHand}</span></span>
				<span class="health-bar"><i style="width:${stockHealth(p)}%"></i></span>
				<small>${esc(p.brand)} · Reorder at ${reorder}</small>
			</span>
			${icon('chevron-right', 'chev')}
		</a>`;
	}).join('');

	const watchRows = !state.products.length
		? `<div class="empty-mini">${icon('box')}<span>No products yet. Add your first product in Settings.</span></div>`
		: rows || `<div class="empty-mini">${icon('check')}<span>Every item is above its reorder point.</span></div>`;

	$('stock-watch').innerHTML = `
		<div class="card-head">
			<div>
				<h2>Stock watchlist</h2>
				<p>Fast-moving items below their reorder point</p>
			</div>
			<a class="text-link" href="${appPath('/inventory')}">Inventory ${icon('arrow-right')}</a>
		</div>
		<div class="watch-list">
			${watchRows}
		</div>
		<div class="card-foot">
			<span>${state.products.length ? `${low.length} item${low.length === 1 ? '' : 's'} need restocking` : 'No products in the catalog'}</span>
			<a class="text-link" href="${state.products.length ? '/procurement' : '/settings?tab=products'}">${state.products.length ? 'Raise a purchase order' : 'Add products'} ${icon('arrow-right')}</a>
		</div>`;
}

/* --------------------------- Dispatch brief -------------------------- */

function splitWindow(w: string): { start: string; end: string } {
	const parts = w.split('–');
	if (parts.length === 2) return { start: parts[0].trim(), end: parts[1].trim() };
	return { start: w, end: '' };
}

function renderDispatch(): void {
	const todays = state.deliveries.filter((d) => d.date === state.demoDate);
	const upcoming = todays
		.filter((d) => d.status !== 'Delivered')
		.sort((a, b) => (a.status === b.status ? a.window.localeCompare(b.window) : a.status === 'Out for delivery' ? -1 : 1));
	const delivered = todays.filter((d) => d.status === 'Delivered').length;
	const out = todays.filter((d) => d.status === 'Out for delivery').length;
	const scheduled = todays.filter((d) => d.status === 'Scheduled').length;

	const rows = upcoming.map((d: Delivery) => {
		const c = state.customers.find((x) => x.id === d.customerId);
		const { start, end } = splitWindow(d.window);
		const badge = d.status === 'Out for delivery' ? `<span class="badge badge-info"><span class="pill-dot"></span>On the road</span>` : `<span class="badge badge-neutral">Scheduled</span>`;
		return `<a class="trip-row" href="${appPath('/dispatch')}">
			<span class="trip-time"><strong>${esc(start)}</strong><small>${esc(end)}</small></span>
			<span class="trip-main">
				<strong>${esc(c?.name ?? 'Customer')}</strong>
				<small>${esc(deliveryItemsSummary(state, d.items))} · ${esc(d.driver)} · ${esc(d.vehicle.split('·')[0].trim())}</small>
			</span>
			${badge}
		</a>`;
	}).join('');

	$('dispatch-brief').innerHTML = `
		<div class="card-head">
			<div>
				<h2>Deliveries today</h2>
				<p>Bulk drops on the road and lined up next</p>
			</div>
			<a class="text-link" href="${appPath('/dispatch')}">Dispatch board ${icon('arrow-right')}</a>
		</div>
		<div class="trip-list">
			${rows || (todays.length
				? `<div class="empty-state"><span class="empty-ico">${icon('truck')}</span><strong>No more drops lined up</strong><p>Everything scheduled for today has been delivered.</p></div>`
				: `<div class="empty-state"><span class="empty-ico">${icon('truck')}</span><strong>No deliveries scheduled today</strong><p>Plan a drop on the dispatch board when a farm order is ready to go out.</p><a class="btn btn-sm btn-ghost" href="${appPath('/dispatch')}">Open dispatch board</a></div>`)}
		</div>
		<div class="trip-summary">
			<div class="trip-stat"><strong>${delivered}</strong><span>Delivered</span></div>
			<div class="trip-stat"><strong>${out}</strong><span>On the road</span></div>
			<div class="trip-stat"><strong>${scheduled}</strong><span>Scheduled</span></div>
			<div class="trip-stat"><strong>${todays.length}</strong><span>Total drops</span></div>
		</div>`;
}

/* ------------------------------ Wiring ------------------------------- */

function renderAll(): void {
	renderAlert();
	renderKpis();
	renderChart();
	renderRecent();
	renderDrawer();
	renderAging();
	renderStockWatch();
	renderDispatch();
	updateShell(state);
}

$('chart-toggle').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-metric]');
	if (!btn) return;
	chartMetric = btn.dataset.metric === 'profit' ? 'profit' : 'sales';
	$('chart-toggle').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
		const active = b === btn;
		b.classList.toggle('active', active);
		b.setAttribute('aria-pressed', String(active));
	});
	renderChart();
});

$('drawer-card').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-fill-expected]');
	if (!btn) return;
	const input = document.getElementById('drawer-count') as HTMLInputElement | null;
	if (input) {
		input.value = expectedCash(state).expected.toFixed(2);
		input.focus();
	}
});

$('drawer-card').addEventListener('submit', (e) => {
	const form = (e.target as HTMLElement).closest<HTMLFormElement>('#drawer-form');
	if (!form) return;
	e.preventDefault();
	const input = document.getElementById('drawer-count') as HTMLInputElement | null;
	const value = Number(input?.value ?? '');
	if (!input || input.value.trim() === '' || !Number.isFinite(value)) {
		toast('Enter the actual cash counted in the drawer.', 'warn');
		input?.focus();
		return;
	}
	const res = reconcileDrawer(state, value);
	if (!res.ok) {
		toast(res.error ?? 'Could not reconcile the drawer.', 'error');
		return;
	}
	const expected = expectedCash(state).expected;
	const variance = value - expected;
	const msg = Math.abs(variance) < 0.005
		? `Drawer reconciled — balanced at ${peso(value)}.`
		: variance > 0
			? `Drawer reconciled — over by ${peso(variance)}.`
			: `Drawer reconciled — short by ${peso(Math.abs(variance))}.`;
	toast(msg, Math.abs(variance) < 0.005 ? 'success' : 'warn');
	renderDrawer();
	renderKpis();
});

initShell(state);
renderHeader();
renderAll();

