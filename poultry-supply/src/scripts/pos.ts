import {
	addDays,
	customerById,
	customerBalance,
	customerCredit,
	createSale,
	esc,
	fmtDate,
	fmtKg,
	fmtTime,
	isLowStock,
	loadState,
	peso,
	productById,
	round2,
	salesSummary,
	todaySales,
	totalKg,
	unitPrice,
	variantLabel,
	type AppState,
	type CartLine,
	type Category,
	type Invoice,
	type PaymentMethod,
	type Product,
	type Sale,
	type Variant,
} from '../lib/store';
import { icon, initShell, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

const state: AppState = loadState();

let cart: CartLine[] = [];
let selectedCustomer = '';
let categoryFilter: 'All' | Category = 'All';
let search = '';
let method: PaymentMethod = 'cash';
let cashInput = '';
let gcashRef = '';
let splitCash = '';
let splitRef = '';

const $ = (id: string) => document.getElementById(id)!;
const grid = $('product-grid');
const ticket = $('pos-ticket');
const mobileBar = $('pos-mobile-bar');
const searchInput = $('pos-search') as HTMLInputElement;

function fmtQty(q: number): string {
	const rounded = Math.round(q * 100) / 100;
	return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function categoryStyle(cat: Category): { cls: string; icon: string } {
	if (cat === 'Feeds') return { cls: 'cat-feed', icon: 'leaf' };
	if (cat === 'Vet Supplies') return { cls: 'cat-vet', icon: 'shield' };
	return { cls: 'cat-equip', icon: 'tool' };
}

function cartCount(): number {
	return round2(cart.reduce((sum, l) => sum + l.qty, 0));
}

function cartTotal(): number {
	return round2(cart.reduce((sum, l) => {
		const p = productById(state, l.productId);
		return p ? sum + unitPrice(p, l.variant) * l.qty : sum;
	}, 0));
}

function cartQtyFor(productId: string): number {
	return round2(cart.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.qty, 0));
}

interface BreakInfo {
	kiloQty: number;
	sackQty: number;
	needOpen: number;
	availableSacks: number;
	exceeds: boolean;
}

function breakInfo(p: Product): BreakInfo {
	const kiloQty = cart.filter((l) => l.productId === p.id && l.variant === 'kilo').reduce((s, l) => s + l.qty, 0);
	const sackQty = cart.filter((l) => l.productId === p.id && l.variant === 'sack').reduce((s, l) => s + l.qty, 0);
	if (p.kind !== 'dual' || kiloQty <= 0) return { kiloQty, sackQty, needOpen: 0, availableSacks: p.sacks - sackQty, exceeds: false };
	const needOpen = Math.max(0, Math.ceil((kiloQty - p.looseKg - 0.0001) / p.sackKg));
	const availableSacks = p.sacks - sackQty;
	return { kiloQty, sackQty, needOpen, availableSacks, exceeds: needOpen > availableSacks };
}

function defaultSplitFor(total: number): number {
	return Math.max(1, Math.floor(total / 2));
}

function syncSplitWithTotal(): void {
	const total = cartTotal();
	if (method !== 'split') return;
	if (total <= 0) {
		splitCash = '';
		return;
	}
	const n = Number(splitCash);
	if (splitCash === '' || !Number.isFinite(n) || n <= 0 || n + 0.001 >= total) {
		splitCash = String(defaultSplitFor(total));
	}
}

/* ----------------------------- Today stat ---------------------------- */

function renderToday(): void {
	const t = salesSummary(state, todaySales(state));
	$('pos-today-total').textContent = peso(t.total);
	$('pos-today-count').textContent = `${t.count} receipt${t.count === 1 ? '' : 's'} today`;
}

/* ------------------------------ Catalog ------------------------------ */

function renderCats(): void {
	const counts: Record<string, number> = { All: state.products.length, Feeds: 0, 'Vet Supplies': 0, Equipment: 0 };
	for (const p of state.products) counts[p.category] = (counts[p.category] ?? 0) + 1;
	if (categoryFilter !== 'All' && !(counts[categoryFilter] > 0)) categoryFilter = 'All';
	$('pos-cats').querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((b) => {
		const cat = b.dataset.cat ?? 'All';
		const n = counts[cat] ?? 0;
		const badge = b.querySelector<HTMLElement>('[data-cat-count]');
		if (badge) badge.textContent = String(n);
		b.hidden = cat !== 'All' && n === 0;
		b.classList.toggle('active', cat === categoryFilter);
	});
}

function renderProducts(): void {
	if (!state.products.length) {
		grid.innerHTML = `<div class="empty-state pos-empty">
			<span class="empty-ico">${icon('box')}</span>
			<strong>Your catalog is empty</strong>
			<p>Add your first feed, vet supply or equipment item in Settings to start selling at the counter. Feed items can be sold by whole sack or tingi kilo.</p>
			<div class="empty-actions">
				<a class="btn btn-primary" href="${appPath('/settings?tab=products')}">${icon('plus')} Add products</a>
				<a class="btn btn-ghost" href="${appPath('/settings?tab=data')}">${icon('sparkle')} Load sample store</a>
			</div>
		</div>`;
		return;
	}

	const q = search.trim().toLowerCase();
	const list = state.products.filter((p) => {
		const matchesCat = categoryFilter === 'All' || p.category === categoryFilter;
		const haystack = `${p.name} ${p.shortName} ${p.brand} ${p.sku} ${p.category} ${p.description}`.toLowerCase();
		return matchesCat && (!q || haystack.includes(q));
	});

	if (!list.length) {
		grid.innerHTML = `<div class="empty-state pos-empty">
			<span class="empty-ico">${icon('search')}</span>
			<strong>No products match your search</strong>
			<p>Try a shorter search, or clear the filters to see all feed, vet and equipment items.</p>
			<button class="btn btn-sm btn-ghost" type="button" data-clear-filters>${icon('reset')} Clear filters</button>
		</div>`;
		return;
	}

	grid.innerHTML = list.map((p) => {
		const ci = categoryStyle(p.category);
		const out = p.kind === 'dual' ? totalKg(p) <= 0 : p.stock <= 0;
		const low = isLowStock(p);
		const inCart = cartQtyFor(p.id);
		const badge = inCart > 0
			? `<span class="badge badge-success">${icon('check')}In order · ${fmtQty(inCart)}</span>`
			: out
				? `<span class="badge badge-danger">Out of stock</span>`
				: low
					? `<span class="badge badge-warn">Low stock</span>`
					: '';
		const stockLine = p.kind === 'dual'
			? `${p.sacks} sack${p.sacks === 1 ? '' : 's'} · ${p.looseKg > 0 ? `${fmtKg(p.looseKg)} loose` : 'no loose stock'}`
			: `${p.stock} ${p.unitLabel}${p.stock === 1 ? '' : 's'} on hand`;
		const stockCls = out ? 'out' : low ? 'low' : '';

		let actions = '';
		if (p.kind === 'dual') {
			actions = `<div class="variant-row">
				<button class="variant-btn" type="button" data-add data-product="${p.id}" data-variant="sack" ${p.sacks <= 0 ? 'disabled' : ''} aria-label="Add one sack of ${esc(p.shortName)} for ${peso(p.priceSack)}">
					<span class="v-label">Sack · ${p.sackKg} kg</span>
					<span class="v-price">${peso(p.priceSack)}</span>
				</button>
				<button class="variant-btn" type="button" data-add data-product="${p.id}" data-variant="kilo" ${totalKg(p) <= 0 ? 'disabled' : ''} aria-label="Add one kilo of ${esc(p.shortName)} for ${peso(p.priceKilo)}">
					<span class="v-label">Tingi · per kg</span>
					<span class="v-price">${peso(p.priceKilo)}<small>/kg</small></span>
				</button>
			</div>`;
		} else {
			actions = `<button class="unit-add" type="button" data-add data-product="${p.id}" data-variant="unit" ${out ? 'disabled' : ''} aria-label="Add ${esc(p.shortName)} for ${peso(p.price)}">
				<span class="u-add">${icon('plus')}Add to order</span>
				<span class="u-price"><strong>${peso(p.price)}</strong><small>/${p.unitLabel}</small></span>
			</button>`;
		}

		return `<article class="product-card${inCart > 0 ? ' in-cart' : ''}${out ? ' is-out' : ''}" data-product-card="${p.id}">
			<div class="product-top">
				<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
				${badge}
			</div>
			<div class="product-title">
				<h3 class="product-name">${esc(p.shortName)}</h3>
				<p class="product-meta">${esc(p.brand)} · ${esc(p.description)}</p>
			</div>
			<div class="product-stock ${stockCls}">${icon('box')}<span>${stockLine}</span></div>
			${actions}
		</article>`;
	}).join('');
}

/* ------------------------------- Ticket ------------------------------ */

function customerOptions(): string {
	const opts = state.customers.map((c) => {
		const balance = customerBalance(state, c.id);
		return `<option value="${c.id}" ${selectedCustomer === c.id ? 'selected' : ''}>${esc(c.name)} · ${peso(balance)} utang</option>`;
	}).join('');
	return `<option value="" ${selectedCustomer === '' ? 'selected' : ''}>Walk-in customer · pay now</option>${opts}`;
}

function creditMiniHtml(): string {
	const c = customerById(state, selectedCustomer);
	if (!c) return `<span>Walk-in · pay now with cash or GCash</span><span></span>`;
	const cr = customerCredit(state, c.id);
	const total = cartTotal();
	const after = method === 'utang' ? round2(cr.balance + total) : cr.balance;
	return `<span>Utang balance <strong>${peso(cr.balance)}</strong> of ${peso(cr.limit)}</span>
		<span class="${cr.available - (method === 'utang' ? total : 0) < 0 ? 'warn' : ''}">${peso(Math.max(0, cr.available - (method === 'utang' ? total : 0)))} left${method === 'utang' && total > 0 ? ` · new ${peso(after)}` : ''}</span>`;
}

function cartLinesHtml(): string {
	if (!cart.length) {
		return `<div class="cart-empty">
			<span class="empty-ico">${icon('cart')}</span>
			<strong>No items yet</strong>
			<span>Tap a sack, kilo, or supply on the left to start the order.</span>
		</div>`;
	}

	return cart.map((line, idx) => {
		const p = productById(state, line.productId)!;
		const price = unitPrice(p, line.variant);
		const unit = variantLabel(p, line.variant);
		const variantText = line.variant === 'sack' ? `Sack · ${p.sackKg} kg` : line.variant === 'kilo' ? 'Tingi · per kg' : `Per ${unit}`;
		const step = line.variant === 'kilo' ? 0.5 : 1;
		const min = line.variant === 'kilo' ? 0.5 : 1;
		let note = '';
		if (line.variant === 'kilo' && p.kind === 'dual') {
			const bi = breakInfo(p);
			if (bi.exceeds) {
				note = `<div class="cart-break-note bad">${icon('alert')}<span>Needs ${bi.needOpen} sack${bi.needOpen === 1 ? '' : 's'} opened, but only ${Math.max(0, bi.availableSacks)} unreserved. Reduce kilos or remove a whole sack.</span></div>`;
			} else if (bi.needOpen > 0) {
				note = `<div class="cart-break-note">${icon('info')}<span>Opens ${bi.needOpen} whole sack${bi.needOpen === 1 ? '' : 's'} at checkout → ${fmtKg(bi.needOpen * p.sackKg)} loose. Leftover stays in stock for the next tingi sale.</span></div>`;
			}
		}
		return `<div class="cart-line">
			<div class="cart-line-top">
				<div class="cart-line-name">
					<strong>${esc(p.shortName)}</strong>
					<span class="variant-tag${line.variant === 'kilo' ? ' is-kilo' : ''}">${variantText}</span>
				</div>
				<span class="cart-line-total">${peso(round2(price * line.qty))}</span>
			</div>
			<div class="cart-line-bottom">
				<div class="qty-stepper">
					<button class="qty-btn" type="button" data-step="-${step}" data-index="${idx}" aria-label="Decrease quantity of ${esc(p.shortName)}">${icon('minus')}</button>
					<input class="qty-input" type="number" inputmode="decimal" data-qty-input data-index="${idx}" value="${line.qty}" min="${min}" step="${step}" aria-label="Quantity of ${esc(p.shortName)}" />
					<button class="qty-btn" type="button" data-step="${step}" data-index="${idx}" aria-label="Increase quantity of ${esc(p.shortName)}">${icon('plus')}</button>
				</div>
				<span class="cart-unit-price">${peso(price)} / ${unit}</span>
				<button class="line-remove" type="button" data-remove="${idx}" aria-label="Remove ${esc(p.shortName)} from order">${icon('trash')}</button>
			</div>
			${note}
		</div>`;
	}).join('');
}

function cashMetaHtml(): string {
	const total = cartTotal();
	if (total <= 0) return `<span>Add items to take payment</span>`;
	if (cashInput.trim() === '') return `<span>Enter cash received or tap Exact</span>`;
	const cash = Number(cashInput);
	if (!Number.isFinite(cash)) return `<span>Enter a valid amount</span>`;
	if (cash + 0.004 >= total) return `<span>Change due</span><strong class="ok">${peso(round2(cash - total))}</strong>`;
	return `<span>Still short</span><strong class="short">${peso(round2(total - cash))}</strong>`;
}

function splitMetaHtml(): string {
	const total = cartTotal();
	const cash = Number(splitCash);
	if (splitCash.trim() === '' || !Number.isFinite(cash) || cash <= 0) return `<span>Enter the cash portion</span>`;
	if (cash + 0.004 >= total) return `<span class="short">Cash portion must be less than the total</span>`;
	return `<span>GCash balance${splitRef.trim() ? ` · ${esc(splitRef.trim())}` : ''}</span><strong>${peso(round2(total - cash))}</strong>`;
}

function paymentPanelHtml(): string {
	const total = cartTotal();
	if (method === 'cash') {
		return `<div class="cash-row">
				<div class="input-affix">
					<span>₱</span>
					<input class="input" id="cash-input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Cash received" value="${esc(cashInput)}" aria-label="Cash received" autocomplete="off" />
				</div>
				<button class="quick-cash" type="button" data-cash="exact">Exact</button>
				<button class="quick-cash" type="button" data-cash="100">+₱100</button>
				<button class="quick-cash" type="button" data-cash="500">+₱500</button>
			</div>
			<div class="pay-meta" id="cash-meta">${cashMetaHtml()}</div>`;
	}
	if (method === 'gcash') {
		const acctName = state.settings.cashier || state.settings.owner || 'Store owner';
		const number = state.settings.phone || 'GCash number not set';
		return `<div class="gcash-box">
				${icon('gcash')}
				<div><strong>Send ${peso(total)} via GCash</strong><small>${esc(number)} · ${esc(acctName)} · ${esc(state.settings.shortName || state.settings.storeName)}</small></div>
			</div>
			<input class="input" id="gcash-ref" type="text" placeholder="GCash reference no. (optional)" value="${esc(gcashRef)}" aria-label="GCash reference number" autocomplete="off" />`;
	}
	if (method === 'split') {
		return `<div class="split-grid">
				<div class="input-affix">
					<span>₱</span>
					<input class="input" id="split-cash" type="number" min="0" step="1" inputmode="decimal" placeholder="Cash portion" value="${esc(splitCash)}" aria-label="Cash portion" autocomplete="off" />
				</div>
				<input class="input" id="split-ref" type="text" placeholder="GCash ref (optional)" value="${esc(splitRef)}" aria-label="GCash reference number" autocomplete="off" />
			</div>
			<div class="pay-meta" id="split-meta">${splitMetaHtml()}</div>`;
	}
	// Utang
	const c = customerById(state, selectedCustomer);
	if (!c) {
		return `<div class="form-error">${icon('alert')}<span>Select a farm customer above to charge this sale to their utang.</span></div>`;
	}
	const cr = customerCredit(state, c.id);
	if (total > cr.available + 0.001) {
		return `<div class="form-error">${icon('alert')}<span><strong>${esc(c.name)}</strong> is over the credit limit by ${peso(round2(total - cr.available))}. Collect a payment first or choose another method.</span></div>`;
	}
	return `<div class="form-info">${icon('book')}<span><strong>${esc(c.name)}</strong> · ${peso(total)} will be added to utang, due ${fmtDate(addDays(state.demoDate, c.terms))}. Credit left after this sale: <strong>${peso(round2(cr.available - total))}</strong>.</span></div>`;
}

function checkoutError(): string {
	if (!cart.length) return 'Add items to start an order.';
	for (const line of cart) {
		const p = productById(state, line.productId);
		if (!p) return 'One of the items is no longer available.';
	}
	const seen = new Set<string>();
	for (const line of cart) {
		if (seen.has(line.productId)) continue;
		seen.add(line.productId);
		const p = productById(state, line.productId)!;
		if (p.kind === 'dual') {
			if (breakInfo(p).exceeds) return 'Not enough whole sacks for the tingi quantity in the order.';
		} else {
			const qty = cart.filter((l) => l.productId === p.id).reduce((s, l) => s + l.qty, 0);
			if (qty > p.stock) return `Only ${p.stock} ${p.unitLabel}${p.stock === 1 ? '' : 's'} of ${p.shortName} left in stock.`;
		}
	}
	const total = cartTotal();
	if (method === 'cash') {
		if (cashInput.trim() === '') return 'Enter the cash received.';
		const cash = Number(cashInput);
		if (!Number.isFinite(cash) || cash + 0.004 < total) return 'Cash received is short.';
	}
	if (method === 'split') {
		const cash = Number(splitCash);
		if (splitCash.trim() === '' || !Number.isFinite(cash) || cash <= 0) return 'Enter the cash portion for the split payment.';
		if (cash + 0.004 >= total) return 'The cash portion must be less than the total.';
	}
	if (method === 'utang') {
		const c = customerById(state, selectedCustomer);
		if (!c) return 'Select a farm customer before charging to utang.';
		const cr = customerCredit(state, c.id);
		if (total > cr.available + 0.001) return `${c.name} is over the credit limit.`;
	}
	return '';
}

function checkoutButtonHtml(): string {
	const total = cartTotal();
	const err = checkoutError();
	const label = method === 'utang' && total > 0
		? `${icon('book')} Charge ${peso(total)} to utang`
		: `${icon('check')} Complete sale${total > 0 ? ` · ${peso(total)}` : ''}`;
	return `<button class="btn btn-amber btn-block checkout-btn" type="button" data-checkout ${err ? 'disabled' : ''} title="${esc(err)}">${label}</button>`;
}

function renderTicket(): void {
	syncSplitWithTotal();
	const total = cartTotal();
	const count = cartCount();

	ticket.innerHTML = `
		<div class="ticket-head">
			<div class="ticket-head-title">
				<h2>Current order</h2>
				<span class="ticket-count" id="ticket-count">${fmtQty(count)} item${count === 1 ? '' : 's'}</span>
			</div>
			${cart.length ? `<button class="ticket-clear" type="button" data-clear>${icon('trash')} Clear</button>` : ''}
		</div>
		<div class="ticket-scroll">
			<div class="ticket-customer">
				<label for="pos-customer">Customer</label>
				<select class="select" id="pos-customer">${customerOptions()}</select>
				<div class="credit-mini" id="credit-mini">${creditMiniHtml()}</div>
			</div>
			<div class="cart-lines" id="cart-lines">${cartLinesHtml()}</div>
		</div>
		<div class="ticket-foot">
			<div class="ticket-total-row">
				<div class="ticket-total-label">
					<span>Total</span>
					<small>${count > 0 ? `${fmtQty(count)} item${count === 1 ? '' : 's'} · VAT included` : 'Nothing in the order yet'}</small>
				</div>
				<strong class="ticket-total-value">${peso(total)}</strong>
			</div>
			<div class="pay-tabs" role="group" aria-label="Payment method">
				<button class="pay-tab${method === 'cash' ? ' active' : ''}" type="button" data-pay="cash" aria-pressed="${method === 'cash'}">${icon('cash')}Cash</button>
				<button class="pay-tab${method === 'gcash' ? ' active' : ''}" type="button" data-pay="gcash" aria-pressed="${method === 'gcash'}">${icon('gcash')}GCash</button>
				<button class="pay-tab${method === 'split' ? ' active' : ''}" type="button" data-pay="split" aria-pressed="${method === 'split'}">${icon('split')}Split</button>
				<button class="pay-tab${method === 'utang' ? ' active' : ''}" type="button" data-pay="utang" aria-pressed="${method === 'utang'}">${icon('book')}Utang</button>
			</div>
			<div class="pay-panel" id="pay-panel">${paymentPanelHtml()}</div>
			${checkoutButtonHtml()}
		</div>`;
}

/* --------------------------- Shared refreshes ------------------------ */

function updateCheckoutButton(): void {
	const holder = ticket.querySelector<HTMLElement>('[data-checkout]');
	if (!holder) return;
	const tmp = document.createElement('div');
	tmp.innerHTML = checkoutButtonHtml();
	const fresh = tmp.firstElementChild;
	if (fresh) holder.replaceWith(fresh);
}

function updateCashMeta(): void {
	const meta = document.getElementById('cash-meta');
	if (meta) meta.innerHTML = cashMetaHtml();
}

function updateSplitMeta(): void {
	const meta = document.getElementById('split-meta');
	if (meta) meta.innerHTML = splitMetaHtml();
}

function updateMobileBar(): void {
	if (!cart.length) {
		mobileBar.hidden = true;
		return;
	}
	mobileBar.hidden = false;
	$('pos-mobile-count').textContent = `${fmtQty(cartCount())} item${cartCount() === 1 ? '' : 's'} in order`;
	$('pos-mobile-total').textContent = peso(cartTotal());
}

function renderAll(): void {
	renderToday();
	renderCats();
	renderProducts();
	renderTicket();
	updateMobileBar();
	updateShell(state);
}

function afterCartChanged(): void {
	syncSplitWithTotal();
}

/* ---------------------------- Add / mutate --------------------------- */

function addToCart(productId: string, variant: Variant): void {
	const p = productById(state, productId);
	if (!p) return;
	const existing = cart.find((l) => l.productId === productId && l.variant === variant);
	if (existing) existing.qty = round2(existing.qty + 1);
	else cart.push({ productId, variant, qty: 1 });
	afterCartChanged();
	renderAll();
}

function resetOrder(): void {
	cart = [];
	selectedCustomer = '';
	method = 'cash';
	cashInput = '';
	gcashRef = '';
	splitCash = '';
	splitRef = '';
}

/* ------------------------------ Receipt ------------------------------ */

function receiptHtml(sale: Sale, invoice?: Invoice): string {
	const customer = customerById(state, sale.customerId);
	const itemRows = sale.items.map((item) => {
		const variantDesc = item.variant === 'sack' ? 'Whole sack' : item.variant === 'kilo' ? 'Tingi · per kilo' : `Per ${item.unitLabel}`;
		return `<div class="r-item">
			<span><strong>${fmtQty(item.qty)}× ${esc(item.name)}</strong><small>${variantDesc} · ${peso(item.unitPrice)} each</small></span>
			<strong>${peso(item.lineTotal)}</strong>
		</div>`;
	}).join('');

	const payLines: string[] = [];
	if (sale.paymentMethod === 'cash') {
		payLines.push(`<div><span>Cash received</span><strong>${peso(sale.cashReceived)}</strong></div>`);
		payLines.push(`<div><span>Change</span><strong>${peso(sale.change)}</strong></div>`);
	} else if (sale.paymentMethod === 'gcash') {
		payLines.push(`<div><span>GCash</span><strong>${peso(sale.gcash)}</strong></div>`);
		if (sale.reference) payLines.push(`<div><span>Reference</span><strong>${esc(sale.reference)}</strong></div>`);
	} else if (sale.paymentMethod === 'split') {
		payLines.push(`<div><span>Cash</span><strong>${peso(sale.cash)}</strong></div>`);
		payLines.push(`<div><span>GCash</span><strong>${peso(sale.gcash)}</strong></div>`);
		if (sale.reference) payLines.push(`<div><span>GCash reference</span><strong>${esc(sale.reference)}</strong></div>`);
	} else {
		payLines.push(`<div><span>Charged to utang</span><strong>${peso(sale.total)}</strong></div>`);
	}

	const creditBlock = sale.paymentMethod === 'utang' && invoice
		? `<div class="receipt-credit"><strong>${esc(customer?.name ?? sale.customerName)}</strong><br />Invoice ${esc(invoice.id)} · Due ${fmtDate(invoice.dueDate, { year: true })}<br />Please settle on or before the due date. Salamat po!</div>`
		: '';

	return `<div class="receipt-success no-print">
			<span class="success-ring">${icon('check')}</span>
			<div>
				<h2>Sale completed</h2>
				<p>${esc(sale.id)} · ${fmtTime(sale.at)} · ${esc(sale.customerName)}</p>
			</div>
		</div>
		<div class="receipt-wrap">
			<div class="receipt-paper" id="receipt-paper">
				<div class="receipt-brand"><strong>HIKARI</strong><span>Supply OS</span></div>
				<div class="receipt-store">
					<h3>${esc(state.settings.storeName)}</h3>
					<p>${esc(state.settings.address)}<br />${esc(state.settings.phone)}</p>
				</div>
				<div class="receipt-meta">
					<div><span>Receipt no.</span><strong>${esc(sale.id)}</strong></div>
					<div><span>Date</span><strong>${fmtDate(state.demoDate, { year: true })} · ${fmtTime(sale.at)}</strong></div>
					<div><span>Customer</span><strong>${esc(sale.customerName)}</strong></div>
					<div><span>Cashier</span><strong>${esc(sale.cashier)}</strong></div>
				</div>
				<div class="receipt-rule"></div>
				<div class="receipt-items">${itemRows}</div>
				<div class="receipt-rule"></div>
				<div class="receipt-total"><span>Total</span><strong>${peso(sale.total)}</strong></div>
				<div class="receipt-paylines">${payLines.join('')}</div>
				${creditBlock}
				<div class="receipt-rule"></div>
				<p class="receipt-thanks">Salamat po! ${icon('leaf')}</p>
				<p class="receipt-small">This serves as your sales receipt. Keep it for your records.</p>
			</div>
		</div>
		<div class="modal-foot no-print">
			<span class="foot-left">Stock and ledger updated automatically.</span>
			<button class="btn btn-ghost" type="button" data-print>${icon('printer')} Print receipt</button>
			<button class="btn btn-primary" type="button" data-modal-close>New sale</button>
		</div>`;
}

/* ------------------------------ Checkout ----------------------------- */

function completeSale(): void {
	const err = checkoutError();
	if (err) {
		toast(err, 'warn');
		return;
	}
	const res = createSale(state, {
		customerId: selectedCustomer || null,
		items: cart.map((l) => ({ ...l })),
		paymentMethod: method,
		cashReceived: method === 'cash' ? Number(cashInput) : undefined,
		cashAmount: method === 'split' ? Number(splitCash) : undefined,
		reference: method === 'gcash' ? gcashRef : method === 'split' ? splitRef : undefined,
	});
	if (!res.ok || !res.data) {
		toast(res.error ?? 'The sale could not be completed.', 'error');
		return;
	}
	const { sale, invoice } = res.data;
	resetOrder();
	renderAll();
	openModal(receiptHtml(sale, invoice), { className: 'modal-sm receipt-modal', label: 'Sale receipt' });
}

/* ------------------------------- Events ------------------------------ */

searchInput.addEventListener('input', () => {
	search = searchInput.value;
	renderProducts();
});

$('pos-cats').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cat]');
	if (!btn) return;
	categoryFilter = (btn.dataset.cat ?? 'All') as 'All' | Category;
	renderCats();
	renderProducts();
});

grid.addEventListener('click', (e) => {
	const target = e.target as HTMLElement;
	if (target.closest('[data-clear-filters]')) {
		search = '';
		searchInput.value = '';
		categoryFilter = 'All';
		renderCats();
		renderProducts();
		return;
	}
	const btn = target.closest<HTMLButtonElement>('[data-add]');
	if (!btn || btn.disabled) return;
	addToCart(btn.dataset.product ?? '', (btn.dataset.variant ?? 'unit') as Variant);
});

ticket.addEventListener('click', (e) => {
	const target = e.target as HTMLElement;

	const payBtn = target.closest<HTMLButtonElement>('[data-pay]');
	if (payBtn) {
		selectedCustomer = (document.getElementById('pos-customer') as HTMLSelectElement | null)?.value ?? selectedCustomer;
		method = (payBtn.dataset.pay ?? 'cash') as PaymentMethod;
		if (method === 'split') {
			splitCash = '';
			syncSplitWithTotal();
		}
		renderTicket();
		return;
	}

	const remove = target.closest<HTMLElement>('[data-remove]');
	if (remove) {
		const idx = Number(remove.dataset.remove);
		if (Number.isInteger(idx)) cart.splice(idx, 1);
		afterCartChanged();
		renderAll();
		return;
	}

	const stepBtn = target.closest<HTMLElement>('[data-step]');
	if (stepBtn) {
		const idx = Number(stepBtn.dataset.index);
		const delta = Number(stepBtn.dataset.step);
		const line = cart[idx];
		if (!line) return;
		line.qty = round2(line.qty + delta);
		if (line.qty <= 0) cart.splice(idx, 1);
		afterCartChanged();
		renderAll();
		return;
	}

	if (target.closest('[data-clear]')) {
		cart = [];
		afterCartChanged();
		renderAll();
		return;
	}

	const quick = target.closest<HTMLElement>('[data-cash]');
	if (quick) {
		const mode = quick.dataset.cash;
		const total = cartTotal();
		if (total <= 0) return;
		cashInput = mode === 'exact' ? String(total) : String(total + Number(mode));
		renderTicket();
		const input = document.getElementById('cash-input') as HTMLInputElement | null;
		input?.focus();
		input?.select();
		return;
	}

	if (target.closest('[data-checkout]')) {
		completeSale();
	}
});

ticket.addEventListener('change', (e) => {
	const target = e.target as HTMLElement;

	if (target.id === 'pos-customer') {
		selectedCustomer = (target as HTMLSelectElement).value;
		if (method === 'utang' && !selectedCustomer) method = 'cash';
		renderTicket();
		return;
	}

	if (target.matches('[data-qty-input]')) {
		const idx = Number((target as HTMLElement).dataset.index);
		const line = cart[idx];
		if (!line) return;
		const value = Number((target as HTMLInputElement).value);
		const min = line.variant === 'kilo' ? 0.5 : 1;
		if (!Number.isFinite(value) || value < min) {
			toast(`Minimum quantity is ${min}${line.variant === 'kilo' ? ' kg' : ''}. Remove the line instead.`, 'warn');
			renderTicket();
			return;
		}
		line.qty = round2(value);
		afterCartChanged();
		renderAll();
	}
});

ticket.addEventListener('input', (e) => {
	const target = e.target as HTMLElement;
	if (target.id === 'cash-input') {
		cashInput = (target as HTMLInputElement).value;
		updateCashMeta();
		updateCheckoutButton();
	} else if (target.id === 'gcash-ref') {
		gcashRef = (target as HTMLInputElement).value;
	} else if (target.id === 'split-cash') {
		splitCash = (target as HTMLInputElement).value;
		updateSplitMeta();
		updateCheckoutButton();
	} else if (target.id === 'split-ref') {
		splitRef = (target as HTMLInputElement).value;
		updateSplitMeta();
	}
});

// Keyboard shortcut: "/" focuses the product search when not typing in a field.
document.addEventListener('keydown', (e) => {
	if (e.key !== '/' || document.body.classList.contains('modal-open')) return;
	const el = document.activeElement as HTMLElement | null;
	if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
	e.preventDefault();
	searchInput.focus();
});

$('pos-mobile-review').addEventListener('click', () => {
	ticket.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// Print button inside any modal (receipt / SOA)
document.addEventListener('click', (e) => {
	if ((e.target as HTMLElement).closest('[data-print]')) window.print();
});

initShell(state);
renderAll();
