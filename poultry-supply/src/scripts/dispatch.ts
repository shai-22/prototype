import {
	addDays,
	completeDelivery,
	createDelivery,
	customerById,
	customerCredit,
	dispatchDelivery,
	esc,
	fmtDate,
	fmtTime,
	loadState,
	peso,
	productById,
	relDate,
	round2,
	type AppState,
	type Customer,
	type Delivery,
	type DeliveryItem,
	type DeliveryPayment,
	type DeliveryStatus,
	type Product,
} from '../lib/store';
import { closeModal, icon, initShell, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

let state: AppState = loadState();

const $ = (id: string) => document.getElementById(id)!;
const board = $('board');

const DRIVERS = ['Ben Castillo', 'Joel Ramos'];
const VEHICLES = ['Isuzu Elf · ABC 1234', 'Tricycle · 8421'];
const WINDOWS = ['7:00 – 8:00 AM', '8:00 – 9:00 AM', '9:00 – 10:00 AM', '10:00 – 11:00 AM', '1:00 – 2:00 PM', '1:30 – 2:30 PM', '2:00 – 3:00 PM', '3:00 – 4:30 PM', '4:30 – 5:30 PM'];

/* ------------------------------ Helpers ------------------------------ */

function unitOf(p: Product): string {
	return p.kind === 'dual' ? 'sack' : p.unitLabel;
}

function unitPriceOf(p: Product): number {
	return p.kind === 'dual' ? p.priceSack : p.price;
}

function availableOf(p: Product): number {
	return p.kind === 'dual' ? p.sacks : p.stock;
}

function windowStart(w: string): number {
	const m = w.match(/(\d{1,2}):(\d{2})/);
	if (!m) return 0;
	let h = Number(m[1]);
	const min = Number(m[2]);
	const pm = /pm/i.test(w);
	const am = /am/i.test(w);
	if (pm && h < 12) h += 12;
	if (am && h === 12) h = 0;
	return h * 60 + min;
}

function customerOf(d: Delivery): Customer | undefined {
	return customerById(state, d.customerId);
}

function paymentBadge(payment: DeliveryPayment): string {
	if (payment === 'COD') return `<span class="badge badge-warn">${icon('cash')}COD</span>`;
	if (payment === 'Charge to account') return `<span class="badge badge-danger">${icon('book')}Charge to utang</span>`;
	return `<span class="badge badge-success">${icon('check')}Paid</span>`;
}

function stockWarnings(d: Delivery): string[] {
	const out: string[] = [];
	for (const item of d.items) {
		const p = productById(state, item.productId);
		if (!p) continue;
		const avail = availableOf(p);
		if (item.qty > avail) {
			out.push(`Only ${avail} ${unitOf(p)}${avail === 1 ? '' : 's'} of ${p.shortName} on hand — ${item.qty} needed. Restock or receive the PO first.`);
		}
	}
	return out;
}

function sortedFor(status: DeliveryStatus): Delivery[] {
	const list = state.deliveries.filter((d) => d.status === status);
	if (status === 'Delivered') {
		return list.sort((a, b) => (b.deliveredAt ?? b.date).localeCompare(a.deliveredAt ?? a.date));
	}
	return list.sort((a, b) => a.date.localeCompare(b.date) || windowStart(a.window) - windowStart(b.window) || a.id.localeCompare(b.id));
}

/* -------------------------------- KPIs ------------------------------- */

function renderKpis(): void {
	const todays = state.deliveries.filter((d) => d.date === state.demoDate);
	const scheduled = todays.filter((d) => d.status === 'Scheduled').length;
	const outList = state.deliveries.filter((d) => d.status === 'Out for delivery');
	const outToday = todays.filter((d) => d.status === 'Out for delivery').length;
	const outValue = round2(outList.reduce((s, d) => s + d.total, 0));
	const deliveredToday = todays.filter((d) => d.status === 'Delivered');
	const codCollected = round2(deliveredToday.filter((d) => d.payment === 'COD').reduce((s, d) => s + (d.collected ?? 0), 0));
	const chargeToday = todays.filter((d) => d.payment === 'Charge to account');
	const chargePending = chargeToday.filter((d) => d.status !== 'Delivered' || !d.invoiceId);
	const chargeValue = round2(chargePending.reduce((s, d) => s + d.total, 0));

	$('disp-kpis').innerHTML = `
		<div class="mini-kpi">
			<span class="label">${icon('truck', 'tone-green')}Drops today</span>
			<span class="value">${todays.length}</span>
			<span class="hint">${scheduled} scheduled · ${outToday} on the road · ${deliveredToday.length} delivered</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('route', 'tone-blue')}On the road now</span>
			<span class="value">${outList.length}</span>
			<span class="hint">${outList.length ? `${peso(outValue)} in transit · ${[...new Set(outList.map((d) => d.driver))].join(', ')}` : 'No active trips — start a scheduled drop'}</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('cash', 'tone-green')}COD collected today</span>
			<span class="value">${peso(codCollected)}</span>
			<span class="hint">${deliveredToday.length} delivered drop${deliveredToday.length === 1 ? '' : 's'} · ${deliveredToday.filter((d) => d.payment === 'COD').length} cash on delivery</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('book', 'tone-amber')}Charge drops to invoice</span>
			<span class="value">${peso(chargeValue)}</span>
			<span class="hint">${chargePending.length} drop${chargePending.length === 1 ? '' : 's'} pending · invoices post to utang on delivery</span>
		</div>`;
}

/* ------------------------------- Board ------------------------------- */

function tripCardHtml(d: Delivery): string {
	const c = customerOf(d);
	const warn = stockWarnings(d);
	const items = d.items.map((item) => {
		const p = productById(state, item.productId);
		const unitPrice = p ? unitPriceOf(p) : (item.unitPrice ?? 0);
		const unit = p ? unitOf(p) : (item.unit ?? 'unit');
		return `<div class="trip-item">
			<div class="trip-item-left">
				<span class="trip-qty">${item.qty}×</span>
				<span class="trip-item-name">${esc(p?.shortName ?? item.name ?? 'Item')} <span class="muted" style="font-weight:500">· ${esc(unit)}${item.qty === 1 ? '' : 's'}</span></span>
			</div>
			<span class="trip-item-amt">${peso(round2(unitPrice * item.qty))}</span>
		</div>`;
	}).join('');

	const dateNote = d.date === state.demoDate ? '' : ` · ${relDate(d.date, state.demoDate)}`;
	const statusTags: string[] = [];
	if (d.date === state.demoDate && d.status !== 'Delivered') statusTags.push(`<span class="badge badge-neutral">${icon('clock')}${esc(d.window)}</span>`);
	if (d.date !== state.demoDate && d.status !== 'Delivered') statusTags.push(`<span class="badge badge-info">${icon('calendar')}${esc(relDate(d.date, state.demoDate))}</span>`);
	if (d.status === 'Out for delivery' && d.dispatchedAt) statusTags.push(`<span class="badge badge-info"><span class="pill-dot"></span>Out since ${fmtTime(d.dispatchedAt)}</span>`);
	if (d.status === 'Scheduled' && warn.length) statusTags.push(`<span class="badge badge-danger">${icon('alert')}Stock short</span>`);

	let deliveredBox = '';
	if (d.status === 'Delivered') {
		let payLine = '';
		let payStrong = '';
		if (d.payment === 'COD') {
			const collected = d.collected ?? 0;
			const short = round2(d.total - collected);
			payStrong = short > 0 ? `COD short by ${peso(short)}` : `COD collected ${peso(collected)}`;
			payLine = short > 0 ? `Collected ${peso(collected)} of ${peso(d.total)}` : `Cash received in full`;
		} else if (d.payment === 'Charge to account') {
			payStrong = d.invoiceId ? `Charged to utang · ${d.invoiceId}` : 'Charged to utang · invoice pending';
			payLine = c ? `Added to ${c.name}’s ledger · ${c.terms}-day terms` : '';
		} else {
			payStrong = `Paid${d.reference ? ` · ${d.reference}` : ''}`;
			payLine = 'Settled on delivery';
		}
		deliveredBox = `<div class="trip-delivered-box">
			<strong>${icon('check')} Signed by ${esc(d.receivedBy ?? 'recipient')}</strong>
			<small>${d.deliveredAt ? `${fmtTime(d.deliveredAt)} · ${fmtDate(d.date)}` : fmtDate(d.date)} — ${payStrong}</small>
			${payLine ? `<small>${esc(payLine)}${d.podNote ? ` · “${esc(d.podNote)}”` : ''}</small>` : ''}
		</div>`;
	}

	const note = d.note && d.status !== 'Delivered' ? `<div class="trip-note">${icon('info')} ${esc(d.note)}</div>` : '';
	const warnHtml = warn.length && d.status !== 'Delivered'
		? `<div class="trip-stock-warn">${icon('alert')}<span>${esc(warn[0])}</span></div>`
		: '';

	let actions = '';
	if (d.status === 'Scheduled') {
		actions = `<button class="btn btn-sm btn-primary" type="button" data-action="dispatch" data-delivery="${d.id}">${icon('truck')} Start trip</button>`;
	} else if (d.status === 'Out for delivery') {
		actions = `<button class="btn btn-sm btn-ghost" type="button" data-action="slip" data-delivery="${d.id}">${icon('doc')} Slip</button>
			<button class="btn btn-sm btn-primary" type="button" data-action="pod" data-delivery="${d.id}">${icon('check')} Record POD</button>`;
	} else {
		actions = `<button class="btn btn-sm btn-ghost" type="button" data-action="slip" data-delivery="${d.id}">${icon('doc')} View POD slip</button>`;
	}

	const avatar = c ? `<span class="trip-avatar tint-${c.tint}">${esc(c.initials)}</span>` : '';

	return `<article class="trip-card${d.status === 'Out for delivery' ? ' is-out' : ''}" data-delivery-card="${d.id}">
		<div class="trip-card-top">
			<div class="trip-who">
				${avatar}
				<div class="trip-who-copy">
					<strong>${esc(c?.name ?? 'Customer')}</strong>
					<small>${esc(d.id)} · ${esc(d.window)}${dateNote}</small>
				</div>
			</div>
			<div class="trip-amt">
				<strong>${peso(d.total)}</strong>
				<small>${d.items.length} item${d.items.length === 1 ? '' : 's'}</small>
			</div>
		</div>
		<div class="trip-badges">${paymentBadge(d.payment)}${statusTags.join('')}</div>
		<div class="trip-items">${items}${warnHtml}</div>
		<div class="trip-meta">
			<div class="trip-meta-row">${icon('user')}<span><strong>${esc(d.driver)}</strong> · ${esc(d.vehicle)}</span></div>
			<div class="trip-meta-row">${icon('pin')}<span>${esc(d.route)}</span></div>
			${d.status === 'Out for delivery' && d.dispatchedAt ? `<div class="trip-meta-row">${icon('clock')}<span>Dispatched <strong>${fmtTime(d.dispatchedAt)}</strong></span></div>` : ''}
		</div>
		${note}
		${deliveredBox}
		<div class="trip-actions">${actions}</div>
	</article>`;
}

function renderBoard(): void {
	const cols = board.querySelectorAll<HTMLElement>('[data-col]');
	const emptyCopy: Record<DeliveryStatus, { icon: string; title: string; text: string }> = {
		Scheduled: { icon: 'calendar', title: 'Nothing scheduled', text: 'Schedule a delivery to line up the next drop.' },
		'Out for delivery': { icon: 'truck', title: 'No trucks on the road', text: 'Start a scheduled trip and it moves here with its dispatch time.' },
		Delivered: { icon: 'check', title: 'No deliveries completed yet', text: 'Record proof of delivery and completed drops appear here.' },
	};
	const labels: Record<DeliveryStatus, string> = { Scheduled: 'Scheduled', 'Out for delivery': 'Out for delivery', Delivered: 'Delivered' };

	for (const col of cols) {
		const status = (col.dataset.col ?? 'Scheduled') as DeliveryStatus;
		const list = sortedFor(status);
		const value = round2(list.reduce((s, d) => s + d.total, 0));
		const cards = list.length
			? list.map(tripCardHtml).join('')
			: `<div class="col-empty">${icon(emptyCopy[status].icon)}<strong>${emptyCopy[status].title}</strong><span>${emptyCopy[status].text}</span></div>`;
		col.innerHTML = `<div class="col-head">
				<div class="col-title">
					<span class="col-dot" aria-hidden="true"></span>
					<h2>${labels[status]}</h2>
					<span class="col-count">${list.length}</span>
				</div>
				<div class="col-value"><span>Value</span><strong>${peso(value)}</strong></div>
			</div>
			<div class="col-rule"></div>
			<div class="board-cards">${cards}</div>`;
	}
}

function renderAll(): void {
	renderKpis();
	renderBoard();
	updateShell(state);
}

/* --------------------------- New delivery modal ---------------------- */

interface DlvLine {
	productId: string;
	qty: string;
}

function openDlvSetupNeeded(): void {
	const missing = [...(!state.customers.length ? ['farm customers'] : []), ...(!state.products.length ? ['products'] : [])];
	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('truck')} Delivery booking</p>
			<h2>Set up before scheduling a drop</h2>
			<p>A delivery needs a farm customer to deliver to and at least one product to put on the truck.</p>
		</div>
		<div class="modal-body">
			<div class="form-info">${icon('info')}<span>Missing: <strong>${missing.join(' and ')}</strong>. Add them in Settings and come back to schedule the delivery.</span></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">Saved automatically in this browser.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Not now</button>
			${!state.customers.length ? `<a class="btn ${missing.length === 1 ? 'btn-primary' : 'btn-ghost'}" href="${appPath('/settings?tab=customers')}" style="text-decoration:none">${icon('book')} Add farm customers</a>` : ''}
			${!state.products.length ? `<a class="btn btn-primary" href="${appPath('/settings?tab=products')}" style="text-decoration:none">${icon('box')} Add products</a>` : ''}
		</div>`, { className: 'modal-md', label: 'Setup needed for deliveries' });
}

function openNewDeliveryModal(): void {
	if (!state.customers.length || !state.products.length) {
		openDlvSetupNeeded();
		return;
	}
	const today = state.demoDate;
	const firstProduct = state.products.find((p) => p.id === 'f-grower') ?? state.products[0];
	let lines: DlvLine[] = [{ productId: firstProduct.id, qty: '5' }];

	const customerOptions = state.customers
		.map((c) => `<option value="${c.id}">${esc(c.name)} · ${esc(c.owner)} · ${esc(c.address)}</option>`)
		.join('');
	const productOptions = (selected: string) => {
		const groups: Record<string, Product[]> = {};
		for (const p of state.products) (groups[p.category] ??= []).push(p);
		return Object.entries(groups).map(([cat, items]) => `<optgroup label="${esc(cat)}">${items.map((p) => `<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${esc(p.shortName)} · ${esc(p.brand)} · ${peso(unitPriceOf(p))}/${esc(unitOf(p))}</option>`).join('')}</optgroup>`).join('');
	};
	const windowOptions = WINDOWS.map((w) => `<option value="${esc(w)}" ${w === '1:00 – 2:00 PM' ? 'selected' : ''}>${esc(w)}</option>`).join('');
	const driverOptions = DRIVERS.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
	const vehicleOptions = VEHICLES.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('truck')} Delivery booking</p>
			<h2>Schedule a delivery</h2>
			<p>Line up a bulk drop for a farm. Stock is checked when you schedule and again when the trip starts; it is deducted only when proof of delivery is recorded.</p>
		</div>
		<div class="modal-body">
			<div class="dlv-top-grid">
				<div class="field">
					<label for="dlv-customer">Farm customer</label>
					<select class="select" id="dlv-customer">${customerOptions}</select>
				</div>
				<div class="field">
					<label for="dlv-payment">Payment on delivery</label>
					<select class="select" id="dlv-payment">
						<option value="COD" selected>COD — collect cash on delivery</option>
						<option value="Charge to account">Charge to account — add to utang</option>
						<option value="Paid">Paid — already settled</option>
					</select>
				</div>
			</div>
			<div class="dlv-meta-grid">
				<div class="field">
					<label for="dlv-date">Delivery date</label>
					<input class="input" id="dlv-date" type="date" value="${today}" min="${today}" />
				</div>
				<div class="field">
					<label for="dlv-window">Time window</label>
					<select class="select" id="dlv-window">${windowOptions}</select>
				</div>
				<div class="field">
					<label for="dlv-driver">Driver</label>
					<select class="select" id="dlv-driver">${driverOptions}</select>
				</div>
			</div>
			<div class="form-grid">
				<div class="field">
					<label for="dlv-vehicle">Vehicle</label>
					<select class="select" id="dlv-vehicle">${vehicleOptions}</select>
				</div>
				<div class="field">
					<label for="dlv-route">Route <span class="muted">(optional)</span></label>
					<input class="input" id="dlv-route" type="text" placeholder="Leave blank to use the customer’s address" autocomplete="off" />
				</div>
			</div>
			<div class="field">
				<span class="field-label">Items to deliver</span>
				<div class="dlv-edit-head"><span>Product</span><span>Qty</span><span>Amount</span><span></span></div>
				<div class="po-line-editor" id="dlv-lines-editor"></div>
				<button class="po-add-line" type="button" id="dlv-add-line">${icon('plus')} Add another item</button>
			</div>
			<div class="dlv-total-box">
				<span>Delivery value</span>
				<strong id="dlv-total">₱0</strong>
			</div>
			<div id="dlv-payment-info"></div>
			<div class="field">
				<label for="dlv-note">Driver note <span class="muted">(optional)</span></label>
				<input class="input" id="dlv-note" type="text" placeholder="e.g. Drop at the coop shed beside the gate." autocomplete="off" />
			</div>
			<div id="dlv-error"></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left" id="dlv-foot-note">Stock is reserved at dispatch, deducted on POD.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="dlv-submit">${icon('check')} Schedule delivery</button>
		</div>`, { className: 'modal-lg', label: 'Schedule a delivery' });

	const editor = document.getElementById('dlv-lines-editor')!;
	const customerSel = document.getElementById('dlv-customer') as HTMLSelectElement;
	const paymentSel = document.getElementById('dlv-payment') as HTMLSelectElement;
	const dateInput = document.getElementById('dlv-date') as HTMLInputElement;
	const windowSel = document.getElementById('dlv-window') as HTMLSelectElement;
	const driverSel = document.getElementById('dlv-driver') as HTMLSelectElement;
	const vehicleSel = document.getElementById('dlv-vehicle') as HTMLSelectElement;
	const routeInput = document.getElementById('dlv-route') as HTMLInputElement;
	const noteInput = document.getElementById('dlv-note') as HTMLInputElement;
	const errorEl = document.getElementById('dlv-error')!;
	const infoEl = document.getElementById('dlv-payment-info')!;
	const submit = document.getElementById('dlv-submit') as HTMLButtonElement;

	function deliveryTotal(): number {
		return round2(lines.reduce((s, l) => {
			const p = productById(state, l.productId);
			const qty = Number(l.qty);
			return p && Number.isFinite(qty) ? s + unitPriceOf(p) * qty : s;
		}, 0));
	}

	function stockNote(p: Product, qty: number): string {
		const avail = availableOf(p);
		const unit = unitOf(p);
		const ok = Number.isInteger(qty) && qty >= 1;
		if (!ok) return `Enter a whole-number quantity of at least 1 ${unit}.`;
		if (qty > avail) return `Only ${avail} ${unit}${avail === 1 ? '' : 's'} on hand — short by ${qty - avail}. Stock must cover this before dispatch.`;
		return `${avail} ${unit}${avail === 1 ? '' : 's'} on hand · after this drop: ${avail - qty} left`;
	}

	function renderLines(): void {
		editor.innerHTML = lines.map((l, idx) => `<div class="dlv-edit-row" data-idx="${idx}">
				<select class="select" data-field="product" aria-label="Product">${productOptions(l.productId)}</select>
				<input class="input" data-field="qty" type="number" min="1" step="1" inputmode="numeric" value="${esc(l.qty)}" aria-label="Quantity" />
				<span class="line-amt">₱0</span>
				<button class="po-edit-remove" type="button" data-remove-line="${idx}" aria-label="Remove item" ${lines.length <= 1 ? 'disabled' : ''}>${icon('trash')}</button>
				<span class="dlv-stock"></span>
			</div>`).join('');
		refresh();
	}

	function refresh(): void {
		const total = deliveryTotal();
		document.getElementById('dlv-total')!.textContent = peso(total);
		editor.querySelectorAll<HTMLElement>('.dlv-edit-row').forEach((row) => {
			const idx = Number(row.dataset.idx);
			const l = lines[idx];
			if (!l) return;
			const p = productById(state, l.productId);
			const qty = Number(l.qty);
			if (!p) return;
			const amtEl = row.querySelector<HTMLElement>('.line-amt');
			if (amtEl) amtEl.textContent = peso(round2(unitPriceOf(p) * (Number.isFinite(qty) ? qty : 0)));
			const stockEl = row.querySelector<HTMLElement>('.dlv-stock');
			if (stockEl) {
				stockEl.textContent = stockNote(p, qty);
				stockEl.classList.toggle('bad', !(Number.isInteger(qty) && qty >= 1) || qty > availableOf(p));
			}
		});

		const c = customerById(state, customerSel.value);
		const payment = paymentSel.value as DeliveryPayment;
		if (!c) {
			infoEl.innerHTML = '';
		} else if (payment === 'Charge to account') {
			const cr = customerCredit(state, c.id);
			if (total > cr.available + 0.001) {
				infoEl.innerHTML = `<div class="form-error">${icon('alert')}<span><strong>${esc(c.name)}</strong> has only ${peso(cr.available)} available credit of ${peso(cr.limit)}. This ${peso(total)} delivery exceeds the limit by ${peso(round2(total - cr.available))} — collect a payment or reduce the order.</span></div>`;
			} else {
				infoEl.innerHTML = `<div class="form-info">${icon('book')}<span>On delivery, an invoice for <strong>${peso(total)}</strong> will be posted to ${esc(c.name)}’s utang ledger, due ${fmtDate(addDays(state.demoDate, c.terms), { year: true })}. Credit left after this drop: <strong>${peso(round2(cr.available - total))}</strong> of ${peso(cr.limit)}.</span></div>`;
			}
		} else if (payment === 'COD') {
			infoEl.innerHTML = `<div class="form-info">${icon('cash')}<span>Driver collects <strong>${peso(total)}</strong> in cash on delivery. The amount is confirmed in the POD form and shown in the cash drawer as a separate COD collection.</span></div>`;
		} else {
			infoEl.innerHTML = `<div class="form-info">${icon('check')}<span>Marked as already paid — no collection or utang invoice will be created at delivery. Add the payment reference on the POD slip.</span></div>`;
		}
		void total;
	}

	editor.addEventListener('input', (e) => {
		const el = e.target as HTMLInputElement;
		const row = el.closest<HTMLElement>('.dlv-edit-row');
		if (!row) return;
		const idx = Number(row.dataset.idx);
		if (el.dataset.field === 'qty' && lines[idx]) {
			lines[idx].qty = el.value;
			refresh();
		}
	});

	editor.addEventListener('change', (e) => {
		const el = e.target as HTMLSelectElement;
		if (el.dataset.field !== 'product') return;
		const row = el.closest<HTMLElement>('.dlv-edit-row');
		if (!row) return;
		const idx = Number(row.dataset.idx);
		if (lines[idx]) {
			lines[idx].productId = el.value;
			refresh();
		}
	});

	editor.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-remove-line]');
		if (!btn || btn.disabled) return;
		const idx = Number(btn.dataset.removeLine);
		if (!Number.isInteger(idx)) return;
		lines.splice(idx, 1);
		renderLines();
	});

	document.getElementById('dlv-add-line')?.addEventListener('click', () => {
		const used = new Set(lines.map((l) => l.productId));
		const next = state.products.find((p) => !used.has(p.id)) ?? state.products[0];
		lines.push({ productId: next.id, qty: '5' });
		renderLines();
		const rows = editor.querySelectorAll<HTMLElement>('.dlv-edit-row');
		rows[rows.length - 1]?.querySelector<HTMLInputElement>('[data-field="qty"]')?.select();
	});

	customerSel.addEventListener('change', refresh);
	paymentSel.addEventListener('change', refresh);

	submit.addEventListener('click', () => {
		const customerId = customerSel.value;
		const date = dateInput.value;
		const win = windowSel.value;
		const driver = driverSel.value;
		const vehicle = vehicleSel.value;
		const payment = paymentSel.value as DeliveryPayment;
		const parsedItems: DeliveryItem[] = lines.map((l) => ({ productId: l.productId, qty: Number(l.qty) }));

		let error = '';
		if (!customerId) error = 'Choose a farm customer.';
		else if (!date) error = 'Choose a delivery date.';
		else if (!win) error = 'Choose a delivery window.';
		else {
			for (const item of parsedItems) {
				const p = productById(state, item.productId);
				if (!p) { error = 'A delivery line is missing a product.'; break; }
				if (!Number.isInteger(item.qty) || item.qty < 1) { error = `Enter a whole-number quantity of at least 1 for ${p.shortName}.`; break; }
			}
			const ids = parsedItems.map((i) => i.productId);
			if (!error && new Set(ids).size !== ids.length) error = 'Each product can only appear once — combine the quantities into one line.';
		}
		if (!error) {
			const res = createDelivery(state, {
				customerId,
				date,
				window: win,
				items: parsedItems,
				driver,
				vehicle,
				route: routeInput.value,
				payment,
				note: noteInput.value,
			});
			if (!res.ok || !res.data) {
				error = res.error ?? 'Could not schedule the delivery.';
			} else {
				const d = res.data.delivery;
				closeModal();
				state = loadState();
				renderAll();
				const c = customerById(state, d.customerId);
				toast(`${d.id} scheduled for ${c?.name ?? 'customer'} — ${fmtDate(d.date)} · ${d.window} · ${peso(d.total)}.`);
				return;
			}
		}
		errorEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(error)}</span></div>`;
	});

	renderLines();
	window.setTimeout(() => customerSel.focus(), 60);
}

/* ----------------------------- Start trip ---------------------------- */

function startTrip(deliveryId: string): void {
	const res = dispatchDelivery(state, deliveryId);
	if (!res.ok) {
		toast(res.error ?? 'Could not start the trip.', 'error');
		return;
	}
	state = loadState();
	renderAll();
	const d = state.deliveries.find((x) => x.id === deliveryId);
	toast(`${deliveryId} is out for delivery${d ? ` with ${d.driver}` : ''}. Stock will be deducted when POD is recorded.`, 'info');
}

/* ----------------------------- POD modal ----------------------------- */

function openPodModal(deliveryId: string): void {
	const found = state.deliveries.find((x) => x.id === deliveryId);
	if (!found) return;
	const d: Delivery = found;
	if (d.status !== 'Out for delivery') {
		toast(d.status === 'Delivered' ? `${d.id} already has proof of delivery.` : 'Start the trip before recording proof of delivery.', 'warn');
		return;
	}
	const c = customerOf(d);
	const items = d.items.map((item) => {
		const p = productById(state, item.productId);
		const unitPrice = p ? unitPriceOf(p) : (item.unitPrice ?? 0);
		const unit = p ? unitOf(p) : (item.unit ?? 'unit');
		return `<div class="po-line">
			<div class="po-line-left">
				<span class="po-line-qty">${item.qty}×</span>
				<span class="po-line-name">${esc(p?.shortName ?? item.name ?? 'Item')} <small>· ${esc(unit)}${item.qty === 1 ? '' : 's'} @ ${peso(unitPrice)}</small></span>
			</div>
			<span class="po-line-amt">${peso(round2(unitPrice * item.qty))}</span>
		</div>`;
	}).join('');

	const cr = c ? customerCredit(state, c.id) : null;
	const overBy = cr ? round2(Math.max(0, d.total - cr.available)) : 0;

	let paySection = '';
	if (d.payment === 'COD') {
		paySection = `<div class="form-grid">
				<div class="field">
					<label for="pod-collected">Cash collected (COD)</label>
					<div class="input-affix">
						<span>₱</span>
						<input class="input" id="pod-collected" type="number" min="0" step="0.01" inputmode="decimal" value="${d.total}" autocomplete="off" />
					</div>
				</div>
				<div class="field">
					<label for="pod-ref">Receipt / reference <span class="muted">(optional)</span></label>
					<input class="input" id="pod-ref" type="text" placeholder="e.g. DR copy no." autocomplete="off" />
				</div>
			</div>
			<div id="pod-cod-info"></div>`;
	} else if (d.payment === 'Charge to account') {
		paySection = cr && c ? `<div class="${overBy > 0 ? 'form-info warn' : 'form-info'}">
				${icon(overBy > 0 ? 'alert' : 'book')}
				<span>${overBy > 0
					? `<strong>Over credit limit by ${peso(overBy)}.</strong> ${esc(c.name)} has ${peso(cr.available)} available against a ${peso(cr.limit)} limit. Completing the POD will still post the ${peso(d.total)} invoice (due ${fmtDate(addDays(state.demoDate, c.terms), { year: true })}) and flag the farm as over limit.`
					: `On completion, a ${peso(d.total)} invoice will be posted to ${esc(c.name)}’s utang ledger (due ${fmtDate(addDays(state.demoDate, c.terms), { year: true })}). Credit left after this drop: <strong>${peso(round2(cr.available - d.total))}</strong>.`}</span>
			</div>` : '';
	} else {
		paySection = `<div class="form-info">${icon('check')}<span>This drop is already paid${d.reference ? ` · reference <strong>${esc(d.reference)}</strong>` : ''}. No cash collection or new utang invoice will be created.</span></div>`;
	}

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('check')} Proof of delivery</p>
			<h2>Record POD · ${esc(d.id)}</h2>
			<p>Confirm who received the goods. Stock is deducted here, the POD slip is archived, and payment is posted according to the delivery terms.</p>
		</div>
		<div class="modal-body">
			<div class="pod-summary">
				<div class="pod-summary-who">
					<span class="trip-avatar tint-${c?.tint ?? 'green'}">${esc(c?.initials ?? '??')}</span>
					<div>
						<strong>${esc(c?.name ?? 'Customer')}</strong>
						<small>${esc(c?.address ?? '')} · ${esc(d.window)} · ${esc(d.driver)}</small>
					</div>
				</div>
				<div class="pod-summary-amt">
					<span>${d.payment === 'COD' ? 'Collect on delivery' : d.payment === 'Charge to account' ? 'Charge to utang' : 'Already paid'}</span>
					<strong>${peso(d.total)}</strong>
				</div>
			</div>
			<div class="po-lines" style="padding:11px 13px;border:1px solid var(--line);border-radius:13px;background:var(--surface-2)">${items}</div>
			${paySection}
			<div class="form-grid">
				<div class="field">
					<label for="pod-received">Received by</label>
					<input class="input" id="pod-received" type="text" value="${esc(c?.contact ?? c?.owner ?? '')}" placeholder="Name of person who signed" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pod-note">POD note <span class="muted">(optional)</span></label>
					<input class="input" id="pod-note" type="text" placeholder="e.g. Sacks dry and intact." autocomplete="off" />
				</div>
			</div>
			<div id="pod-error"></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left">Stock will be deducted from on-hand and batch lots.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="pod-submit">${icon('check')} ${
				d.payment === 'COD' ? `Complete &amp; collect ${peso(d.total)}` : d.payment === 'Charge to account' ? `Complete &amp; charge ${peso(d.total)}` : 'Complete delivery'
			}</button>
		</div>`, { className: 'modal-md', label: `Proof of delivery for ${d.id}` });

	const errorEl = document.getElementById('pod-error')!;
	const submit = document.getElementById('pod-submit') as HTMLButtonElement;
	const collectedInput = document.getElementById('pod-collected') as HTMLInputElement | null;
	const refInput = document.getElementById('pod-ref') as HTMLInputElement | null;
	const codInfo = document.getElementById('pod-cod-info');
	const receivedInput = document.getElementById('pod-received') as HTMLInputElement;

	function updateCodInfo(): void {
		if (!collectedInput || !codInfo) return;
		const val = Number(collectedInput.value);
		if (collectedInput.value.trim() === '' || !Number.isFinite(val)) {
			codInfo.innerHTML = `<div class="form-error">${icon('alert')}<span>Enter the cash collected from the customer.</span></div>`;
			submit.disabled = true;
			return;
		}
		if (val + 0.004 < d.total) {
			codInfo.innerHTML = `<div class="form-error">${icon('alert')}<span>Collection is short by ${peso(round2(d.total - val))}. Collect the full ${peso(d.total)} before completing the delivery.</span></div>`;
			submit.disabled = true;
		} else if (val > d.total + 0.004) {
			codInfo.innerHTML = `<div class="form-error">${icon('alert')}<span>Collected ${peso(val)} is more than the ${peso(d.total)} due. Enter the exact COD amount.</span></div>`;
			submit.disabled = true;
		} else {
			codInfo.innerHTML = `<div class="form-info">${icon('cash')}<span>Recording <strong>${peso(val)}</strong> cash collected. Keep it separate from the counter drawer and remit to the owner.</span></div>`;
			submit.disabled = false;
		}
	}

	collectedInput?.addEventListener('input', updateCodInfo);
	if (collectedInput) updateCodInfo();

	submit.addEventListener('click', () => {
		const receivedBy = receivedInput.value.trim();
		if (!receivedBy) {
			errorEl.innerHTML = `<div class="form-error">${icon('alert')}<span>Record who received the delivery.</span></div>`;
			receivedInput.focus();
			return;
		}
		let collected: number | undefined;
		if (d.payment === 'COD' && collectedInput) {
			collected = Number(collectedInput.value);
			if (!Number.isFinite(collected) || Math.abs(collected - d.total) > 0.004) {
				errorEl.innerHTML = `<div class="form-error">${icon('alert')}<span>COD collection must equal the ${peso(d.total)} due on this delivery.</span></div>`;
				return;
			}
		}
		const res = completeDelivery(state, d.id, {
			receivedBy,
			note: (document.getElementById('pod-note') as HTMLInputElement).value,
			collected,
			reference: refInput?.value,
		});
		if (!res.ok || !res.data) {
			errorEl.innerHTML = `<div class="form-error">${icon('alert')}<span>${esc(res.error ?? 'Could not complete the delivery.')}</span></div>`;
			return;
		}
		const data = res.data;
		closeModal();
		state = loadState();
		renderAll();
		const parts: string[] = [`${d.id} delivered to ${receivedBy} — stock deducted`];
		if (data.invoice) parts.push(`invoice ${data.invoice.id} posted to ${c?.name ?? 'utang'} (${peso(data.invoice.amount)})`);
		if (d.payment === 'COD' && collected !== undefined) parts.push(`COD collected ${peso(collected)}`);
		toast(parts.join(' · ') + '.');
		if (data.overLimitBy && data.overLimitBy > 0) {
			window.setTimeout(() => {
				toast(`${c?.name ?? 'This farm'} is now over the credit limit by ${peso(data.overLimitBy ?? 0)}. Follow up on collection.`, 'warn');
			}, 450);
		}
	});

	window.setTimeout(() => {
		(collectedInput ?? receivedInput).focus();
		(collectedInput ?? receivedInput).select?.();
	}, 60);
}

/* ----------------------------- POD slip ------------------------------ */

function openSlipModal(deliveryId: string): void {
	const d = state.deliveries.find((x) => x.id === deliveryId);
	if (!d) return;
	const c = customerOf(d);
	const rows = d.items.map((item) => {
		const p = productById(state, item.productId);
		const unit = p ? unitOf(p) : (item.unit ?? 'unit');
		const price = p ? unitPriceOf(p) : (item.unitPrice ?? 0);
		return `<tr>
			<td><strong>${esc(p?.shortName ?? item.name ?? 'Item')}</strong><br /><small class="muted">${esc(p?.brand ?? '')} · per ${esc(unit)}</small></td>
			<td class="num">${item.qty} ${unit}${item.qty === 1 ? '' : 's'}</td>
			<td class="num">${peso(price)}</td>
			<td class="num"><strong>${peso(round2(price * item.qty))}</strong></td>
		</tr>`;
	}).join('');

	const delivered = d.status === 'Delivered';
	let payText = '';
	if (d.payment === 'COD') {
		payText = delivered ? `COD collected ${peso(d.collected ?? 0)}${d.collected !== undefined && d.collected < d.total ? ` (short ${peso(round2(d.total - d.collected))})` : ' in full'}` : `COD — collect ${peso(d.total)} in cash on delivery`;
	} else if (d.payment === 'Charge to account') {
		payText = delivered ? `Charged to utang${d.invoiceId ? ` — invoice ${d.invoiceId}` : ''}` : `Charge to ${c?.name ?? 'customer'}’s utang account on delivery`;
	} else {
		payText = `Paid${d.reference ? ` — ref ${d.reference}` : ''}`;
	}

	openModal(`<div class="modal-head no-print">
			<p class="eyebrow">${icon('doc')} ${delivered ? 'Proof of delivery' : 'Delivery slip'}</p>
			<h2>${esc(d.id)}</h2>
			<p>${delivered ? 'Signed delivery receipt — print a copy for the file or the customer.' : 'This trip is still on the road. The signed POD slip becomes available after delivery is completed.'}</p>
		</div>
		<div class="modal-body">
			<div class="pod-slip">
				<div class="pod-slip-top">
					<div class="pod-slip-brand">
						<span class="brand-mark" aria-hidden="true">
							<svg viewBox="0 0 24 24" fill="none">
								<circle cx="12" cy="12" r="4" fill="currentColor"/>
								<path d="M12 2v2.6M12 19.4V22M2 12h2.6M19.4 12H22M4.9 4.9l1.9 1.9M17.2 17.2l1.9 1.9M19.1 4.9l-1.9 1.9M6.8 17.2l-1.9 1.9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
							</svg>
						</span>
						<div>
							<strong>HIKARI Supply OS</strong>
							<small>${esc(state.settings.storeName)} · ${esc(state.settings.phone)}</small>
						</div>
					</div>
					<div class="pod-slip-title">
						<h3>${delivered ? 'Proof of Delivery' : 'Delivery Slip'}</h3>
						<p>${esc(d.id)} · ${fmtDate(d.date, { weekday: true, year: true })}</p>
					</div>
				</div>
				<div class="pod-slip-grid">
					<div class="pod-slip-field"><span>Deliver to</span><strong>${esc(c?.name ?? 'Customer')}</strong><small>Attn: ${esc(c?.contact ?? '')} · ${esc(c?.phone ?? '')}<br />${esc(c?.address ?? '')}</small></div>
					<div class="pod-slip-field"><span>Delivery details</span><strong>${esc(d.window)}</strong><small>Driver: ${esc(d.driver)}<br />Vehicle: ${esc(d.vehicle)}</small></div>
					<div class="pod-slip-field"><span>Route</span><strong>${esc(d.route)}</strong></div>
					<div class="pod-slip-field"><span>Timestamp</span><strong>${d.deliveredAt ? `Delivered ${fmtTime(d.deliveredAt)}` : d.dispatchedAt ? `Dispatched ${fmtTime(d.dispatchedAt)}` : 'Not yet dispatched'}</strong><small>${d.deliveredAt ? fmtDate(d.deliveredAt.slice(0, 10), { year: true }) : delivered ? fmtDate(d.date) : 'Scheduled drop'}</small></div>
				</div>
				<div class="pod-slip-table-wrap">
					<table class="pod-slip-table">
						<thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
						<tbody>${rows}</tbody>
					</table>
				</div>
				<div class="pod-slip-total"><span>Total delivery value</span><strong>${peso(d.total)}</strong></div>
				<div class="pod-slip-note"><strong>Payment:</strong> ${esc(payText)}${d.podNote ? `<br /><strong>POD note:</strong> ${esc(d.podNote)}` : ''}${d.note ? `<br /><strong>Delivery instruction:</strong> ${esc(d.note)}` : ''}</div>
				<div class="pod-slip-ack">
					<div class="pod-sign">
						<span class="pod-sign-line"></span>
						<strong>${esc(d.receivedBy ?? '')}</strong>
						<small>Received by · signature over printed name${d.deliveredAt ? ` · ${fmtTime(d.deliveredAt)}` : ''}</small>
					</div>
					<div class="pod-sign">
						<span class="pod-sign-line"></span>
						<strong>${esc(d.driver)}</strong>
						<small>Delivered by · ${esc(d.vehicle)}</small>
					</div>
				</div>
			</div>
		</div>
		<div class="modal-foot no-print">
			<span class="foot-left">${delivered ? 'Signed POD archived with this trip.' : 'Complete the delivery first to capture a signature.'}</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Close</button>
			<button class="btn btn-primary" type="button" data-print>${icon('printer')} Print ${delivered ? 'POD' : 'slip'}</button>
		</div>`, { className: 'modal-lg', label: `Delivery slip for ${d.id}` });
}

/* ------------------------------- Events ------------------------------ */

board.addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
	if (!btn) return;
	const id = btn.dataset.delivery ?? '';
	const action = btn.dataset.action;
	if (action === 'dispatch') startTrip(id);
	else if (action === 'pod') openPodModal(id);
	else if (action === 'slip') openSlipModal(id);
});

$('new-delivery').addEventListener('click', openNewDeliveryModal);

document.addEventListener('click', (e) => {
	if ((e.target as HTMLElement).closest('[data-print]')) window.print();
});

initShell(state);
renderAll();
