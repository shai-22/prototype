import {
	customerBalance,
	deleteCustomer,
	deleteProduct,
	deleteSupplier,
	esc,
	fmtKg,
	loadState,
	lowStockProducts,
	peso,
	resetDemoData,
	resetStoreData,
	saveCustomer,
	saveProduct,
	saveSupplier,
	stockUnits,
	totalKg,
	totalStockValue,
	updateSettings,
	type AppState,
	type Category,
	type Customer,
	type Product,
	type ProductInput,
	type Supplier,
} from '../lib/store';
import {
	changePassword,
	currentAuth,
	eraseEverything,
	logout,
	passwordProblem,
	passwordStrength,
	sessionRemainingMs,
	type AuthRecord,
} from '../lib/auth';
import { closeModal, icon, initShell, openConfirm, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

type Tab = 'store' | 'products' | 'customers' | 'suppliers' | 'security' | 'data';
const TABS: Tab[] = ['store', 'products', 'customers', 'suppliers', 'security', 'data'];
const CATEGORIES: Category[] = ['Feeds', 'Vet Supplies', 'Equipment'];
const TINTS = ['green', 'gold', 'teal', 'terra', 'plum'];

let state: AppState = loadState();
let tab: Tab = 'store';
let prodSearch = '';
let prodCat: 'All' | Category = 'All';
let custSearch = '';
let supSearch = '';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('settings-view');

const fromQuery = new URLSearchParams(window.location.search).get('tab');
if (fromQuery && (TABS as string[]).includes(fromQuery)) tab = fromQuery as Tab;

/* ------------------------------ Helpers ------------------------------ */

function catCls(cat: Category): string {
	return cat === 'Feeds' ? 'cat-feed' : cat === 'Vet Supplies' ? 'cat-vet' : 'cat-equip';
}

function catIconName(cat: Category): string {
	return cat === 'Feeds' ? 'leaf' : cat === 'Vet Supplies' ? 'shield' : 'tool';
}

function tintCls(tint: string): string {
	return `tint-${TINTS.includes(tint) ? tint : 'green'}`;
}

function plural(n: number, word: string, suffix = 's'): string {
	return `${n} ${word}${n === 1 ? '' : suffix}`;
}

function formatDateTime(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function initialsOf(name: string, fallback = 'SU'): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	if (!words.length) return fallback;
	return words.slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function val(id: string): string {
	const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
	return el ? el.value.trim() : '';
}

function numVal(id: string, fallback = NaN): number {
	const raw = val(id);
	return raw === '' ? fallback : Number(raw);
}

function showInline(id: string, message: string): void {
	const el = document.getElementById(id);
	if (!el) return;
	el.innerHTML = `${icon('alert')}<span>${esc(message)}</span>`;
	el.hidden = false;
	el.classList.add('form-error');
}

function clearInline(id: string): void {
	const el = document.getElementById(id);
	if (!el) return;
	el.hidden = true;
	el.innerHTML = '';
}

function stockSummary(p: Product): string {
	if (p.kind === 'dual') return `${plural(p.sacks, 'sack')} + ${fmtKg(p.looseKg)} loose`;
	return plural(p.stock, p.unitLabel);
}

/* ------------------------------- Shell ------------------------------- */

function syncTabs(): void {
	document.querySelectorAll<HTMLButtonElement>('#settings-tabs [data-stab]').forEach((btn) => {
		const active = btn.dataset.stab === tab;
		btn.classList.toggle('active', active);
		btn.setAttribute('aria-current', active ? 'page' : 'false');
	});
	const counts: Record<string, number> = { products: state.products.length, customers: state.customers.length, suppliers: state.suppliers.length };
	document.querySelectorAll<HTMLElement>('[data-stab-count]').forEach((el) => {
		const n = counts[el.dataset.stabCount ?? ''] ?? 0;
		el.textContent = String(n);
		el.hidden = n === 0;
	});
}

function selectTab(next: Tab): void {
	tab = next;
	const url = new URL(window.location.href);
	if (tab === 'store') url.searchParams.delete('tab');
	else url.searchParams.set('tab', tab);
	window.history.replaceState({}, '', url);
	renderAll();
}

function renderAll(): void {
	syncTabs();
	renderView();
	updateShell(state);
}

function renderView(): void {
	if (tab === 'store') view.innerHTML = storeHtml();
	else if (tab === 'products') view.innerHTML = productsHtml();
	else if (tab === 'customers') view.innerHTML = customersHtml();
	else if (tab === 'suppliers') view.innerHTML = suppliersHtml();
	else if (tab === 'security') view.innerHTML = securityHtml();
	else view.innerHTML = dataHtml();
}

function panelHead(title: string, desc: string, actions = ''): string {
	return `<div class="settings-panel-head">
		<div><h2>${title}</h2><p>${desc}</p></div>
		${actions ? `<div class="settings-panel-actions">${actions}</div>` : ''}
	</div>`;
}

/* ---------------------------- Store profile -------------------------- */

function storeHtml(): string {
	const s = state.settings;
	return `<div class="settings-cols">
		<section class="card settings-card">
			<form id="store-form" novalidate>
				<div class="settings-card-head">
					<div>
						<h2>Store profile</h2>
						<p>These details show in the sidebar, on printed receipts, statements of account and delivery slips.</p>
					</div>
				</div>
				<div class="settings-card-body">
					<div class="form-grid">
						<div class="field span-2">
							<label for="st-name">Store name</label>
							<input class="input" id="st-name" type="text" maxlength="80" value="${esc(s.storeName)}" placeholder="e.g. San Isidro Feeds &amp; Vet Supply" autocomplete="organization" />
						</div>
						<div class="field">
							<label for="st-short">Short name</label>
							<input class="input" id="st-short" type="text" maxlength="40" value="${esc(s.shortName)}" placeholder="e.g. San Isidro Feeds" />
							<span class="hint">Shown in the top breadcrumb. Leave blank to shorten the store name automatically.</span>
						</div>
						<div class="field">
							<label for="st-phone">Store phone</label>
							<input class="input" id="st-phone" type="tel" maxlength="40" value="${esc(s.phone)}" placeholder="e.g. (044) 456 0182" autocomplete="tel" />
						</div>
						<div class="field">
							<label for="st-location">Town / province</label>
							<input class="input" id="st-location" type="text" maxlength="80" value="${esc(s.location)}" placeholder="e.g. San Isidro, Nueva Ecija" />
						</div>
						<div class="field">
							<label for="st-address">Full address</label>
							<input class="input" id="st-address" type="text" maxlength="140" value="${esc(s.address)}" placeholder="e.g. Poblacion, San Isidro, Nueva Ecija" autocomplete="street-address" />
						</div>
						<div class="field">
							<label for="st-owner">Owner name</label>
							<input class="input" id="st-owner" type="text" maxlength="80" value="${esc(s.owner)}" placeholder="e.g. Rosa Mendoza" autocomplete="name" />
							<span class="hint">Used for the dashboard greeting and the owner chip in the top bar.</span>
						</div>
						<div class="field">
							<label for="st-cashier">Cashier on shift</label>
							<input class="input" id="st-cashier" type="text" maxlength="60" value="${esc(s.cashier)}" placeholder="e.g. Rosa M." />
							<span class="hint">Printed on receipts and stock breakdown logs.</span>
						</div>
						<div class="field">
							<label for="st-float">Opening cash float</label>
							<div class="input-affix">
								<span>₱</span>
								<input class="input" id="st-float" type="number" min="0" step="0.01" inputmode="decimal" value="${state.openingFloat}" placeholder="0.00" />
							</div>
							<span class="hint">Starting cash in the drawer each day. Used by the end-of-day drawer reconciliation.</span>
						</div>
					</div>
					<div class="form-error" id="store-error" hidden></div>
				</div>
				<div class="settings-card-foot">
					<span class="foot-left">Changes apply immediately across the app.</span>
					<button class="btn btn-primary" type="submit">${icon('check')} Save profile</button>
				</div>
			</form>
		</section>

		<aside class="settings-side">
			<section class="card side-card">
				<h3>At a glance</h3>
				<div class="side-stats">
					<button type="button" class="side-stat" data-goto-tab="products">
						<span>${icon('box')}Products</span><strong>${state.products.length}</strong>
					</button>
					<button type="button" class="side-stat" data-goto-tab="customers">
						<span>${icon('book')}Farm accounts</span><strong>${state.customers.length}</strong>
					</button>
					<button type="button" class="side-stat" data-goto-tab="suppliers">
						<span>${icon('truck')}Suppliers</span><strong>${state.suppliers.length}</strong>
					</button>
					<div class="side-stat is-static">
						<span>${icon('cash')}Opening float</span><strong>${peso(state.openingFloat)}</strong>
					</div>
				</div>
			</section>
			<section class="card side-card side-tip">
				<span class="side-tip-ico">${icon('sparkle')}</span>
				<div>
					<h3>Starting from scratch?</h3>
					<p>Add your products and farm accounts first, then you can ring up sales, receive stock and post utang. In a hurry? Load the sample store from the Data tab.</p>
					<button type="button" class="text-link" data-goto-tab="data">Open Data &amp; sample ${icon('arrow-right')}</button>
				</div>
			</section>
		</aside>
	</div>`;
}

function handleStoreSubmit(form: HTMLFormElement): void {
	clearInline('store-error');
	const res = updateSettings(state, {
		storeName: val('st-name'),
		shortName: val('st-short'),
		location: val('st-location'),
		address: val('st-address'),
		phone: val('st-phone'),
		owner: val('st-owner'),
		cashier: val('st-cashier'),
		openingFloat: numVal('st-float', 0),
	});
	if (!res.ok) {
		showInline('store-error', res.error ?? 'Could not save the store profile.');
		(form.querySelector('#st-name') as HTMLInputElement | null)?.focus();
		return;
	}
	state = loadState();
	renderAll();
	toast('Store profile saved. The sidebar, receipts and statements now use the new details.');
}

/* ------------------------------ Products ----------------------------- */

function filteredProducts(): Product[] {
	const q = prodSearch.trim().toLowerCase();
	return state.products.filter((p) => {
		if (prodCat !== 'All' && p.category !== prodCat) return false;
		if (!q) return true;
		return `${p.name} ${p.shortName} ${p.brand} ${p.sku} ${p.description} ${p.category}`.toLowerCase().includes(q);
	});
}

function productRowsHtml(): string {
	if (!state.products.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('box')}</span>
			<strong>No products yet</strong>
			<p>Add your first feed, vet supply or equipment item. Feed items can be sold by whole sack or tingi kilo; unit items are sold per piece, bottle or pack.</p>
			<button class="btn btn-primary" type="button" data-add-product>${icon('plus')} Add your first product</button>
		</div>`;
	}
	const list = filteredProducts();
	if (!list.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No products match your filters</strong>
			<p>Try a different search term, or switch the category back to all.</p>
		</div>`;
	}
	const rows = list.map((p) => {
		const low = stockUnits(p) < p.reorderPoint;
		const stockCls = stockUnits(p) <= 0 ? 'is-out' : low ? 'is-low' : '';
		const stock = p.kind === 'dual'
			? `<strong>${plural(p.sacks, 'sack')}</strong><small>${fmtKg(p.looseKg)} loose · ${fmtKg(totalKg(p))} total</small>`
			: `<strong>${plural(p.stock, p.unitLabel)}</strong><small>Sold per ${esc(p.unitLabel)}</small>`;
		const pricing = p.kind === 'dual'
			? `<strong>${peso(p.priceSack)}<span class="muted"> /sack</span></strong><small>${peso(p.priceKilo)}/kg tingi · cost ${peso(p.costSack)}/sack</small>`
			: `<strong>${peso(p.price)}<span class="muted"> /${esc(p.unitLabel)}</span></strong><small>Cost ${peso(p.cost)} · margin ${p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0}%</small>`;
		const reorder = p.kind === 'dual' ? `${fmtKg(p.reorderPoint)}` : `${p.reorderPoint} ${esc(p.unitLabel)}`;
		const statusBadge = stockUnits(p) <= 0
			? `<span class="badge badge-danger">Out of stock</span>`
			: low
				? `<span class="badge badge-warn">Low stock</span>`
				: `<span class="badge badge-success">In stock</span>`;
		return `<tr>
			<td>
				<div class="prod-cell">
					<span class="cat-ico sm ${catCls(p.category)}">${icon(catIconName(p.category))}</span>
					<div class="cell-main">
						<strong>${esc(p.shortName)}</strong>
						<small>${esc(p.name)}${p.brand ? ` · ${esc(p.brand)}` : ''} · ${esc(p.sku)}</small>
					</div>
				</div>
			</td>
			<td>
				<div class="cell-main">
					<strong>${esc(p.category)}</strong>
					<small>${p.kind === 'dual' ? 'Sack &amp; tingi kilo' : `Per ${esc(p.unitLabel)}`}</small>
				</div>
			</td>
			<td class="set-stock ${stockCls}">${stock}${statusBadge ? `<div class="set-stock-badge">${statusBadge}</div>` : ''}</td>
			<td class="set-pricing">${pricing}</td>
			<td class="nowrap">${reorder}</td>
			<td class="num">
				<div class="row-actions">
					<button class="icon-action" type="button" data-edit-product="${p.id}" aria-label="Edit ${esc(p.shortName)}" title="Edit product">${icon('pen')}</button>
					<button class="icon-action danger" type="button" data-del-product="${p.id}" aria-label="Delete ${esc(p.shortName)}" title="Delete product">${icon('trash')}</button>
				</div>
			</td>
		</tr>`;
	}).join('');

	return `<div class="table-wrap">
		<table class="table settings-table">
			<thead><tr><th>Product</th><th>Category</th><th>Stock on hand</th><th>Pricing</th><th>Reorder at</th><th class="num">Actions</th></tr></thead>
			<tbody>${rows}</tbody>
		</table>
	</div>
	<div class="settings-table-foot">
		<span>Showing <strong>${list.length}</strong> of ${state.products.length} product${state.products.length === 1 ? '' : 's'}</span>
		<span>Stock value on hand: <strong>${peso(totalStockValue(state))}</strong></span>
	</div>`;
}

function productsHtml(): string {
	const low = lowStockProducts(state).length;
	const catOptions = ['All', ...CATEGORIES].map((c) => `<option value="${c}" ${prodCat === c ? 'selected' : ''}>${c === 'All' ? 'All categories' : c}</option>`).join('');
	return `${panelHead(
		'Products &amp; pricing',
		`${plural(state.products.length, 'product')} in the catalog · ${low} below reorder point · stock value ${peso(totalStockValue(state))}`,
		`<div class="input-group settings-search">
			${icon('search')}
			<input class="input" id="prod-search" type="search" placeholder="Search name, brand or SKU…" value="${esc(prodSearch)}" aria-label="Search products" autocomplete="off" />
		</div>
		<select class="select settings-filter" id="prod-cat" aria-label="Filter products by category">${catOptions}</select>
		<button class="btn btn-primary" type="button" data-add-product>${icon('plus')} Add product</button>`,
	)}
	<section class="card settings-list-card" id="prod-list">${productRowsHtml()}</section>`;
}

function syncKindSections(): void {
	const kindEl = document.getElementById('pf-kind') as HTMLSelectElement | null;
	if (!kindEl) return;
	const kind = kindEl.value;
	document.querySelectorAll<HTMLElement>('.pf-dual').forEach((el) => (el.hidden = kind !== 'dual'));
	document.querySelectorAll<HTMLElement>('.pf-unit').forEach((el) => (el.hidden = kind !== 'unit'));
}

function openProductModal(productId?: string): void {
	const editing = productId ? state.products.find((p) => p.id === productId) : undefined;
	if (productId && !editing) {
		toast('That product no longer exists.', 'error');
		return;
	}
	const p = editing;
	const kind = p?.kind ?? 'dual';
	const numAttr = (v: number | undefined, fallback = '') => (v === undefined ? fallback : String(v));
	const categoryOptions = CATEGORIES.map((c) => `<option value="${c}" ${p?.category === c ? 'selected' : ''}>${c}</option>`).join('');

	openModal(`<form id="product-form" novalidate>
		<div class="modal-head">
			<p class="eyebrow">${icon('box')} ${editing ? 'Edit product' : 'New product'}</p>
			<h2>${editing ? esc(editing.shortName) : 'Add a product'}</h2>
			<p>${editing ? 'Update pricing, reorder point or stock on hand. Lot balances adjust automatically to match the stock you enter.' : 'Set up pricing and opening stock. Feed items can be sold by whole sack and tingi kilo; unit items are sold per piece, bottle or pack.'}</p>
		</div>
		<div class="modal-body">
			<div class="form-grid">
				<div class="field span-2">
					<label for="pf-name">Product name</label>
					<input class="input" id="pf-name" type="text" maxlength="90" value="${esc(p?.name ?? '')}" placeholder="e.g. Farmwell Starter Pellet 50 kg" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pf-short">Short name</label>
					<input class="input" id="pf-short" type="text" maxlength="32" value="${esc(p?.shortName ?? '')}" placeholder="e.g. Starter Pellet" autocomplete="off" />
					<span class="hint">Shown on POS tiles, tickets and receipts.</span>
				</div>
				<div class="field">
					<label for="pf-brand">Brand</label>
					<input class="input" id="pf-brand" type="text" maxlength="40" value="${esc(p?.brand ?? '')}" placeholder="e.g. Farmwell" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pf-sku">SKU <span class="muted">(optional)</span></label>
					<input class="input" id="pf-sku" type="text" maxlength="24" value="${esc(p?.sku ?? '')}" placeholder="Auto-generated if blank" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pf-cat">Category</label>
					<select class="select" id="pf-cat">${categoryOptions}</select>
				</div>
				<div class="field">
					<label for="pf-kind">How is it sold?</label>
					<select class="select" id="pf-kind" ${editing ? 'disabled' : ''}>
						<option value="dual" ${kind === 'dual' ? 'selected' : ''}>By sack, breakable into tingi kilos</option>
						<option value="unit" ${kind === 'unit' ? 'selected' : ''}>Per unit (bottle, pack, piece…)</option>
					</select>
					<span class="hint">${editing ? 'Item type is locked after creation.' : 'Feed is usually sack + tingi kilo. Vet supplies and equipment are usually per unit.'}</span>
				</div>
				<div class="field span-2">
					<label for="pf-desc">Short description</label>
					<input class="input" id="pf-desc" type="text" maxlength="100" value="${esc(p?.description ?? '')}" placeholder="e.g. Broiler starter crumble · 50 kg sack" autocomplete="off" />
				</div>
			</div>

			<div class="pf-dual" ${kind === 'dual' ? '' : 'hidden'}>
				<p class="modal-section-title">Sack &amp; tingi pricing</p>
				<div class="form-grid">
					<div class="field">
						<label for="pf-sackkg">Kilos per sack</label>
						<input class="input" id="pf-sackkg" type="number" min="0.1" step="0.1" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.sackKg : undefined, '50')}" />
					</div>
					<div class="field">
						<label for="pf-reorder-dual">Reorder point (kg)</label>
						<input class="input" id="pf-reorder-dual" type="number" min="0" step="1" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.reorderPoint : undefined)}" placeholder="e.g. 500" />
						<span class="hint">Total kilos on hand (sacks + loose) that triggers a low-stock alert.</span>
					</div>
					<div class="field">
						<label for="pf-price-sack">Price per sack</label>
						<div class="input-affix"><span>₱</span><input class="input" id="pf-price-sack" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.priceSack : undefined)}" placeholder="0.00" /></div>
					</div>
					<div class="field">
						<label for="pf-price-kilo">Price per kilo (tingi)</label>
						<div class="input-affix"><span>₱</span><input class="input" id="pf-price-kilo" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.priceKilo : undefined)}" placeholder="0.00" /></div>
					</div>
					<div class="field">
						<label for="pf-cost-sack">Cost per sack</label>
						<div class="input-affix"><span>₱</span><input class="input" id="pf-cost-sack" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.costSack : undefined)}" placeholder="0.00" /></div>
						<span class="hint">Used for stock value and profit. Receiving a PO updates this to the actual cost.</span>
					</div>
					<div class="field">
						<label for="pf-sacks">Whole sacks on hand</label>
						<input class="input" id="pf-sacks" type="number" min="0" step="1" inputmode="numeric" value="${numAttr(p?.kind === 'dual' ? p.sacks : undefined, '0')}" />
					</div>
					<div class="field">
						<label for="pf-loosekg">Loose kilos on hand</label>
						<input class="input" id="pf-loosekg" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'dual' ? p.looseKg : undefined, '0')}" />
						<span class="hint">Opened stock ready for tingi scoops.</span>
					</div>
				</div>
			</div>

			<div class="pf-unit" ${kind === 'unit' ? '' : 'hidden'}>
				<p class="modal-section-title">Unit pricing</p>
				<div class="form-grid">
					<div class="field">
						<label for="pf-unitlabel">Unit label</label>
						<input class="input" id="pf-unitlabel" type="text" maxlength="16" value="${esc(p?.kind === 'unit' ? p.unitLabel : '')}" placeholder="e.g. bottle, pc, pack" />
					</div>
					<div class="field">
						<label for="pf-reorder-unit">Reorder point (units)</label>
						<input class="input" id="pf-reorder-unit" type="number" min="0" step="1" inputmode="numeric" value="${numAttr(p?.kind === 'unit' ? p.reorderPoint : undefined)}" placeholder="e.g. 12" />
					</div>
					<div class="field">
						<label for="pf-price">Selling price</label>
						<div class="input-affix"><span>₱</span><input class="input" id="pf-price" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'unit' ? p.price : undefined)}" placeholder="0.00" /></div>
					</div>
					<div class="field">
						<label for="pf-cost">Unit cost</label>
						<div class="input-affix"><span>₱</span><input class="input" id="pf-cost" type="number" min="0" step="0.01" inputmode="decimal" value="${numAttr(p?.kind === 'unit' ? p.cost : undefined)}" placeholder="0.00" /></div>
					</div>
					<div class="field">
						<label for="pf-stock">Units on hand</label>
						<input class="input" id="pf-stock" type="number" min="0" step="1" inputmode="numeric" value="${numAttr(p?.kind === 'unit' ? p.stock : undefined, '0')}" />
					</div>
				</div>
			</div>

			<p class="modal-section-title">Lot tracking</p>
			<div class="form-grid">
				<div class="field">
					<label for="pf-lot">Opening lot no. <span class="muted">(optional)</span></label>
					<input class="input" id="pf-lot" type="text" maxlength="30" placeholder="Auto: OPEN-YYMM" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pf-expiry">Lot expiry <span class="muted">(optional)</span></label>
					<input class="input" id="pf-expiry" type="date" />
				</div>
				<p class="field hint span-2">${editing ? 'Adding stock on hand creates a new lot with the lot no. and expiry above (auto-generated when blank). Reducing stock trims the newest-expiring lots first so FEFO order stays intact.' : 'Opening stock is tracked as one batch. Leave blank to auto-generate the lot number and a shelf life (150 days feeds · 240 vet supplies · 720 equipment).'}</p>
			</div>

			<div class="form-error" id="pf-error" hidden></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">Prices and costs are in pesos.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="submit">${icon('check')} ${editing ? 'Save changes' : 'Add product'}</button>
		</div>
	</form>`, { className: 'modal-lg', label: editing ? 'Edit product' : 'Add product' });

	const form = $<HTMLFormElement>('product-form');
	const kindSel = $<HTMLSelectElement>('pf-kind');
	kindSel.addEventListener('change', syncKindSections);
	syncKindSections();
	form.addEventListener('submit', (e) => {
		e.preventDefault();
		clearInline('pf-error');
		const kindVal = val('pf-kind') as 'dual' | 'unit';
		const input: ProductInput = {
			name: val('pf-name'),
			shortName: val('pf-short'),
			brand: val('pf-brand'),
			sku: val('pf-sku'),
			category: val('pf-cat') as Category,
			description: val('pf-desc'),
			kind: kindVal,
			unitLabel: val('pf-unitlabel'),
			sackKg: numVal('pf-sackkg', 0),
			priceSack: numVal('pf-price-sack', 0),
			priceKilo: numVal('pf-price-kilo', 0),
			costSack: numVal('pf-cost-sack', 0),
			price: numVal('pf-price', 0),
			cost: numVal('pf-cost', 0),
			reorderPoint: kindVal === 'dual' ? numVal('pf-reorder-dual', 0) : numVal('pf-reorder-unit', 0),
			sacks: numVal('pf-sacks', 0),
			looseKg: numVal('pf-loosekg', 0),
			stock: numVal('pf-stock', 0),
			lot: val('pf-lot'),
			expiry: val('pf-expiry'),
		};
		const res = saveProduct(state, input, editing?.id);
		if (!res.ok || !res.data) {
			showInline('pf-error', res.error ?? 'Could not save the product.');
			return;
		}
		const saved = res.data.product;
		closeModal();
		state = loadState();
		renderAll();
		toast(editing ? `${saved.shortName} updated.` : `${saved.shortName} added to the catalog with ${stockSummary(saved)} on hand.`);
	});
	window.setTimeout(() => $<HTMLInputElement>('pf-name').focus(), 60);
}

function confirmDeleteProduct(id: string): void {
	const p = state.products.find((x) => x.id === id);
	if (!p) return;
	const hasStock = stockUnits(p) > 0;
	openConfirm({
		title: `Delete ${esc(p.shortName)}?`,
		message: hasStock
			? `${esc(p.name)} still has ${stockSummary(p)} on hand. Deleting it removes the product and its lots from the catalog. Past receipts keep the item name for history.`
			: `This removes ${esc(p.name)} from the catalog. Past receipts keep the item name for history.`,
		confirmLabel: 'Delete product',
		tone: 'danger',
		onConfirm: () => {
			const res = deleteProduct(state, id);
			if (!res.ok) {
				toast(res.error ?? 'Could not delete the product.', 'error');
				return;
			}
			state = loadState();
			renderAll();
			toast(`${p.shortName} deleted.`);
		},
	});
}

/* ------------------------------ Customers ---------------------------- */

function filteredCustomers(): Customer[] {
	const q = custSearch.trim().toLowerCase();
	if (!q) return state.customers;
	return state.customers.filter((c) => `${c.name} ${c.owner} ${c.contact} ${c.phone} ${c.address}`.toLowerCase().includes(q));
}

function customerCardsHtml(): string {
	if (!state.customers.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('book')}</span>
			<strong>No farm accounts yet</strong>
			<p>Add the farms and regulars who buy on utang. Each account gets a credit limit, payment terms and its own page in the utang ledger.</p>
			<button class="btn btn-primary" type="button" data-add-customer>${icon('plus')} Add your first customer</button>
		</div>`;
	}
	const list = filteredCustomers();
	if (!list.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No farm accounts match “${esc(custSearch.trim())}”</strong>
			<p>Try a shorter name, owner or barangay.</p>
		</div>`;
	}
	return `<div class="entity-grid">${list.map((c) => {
		const balance = customerBalance(state, c.id);
		const usedPct = c.limit > 0 ? Math.min(100, Math.round((balance / c.limit) * 100)) : 0;
		const meterCls = usedPct >= 85 ? 'high' : usedPct >= 60 ? 'mid' : '';
		return `<article class="entity-card">
			<div class="entity-top">
				<span class="entity-avatar ${tintCls(c.tint)}">${esc(c.initials)}</span>
				<div class="entity-title">
					<h3>${esc(c.name)}</h3>
					<p>${esc(c.owner)}${c.contact && c.contact !== c.owner ? ` · ${esc(c.contact)}` : ''}</p>
				</div>
				<div class="row-actions">
					<button class="icon-action" type="button" data-edit-customer="${c.id}" aria-label="Edit ${esc(c.name)}" title="Edit customer">${icon('pen')}</button>
					<button class="icon-action danger" type="button" data-del-customer="${c.id}" aria-label="Delete ${esc(c.name)}" title="Delete customer">${icon('trash')}</button>
				</div>
			</div>
			<div class="entity-tags">
				<span class="badge badge-neutral">${icon('calendar')}${c.terms}-day terms</span>
				<span class="badge ${balance > 0 ? 'badge-warn' : 'badge-success'}">${icon('book')}${balance > 0 ? `${peso(balance)} utang` : 'No utang'}</span>
				<span class="badge badge-neutral">${peso(c.limit)} limit</span>
			</div>
			<div class="entity-credit">
				<div class="entity-credit-top"><span>Credit used</span><strong>${usedPct}%</strong></div>
				<div class="entity-meter ${meterCls}"><i style="width:${usedPct}%"></i></div>
				<small>${balance > 0 ? `${peso(Math.max(0, c.limit - balance))} available of ${peso(c.limit)}` : `${peso(c.limit)} available to borrow`}</small>
			</div>
			<div class="entity-meta">
				<span>${icon('phone')}${esc(c.phone || 'No phone saved')}</span>
				<span>${icon('pin')}${esc(c.address || 'No address saved')}</span>
			</div>
		</article>`;
	}).join('')}</div>`;
}

function customersHtml(): string {
	return `${panelHead(
		'Farm &amp; customer accounts',
		`${plural(state.customers.length, 'account')} · used for utang credit limits, payment terms and statements of account`,
		`<div class="input-group settings-search">
			${icon('search')}
			<input class="input" id="cust-search" type="search" placeholder="Search farm, owner or barangay…" value="${esc(custSearch)}" aria-label="Search customers" autocomplete="off" />
		</div>
		<button class="btn btn-primary" type="button" data-add-customer>${icon('plus')} Add customer</button>`,
	)}
	<div id="cust-list">${customerCardsHtml()}</div>`;
}

function openCustomerModal(customerId?: string): void {
	const editing = customerId ? state.customers.find((c) => c.id === customerId) : undefined;
	if (customerId && !editing) {
		toast('That customer account no longer exists.', 'error');
		return;
	}
	const c = editing;
	const tintOptions = TINTS.map((t) => `<option value="${t}" ${(c?.tint ?? 'green') === t ? 'selected' : ''}>${t[0].toUpperCase()}${t.slice(1)}</option>`).join('');

	openModal(`<form id="customer-form" novalidate>
		<div class="modal-head">
			<p class="eyebrow">${icon('book')} ${editing ? 'Edit farm account' : 'New farm account'}</p>
			<h2>${editing ? esc(editing.name) : 'Add a customer'}</h2>
			<p>${editing ? 'Update contact details, payment terms or the credit line. The limit cannot go below the current utang balance.' : 'Farm accounts can buy on utang up to their credit limit. The due date on each invoice is set from the payment terms.'}</p>
		</div>
		<div class="modal-body">
			<div class="form-grid">
				<div class="field span-2">
					<label for="cf-name">Farm / customer name</label>
					<input class="input" id="cf-name" type="text" maxlength="80" value="${esc(c?.name ?? '')}" placeholder="e.g. San Isidro Broiler Farm" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-owner">Owner / proprietor</label>
					<input class="input" id="cf-owner" type="text" maxlength="80" value="${esc(c?.owner ?? '')}" placeholder="e.g. Tino Salazar" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-contact">Contact person <span class="muted">(optional)</span></label>
					<input class="input" id="cf-contact" type="text" maxlength="80" value="${esc(c?.contact ?? '')}" placeholder="Defaults to the owner" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-phone">Mobile / phone</label>
					<input class="input" id="cf-phone" type="tel" maxlength="40" value="${esc(c?.phone ?? '')}" placeholder="e.g. 0917 842 1103" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-address">Address / barangay</label>
					<input class="input" id="cf-address" type="text" maxlength="120" value="${esc(c?.address ?? '')}" placeholder="e.g. Brgy. San Isidro, Purok 4" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-limit">Credit limit (utang)</label>
					<div class="input-affix"><span>₱</span><input class="input" id="cf-limit" type="number" min="0" step="100" inputmode="decimal" value="${c ? c.limit : ''}" placeholder="e.g. 30000" /></div>
				</div>
				<div class="field">
					<label for="cf-terms">Payment terms (days)</label>
					<input class="input" id="cf-terms" type="number" min="0" max="365" step="1" inputmode="numeric" value="${c ? c.terms : 15}" placeholder="e.g. 15" />
					<span class="hint">Days from invoice date until the utang falls due.</span>
				</div>
				<div class="field">
					<label for="cf-initials">Avatar initials <span class="muted">(optional)</span></label>
					<input class="input" id="cf-initials" type="text" maxlength="3" value="${esc(c?.initials ?? '')}" placeholder="Auto from name" autocomplete="off" />
				</div>
				<div class="field">
					<label for="cf-tint">Avatar color</label>
					<select class="select" id="cf-tint">${tintOptions}</select>
				</div>
			</div>
			<div class="form-error" id="cf-error" hidden></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">${editing ? `Current utang balance: ${peso(customerBalance(state, c!.id))}` : 'New accounts start with a zero balance.'}</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="submit">${icon('check')} ${editing ? 'Save changes' : 'Add customer'}</button>
		</div>
	</form>`, { className: 'modal-md', label: editing ? 'Edit customer' : 'Add customer' });

	const form = $<HTMLFormElement>('customer-form');
	form.addEventListener('submit', (e) => {
		e.preventDefault();
		clearInline('cf-error');
		const res = saveCustomer(state, {
			name: val('cf-name'),
			owner: val('cf-owner'),
			contact: val('cf-contact'),
			phone: val('cf-phone'),
			address: val('cf-address'),
			limit: numVal('cf-limit', 0),
			terms: numVal('cf-terms', 15),
			initials: val('cf-initials'),
			tint: val('cf-tint'),
		}, editing?.id);
		if (!res.ok || !res.data) {
			showInline('cf-error', res.error ?? 'Could not save the customer.');
			return;
		}
		const saved = res.data.customer;
		closeModal();
		state = loadState();
		renderAll();
		toast(editing ? `${saved.name} updated.` : `${saved.name} added with a ${peso(saved.limit)} credit line and ${saved.terms}-day terms.`);
	});
	window.setTimeout(() => $<HTMLInputElement>('cf-name').focus(), 60);
}

function confirmDeleteCustomer(id: string): void {
	const c = state.customers.find((x) => x.id === id);
	if (!c) return;
	openConfirm({
		title: `Delete ${esc(c.name)}?`,
		message: `This removes the farm account from the customer list. Accounts with invoices, payments or deliveries on record cannot be deleted so the ledger stays auditable.`,
		confirmLabel: 'Delete customer',
		tone: 'danger',
		onConfirm: () => {
			const res = deleteCustomer(state, id);
			if (!res.ok) {
				toast(res.error ?? 'Could not delete the customer.', 'error');
				return;
			}
			state = loadState();
			renderAll();
			toast(`${c.name} deleted.`);
		},
	});
}

/* ------------------------------ Suppliers ---------------------------- */

function filteredSuppliers(): Supplier[] {
	const q = supSearch.trim().toLowerCase();
	if (!q) return state.suppliers;
	return state.suppliers.filter((s) => `${s.name} ${s.contact} ${s.phone} ${s.categories} ${s.terms}`.toLowerCase().includes(q));
}

function supplierCardsHtml(): string {
	if (!state.suppliers.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('truck')}</span>
			<strong>No suppliers yet</strong>
			<p>Add the feed mills, vet distributors and equipment dealers you buy from. Purchase orders and receiving are linked to these supplier records.</p>
			<button class="btn btn-primary" type="button" data-add-supplier>${icon('plus')} Add your first supplier</button>
		</div>`;
	}
	const list = filteredSuppliers();
	if (!list.length) {
		return `<div class="empty-state settings-empty">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No suppliers match “${esc(supSearch.trim())}”</strong>
			<p>Try a different supplier name, contact or category.</p>
		</div>`;
	}
	return `<div class="entity-grid">${list.map((s) => {
		const poCount = state.purchaseOrders.filter((p) => p.supplierId === s.id).length;
		const cats = s.categories.split(',').map((x) => x.trim()).filter(Boolean);
		return `<article class="entity-card">
			<div class="entity-top">
				<span class="entity-avatar tint-green">${esc(initialsOf(s.name))}</span>
				<div class="entity-title">
					<h3>${esc(s.name)}</h3>
					<p>${esc(s.contact || 'No contact person')}${s.phone ? ` · ${esc(s.phone)}` : ''}</p>
				</div>
				<div class="row-actions">
					<button class="icon-action" type="button" data-edit-supplier="${s.id}" aria-label="Edit ${esc(s.name)}" title="Edit supplier">${icon('pen')}</button>
					<button class="icon-action danger" type="button" data-del-supplier="${s.id}" aria-label="Delete ${esc(s.name)}" title="Delete supplier">${icon('trash')}</button>
				</div>
			</div>
			<div class="entity-tags">
				${cats.map((c) => `<span class="badge badge-neutral">${esc(c)}</span>`).join('')}
				<span class="badge badge-info">${icon('calendar')}${esc(s.terms)}</span>
			</div>
			<div class="entity-credit">
				<div class="entity-credit-top"><span>On-time delivery</span><strong>${s.onTime}%</strong></div>
				<div class="entity-meter ${s.onTime < 90 ? 'mid' : ''}"><i style="width:${Math.max(0, Math.min(100, s.onTime))}%"></i></div>
				<small>${plural(poCount, 'purchase order')} on record</small>
			</div>
		</article>`;
	}).join('')}</div>`;
}

function suppliersHtml(): string {
	return `${panelHead(
		'Suppliers',
		`${plural(state.suppliers.length, 'supplier')} · feed mills, vet distributors and equipment dealers used on purchase orders`,
		`<div class="input-group settings-search">
			${icon('search')}
			<input class="input" id="sup-search" type="search" placeholder="Search supplier or category…" value="${esc(supSearch)}" aria-label="Search suppliers" autocomplete="off" />
		</div>
		<button class="btn btn-primary" type="button" data-add-supplier>${icon('plus')} Add supplier</button>`,
	)}
	<div id="sup-list">${supplierCardsHtml()}</div>`;
}

function openSupplierModal(supplierId?: string): void {
	const editing = supplierId ? state.suppliers.find((s) => s.id === supplierId) : undefined;
	if (supplierId && !editing) {
		toast('That supplier no longer exists.', 'error');
		return;
	}
	const s = editing;
	openModal(`<form id="supplier-form" novalidate>
		<div class="modal-head">
			<p class="eyebrow">${icon('truck')} ${editing ? 'Edit supplier' : 'New supplier'}</p>
			<h2>${editing ? esc(editing.name) : 'Add a supplier'}</h2>
			<p>Suppliers appear on purchase orders and receiving records, with their payment terms and on-time delivery track record.</p>
		</div>
		<div class="modal-body">
			<div class="form-grid">
				<div class="field span-2">
					<label for="sp-name">Supplier name</label>
					<input class="input" id="sp-name" type="text" maxlength="90" value="${esc(s?.name ?? '')}" placeholder="e.g. Farmwell Feeds Mindanao Corp." autocomplete="off" />
				</div>
				<div class="field">
					<label for="sp-contact">Contact person</label>
					<input class="input" id="sp-contact" type="text" maxlength="80" value="${esc(s?.contact ?? '')}" placeholder="e.g. Grace Lim" autocomplete="off" />
				</div>
				<div class="field">
					<label for="sp-phone">Phone</label>
					<input class="input" id="sp-phone" type="tel" maxlength="40" value="${esc(s?.phone ?? '')}" placeholder="e.g. 0917 555 0142" autocomplete="off" />
				</div>
				<div class="field span-2">
					<label for="sp-categories">What do they supply?</label>
					<input class="input" id="sp-categories" type="text" maxlength="80" value="${esc(s?.categories ?? '')}" placeholder="e.g. Feeds, Vet Supplies" autocomplete="off" />
					<span class="hint">Comma-separated categories. Used to suggest suppliers for new purchase orders.</span>
				</div>
				<div class="field">
					<label for="sp-terms">Payment terms</label>
					<input class="input" id="sp-terms" type="text" maxlength="40" value="${esc(s?.terms ?? '')}" placeholder="e.g. COD, 7 days, 15 days" autocomplete="off" />
				</div>
				<div class="field">
					<label for="sp-ontime">On-time delivery (%)</label>
					<input class="input" id="sp-ontime" type="number" min="0" max="100" step="1" inputmode="numeric" value="${s ? s.onTime : 95}" placeholder="e.g. 95" />
				</div>
			</div>
			<div class="form-error" id="sp-error" hidden></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">${editing ? 'Supplier name changes apply to open purchase orders too.' : 'New suppliers start with a clean purchase order history.'}</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="submit">${icon('check')} ${editing ? 'Save changes' : 'Add supplier'}</button>
		</div>
	</form>`, { className: 'modal-md', label: editing ? 'Edit supplier' : 'Add supplier' });

	const form = $<HTMLFormElement>('supplier-form');
	form.addEventListener('submit', (e) => {
		e.preventDefault();
		clearInline('sp-error');
		const res = saveSupplier(state, {
			name: val('sp-name'),
			contact: val('sp-contact'),
			phone: val('sp-phone'),
			categories: val('sp-categories'),
			terms: val('sp-terms'),
			onTime: numVal('sp-ontime', NaN),
		}, editing?.id);
		if (!res.ok || !res.data) {
			showInline('sp-error', res.error ?? 'Could not save the supplier.');
			return;
		}
		const saved = res.data.supplier;
		closeModal();
		state = loadState();
		renderAll();
		toast(editing ? `${saved.name} updated.` : `${saved.name} added to the supplier list.`);
	});
	window.setTimeout(() => $<HTMLInputElement>('sp-name').focus(), 60);
}

function confirmDeleteSupplier(id: string): void {
	const s = state.suppliers.find((x) => x.id === id);
	if (!s) return;
	openConfirm({
		title: `Delete ${esc(s.name)}?`,
		message: 'This removes the supplier from the supplier list. Suppliers with purchase order history cannot be deleted so receiving records stay auditable.',
		confirmLabel: 'Delete supplier',
		tone: 'danger',
		onConfirm: () => {
			const res = deleteSupplier(state, id);
			if (!res.ok) {
				toast(res.error ?? 'Could not delete the supplier.', 'error');
				return;
			}
			state = loadState();
			renderAll();
			toast(`${s.name} deleted.`);
		},
	});
}

/* ------------------------------ Security ----------------------------- */

function securityHtml(): string {
	const auth: AuthRecord | null = currentAuth();
	const mins = Math.max(0, Math.round(sessionRemainingMs() / 60000));
	return `<div class="settings-cols">
		<section class="card settings-card">
			<form id="pw-form" novalidate autocomplete="off">
				<div class="settings-card-head">
					<div>
						<h2>Change password</h2>
						<p>Use at least 8 characters with a mix of letters and numbers. Changing the password signs out every other open session.</p>
					</div>
				</div>
				<div class="settings-card-body">
					<div class="form-grid">
						<div class="field span-2">
							<label for="pw-current">Current password</label>
							<input class="input" id="pw-current" type="password" autocomplete="current-password" placeholder="Enter your current password" />
						</div>
						<div class="field">
							<label for="pw-new">New password</label>
							<input class="input" id="pw-new" type="password" autocomplete="new-password" placeholder="At least 8 characters, letters and numbers" />
							<div class="pw-meter" id="pw-meter2" data-score="0" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
							<div class="pw-row"><span>Password strength</span><strong id="pw-label2">Too short</strong></div>
						</div>
						<div class="field">
							<label for="pw-confirm">Confirm new password</label>
							<input class="input" id="pw-confirm" type="password" autocomplete="new-password" placeholder="Type the new password again" />
						</div>
					</div>
					<div class="form-error" id="pw-error" hidden></div>
				</div>
				<div class="settings-card-foot">
					<span class="foot-left">Passwords are hashed with PBKDF2-SHA-256 and a random salt.</span>
					<button class="btn btn-primary" type="submit">${icon('shield')} Update password</button>
				</div>
			</form>
		</section>

		<aside class="settings-side">
			<section class="card side-card">
				<h3>Owner account</h3>
				<div class="account-rows">
					<div><span>Username</span><strong>${esc(auth?.username ?? '—')}</strong></div>
					<div><span>Display name</span><strong>${esc(auth?.displayName ?? state.settings.owner)}</strong></div>
					<div><span>Role</span><strong>Owner · full access</strong></div>
					<div><span>Account created</span><strong>${formatDateTime(auth?.createdAt)}</strong></div>
					<div><span>Last sign in</span><strong>${formatDateTime(auth?.lastLoginAt)}</strong></div>
					<div><span>This session locks in</span><strong>${mins} minute${mins === 1 ? '' : 's'} idle</strong></div>
				</div>
				<button class="btn btn-ghost btn-block" type="button" data-sec-action="signout">${icon('logout')} Sign out of this device</button>
			</section>
			<section class="card side-card side-tip">
				<span class="side-tip-ico">${icon('shield')}</span>
				<div>
					<h3>How access is protected</h3>
					<p>Every store page checks for a signed-in session, failed sign-ins lock for 60 seconds, and idle sessions expire after 30 minutes. Your credentials never leave this browser.</p>
				</div>
			</section>
		</aside>
	</div>`;
}

function updatePwStrength(): void {
	const input = document.getElementById('pw-new') as HTMLInputElement | null;
	const meter = document.getElementById('pw-meter2');
	const label = document.getElementById('pw-label2');
	if (!input || !meter || !label) return;
	const s = passwordStrength(input.value);
	meter.dataset.score = String(input.value ? s.score : 0);
	label.textContent = input.value ? s.label : 'Too short';
}

async function handlePasswordSubmit(form: HTMLFormElement): Promise<void> {
	clearInline('pw-error');
	const current = ($('pw-current') as HTMLInputElement).value;
	const next = ($('pw-new') as HTMLInputElement).value;
	const confirm = ($('pw-confirm') as HTMLInputElement).value;
	if (!current) {
		showInline('pw-error', 'Enter your current password.');
		($('pw-current') as HTMLInputElement).focus();
		return;
	}
	const pErr = passwordProblem(next);
	if (pErr) {
		showInline('pw-error', pErr);
		($('pw-new') as HTMLInputElement).focus();
		return;
	}
	if (next !== confirm) {
		showInline('pw-error', 'New password and confirmation do not match.');
		($('pw-confirm') as HTMLInputElement).focus();
		return;
	}
	const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
	if (btn) btn.disabled = true;
	const res = await changePassword({ current, next, confirm });
	if (btn) btn.disabled = false;
	if (!res.ok) {
		showInline('pw-error', res.error ?? 'Could not update the password.');
		return;
	}
	state = loadState();
	renderAll();
	const formEl = document.getElementById('pw-form');
	if (formEl) (formEl as HTMLFormElement).reset();
	updatePwStrength();
	toast('Password updated. Other open sessions were signed out.');
}

/* -------------------------------- Data ------------------------------- */

function dataHtml(): string {
	const counts = `${plural(state.products.length, 'product')} · ${plural(state.customers.length, 'farm account')} · ${plural(state.suppliers.length, 'supplier')} · ${plural(state.sales.length, 'sale')} · ${plural(state.purchaseOrders.length, 'purchase order')} · ${plural(state.deliveries.length, 'delivery')}`;
	return `${panelHead('Data &amp; sample store', 'Start from a blank store, load a realistic sample dataset for demos, or wipe everything on this device.')}
	<div class="data-grid">
		<section class="card data-card">
			<span class="data-ico">${icon('sparkle')}</span>
			<h3>Load sample store</h3>
			<p>Fills the store with a complete demo dataset: 13 feed, vet and equipment products with lots and expiry dates, five farm accounts with utang invoices and payments, four suppliers, purchase orders, scheduled deliveries and a full day of counter sales.</p>
			<ul class="data-list">
				<li>${icon('check')}Keeps your login — the profile switches to the sample store</li>
				<li>${icon('check')}Great for walkthroughs and testing every module</li>
				<li>${icon('alert')}Replaces all current products, stock and transactions</li>
			</ul>
			<button class="btn btn-primary" type="button" data-data-action="sample">${icon('reset')} Load sample store</button>
		</section>

		<section class="card data-card">
			<span class="data-ico">${icon('trash')}</span>
			<h3>Clear store data</h3>
			<p>Erases every product, farm account, supplier, sale, utang invoice, payment, purchase order, delivery and breakdown log — then starts again with zero opening float and today’s date.</p>
			<ul class="data-list">
				<li>${icon('check')}Keeps your login and store profile</li>
				<li>${icon('check')}Useful when you want a clean slate for a new store</li>
				<li>${icon('alert')}Cannot be undone</li>
			</ul>
			<button class="btn btn-ghost data-danger" type="button" data-data-action="wipe">${icon('trash')} Clear store data</button>
		</section>

		<section class="card data-card">
			<span class="data-ico">${icon('lock')}</span>
			<h3>Factory reset</h3>
			<p>Erases the store data, the store profile and the owner account on this device. You will be returned to first-time setup to create a new store and owner login.</p>
			<ul class="data-list">
				<li>${icon('alert')}Removes your login and all saved data</li>
				<li>${icon('alert')}Cannot be undone</li>
			</ul>
			<button class="btn btn-danger" type="button" data-data-action="nuke">${icon('alert')} Erase everything</button>
		</section>
	</div>
	<div class="data-summary">
		<span class="data-summary-ico">${icon('info')}</span>
		<span><strong>Currently saved in this browser:</strong> ${counts}. Store: ${esc(state.settings.storeName)}${state.settings.location ? ` · ${esc(state.settings.location)}` : ''}.</span>
	</div>`;
}

function handleDataAction(action: string): void {
	if (action === 'sample') {
		openConfirm({
			title: 'Load the sample store?',
			message: 'This replaces all products, stock, farm accounts, utang, purchase orders, deliveries and counter sales with the full demo dataset, and switches the store profile to the sample store (San Isidro Feeds & Vet Supply · Rosa Mendoza). Your login stays the same.',
			confirmLabel: 'Load sample data',
			tone: 'danger',
			onConfirm: () => {
				resetDemoData();
				window.location.href = appPath('/');
			},
		});
	} else if (action === 'wipe') {
		openConfirm({
			title: 'Clear all store data?',
			message: 'Every product, farm account, supplier, sale, utang invoice, payment, purchase order and delivery will be erased, and the opening float resets to ₱0. Your login and store profile are kept. This cannot be undone.',
			confirmLabel: 'Clear store data',
			tone: 'danger',
			onConfirm: () => {
				resetStoreData(true);
				window.location.href = appPath('/settings?tab=data');
			},
		});
	} else if (action === 'nuke') {
		openConfirm({
			title: 'Erase everything on this device?',
			message: 'This removes the store data, store profile and owner account from this browser. You will land on first-time setup and must create a new store and login. This cannot be undone.',
			confirmLabel: 'Yes, erase everything',
			tone: 'danger',
			onConfirm: () => {
				eraseEverything();
				window.location.href = appPath('/login');
			},
		});
	}
}

/* -------------------------------- Events ----------------------------- */

$('settings-tabs').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-stab]');
	if (!btn) return;
	const nextTab = btn.dataset.stab as Tab | undefined;
	if (!nextTab || !TABS.includes(nextTab)) return;
	selectTab(nextTab);
});

view.addEventListener('click', (e) => {
	const target = e.target as HTMLElement;

	const goto = target.closest<HTMLElement>('[data-goto-tab]');
	if (goto) {
		selectTab((goto.dataset.gotoTab ?? 'store') as Tab);
		return;
	}
	if (target.closest('[data-add-product]')) {
		openProductModal();
		return;
	}
	const editProd = target.closest<HTMLElement>('[data-edit-product]');
	if (editProd) {
		openProductModal(editProd.dataset.editProduct);
		return;
	}
	const delProd = target.closest<HTMLElement>('[data-del-product]');
	if (delProd) {
		confirmDeleteProduct(delProd.dataset.delProduct ?? '');
		return;
	}
	if (target.closest('[data-add-customer]')) {
		openCustomerModal();
		return;
	}
	const editCust = target.closest<HTMLElement>('[data-edit-customer]');
	if (editCust) {
		openCustomerModal(editCust.dataset.editCustomer);
		return;
	}
	const delCust = target.closest<HTMLElement>('[data-del-customer]');
	if (delCust) {
		confirmDeleteCustomer(delCust.dataset.delCustomer ?? '');
		return;
	}
	if (target.closest('[data-add-supplier]')) {
		openSupplierModal();
		return;
	}
	const editSup = target.closest<HTMLElement>('[data-edit-supplier]');
	if (editSup) {
		openSupplierModal(editSup.dataset.editSupplier);
		return;
	}
	const delSup = target.closest<HTMLElement>('[data-del-supplier]');
	if (delSup) {
		confirmDeleteSupplier(delSup.dataset.delSupplier ?? '');
		return;
	}
	const secBtn = target.closest<HTMLElement>('[data-sec-action]');
	if (secBtn && secBtn.dataset.secAction === 'signout') {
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
		return;
	}
	const dataBtn = target.closest<HTMLElement>('[data-data-action]');
	if (dataBtn) {
		handleDataAction(dataBtn.dataset.dataAction ?? '');
	}
});

view.addEventListener('submit', (e) => {
	const form = e.target as HTMLFormElement;
	if (form.id === 'store-form') {
		e.preventDefault();
		handleStoreSubmit(form);
	} else if (form.id === 'pw-form') {
		e.preventDefault();
		void handlePasswordSubmit(form);
	}
});

view.addEventListener('input', (e) => {
	const target = e.target as HTMLInputElement;
	if (target.id === 'prod-search') {
		prodSearch = target.value;
		const host = document.getElementById('prod-list');
		if (host) host.innerHTML = productRowsHtml();
	} else if (target.id === 'cust-search') {
		custSearch = target.value;
		const host = document.getElementById('cust-list');
		if (host) host.innerHTML = customerCardsHtml();
	} else if (target.id === 'sup-search') {
		supSearch = target.value;
		const host = document.getElementById('sup-list');
		if (host) host.innerHTML = supplierCardsHtml();
	} else if (target.id === 'pw-new') {
		updatePwStrength();
	}
});

view.addEventListener('change', (e) => {
	const target = e.target as HTMLSelectElement;
	if (target.id === 'prod-cat') {
		prodCat = target.value as 'All' | Category;
		const host = document.getElementById('prod-list');
		if (host) host.innerHTML = productRowsHtml();
	}
});

initShell(state);
renderAll();
