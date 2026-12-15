import {
	allBatches,
	breakSacks,
	esc,
	expiryInfo,
	expiringBatches,
	fmtDate,
	fmtKg,
	fmtTime,
	isLowStock,
	loadState,
	lowStockProducts,
	peso,
	round2,
	stockHealth,
	stockUnits,
	stockValue,
	totalKg,
	totalStockValue,
	type AppState,
	type BatchView,
	type Category,
	type Product,
} from '../lib/store';
import { closeModal, icon, initShell, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

let state: AppState = loadState();
let activeTab: 'stock' | 'expiry' | 'logs' = 'stock';
let invSearch = '';
let invCat: 'All' | Category = 'All';

const $ = (id: string) => document.getElementById(id)!;
const view = $('inv-view');
const tools = $('inv-tools');
const searchInput = $('inv-search') as HTMLInputElement;
const catSelect = $('inv-cat') as HTMLSelectElement;

const initialTab = new URLSearchParams(window.location.search).get('tab');
if (initialTab === 'expiry' || initialTab === 'logs') activeTab = initialTab;

function categoryStyle(cat: Category): { cls: string; icon: string } {
	if (cat === 'Feeds') return { cls: 'cat-feed', icon: 'leaf' };
	if (cat === 'Vet Supplies') return { cls: 'cat-vet', icon: 'shield' };
	return { cls: 'cat-equip', icon: 'tool' };
}

function badgeForTone(tone: 'danger' | 'warn' | 'neutral'): string {
	return tone === 'danger' ? 'badge-danger' : tone === 'warn' ? 'badge-warn' : 'badge-neutral';
}

function batchUnit(p: Product): string {
	if (p.kind === 'dual') return 'sack';
	return p.unitLabel;
}

function unitCostForBatch(p: Product): number {
	return p.kind === 'dual' ? p.costSack : p.cost;
}

/* ------------------------------- KPIs -------------------------------- */

function renderKpis(): void {
	const low = lowStockProducts(state);
	const exp30 = expiringBatches(state, 30);
	const exp60 = expiringBatches(state, 60);
	const feeds = state.products.filter((p) => p.kind === 'dual');
	const loose = round2(feeds.reduce((sum, p) => sum + p.looseKg, 0));

	$('inv-kpis').innerHTML = `
		<div class="mini-kpi">
			<span class="label">${icon('box')}Stock value on hand</span>
			<span class="value">${peso(totalStockValue(state))}</span>
			<span class="hint">Across ${state.products.length} SKUs at moving cost</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('alert')}Low stock items</span>
			<span class="value">${low.length}</span>
			<span class="hint">${!state.products.length ? 'No products in the catalog yet' : low.length ? 'Below reorder point — restock soon' : 'Every item is above its reorder point'}</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('clock')}Expiring within 30 days</span>
			<span class="value">${exp30.length} <span class="hint" style="font-family:var(--font-sans);font-weight:600">batch${exp30.length === 1 ? '' : 'es'}</span></span>
			<span class="hint">${exp60.length - exp30.length} more within 60 days · FEFO applies</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('split')}Loose stock for tingi</span>
			<span class="value">${fmtKg(loose)}</span>
			<span class="hint">${feeds.length ? `Across ${feeds.length} feed ${feeds.length === 1 ? 'variety' : 'varieties'}, ready to scoop` : 'No feed varieties set up yet'}</span>
		</div>`;
}

/* ------------------------------ Tabs / filters ----------------------- */

function syncTabs(): void {
	$('inv-tabs').querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
		const isActive = b.dataset.tab === activeTab;
		b.classList.toggle('active', isActive);
		b.setAttribute('aria-selected', String(isActive));
	});
	tools.hidden = activeTab === 'logs';
	$('tab-count-stock').textContent = String(state.products.length);
	$('tab-count-expiry').textContent = String(allBatches(state).length);
	$('tab-count-logs').textContent = String(state.breakdowns.length);

	const url = new URL(window.location.href);
	if (activeTab === 'stock') url.searchParams.delete('tab');
	else url.searchParams.set('tab', activeTab);
	window.history.replaceState({}, '', url);
}

/* ------------------------------ Stock view --------------------------- */

function matchesProduct(p: Product, q: string): boolean {
	const hay = `${p.name} ${p.shortName} ${p.brand} ${p.sku} ${p.category} ${p.description} ${p.batches.map((b) => b.lot).join(' ')}`.toLowerCase();
	return !q || hay.includes(q);
}

function stockViewHtml(): string {
	const q = invSearch.trim().toLowerCase();
	const list = state.products.filter((p) => (invCat === 'All' || p.category === invCat) && matchesProduct(p, q));
	const lowAll = lowStockProducts(state);

	if (!state.products.length) {
		return `<div class="empty-state">
			<span class="empty-ico">${icon('box')}</span>
			<strong>No products in your stock room yet</strong>
			<p>Add feed, vet supplies and equipment in Settings with their opening stock. Lots, expiry dates and FEFO order are created automatically.</p>
			<div class="empty-actions">
				<a class="btn btn-primary" href="${appPath('/settings?tab=products')}">${icon('plus')} Add products</a>
				<a class="btn btn-ghost" href="${appPath('/settings?tab=data')}">${icon('sparkle')} Load sample store</a>
			</div>
		</div>`;
	}

	if (!list.length) {
		return `<div class="empty-state">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No stock items match your filters</strong>
			<p>Try a different search term or switch the category back to all.</p>
			<button class="btn btn-sm btn-ghost" type="button" data-clear-inv>${icon('reset')} Clear filters</button>
		</div>`;
	}

	const rows = list.map((p) => {
		const ci = categoryStyle(p.category);
		const out = stockUnits(p) <= 0;
		const low = isLowStock(p);
		const pct = out ? 0 : stockHealth(p);
		const levelCls = out ? 'out' : low ? 'low' : '';
		const status = out
			? `<span class="badge badge-danger">Out of stock</span>`
			: low
				? `<span class="badge badge-warn">Low stock</span>`
				: `<span class="badge badge-success">In stock</span>`;

		const onHand = p.kind === 'dual'
			? `<strong>${p.sacks} sack${p.sacks === 1 ? '' : 's'}</strong><small>${p.looseKg > 0 ? `${fmtKg(p.looseKg)} loose` : 'No loose stock'}</small>`
			: `<strong>${p.stock} ${p.unitLabel}${p.stock === 1 ? '' : 's'}</strong><small>Per ${p.unitLabel} · ${esc(p.brand)}</small>`;

		const levelText = p.kind === 'dual'
			? `${fmtKg(stockUnits(p))} on hand · reorder at ${fmtKg(p.reorderPoint)}`
			: `${p.stock} on hand · reorder at ${p.reorderPoint}`;

		const batches = [...p.batches].filter((b) => b.qty > 0).sort((a, b) => a.expiry.localeCompare(b.expiry));
		let nearest = `<span class="muted">—</span>`;
		if (batches.length) {
			const b = batches[0];
			const info = expiryInfo(b.expiry, state.demoDate);
			nearest = `<div class="expiry-cell">
				<span class="badge ${badgeForTone(info.tone)}">${info.label}</span>
				<small>${fmtDate(b.expiry, { year: true })} · ${esc(b.lot)}</small>
			</div>`;
		}

		const action = p.kind === 'dual'
			? `<button class="btn btn-sm btn-soft" type="button" data-break-product="${p.id}" ${p.sacks <= 0 ? 'disabled' : ''}>${icon('split')}Break</button>`
			: `<span class="muted">—</span>`;

		return `<tr class="${out ? 'row-danger' : low ? 'row-warn' : ''}">
			<td>
				<div class="prod-cell">
					<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
					<div class="cell-main"><strong>${esc(p.shortName)}</strong><small>${esc(p.brand)} · ${esc(p.sku)}</small></div>
				</div>
			</td>
			<td><div class="stock-cell">${onHand}</div></td>
			<td>
				<div class="level-cell">
					<div class="level-bar ${levelCls}"><i style="width:${pct}%"></i></div>
					<small>${levelText}</small>
				</div>
			</td>
			<td>${status}</td>
			<td>${nearest}</td>
			<td class="num">${action}</td>
		</tr>`;
	}).join('');

	const shownValue = list.reduce((sum, p) => sum + stockValue(p), 0);
	const reorder = lowAll.length
		? `<div class="inv-reorder">
				<span>${icon('alert')}<span><strong>${lowAll.length} item${lowAll.length === 1 ? '' : 's'}</strong> below the reorder point. Raise a purchase order so the next delivery covers them.</span></span>
				<a class="btn btn-sm btn-ghost" href="${appPath('/procurement')}">Create PO ${icon('arrow-right')}</a>
			</div>`
		: '';

	return `<div class="table-wrap">
			<table class="table inv-table">
				<thead><tr><th>Product</th><th>On hand</th><th>Stock level</th><th>Status</th><th>Nearest expiry</th><th class="num">Action</th></tr></thead>
				<tbody>${rows}</tbody>
			</table>
		</div>
		${reorder}
		<div class="inv-table-foot">
			<span>Showing <strong>${list.length}</strong> of ${state.products.length} stock items</span>
			<span>Stock value shown: <strong>${peso(shownValue)}</strong></span>
		</div>`;
}

/* ------------------------------ Expiry view -------------------------- */

function expiryViewHtml(): string {
	const q = invSearch.trim().toLowerCase();
	const every = allBatches(state);
	const list = every.filter((b) => {
		if (invCat !== 'All' && b.product.category !== invCat) return false;
		if (!q) return true;
		const hay = `${b.product.name} ${b.product.shortName} ${b.product.brand} ${b.product.sku} ${b.batch.lot}`.toLowerCase();
		return hay.includes(q);
	});

	const risk = every.filter((b) => b.days <= 30);
	const riskValue = round2(risk.reduce((sum, b) => sum + b.batch.qty * unitCostForBatch(b.product), 0));
	const watch = every.filter((b) => b.days > 30 && b.days <= 60);

	if (!every.length) {
		return `<div class="empty-state">
			<span class="empty-ico">${icon('clock')}</span>
			<strong>No tracked lots yet</strong>
			<p>${state.products.length ? 'Your products have no stock on hand, so there are no lots or expiry dates to watch. Add opening stock or receive a purchase order.' : 'Add a product with opening stock in Settings and its lot and expiry date will be tracked here in FEFO order.'}</p>
			<div class="empty-actions">
				<a class="btn btn-primary" href="${appPath('/settings?tab=products')}">${icon('box')} ${state.products.length ? 'Update stock on hand' : 'Add products'}</a>
				${state.products.length ? `<a class="btn btn-ghost" href="${appPath('/procurement')}">${icon('truck')} Receive a delivery</a>` : ''}
			</div>
		</div>`;
	}

	let banner = '';
	if (risk.length) {
		banner = `<div class="inv-banner danger">${icon('clock')}<span><strong>${risk.length} batch${risk.length === 1 ? '' : 'es'} expire within 30 days — ${peso(riskValue)} of stock at risk.</strong> Sell, use or return these lots first. FEFO picks the earliest-expiring lot automatically.</span></div>`;
	} else if (watch.length) {
		banner = `<div class="inv-banner warn">${icon('clock')}<span><strong>${watch.length} batch${watch.length === 1 ? '' : 'es'} expire in 31–60 days.</strong> No urgent expiry risk yet — keep rotating the oldest lots first.</span></div>`;
	} else {
		banner = `<div class="inv-banner ok">${icon('check')}<span><strong>No batches expiring within 60 days.</strong> All lots are rotating in FEFO order.</span></div>`;
	}

	if (!list.length) {
		return `${banner}<div class="empty-state">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No lots match your filters</strong>
			<p>Try a different search term or category to see the batch and expiry list.</p>
			<button class="btn btn-sm btn-ghost" type="button" data-clear-inv>${icon('reset')} Clear filters</button>
		</div>`;
	}

	const rows = list.map((b: BatchView) => {
		const ci = categoryStyle(b.product.category);
		const rowCls = b.days <= 30 ? 'row-danger' : b.days <= 60 ? 'row-warn' : '';
		const unit = batchUnit(b.product);
		return `<tr class="${rowCls}">
			<td>
				<div class="prod-cell">
					<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
					<div class="cell-main"><strong>${esc(b.product.shortName)}</strong><small>${esc(b.product.brand)} · ${esc(b.product.category)}</small></div>
				</div>
			</td>
			<td><span class="lot-code">${esc(b.batch.lot)}</span></td>
			<td class="nowrap">${fmtDate(b.batch.expiry, { year: true })}</td>
			<td><span class="badge ${badgeForTone(b.tone)}">${b.label}</span></td>
			<td class="qty-cell"><strong>${b.batch.qty}</strong> ${unit}${b.batch.qty === 1 ? '' : 's'}</td>
			<td>${b.isFefo ? `<span class="badge badge-dark">FEFO pick next</span>` : `<span class="badge badge-neutral">Queued</span>`}</td>
		</tr>`;
	}).join('');

	return `${banner}<div class="table-wrap">
			<table class="table inv-table expiry-table">
				<thead><tr><th>Product</th><th>Lot no.</th><th>Expiry date</th><th>Shelf life</th><th>Qty in lot</th><th>FEFO order</th></tr></thead>
				<tbody>${rows}</tbody>
			</table>
		</div>
		<div class="inv-table-foot">
			<span>Showing <strong>${list.length}</strong> of ${every.length} active lots · earliest expiry first</span>
			<span>FEFO = first-expired, first-out</span>
		</div>`;
}

/* ------------------------------- Logs view --------------------------- */

function logsViewHtml(): string {
	const logs = state.breakdowns;
	const rule = `<div class="break-rule">
		<span class="rule-ico">${icon('split')}</span>
		<span><strong>How sack-to-kilo works:</strong> breaking a sack lowers whole sacks by 1 and adds ${fmtKg(state.products.find((p) => p.kind === 'dual')?.sackKg ?? 50)} to loose stock. Total kilograms and stock value stay the same — so the shelf count finally matches the system. Tingi sales that run past loose stock are opened automatically and appear here too.</span>
	</div>`;

	if (!logs.length) {
		return `${rule}<div class="empty-state">
			<span class="empty-ico">${icon('split')}</span>
			<strong>No sacks broken down yet</strong>
			<p>Use “Break a sack” whenever you open a whole sack for tingi selling.</p>
		</div>`;
	}

	const rows = logs.map((log) => {
		const p = state.products.find((x) => x.id === log.productId);
		const ci = categoryStyle(p?.category ?? 'Feeds');
		return `<tr>
			<td><div class="cell-main"><strong>${fmtDate(log.at.slice(0, 10), { year: true })}</strong><small>${fmtTime(log.at)} · ${esc(log.id)}</small></div></td>
			<td>
				<div class="prod-cell">
					<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
					<div class="cell-main"><strong>${esc(p?.shortName ?? 'Feed item')}</strong><small>${esc(p?.brand ?? '')}</small></div>
				</div>
			</td>
			<td><span class="sacks-out">−${log.sacks} sack${log.sacks === 1 ? '' : 's'}</span></td>
			<td><span class="sacks-in">+${fmtKg(log.kgAdded)}</span></td>
			<td><span class="reason-tag">${esc(log.reason)}</span></td>
			<td class="nowrap">${esc(log.by)}</td>
		</tr>`;
	}).join('');

	return `${rule}<div class="table-wrap">
			<table class="table inv-table logs-table">
				<thead><tr><th>When</th><th>Feed item</th><th>Sacks opened</th><th>Loose stock added</th><th>Reason</th><th>Recorded by</th></tr></thead>
				<tbody>${rows}</tbody>
			</table>
		</div>
		<div class="inv-table-foot">
			<span><strong>${logs.length}</strong> sack breakdown${logs.length === 1 ? '' : 's'} logged</span>
			<span>Manual breaks and automatic POS tingi breaks are listed together</span>
		</div>`;
}

function renderView(): void {
	tools.hidden = activeTab === 'logs';
	if (activeTab === 'stock') view.innerHTML = stockViewHtml();
	else if (activeTab === 'expiry') view.innerHTML = expiryViewHtml();
	else view.innerHTML = logsViewHtml();
}

function renderAll(): void {
	renderKpis();
	syncTabs();
	renderView();
	updateShell(state);
}

/* --------------------------- Break-a-sack modal ---------------------- */

function openBreakModal(preselectId?: string): void {
	const feeds = state.products.filter((p) => p.kind === 'dual');
	if (!feeds.length) {
		toast(state.products.length ? 'None of your products are sold by sack. Set a product to “By sack, breakable into tingi kilos” in Settings to break sacks.' : 'Add a feed product first — only products sold by sack can be broken into kilos.', 'warn');
		return;
	}
	if (!feeds.some((p) => p.sacks > 0)) {
		toast('No whole sacks on hand to open. Add stock to a feed product or receive a delivery first.', 'warn');
		return;
	}
	const preferred = (preselectId && feeds.find((p) => p.id === preselectId && p.sacks > 0) ? preselectId : feeds.find((p) => p.sacks > 0)?.id ?? feeds[0]?.id) ?? '';
	const options = feeds.map((p) => `<option value="${p.id}" ${p.id === preferred ? 'selected' : ''} ${p.sacks <= 0 ? 'disabled' : ''}>${esc(p.shortName)} — ${p.sacks} sack${p.sacks === 1 ? '' : 's'} · ${fmtKg(p.looseKg)} loose</option>`).join('');

	openModal(`<div class="modal-head">
			<p class="eyebrow">Stock conversion</p>
			<h2>Break a sack into kilos</h2>
			<p>Open whole sacks into loose tingi stock. Whole-sack count goes down, loose kilos go up, and total stock stays exactly the same.</p>
		</div>
		<div class="modal-body">
			<div class="field">
				<label for="break-product">Feed item</label>
				<select class="select" id="break-product">${options}</select>
			</div>
			<div class="break-product-info" id="break-info"></div>
			<div class="break-fields">
				<div class="field">
					<label for="break-qty">Sacks to open</label>
					<input class="input" id="break-qty" type="number" min="1" step="1" inputmode="numeric" value="1" />
				</div>
				<div class="field">
					<label for="break-reason">Reason</label>
					<select class="select" id="break-reason">
						<option>Tingi repack</option>
						<option>Walk-in kilo request</option>
						<option>Morning stock prep</option>
						<option>Other</option>
					</select>
				</div>
			</div>
			<div class="break-preview" id="break-preview"></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left" id="break-foot-note">Stock value does not change.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="break-submit">${icon('split')} Break sack</button>
		</div>`, { className: 'modal-md', label: 'Break a sack into kilos' });

	const productSel = document.getElementById('break-product') as HTMLSelectElement;
	const qtyInput = document.getElementById('break-qty') as HTMLInputElement;
	const submit = document.getElementById('break-submit') as HTMLButtonElement;

	function currentProduct(): Product | undefined {
		return feeds.find((p) => p.id === productSel.value);
	}

	function updatePreview(): void {
		const p = currentProduct();
		const info = document.getElementById('break-info')!;
		const preview = document.getElementById('break-preview')!;
		const footNote = document.getElementById('break-foot-note')!;
		if (!p) {
			preview.innerHTML = `<div class="break-error">${icon('alert')}<span>No feed items are available to break down.</span></div>`;
			submit.disabled = true;
			return;
		}
		const ci = categoryStyle(p.category);
		info.innerHTML = `<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
			<div class="cell-main"><strong>${esc(p.shortName)}</strong><small>${p.sacks} whole sack${p.sacks === 1 ? '' : 's'} · ${fmtKg(p.looseKg)} loose · ${fmtKg(p.sackKg)} per sack</small></div>`;

		const raw = qtyInput.value.trim();
		const qty = Number(raw);
		let error = '';
		if (raw === '' || !Number.isInteger(qty) || qty < 1) error = 'Enter a whole number of sacks — at least 1.';
		else if (qty > p.sacks) error = `Only ${p.sacks} whole sack${p.sacks === 1 ? '' : 's'} of ${p.shortName} are available to open.`;

		if (error) {
			preview.innerHTML = `<div class="break-error">${icon('alert')}<span>${error}</span></div>`;
			submit.disabled = true;
			submit.innerHTML = `${icon('split')} Break sack`;
			footNote.textContent = 'Stock value does not change.';
			return;
		}

		const kg = qty * p.sackKg;
		const newLoose = round2(p.looseKg + kg);
		const newSacks = p.sacks - qty;
		preview.innerHTML = `<div class="break-eq">
				<div class="eq-box"><strong class="neg">−${qty} sack${qty === 1 ? '' : 's'}</strong><small>Whole stock ${p.sacks} → ${newSacks}</small></div>
				<span class="eq-arrow">${icon('arrow-right')}</span>
				<div class="eq-box"><strong class="pos">+${fmtKg(kg)}</strong><small>Loose ${fmtKg(p.looseKg)} → ${fmtKg(newLoose)}</small></div>
			</div>
			<div class="break-lines">
				<div><span>${esc(p.shortName)} · whole sacks</span><strong><span class="before">${p.sacks}</span> ${newSacks} sack${newSacks === 1 ? '' : 's'}</strong></div>
				<div><span>Loose stock for tingi</span><strong><span class="before">${fmtKg(p.looseKg)}</span> ${fmtKg(newLoose)}</strong></div>
				<div><span>Total stock</span><strong>${fmtKg(totalKg(p))} · unchanged</strong></div>
			</div>`;
		submit.disabled = false;
		submit.innerHTML = `${icon('split')} Break ${qty} sack${qty === 1 ? '' : 's'} → ${fmtKg(kg)} loose`;
		footNote.textContent = 'Stock value does not change.';
	}

	productSel.addEventListener('change', () => {
		qtyInput.value = '1';
		updatePreview();
	});
	qtyInput.addEventListener('input', updatePreview);

	function doBreak(): void {
		if (submit.disabled) return;
		const p = currentProduct();
		if (!p) return;
		const qty = Number(qtyInput.value);
		const reason = (document.getElementById('break-reason') as HTMLSelectElement).value;
		const res = breakSacks(state, p.id, qty, reason);
		if (!res.ok) {
			toast(res.error ?? 'Could not break the sack.', 'error');
			return;
		}
		closeModal();
		state = loadState();
		renderAll();
		toast(`${qty} sack${qty === 1 ? '' : 's'} of ${p.shortName} broken down — ${fmtKg(qty * p.sackKg)} added to loose stock.`);
	}

	submit.addEventListener('click', doBreak);
	qtyInput.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			doBreak();
		}
	});
	updatePreview();
	window.setTimeout(() => qtyInput.focus(), 60);
}

/* -------------------------------- Events ----------------------------- */

$('inv-tabs').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
	if (!btn) return;
	activeTab = (btn.dataset.tab ?? 'stock') as 'stock' | 'expiry' | 'logs';
	syncTabs();
	renderView();
});

searchInput.addEventListener('input', () => {
	invSearch = searchInput.value;
	renderView();
});

catSelect.addEventListener('change', () => {
	invCat = catSelect.value as 'All' | Category;
	renderView();
});

view.addEventListener('click', (e) => {
	const target = e.target as HTMLElement;
	if (target.closest('[data-clear-inv]')) {
		invSearch = '';
		invCat = 'All';
		searchInput.value = '';
		catSelect.value = 'All';
		renderView();
		return;
	}
	const btn = target.closest<HTMLButtonElement>('[data-break-product]');
	if (btn && !btn.disabled) openBreakModal(btn.dataset.breakProduct);
});

$('open-break').addEventListener('click', () => openBreakModal());

initShell(state);
if (activeTab !== 'stock') {
	// Reflect the deep-linked tab in the tab buttons before first paint of the view.
}
renderAll();
