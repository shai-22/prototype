import {
	addDays,
	createPurchaseOrder,
	esc,
	fmtDate,
	loadState,
	lowStockProducts,
	markPoInTransit,
	peso,
	productById,
	receivePurchaseOrder,
	relDate,
	round2,
	stockUnits,
	supplierById,
	type AppState,
	type PoStatus,
	type Product,
	type PurchaseOrder,
	type Supplier,
} from '../lib/store';
import { closeModal, icon, initShell, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

let state: AppState = loadState();
let poFilter: 'All' | PoStatus = 'All';

const $ = (id: string) => document.getElementById(id)!;

/* ------------------------------ Helpers ------------------------------ */

function supplierInitials(s: Supplier): string {
	const skip = new Set(['inc', 'corp', 'co', 'the', 'and']);
	return s.name
		.split(/\s+/)
		.filter((w) => !skip.has(w.toLowerCase().replace(/[^a-z]/g, '')))
		.slice(0, 2)
		.map((w) => w[0]?.toUpperCase() ?? '')
		.join('');
}

function supplierTone(s: Supplier | undefined): { cls: string; icon: string } {
	const cats = s?.categories ?? '';
	if (cats.toLowerCase().includes('vet')) return { cls: 'is-vet', icon: 'shield' };
	if (cats.toLowerCase().includes('equip')) return { cls: 'is-equip', icon: 'tool' };
	return { cls: '', icon: 'leaf' };
}

function categoryIcon(p: Product): { cls: string; icon: string } {
	if (p.category === 'Feeds') return { cls: 'cat-feed', icon: 'leaf' };
	if (p.category === 'Vet Supplies') return { cls: 'cat-vet', icon: 'shield' };
	return { cls: 'cat-equip', icon: 'tool' };
}

function unitOf(p: Product): string {
	return p.kind === 'dual' ? 'sack' : p.unitLabel;
}

function defaultCost(p: Product): number {
	return p.kind === 'dual' ? p.costSack : p.cost;
}

function supplierForProduct(p: Product): string {
	const word = p.category === 'Vet Supplies' ? 'vet' : p.category === 'Equipment' ? 'equip' : 'feed';
	const match = state.suppliers.find((s) => s.categories.toLowerCase().includes(word));
	return match?.id ?? state.suppliers[0]?.id ?? '';
}

function poValue(po: PurchaseOrder): number {
	return round2(po.lines.reduce((s, l) => s + l.qty * l.unitCost, 0));
}

function poUnits(po: PurchaseOrder): string {
	// Mixed-unit POs just say "lines"; single-unit feed POs can say sacks.
	const parts = po.lines.map((l) => {
		const p = productById(state, l.productId);
		return p ? unitOf(p) : 'unit';
	});
	const uniq = [...new Set(parts)];
	if (uniq.length === 1) {
		const total = po.lines.reduce((s, l) => s + l.qty, 0);
		return `${total} ${uniq[0]}${total === 1 ? '' : 's'}`;
	}
	return `${po.lines.length} lines`;
}

function statusBadge(status: PoStatus): string {
	if (status === 'Scheduled') return `<span class="badge badge-neutral">${icon('calendar')}Scheduled</span>`;
	if (status === 'In transit') return `<span class="badge badge-info"><span class="pill-dot"></span>In transit</span>`;
	return `<span class="badge badge-success">${icon('check')}Received</span>`;
}

function sortedPos(): PurchaseOrder[] {
	const order: Record<PoStatus, number> = { 'In transit': 0, Scheduled: 1, Received: 2 };
	return [...state.purchaseOrders].sort((a, b) => {
		if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
		if (a.status === 'Received') return (b.receivedDate ?? '').localeCompare(a.receivedDate ?? '') || b.createdAt.localeCompare(a.createdAt);
		return a.expectedDate.localeCompare(b.expectedDate) || b.createdAt.localeCompare(a.createdAt);
	});
}

interface ReorderSuggestion {
	product: Product;
	suggestedQty: number;
	estimatedCost: number;
	onHand: number;
}

function reorderSuggestions(): ReorderSuggestion[] {
	return lowStockProducts(state)
		.map((p) => {
			const onHand = stockUnits(p);
			const target = p.reorderPoint * 1.5;
			const gap = Math.max(0, target - onHand);
			const suggestedQty = p.kind === 'dual' ? Math.max(1, Math.ceil(gap / p.sackKg)) : Math.max(1, Math.ceil(gap));
			return { product: p, suggestedQty, estimatedCost: round2(suggestedQty * defaultCost(p)), onHand };
		})
		.sort((a, b) => b.estimatedCost - a.estimatedCost);
}

/* -------------------------------- KPIs ------------------------------- */

function renderKpis(): void {
	const open = state.purchaseOrders.filter((p) => p.status !== 'Received');
	const transit = open.filter((p) => p.status === 'In transit');
	const scheduled = open.filter((p) => p.status === 'Scheduled');
	const received = state.purchaseOrders.filter((p) => p.status === 'Received');
	const openValue = round2(open.reduce((s, p) => s + poValue(p), 0));
	const receivedValue = round2(received.reduce((s, p) => s + (p.receivedValue ?? 0), 0));
	const rejects = received.reduce((s, p) => s + p.lines.reduce((x, l) => x + (l.receivedDamaged ?? 0), 0), 0);
	const suggestions = reorderSuggestions();
	const reorderCost = round2(suggestions.reduce((s, r) => s + r.estimatedCost, 0));

	$('proc-kpis').innerHTML = `
		<div class="mini-kpi">
			<span class="label">${icon('truck', 'tone-green')}Open purchase orders</span>
			<span class="value">${open.length}</span>
			<span class="hint">${peso(openValue)} on order · ${scheduled.length} scheduled · ${transit.length} in transit</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('clock', 'tone-amber')}Arriving / in transit</span>
			<span class="value">${transit.length}</span>
			<span class="hint">${transit.length ? transit.map((p) => `${p.id.replace(/^PO-\d+-/, 'PO-')} expected ${relDate(p.expectedDate, state.demoDate).toLowerCase()}`).join(' · ') : 'Nothing on the road right now'}</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('check', 'tone-green')}Received value</span>
			<span class="value">${peso(receivedValue)}</span>
			<span class="hint">${received.length} PO${received.length === 1 ? '' : 's'} received${rejects > 0 ? ` · ${rejects} unit${rejects === 1 ? '' : 's'} rejected` : ' · no rejects'}</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('alert', 'tone-terra')}Reorder exposure</span>
			<span class="value">${suggestions.length} <span class="hint" style="font-family:var(--font-sans);font-weight:600">item${suggestions.length === 1 ? '' : 's'} low</span></span>
			<span class="hint">≈ ${peso(reorderCost)} to top up to 1.5× reorder point</span>
		</div>`;
}

/* ------------------------------ PO list ------------------------------ */

function poCardHtml(po: PurchaseOrder): string {
	const sup = supplierById(state, po.supplierId);
	const tone = supplierTone(sup);
	const isReceived = po.status === 'Received';
	const value = poValue(po);
	const totalDamaged = po.lines.reduce((s, l) => s + (l.receivedDamaged ?? 0), 0);
	const totalGood = po.lines.reduce((s, l) => s + (l.receivedGood ?? 0), 0);
	const totalOrdered = po.lines.reduce((s, l) => s + l.qty, 0);

	const lines = po.lines.map((line) => {
		const p = productById(state, line.productId);
		const name = p?.shortName ?? 'Item';
		const unit = p ? unitOf(p) : 'unit';
		const amt = round2(line.qty * line.unitCost);
		let qtyText = `${line.qty}×`;
		let extra = '';
		let cls = '';
		if (isReceived) {
			const good = line.receivedGood ?? 0;
			const bad = line.receivedDamaged ?? 0;
			if (bad > 0) {
				qtyText = `${good}/${line.qty}×`;
				extra = ` · <b style="color:var(--terra-strong)">${bad} rejected</b>`;
				cls = ' is-bad';
			} else if (good < line.qty) {
				qtyText = `${good}/${line.qty}×`;
				extra = ` · ${line.qty - good} short`;
				cls = ' is-short';
			}
		}
		return `<div class="po-line${cls}">
			<div class="po-line-left">
				<span class="po-line-qty">${qtyText}</span>
				<span class="po-line-name">${esc(name)} <small>@ ${peso(line.unitCost)}/${esc(unit)}${extra}</small></span>
			</div>
			<span class="po-line-amt">${peso(amt)}</span>
		</div>`;
	}).join('');

	let dates = `<span>${icon('calendar')}Expected <strong>${fmtDate(po.expectedDate, { year: true })}</strong>${!isReceived ? ` · ${relDate(po.expectedDate, state.demoDate)}` : ''}</span>
		<span>${icon('clock')}Raised <strong>${fmtDate(po.createdAt.slice(0, 10))}</strong></span>`;
	if (isReceived) {
		dates = `<span>${icon('check')}Received <strong>${fmtDate(po.receivedDate ?? state.demoDate, { year: true })}</strong>${po.receivedDate === state.demoDate ? ' · today' : ''}</span>
			<span>${icon('doc')}Supplier invoice <strong>${esc(po.invoiceNo ?? '—')}</strong></span>
			<span>${icon('calendar')}Expected <strong>${fmtDate(po.expectedDate)}</strong></span>`;
	}

	const note = po.notes
		? `<div class="po-note${isReceived && totalDamaged > 0 && po.notes.toLowerCase().includes('reject') ? ' warn' : ''}">${icon('info')}<span>${esc(po.notes)}</span></div>`
		: '';

	let totalBlock = `<span>Order value</span><strong>${peso(value)}</strong><small>${po.lines.length} line${po.lines.length === 1 ? '' : 's'} · ${poUnits(po)}</small>`;
	if (isReceived) {
		const billed = po.receivedValue ?? 0;
		totalBlock = `<span>Received value</span><strong>${peso(billed)}</strong><small>${totalGood} of ${totalOrdered} unit${totalOrdered === 1 ? '' : 's'} accepted${totalDamaged > 0 ? ` · ${totalDamaged} rejected, not billed` : ''}</small>`;
	}

	let actions = '';
	if (po.status === 'Scheduled') {
		actions = `<button class="btn btn-sm btn-ghost" type="button" data-action="receive" data-po="${po.id}">${icon('box')}Receive</button>
			<button class="btn btn-sm btn-primary" type="button" data-action="transit" data-po="${po.id}">${icon('truck')}Mark in transit</button>`;
	} else if (po.status === 'In transit') {
		actions = `<button class="btn btn-sm btn-primary" type="button" data-action="receive" data-po="${po.id}">${icon('box')}Receive delivery</button>`;
	} else {
		actions = `<button class="btn btn-sm btn-ghost" type="button" data-action="view" data-po="${po.id}">${icon('doc')}Receiving record</button>`;
	}

	const tags = [statusBadge(po.status)];
	if (!isReceived && po.expectedDate === state.demoDate) tags.push(`<span class="badge badge-warn">${icon('clock')}Due today</span>`);
	if (!isReceived && po.expectedDate < state.demoDate) tags.push(`<span class="badge badge-danger">${icon('alert')}Late by ${Math.abs(Math.round((new Date(state.demoDate).getTime() - new Date(po.expectedDate).getTime()) / 86400000))}d</span>`);
	if (isReceived && totalDamaged > 0) tags.push(`<span class="badge badge-warn">${icon('alert')}${totalDamaged} rejected</span>`);

	return `<article class="po-card${isReceived ? ' is-received' : ''}" data-po-card="${po.id}">
		<div class="po-card-top">
			<div class="po-id-block">
				<span class="po-sup-ico ${tone.cls}">${icon(tone.icon)}</span>
				<div>
					<h3>${esc(sup?.name ?? 'Supplier')}</h3>
					<p>${esc(po.id)} · ${esc(sup?.contact ?? '')}${sup?.terms ? ` · ${esc(sup.terms)}` : ''}</p>
				</div>
			</div>
			<div class="po-tags">${tags.join('')}</div>
		</div>
		<div class="po-dates">${dates}</div>
		<div class="po-lines">${lines}</div>
		${note}
		<div class="po-foot">
			<div class="po-total">${totalBlock}</div>
			<div class="po-actions">${actions}</div>
		</div>
	</article>`;
}

function renderPos(): void {
	const all = sortedPos();
	const counts: Record<string, number> = {
		All: all.length,
		Scheduled: all.filter((p) => p.status === 'Scheduled').length,
		'In transit': all.filter((p) => p.status === 'In transit').length,
		Received: all.filter((p) => p.status === 'Received').length,
	};
	$('po-tabs').querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
		el.textContent = String(counts[el.dataset.count ?? 'All'] ?? 0);
	});

	const list = all.filter((p) => poFilter === 'All' || p.status === poFilter);
	if (!list.length) {
		const label = poFilter === 'All' ? 'No purchase orders yet' : `No ${poFilter.toLowerCase()} purchase orders`;
		const needsSetup = !state.products.length || !state.suppliers.length;
		const body = poFilter !== 'All'
			? 'Switch the filter above to see purchase orders in other stages.'
			: needsSetup
				? `${!state.products.length ? 'Add your products first' : 'Add a supplier first'} in Settings, then raise a purchase order and it will appear here with its status.`
				: 'Raise a purchase order for a supplier and it will appear here with its status.';
		const setupActions = poFilter === 'All' && needsSetup
			? `<div class="empty-actions">
					${!state.products.length ? `<a class="btn btn-sm btn-primary" href="${appPath('/settings?tab=products')}">${icon('plus')} Add products</a>` : ''}
					${!state.suppliers.length ? `<a class="btn btn-sm ${state.products.length ? 'btn-primary' : 'btn-ghost'}" href="${appPath('/settings?tab=suppliers')}">${icon('plus')} Add suppliers</a>` : ''}
				</div>`
			: '';
		$('po-list').innerHTML = `<div class="empty-state proc-empty">
			<span class="empty-ico">${icon('truck')}</span>
			<strong>${label}</strong>
			<p>${body}</p>
			${setupActions}
		</div>`;
		return;
	}
	$('po-list').innerHTML = list.map(poCardHtml).join('');
}

/* ------------------------------ Side cards --------------------------- */

function renderReorder(): void {
	if (!state.products.length) {
		$('reorder-list').innerHTML = `<div class="empty-mini" style="padding:18px 16px">${icon('box')}<span>No products yet — add products in Settings to track reorder points.</span></div>`;
		return;
	}
	const list = reorderSuggestions();
	if (!list.length) {
		$('reorder-list').innerHTML = `<div class="empty-mini" style="padding:18px 16px">${icon('check')}<span>Every item is above its reorder point. No buying needed today.</span></div>`;
		return;
	}
	$('reorder-list').innerHTML = list.map((r) => {
		const ci = categoryIcon(r.product);
		const unit = unitOf(r.product);
		const onHandText = r.product.kind === 'dual'
			? `${r.product.sacks} sack${r.product.sacks === 1 ? '' : 's'} + ${r.product.looseKg} kg loose`
			: `${r.product.stock} ${unit}${r.product.stock === 1 ? '' : 's'}`;
		return `<div class="reorder-row">
			<span class="cat-ico sm ${ci.cls}">${icon(ci.icon)}</span>
			<span class="reorder-info">
				<strong>${esc(r.product.shortName)}</strong>
				<small><b>${onHandText}</b> · order ≈ ${r.suggestedQty} ${unit}${r.suggestedQty === 1 ? '' : 's'} (${peso(r.estimatedCost)})</small>
			</span>
			<button class="reorder-btn" type="button" data-reorder="${r.product.id}" aria-label="Raise a purchase order for ${esc(r.product.shortName)}" title="Raise a purchase order">${icon('plus')}</button>
		</div>`;
	}).join('');
}

function renderSuppliers(): void {
	if (!state.suppliers.length) {
		$('supplier-list').innerHTML = `<div class="empty-mini" style="padding:18px 16px">${icon('truck')}<span>No suppliers yet. <a class="text-link" href="${appPath('/settings?tab=suppliers')}">Add suppliers in Settings</a> to raise purchase orders.</span></div>`;
		return;
	}
	$('supplier-list').innerHTML = state.suppliers.map((s) => `<div class="supplier-row">
		<span class="supplier-avatar">${esc(supplierInitials(s))}</span>
		<span class="supplier-info">
			<strong>${esc(s.name)}</strong>
			<small>${esc(s.categories)} · ${esc(s.contact)} · ${esc(s.terms)}</small>
		</span>
		<span class="supplier-ot">
			<strong class="${s.onTime < 90 ? 'mid' : ''}">${s.onTime}%</strong>
			<small>on time</small>
		</span>
	</div>`).join('');
}

function renderAll(): void {
	renderKpis();
	renderPos();
	renderReorder();
	renderSuppliers();
	updateShell(state);
}

/* --------------------------- New PO modal ---------------------------- */

interface EditLine {
	productId: string;
	qty: string;
	cost: string;
}

function openPoSetupNeeded(): void {
	const missing = [...(!state.products.length ? ['products'] : []), ...(!state.suppliers.length ? ['suppliers'] : [])];
	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('truck')} Purchase order</p>
			<h2>Set up your catalog first</h2>
			<p>A purchase order needs at least one product to order and one supplier to order from. This will only take a minute.</p>
		</div>
		<div class="modal-body">
			<div class="form-info">${icon('info')}<span>Missing: <strong>${missing.join(' and ')}</strong>. You are ${missing.length === 2 ? 'two steps' : 'one step'} away from raising your first PO.</span></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">Saved automatically in this browser.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Not now</button>
			${!state.products.length ? `<a class="btn ${missing.length === 1 ? 'btn-primary' : 'btn-ghost'}" href="${appPath('/settings?tab=products')}" style="text-decoration:none">${icon('box')} Add products</a>` : ''}
			${!state.suppliers.length ? `<a class="btn btn-primary" href="${appPath('/settings?tab=suppliers')}" style="text-decoration:none">${icon('plus')} Add suppliers</a>` : ''}
		</div>`, { className: 'modal-md', label: 'Setup needed for purchase orders' });
}

function openNewPoModal(preselectId?: string): void {
	if (!state.products.length || !state.suppliers.length) {
		openPoSetupNeeded();
		return;
	}
	const pre = preselectId ? productById(state, preselectId) : undefined;
	const suggestion = pre ? reorderSuggestions().find((r) => r.product.id === pre.id) : undefined;
	const initialProduct = pre ?? state.products.find((p) => p.id === 'f-starter') ?? state.products[0];
	const supplierId = supplierForProduct(initialProduct);
	const dueDefault = addDays(state.demoDate, 2);

	let lines: EditLine[] = [
		{
			productId: initialProduct.id,
			qty: String(suggestion?.suggestedQty ?? (initialProduct.kind === 'dual' ? 20 : 12)),
			cost: String(defaultCost(initialProduct)),
		},
	];
	let nextRowKey = 1;

	const supplierOptions = state.suppliers.map((s) => `<option value="${s.id}" ${s.id === supplierId ? 'selected' : ''}>${esc(s.name)} · ${esc(s.categories)} · ${esc(s.terms)}</option>`).join('');
	const productOptions = (selected: string) => {
		const groups: Record<string, Product[]> = {};
		for (const p of state.products) (groups[p.category] ??= []).push(p);
		return Object.entries(groups).map(([cat, items]) => `<optgroup label="${esc(cat)}">${items.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.shortName)} · ${esc(p.brand)}</option>`).join('')}</optgroup>`).join('');
	};

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('truck')} Purchase order</p>
			<h2>Raise a purchase order</h2>
			<p>Order restock from a supplier. Once it arrives, receiving the delivery adds the stock, lot numbers and expiry dates automatically.</p>
		</div>
		<div class="modal-body">
			<div class="po-form-supplier">
				<div class="field">
					<label for="po-supplier">Supplier</label>
					<select class="select" id="po-supplier">${supplierOptions}</select>
				</div>
				<div class="field">
					<label for="po-expected">Expected delivery</label>
					<input class="input" id="po-expected" type="date" value="${dueDefault}" min="${state.demoDate}" />
				</div>
			</div>
			<div class="field">
				<span class="field-label">Items to order</span>
				<div class="po-edit-head"><span>Product</span><span>Qty</span><span>Unit cost (₱)</span><span>Amount</span><span></span></div>
				<div class="po-line-editor" id="po-lines-editor"></div>
				<button class="po-add-line" type="button" id="po-add-line">${icon('plus')} Add another item</button>
			</div>
			<div class="field">
				<label for="po-notes">Notes for the supplier <span class="muted">(optional)</span></label>
				<textarea class="textarea" id="po-notes" rows="2" placeholder="e.g. Morning drop-off, bring hand truck"></textarea>
			</div>
			<div id="po-form-error"></div>
			<div class="po-form-summary">
				<div class="summary-line"><span>Estimated order value</span><strong id="po-est-total">₱0</strong></div>
				<div class="summary-line"><span>Lines</span><strong id="po-est-lines">1 item</strong></div>
			</div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">Final cost is confirmed at receiving.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="po-submit">${icon('check')} Create purchase order</button>
		</div>`, { className: 'modal-lg', label: 'Raise a purchase order' });

	const editor = document.getElementById('po-lines-editor')!;
	const button = document.getElementById('po-submit') as HTMLButtonElement;

	function reindex(): void {
		editor.querySelectorAll<HTMLElement>('.po-edit-row').forEach((row, idx) => {
			row.dataset.idx = String(idx);
		});
		editor.querySelectorAll<HTMLButtonElement>('.po-edit-remove').forEach((btn) => {
			btn.disabled = lines.length <= 1;
		});
	}

	function updateSummary(): void {
		const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0);
		document.getElementById('po-est-total')!.textContent = peso(round2(total));
		document.getElementById('po-est-lines')!.textContent = `${lines.length} item${lines.length === 1 ? '' : 's'}`;
		editor.querySelectorAll<HTMLElement>('.po-edit-row').forEach((row) => {
			const idx = Number(row.dataset.idx);
			const l = lines[idx];
			if (!l) return;
			const amt = (Number(l.qty) || 0) * (Number(l.cost) || 0);
			const amtEl = row.querySelector<HTMLElement>('.line-amt');
			if (amtEl) amtEl.textContent = peso(round2(amt));
		});
	}

	function renderLines(): void {
		editor.innerHTML = lines.map((l, idx) => `<div class="po-edit-row" data-idx="${idx}">
				<select class="select" data-field="product" aria-label="Product">${productOptions(l.productId)}</select>
				<input class="input" data-field="qty" type="number" min="1" step="1" inputmode="numeric" value="${esc(l.qty)}" aria-label="Quantity" />
				<input class="input" data-field="cost" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(l.cost)}" aria-label="Unit cost" />
				<span class="line-amt">₱0</span>
				<button class="po-edit-remove" type="button" data-remove-line="${idx}" aria-label="Remove item" ${lines.length <= 1 ? 'disabled' : ''}>${icon('trash')}</button>
			</div>`).join('');
		reindex();
		updateSummary();
	}

	function nextProduct(): Product {
		const used = new Set(lines.map((l) => l.productId));
		return state.products.find((p) => !used.has(p.id)) ?? state.products[0];
	}

	editor.addEventListener('input', (e) => {
		const el = e.target as HTMLInputElement;
		const row = el.closest<HTMLElement>('.po-edit-row');
		if (!row) return;
		const idx = Number(row.dataset.idx);
		const line = lines[idx];
		if (!line) return;
		if (el.dataset.field === 'qty') line.qty = el.value;
		if (el.dataset.field === 'cost') line.cost = el.value;
		updateSummary();
	});

	editor.addEventListener('change', (e) => {
		const el = e.target as HTMLSelectElement;
		if (el.dataset.field !== 'product') return;
		const row = el.closest<HTMLElement>('.po-edit-row');
		if (!row) return;
		const idx = Number(row.dataset.idx);
		const line = lines[idx];
		const p = productById(state, el.value);
		if (!line || !p) return;
		line.productId = p.id;
		line.cost = String(defaultCost(p));
		const costInput = row.querySelector<HTMLInputElement>('[data-field="cost"]');
		if (costInput) costInput.value = line.cost;
		updateSummary();
	});

	editor.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-remove-line]');
		if (!btn || btn.disabled) return;
		const idx = Number(btn.dataset.removeLine);
		if (!Number.isInteger(idx)) return;
		lines.splice(idx, 1);
		renderLines();
	});

	document.getElementById('po-add-line')?.addEventListener('click', () => {
		const p = nextProduct();
		if (!p) return;
		lines.push({ productId: p.id, qty: String(p.kind === 'dual' ? 10 : 10), cost: String(defaultCost(p)) });
		renderLines();
		nextRowKey += 1;
		void nextRowKey;
		const rows = editor.querySelectorAll<HTMLElement>('.po-edit-row');
		const last = rows[rows.length - 1];
		last?.querySelector<HTMLInputElement>('[data-field="qty"]')?.select();
	});

	button.addEventListener('click', () => {
		const errEl = document.getElementById('po-form-error')!;
		const supplierIdVal = (document.getElementById('po-supplier') as HTMLSelectElement).value;
		const expected = (document.getElementById('po-expected') as HTMLInputElement).value;
		const notes = (document.getElementById('po-notes') as HTMLTextAreaElement).value;
		const parsed = lines.map((l) => ({
			productId: l.productId,
			qty: Number(l.qty),
			unitCost: Number(l.cost),
		}));
		let error = '';
		if (!supplierIdVal) error = 'Choose a supplier for this purchase order.';
		else if (!expected) error = 'Choose an expected delivery date.';
		else {
			for (const line of parsed) {
				const p = productById(state, line.productId);
				if (!p) { error = 'A line item is missing a product.'; break; }
				if (!Number.isInteger(line.qty) || line.qty < 1) { error = `Enter a whole-number quantity of at least 1 for ${p.shortName}.`; break; }
				if (!(line.unitCost > 0)) { error = `Enter a unit cost greater than zero for ${p.shortName}.`; break; }
			}
			const ids = parsed.map((l) => l.productId);
			if (!error && new Set(ids).size !== ids.length) error = 'Each product can only appear once on a purchase order. Combine the quantities into one line.';
		}
		if (error) {
			errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(error)}</span></div>`;
			return;
		}
		const res = createPurchaseOrder(state, {
			supplierId: supplierIdVal,
			expectedDate: expected,
			lines: parsed,
			notes,
		});
		if (!res.ok || !res.data) {
			errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(res.error ?? 'Could not create the purchase order.')}</span></div>`;
			return;
		}
		const po = res.data.po;
		closeModal();
		poFilter = 'All';
		syncTabs();
		state = loadState();
		renderAll();
		toast(`${po.id} raised with ${supplierById(state, po.supplierId)?.name ?? 'supplier'} for ${peso(poValue(po))}. Mark it in transit when the supplier dispatches.`);
	});

	renderLines();
	const expectedInput = document.getElementById('po-expected') as HTMLInputElement | null;
	expectedInput?.focus();
}

/* --------------------------- Receive modal --------------------------- */

function openReceiveModal(poId: string): void {
	const found = state.purchaseOrders.find((p) => p.id === poId);
	if (!found) return;
	const po: PurchaseOrder = found;
	if (po.status === 'Received') {
		toast(`${po.id} has already been received.`, 'info');
		return;
	}
	const sup = supplierById(state, po.supplierId);
	const tone = supplierTone(sup);

	const rows = po.lines.map((line, idx) => {
		const p = productById(state, line.productId)!;
		const unit = unitOf(p);
		return `<tr data-rec-row="${idx}" data-product="${p.id}">
			<td>
				<div class="recv-prod">
					<strong>${esc(p.shortName)}</strong>
					<small>${esc(p.brand)} · ${line.qty} ${unit}${line.qty === 1 ? '' : 's'} ordered · lot ${esc(line.lot)}</small>
				</div>
			</td>
			<td class="num"><input class="recv-num" data-rec="good" type="number" min="0" step="1" inputmode="numeric" value="${line.qty}" aria-label="Good ${unit}s received for ${esc(p.shortName)}" /></td>
			<td class="num"><input class="recv-num" data-rec="bad" type="number" min="0" step="1" inputmode="numeric" value="0" aria-label="Damaged or rejected ${unit}s for ${esc(p.shortName)}" /></td>
			<td class="num"><input class="recv-num cost" data-rec="cost" type="number" min="0" step="0.01" inputmode="decimal" value="${line.unitCost}" aria-label="Actual unit cost for ${esc(p.shortName)}" /></td>
			<td class="num"><span class="recv-line-flag" data-flag></span></td>
		</tr>`;
	}).join('');

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('box')} Receiving</p>
			<h2>Receive ${esc(po.id)}</h2>
			<p>Check the delivery against the PO. Enter what actually arrived — good and rejected quantities — and the actual unit cost on the supplier’s invoice.</p>
		</div>
		<div class="modal-body">
			<div class="recv-head">
				<div class="recv-head-info">
					<span class="po-sup-ico ${tone.cls}">${icon(tone.icon)}</span>
					<div>
						<strong>${esc(sup?.name ?? 'Supplier')}</strong>
						<small>${esc(po.id)} · ${esc(sup?.contact ?? '')} · ${esc(sup?.contact ? sup.phone : '')}${sup?.terms ? ` · ${esc(sup.terms)}` : ''}</small>
					</div>
				</div>
				<span class="badge badge-info"><span class="pill-dot"></span>${esc(po.status)}</span>
			</div>
			<div class="form-grid">
				<div class="field">
					<label for="recv-invoice">Supplier invoice / DR no.</label>
					<input class="input" id="recv-invoice" type="text" placeholder="e.g. VM-88412" autocomplete="off" />
				</div>
				<div class="field">
					<label for="recv-note">Receiving note <span class="muted">(optional)</span></label>
					<input class="input" id="recv-note" type="text" placeholder="e.g. 2 sacks torn at the corner" autocomplete="off" />
				</div>
			</div>
			<div class="field">
				<span class="field-label">Delivered lines</span>
				<div class="recv-wrap">
					<table class="recv-table">
						<thead><tr><th>Product</th><th class="num">Good</th><th class="num">Damaged</th><th class="num">Actual unit cost ₱</th><th class="num">Status</th></tr></thead>
						<tbody>${rows}</tbody>
					</table>
				</div>
			</div>
			<div class="recv-totals">
				<div class="recv-total-tile ok"><span>Good units added to stock</span><strong id="recv-good-count">0</strong></div>
				<div class="recv-total-tile warn"><span>Rejected / returned</span><strong id="recv-bad-count">0</strong></div>
				<div class="recv-total-tile"><span>Recorded delivery value</span><strong id="recv-value">₱0</strong></div>
			</div>
			<p class="recv-cost-note">${icon('info')}<span>Actual unit cost replaces the moving cost used for margin and stock value. Good units enter as a new lot with the PO’s expiry date; damaged units are logged against the PO but not added to stock.</span></p>
			<div id="recv-error"></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left" id="recv-foot-note"></span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="recv-submit">${icon('check')} Post receiving</button>
		</div>`, { className: 'modal-xl', label: `Receive ${po.id}` });

	const body = document.querySelector('#modal-root .modal-body')!;
	const submit = document.getElementById('recv-submit') as HTMLButtonElement;
	const invoiceInput = document.getElementById('recv-invoice') as HTMLInputElement;

	function readRows(): { productId: string; good: number; bad: number; cost: number; line: PurchaseOrder['lines'][number]; goodEl: HTMLInputElement; badEl: HTMLInputElement; costEl: HTMLInputElement; flagEl: HTMLElement }[] {
		return po.lines.map((line, idx) => {
			const row = body.querySelector<HTMLElement>(`[data-rec-row="${idx}"]`)!;
			const goodEl = row.querySelector<HTMLInputElement>('[data-rec="good"]')!;
			const badEl = row.querySelector<HTMLInputElement>('[data-rec="bad"]')!;
			const costEl = row.querySelector<HTMLInputElement>('[data-rec="cost"]')!;
			const flagEl = row.querySelector<HTMLElement>('[data-flag]')!;
			return { productId: line.productId, good: Number(goodEl.value), bad: Number(badEl.value), cost: Number(costEl.value), line, goodEl, badEl, costEl, flagEl };
		});
	}

	function updateTotals(): void {
		const data = readRows();
		let goodUnits = 0;
		let badUnits = 0;
		let value = 0;
		let costChanged = 0;
		let firstProblem = '';
		for (const r of data) {
			const p = productById(state, r.productId)!;
			const unit = unitOf(p);
			const goodOk = Number.isInteger(r.good) && r.good >= 0;
			const badOk = Number.isInteger(r.bad) && r.bad >= 0;
			const costOk = r.cost > 0;
			const over = goodOk && badOk && r.good + r.bad > r.line.qty;
			r.goodEl.classList.toggle('bad', !goodOk || over);
			r.badEl.classList.toggle('bad', !badOk || over);
			r.costEl.classList.toggle('bad', !costOk);
			r.badEl.classList.toggle('has-bad', badOk && r.bad > 0);
			r.flagEl.className = 'recv-line-flag';
			if (!goodOk || !badOk) {
				r.flagEl.textContent = 'Whole numbers only';
				r.flagEl.classList.add('bad');
				firstProblem ||= `Enter whole-number quantities for ${p.shortName}.`;
			} else if (over) {
				r.flagEl.textContent = `Over by ${r.good + r.bad - r.line.qty} — max ${r.line.qty}`;
				r.flagEl.classList.add('bad');
				firstProblem ||= `${p.shortName}: good + damaged cannot be more than the ${r.line.qty} ordered.`;
			} else if (!costOk) {
				r.flagEl.textContent = 'Cost must be above zero';
				r.flagEl.classList.add('bad');
				firstProblem ||= `Enter an actual unit cost greater than zero for ${p.shortName}.`;
			} else {
				const short = r.line.qty - r.good - r.bad;
				if (r.bad > 0) {
					r.flagEl.textContent = `${r.bad} rejected · only good added`;
					r.flagEl.classList.add('warn');
				} else if (short > 0) {
					r.flagEl.textContent = `${short} short · not delivered`;
					r.flagEl.classList.add('warn');
				} else {
					r.flagEl.textContent = 'Complete';
				}
				if (Math.abs(r.cost - r.line.unitCost) > 0.004) costChanged += 1;
				goodUnits += r.good;
				badUnits += r.bad;
				value += r.good * r.cost;
				void unit;
			}
		}
		document.getElementById('recv-good-count')!.textContent = `${goodUnits} unit${goodUnits === 1 ? '' : 's'}`;
		document.getElementById('recv-bad-count')!.textContent = `${badUnits} unit${badUnits === 1 ? '' : 's'}`;
		document.getElementById('recv-value')!.textContent = peso(round2(value));
		if (firstProblem) {
			document.getElementById('recv-foot-note')!.textContent = 'Fix the highlighted lines to post receiving.';
			submit.disabled = true;
		} else if (goodUnits + badUnits === 0) {
			document.getElementById('recv-foot-note')!.textContent = 'Record at least one received or rejected unit.';
			submit.disabled = true;
		} else {
			document.getElementById('recv-foot-note')!.textContent = costChanged > 0
				? `Moving cost will update on ${costChanged} item${costChanged === 1 ? '' : 's'} to the actual invoice cost.`
				: 'Stock, lots and stock value update as soon as you post.';
			submit.disabled = false;
		}
		void firstProblem;
	}

	body.addEventListener('input', updateTotals);

	submit.addEventListener('click', () => {
		const errEl = document.getElementById('recv-error')!;
		const invoiceNo = invoiceInput.value.trim();
		if (!invoiceNo) {
			errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Enter the supplier invoice or delivery receipt number.</span></div>`;
			invoiceInput.focus();
			return;
		}
		const data = readRows();
		for (const r of data) {
			const p = productById(state, r.productId)!;
			if (!Number.isInteger(r.good) || r.good < 0) {
				errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Good quantity for ${esc(p.shortName)} must be a whole number of zero or more.</span></div>`;
				return;
			}
			if (!Number.isInteger(r.bad) || r.bad < 0) {
				errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Damaged quantity for ${esc(p.shortName)} must be a whole number of zero or more.</span></div>`;
				return;
			}
			if (r.good + r.bad > r.line.qty) {
				errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(p.shortName)}: good + damaged (${r.good + r.bad}) exceeds the ${r.line.qty} ordered.</span></div>`;
				return;
			}
			if (!(r.cost > 0)) {
				errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Enter an actual unit cost greater than zero for ${esc(p.shortName)}.</span></div>`;
				return;
			}
		}
		if (!data.some((r) => r.good + r.bad > 0)) {
			errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Record at least one received or rejected unit.</span></div>`;
			return;
		}

		const res = receivePurchaseOrder(state, po.id, {
			invoiceNo,
			notes: (document.getElementById('recv-note') as HTMLInputElement).value,
			lines: data.map((r) => ({ productId: r.productId, good: r.good, damaged: r.bad, unitCost: r.cost })),
		});
		if (!res.ok) {
			errEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(res.error ?? 'Could not post the receiving.')}</span></div>`;
			return;
		}
		const goodUnits = data.reduce((s, r) => s + r.good, 0);
		const badUnits = data.reduce((s, r) => s + r.bad, 0);
		const costChanged = data.filter((r) => Math.abs(r.cost - r.line.unitCost) > 0.004).length;
		closeModal();
		state = loadState();
		poFilter = 'All';
		syncTabs();
		renderAll();
		toast(`${po.id} received — ${goodUnits} unit${goodUnits === 1 ? '' : 's'} added to stock${badUnits > 0 ? `, ${badUnits} rejected and logged` : ''}${costChanged > 0 ? `, moving cost updated on ${costChanged} item${costChanged === 1 ? '' : 's'}` : ''}.`);
	});

	updateTotals();
	void invoiceInput;
}

/* --------------------------- Receiving record ------------------------ */

function openRecordModal(poId: string): void {
	const po = state.purchaseOrders.find((p) => p.id === poId);
	if (!po) return;
	const sup = supplierById(state, po.supplierId);
	const tone = supplierTone(sup);
	const rows = po.lines.map((line) => {
		const p = productById(state, line.productId);
		const unit = p ? unitOf(p) : 'unit';
		const good = line.receivedGood ?? 0;
		const bad = line.receivedDamaged ?? 0;
		return `<tr>
			<td>
				<div class="recv-prod">
					<strong>${esc(p?.shortName ?? 'Item')}</strong>
					<small>Lot ${esc(line.lot)} · expires ${fmtDate(line.expiry, { year: true })}</small>
				</div>
			</td>
			<td class="num">${line.qty} ${unit}${line.qty === 1 ? '' : 's'}</td>
			<td class="num"><strong>${good}</strong></td>
			<td class="num">${bad > 0 ? `<strong style="color:var(--terra-strong)">${bad}</strong>` : '—'}</td>
			<td class="num">${peso(line.unitCost)}</td>
			<td class="num"><strong>${peso(round2(good * line.unitCost))}</strong></td>
		</tr>`;
	}).join('');

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('doc')} Receiving record</p>
			<h2>${esc(po.id)}</h2>
			<p>${esc(sup?.name ?? 'Supplier')} · received ${fmtDate(po.receivedDate ?? state.demoDate, { weekday: true, year: true })}</p>
		</div>
		<div class="modal-body">
			<div class="recv-head">
				<div class="recv-head-info">
					<span class="po-sup-ico ${tone.cls}">${icon(tone.icon)}</span>
					<div>
						<strong>${esc(sup?.name ?? 'Supplier')}</strong>
						<small>Invoice ${esc(po.invoiceNo ?? '—')} · raised ${fmtDate(po.createdAt.slice(0, 10), { year: true })} · expected ${fmtDate(po.expectedDate)}</small>
					</div>
				</div>
				<span class="badge badge-success">${icon('check')}Received</span>
			</div>
			<div class="table-wrap">
				<table class="table table-compact">
					<thead><tr><th>Product</th><th class="num">Ordered</th><th class="num">Good</th><th class="num">Rejected</th><th class="num">Unit cost</th><th class="num">Value</th></tr></thead>
					<tbody>${rows}</tbody>
				</table>
			</div>
			<div class="recv-totals">
				<div class="recv-total-tile ok"><span>Good units accepted</span><strong>${po.lines.reduce((s, l) => s + (l.receivedGood ?? 0), 0)} unit${po.lines.reduce((s, l) => s + (l.receivedGood ?? 0), 0) === 1 ? '' : 's'}</strong></div>
				<div class="recv-total-tile warn"><span>Rejected / returned</span><strong>${po.lines.reduce((s, l) => s + (l.receivedDamaged ?? 0), 0)} unit${po.lines.reduce((s, l) => s + (l.receivedDamaged ?? 0), 0) === 1 ? '' : 's'}</strong></div>
				<div class="recv-total-tile"><span>Recorded delivery value</span><strong>${peso(po.receivedValue ?? 0)}</strong></div>
			</div>
			${po.notes ? `<div class="po-note">${icon('info')}<span>${esc(po.notes)}</span></div>` : ''}
		</div>
		<div class="modal-foot">
			<span class="foot-left">Posted ${po.receivedDate ? fmtDate(po.receivedDate, { year: true }) : ''}${po.receivedDate === state.demoDate ? ' · today' : ''}.</span>
			<button class="btn btn-primary" type="button" data-modal-close>Close</button>
		</div>`, { className: 'modal-lg', label: `Receiving record for ${po.id}` });
}

/* ------------------------------- Events ------------------------------ */

function syncTabs(): void {
	$('po-tabs').querySelectorAll<HTMLButtonElement>('[data-status]').forEach((b) => {
		const active = b.dataset.status === poFilter;
		b.classList.toggle('active', active);
		b.setAttribute('aria-selected', String(active));
	});
}

$('po-tabs').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-status]');
	if (!btn) return;
	poFilter = (btn.dataset.status ?? 'All') as 'All' | PoStatus;
	syncTabs();
	renderPos();
});

$('po-list').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
	if (!btn) return;
	const poId = btn.dataset.po ?? '';
	const action = btn.dataset.action;
	if (action === 'transit') {
		const res = markPoInTransit(state, poId);
		if (!res.ok) {
			toast(res.error ?? 'Could not update the purchase order.', 'error');
			return;
		}
		state = loadState();
		renderAll();
		toast(`${poId} is now in transit. Receive it when the delivery arrives.`, 'info');
	} else if (action === 'receive') {
		openReceiveModal(poId);
	} else if (action === 'view') {
		openRecordModal(poId);
	}
});

$('reorder-list').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-reorder]');
	if (!btn) return;
	openNewPoModal(btn.dataset.reorder);
});

$('new-po').addEventListener('click', () => openNewPoModal());

initShell(state);
syncTabs();
renderAll();
