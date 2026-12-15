import {
	agingSummary,
	customerBalance,
	customerById,
	customerCredit,
	dayDiff,
	esc,
	fmtDate,
	fmtTime,
	invoiceBalance,
	loadState,
	outstandingInvoices,
	overdueCustomers,
	overdueDays,
	peso,
	recordPayment,
	round2,
	yymm,
	type AgingBucket,
	type AppState,
	type Customer,
	type Invoice,
	type Payment,
} from '../lib/store';
import { closeModal, icon, initShell, openModal, toast, updateShell } from '../lib/ui';
import { appPath } from '../lib/routes';

let state: AppState = loadState();
let selectedId = state.customers[0]?.id ?? '';

const $ = (id: string) => document.getElementById(id)!;

const fromQuery = new URLSearchParams(window.location.search).get('customer');
if (fromQuery && state.customers.some((c) => c.id === fromQuery)) {
	selectedId = fromQuery;
} else {
	// Default to the farm with the oldest past-due money so the ledger opens on something worth discussing.
	const ranked = [...state.customers].sort((a, b) => overdueFor(b.id).amount - overdueFor(a.id).amount);
	if (ranked[0]) selectedId = ranked[0].id;
}

function customerOf(id: string): Customer | undefined {
	return customerById(state, id) ?? state.customers[0];
}

function overdueFor(customerId: string): { amount: number; invoices: number; oldestDays: number } {
	let amount = 0;
	let invoices = 0;
	let oldestDays = 0;
	for (const inv of state.invoices) {
		if (inv.customerId !== customerId) continue;
		const bal = invoiceBalance(inv);
		if (bal <= 0) continue;
		const od = overdueDays(inv, state.demoDate);
		if (od > 0) {
			amount = round2(amount + bal);
			invoices += 1;
			oldestDays = Math.max(oldestDays, od);
		}
	}
	return { amount, invoices, oldestDays };
}

function invoiceStatus(inv: Invoice): { label: string; tone: 'success' | 'warn' | 'danger' | 'neutral' } {
	const bal = invoiceBalance(inv);
	if (bal <= 0) return { label: 'Paid', tone: 'success' };
	const due = dayDiff(state.demoDate, inv.dueDate);
	if (due < 0) return { label: `${Math.abs(due)}d overdue`, tone: 'danger' };
	if (due === 0) return { label: 'Due today', tone: 'warn' };
	if (due <= 5) return { label: `Due in ${due}d`, tone: 'warn' };
	return { label: `Due in ${due}d`, tone: 'neutral' };
}

function badge(tone: string, text: string, dot = false): string {
	return `<span class="badge badge-${tone}">${dot ? '<span class="pill-dot"></span>' : ''}${text}</span>`;
}

/* -------------------------------- KPIs ------------------------------- */

function renderKpis(): void {
	const aging = agingSummary(state);
	const overdue = overdueCustomers(state);
	const pastDue = round2(aging.total - aging.current);
	const pastDuePct = aging.total ? Math.round((pastDue / aging.total) * 100) : 0;
	const openInvoices = state.invoices.filter((i) => invoiceBalance(i) > 0).length;
	const accounts = state.customers.filter((c) => customerBalance(state, c.id) > 0).length;

	const todayPayments = state.payments.filter((p) => p.date.slice(0, 10) === state.demoDate);
	const collectedToday = round2(todayPayments.reduce((s, p) => s + p.amount, 0));
	const collectedCash = round2(todayPayments.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0));
	const collectedDigital = round2(collectedToday - collectedCash);

	const totalLimit = state.customers.reduce((s, c) => s + c.limit, 0);
	const available = round2(Math.max(0, totalLimit - aging.total));

	$('credit-kpis').innerHTML = `
		<div class="mini-kpi">
			<span class="label">${icon('book', 'tone-amber')}Total utang receivable</span>
			<span class="value">${peso(aging.total)}</span>
			<span class="hint">${peso(openInvoices && aging.total ? aging.total / openInvoices : 0)} average per open invoice · ${openInvoices} open</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('clock', 'tone-terra')}Past due</span>
			<span class="value">${peso(pastDue)}</span>
			<span class="hint">${pastDuePct}% of receivables · ${overdue.length} farm${overdue.length === 1 ? '' : 's'} overdue</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('cash', 'tone-green')}Collected today</span>
			<span class="value">${peso(collectedToday)}</span>
			<span class="hint">${todayPayments.length} payment${todayPayments.length === 1 ? '' : 's'} · ${peso(collectedCash)} cash${collectedDigital > 0 ? ` · ${peso(collectedDigital)} GCash` : ''}</span>
		</div>
		<div class="mini-kpi">
			<span class="label">${icon('shield', 'tone-blue')}Available credit</span>
			<span class="value">${peso(available)}</span>
			<span class="hint">Across ${state.customers.length} farm${state.customers.length === 1 ? '' : 's'} · ${peso(totalLimit)} total credit lines · ${accounts} with balance</span>
		</div>`;
}

/* ------------------------------- Aging ------------------------------- */

function renderAging(): void {
	const aging = agingSummary(state);
	const total = aging.total;
	const tiles: { key: AgingBucket; cls: string; label: string; sub: string }[] = [
		{ key: 'current', cls: 'bucket-current', label: 'Current', sub: 'Not yet due' },
		{ key: '1-15', cls: 'bucket-1', label: '1–15 days late', sub: 'Gentle follow-up' },
		{ key: '16-30', cls: 'bucket-2', label: '16–30 days late', sub: 'Collect firmly' },
		{ key: '31+', cls: 'bucket-3', label: '31+ days late', sub: 'Hold new utang' },
	];

	const openInvoices = state.invoices.filter((i) => invoiceBalance(i) > 0);
	const counts: Record<string, number> = { current: 0, '1-15': 0, '16-30': 0, '31+': 0 };
	const bucketOf = (inv: Invoice): AgingBucket => {
		const od = overdueDays(inv, state.demoDate);
		if (od <= 0) return 'current';
		if (od <= 15) return '1-15';
		if (od <= 30) return '16-30';
		return '31+';
	};
	for (const inv of openInvoices) counts[bucketOf(inv)] += 1;

	$('bucket-grid').innerHTML = tiles.map((t) => {
		const val = aging[t.key];
		const pct = total ? Math.round((val / total) * 100) : 0;
		const n = counts[t.key];
		return `<div class="bucket-tile ${t.cls}">
			<div class="bucket-top"><span>${t.label}</span><strong>${pct}%</strong></div>
			<div class="bucket-val">${peso(val)}</div>
			<div class="bucket-sub">${n} invoice${n === 1 ? '' : 's'} · ${t.sub.toLowerCase()}</div>
		</div>`;
	}).join('');

	$('aging-asof').textContent = `As of ${fmtDate(state.demoDate, { weekday: true, year: true })}`;
}

/* ------------------------------- Farm list --------------------------- */

function renderFarmList(): void {
	if (!state.customers.length) {
		$('farm-list-sub').textContent = 'No farm accounts yet';
		$('farm-list').innerHTML = `<div class="empty-state">
			<span class="empty-ico">${icon('book')}</span>
			<strong>No farm accounts yet</strong>
			<p>Add the farms and regulars who buy on utang in Settings. Each account gets a credit limit, payment terms and its own ledger here.</p>
			<div class="empty-actions">
				<a class="btn btn-sm btn-primary" href="${appPath('/settings?tab=customers')}">${icon('plus')} Add a farm account</a>
			</div>
		</div>`;
		return;
	}
	$('farm-list-sub').textContent = `Select a farm to open its ledger · ${state.customers.length} account${state.customers.length === 1 ? '' : 's'}`;
	$('farm-list').innerHTML = state.customers.map((c) => {
		const cr = customerCredit(state, c.id);
		const od = overdueFor(c.id);
		const meterCls = cr.usedPct >= 85 ? 'high' : cr.usedPct >= 60 ? 'mid' : '';
		const flag = od.amount > 0
			? `<span class="badge badge-danger">${od.oldestDays}d past due</span>`
			: cr.balance <= 0
				? `<span class="badge badge-success">Clear</span>`
				: `<span class="badge badge-neutral">On terms</span>`;
		return `<button class="farm-row${c.id === selectedId ? ' selected' : ''}" type="button" data-customer="${c.id}" aria-pressed="${c.id === selectedId}">
			<span class="farm-avatar tint-${c.tint}">${esc(c.initials)}</span>
			<span class="farm-info">
				<span class="farm-name">${esc(c.name)} ${flag}</span>
				<span class="farm-meta">${esc(c.owner)} · ${c.terms}-day terms · ${peso(cr.limit)} limit</span>
				<span class="farm-meter ${meterCls}"><i style="width:${cr.usedPct}%"></i></span>
			</span>
			<span class="farm-balance">
				<strong>${peso(cr.balance)}</strong>
				<small>${cr.balance > 0 ? `${peso(cr.available)} left` : 'No utang'}</small>
			</span>
		</button>`;
	}).join('');
}

/* ------------------------------ Detail ------------------------------- */

function payMethodText(p: Payment): string {
	if (p.method === 'cash') return 'Cash';
	if (p.method === 'gcash') return 'GCash';
	return 'Bank transfer';
}

function payIco(p: Payment): string {
	return p.method === 'cash' ? 'cash' : p.method === 'gcash' ? 'gcash' : 'doc';
}

function paymentHistory(c: Customer): Payment[] {
	return state.payments.filter((p) => p.customerId === c.id).sort((a, b) => b.date.localeCompare(a.date));
}

function renderDetail(): void {
	const c = customerOf(selectedId);
	if (!c) {
		$('credit-detail').innerHTML = `<div class="empty-state credit-empty">
			<span class="empty-ico">${icon('book')}</span>
			<strong>No ledger to show yet</strong>
			<p>Once you add a farm account, its utang invoices, due dates, payments and printable statement of account will appear here.</p>
			<div class="empty-actions">
				<a class="btn btn-sm btn-primary" href="${appPath('/settings?tab=customers')}">${icon('plus')} Add a farm account</a>
				<a class="btn btn-sm btn-ghost" href="${appPath('/pos')}">${icon('cart')} Open the counter</a>
			</div>
		</div>`;
		return;
	}
	selectedId = c.id;
	const cr = customerCredit(state, c.id);
	const od = overdueFor(c.id);
	const meterCls = cr.usedPct >= 85 ? 'high' : cr.usedPct >= 60 ? 'mid' : '';
	const invoices = state.invoices
		.filter((i) => i.customerId === c.id)
		.sort((a, b) => {
			const ba = invoiceBalance(a) > 0 ? 0 : 1;
			const bb = invoiceBalance(b) > 0 ? 0 : 1;
			if (ba !== bb) return ba - bb;
			return a.dueDate.localeCompare(b.dueDate);
		});
	const open = invoices.filter((i) => invoiceBalance(i) > 0);
	const payments = paymentHistory(c);

	const nextDue = open.length ? [...open].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] : null;
	const callout = od.amount > 0
		? `<div class="overdue-callout">
				<span>${icon('alert')}<span><strong>${peso(od.amount)} past due</strong> across ${od.invoices} invoice${od.invoices === 1 ? '' : 's'} — the oldest is ${od.oldestDays} days late. Collect before extending new utang.</span></span>
				<button class="btn btn-sm btn-ghost" type="button" data-action="pay">Record payment</button>
			</div>`
		: cr.balance > 0
			? `<div class="form-info" style="padding:9px 11px;font-size:12px">${icon('check')}<span><strong>On terms.</strong>${nextDue ? ` Next payment due ${fmtDate(nextDue.dueDate, { year: true })} (${dayDiff(state.demoDate, nextDue.dueDate)} days).` : ''} ${peso(cr.available)} of credit still available.</span></div>`
			: `<div class="form-info" style="padding:9px 11px;font-size:12px;background:var(--green-50);border-color:rgba(42,107,78,.14);color:var(--green-700)">${icon('check')}<span><strong>Fully settled.</strong> No outstanding utang on this account — full ${peso(cr.limit)} credit line available.</span></div>`;

	const invoiceRows = invoices.length
		? invoices.map((inv) => {
				const bal = invoiceBalance(inv);
				const st = invoiceStatus(inv);
				return `<tr>
					<td>
						<div class="cell-main">
							<strong>${esc(inv.id)}</strong>
							<small>${esc(inv.summary)}${inv.source ? ` · ${esc(inv.source)}` : ''}</small>
						</div>
					</td>
					<td class="nowrap">${fmtDate(inv.date)}</td>
					<td class="nowrap">${fmtDate(inv.dueDate, { year: true })}</td>
					<td>${badge(st.tone, st.label)}</td>
					<td class="num tnum">${peso(inv.amount)}</td>
					<td class="num strong tnum">${bal > 0 ? peso(bal) : `<span class="muted">—</span>`}</td>
				</tr>`;
			}).join('')
		: `<tr><td colspan="6"><div class="empty-mini">${icon('doc')}<span>No invoices yet — utang sales from the counter or charge deliveries will appear here.</span></div></td></tr>`;

	const payRows = payments.length
		? payments.map((p) => {
				const alloc = p.allocations.map((a) => a.invoiceId).join(', ');
				return `<div class="pay-row">
					<span class="pay-row-ico">${icon(payIco(p))}</span>
					<div class="pay-row-main">
						<strong>${payMethodText(p)}${p.reference ? ` · ${esc(p.reference)}` : ''}</strong>
						<small>${fmtDate(p.date.slice(0, 10), { year: true })} · ${fmtTime(p.date)}${p.note ? ` · ${esc(p.note)}` : ''}${alloc ? ` · applied to ${esc(alloc)}` : ''}</small>
					</div>
					<span class="pay-row-amt">${peso(p.amount)}</span>
				</div>`;
			}).join('')
		: `<div class="empty-mini">${icon('cash')}<span>No payments recorded on this account yet.</span></div>`;

	$('credit-detail').innerHTML = `
		<div class="detail-head">
			<div class="detail-identity">
				<span class="farm-avatar tint-${c.tint}">${esc(c.initials)}</span>
				<div>
					<h2>${esc(c.name)}</h2>
					<div class="detail-contact">
						<span>${icon('user')}${esc(c.owner)}</span>
						<span>${icon('phone')}${esc(c.phone)}</span>
						<span>${icon('pin')}${esc(c.address)}</span>
						<span>${icon('calendar')}${c.terms}-day terms</span>
					</div>
				</div>
			</div>
			<div class="detail-actions">
				<button class="btn btn-sm btn-ghost" type="button" data-action="soa">${icon('doc')} Statement (SOA)</button>
				<button class="btn btn-sm btn-primary" type="button" data-action="pay" ${cr.balance <= 0 ? 'disabled' : ''}>${icon('cash')} Record payment</button>
			</div>
		</div>
		<div class="detail-body">
			<div class="credit-box">
				<div class="credit-figures">
					<div class="credit-figure primary">
						<span>Outstanding utang</span>
						<strong>${peso(cr.balance)}</strong>
					</div>
					<div class="credit-figure available${cr.usedPct >= 85 ? ' low' : ''}">
						<span>Available credit</span>
						<strong>${peso(cr.available)}</strong>
					</div>
					<div class="credit-figure">
						<span>Credit limit</span>
						<strong>${peso(cr.limit)}</strong>
					</div>
				</div>
				<div class="credit-util">
					<div class="credit-util-bar ${meterCls}"><i style="width:${cr.usedPct}%"></i></div>
					<small>${cr.usedPct}% of limit used</small>
				</div>
			</div>
			${callout}
			<div class="detail-section">
				<div class="detail-section-head">
					<h3>Invoices</h3>
					<span>${open.length} open · ${invoices.length - open.length} settled · oldest due first</span>
				</div>
				<div class="invoice-list">
					<div class="table-wrap">
						<table class="table table-compact">
							<thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th>Status</th><th class="num">Amount</th><th class="num">Balance</th></tr></thead>
							<tbody>${invoiceRows}</tbody>
						</table>
					</div>
				</div>
			</div>
			<div class="detail-section">
				<div class="detail-section-head">
					<h3>Payment history</h3>
					<span>${payments.length} payment${payments.length === 1 ? '' : 's'} · newest first</span>
				</div>
				<div class="pay-history">${payRows}</div>
			</div>
		</div>`;
}

function renderAll(): void {
	renderKpis();
	renderAging();
	renderFarmList();
	renderDetail();
	updateShell(state);
}

/* --------------------------- Record payment -------------------------- */

function openPaymentModal(): void {
	const c = customerOf(selectedId);
	if (!c) {
		toast('Add a farm account first — payments are posted against a customer’s utang ledger.', 'warn');
		return;
	}
	const custId = c.id;
	const custName = c.name;
	const cr = customerCredit(state, c.id);
	if (cr.balance <= 0) {
		toast(`${c.name} has no outstanding utang to collect.`, 'info');
		return;
	}
	const open = outstandingInvoices(state, c.id);
	const oldest = open[0];
	const oldestBal = oldest ? invoiceBalance(oldest) : 0;

	openModal(`<div class="modal-head">
			<p class="eyebrow">${icon('cash')} Utang collection</p>
			<h2>Record payment</h2>
			<p>${esc(c.name)} · ${esc(c.owner)} · balance ${peso(cr.balance)}. Payments are applied to the oldest-due invoice first.</p>
		</div>
		<div class="modal-body">
			<div class="field">
				<label for="pay-amount">Amount received</label>
				<div class="input-affix">
					<span>₱</span>
					<input class="input" id="pay-amount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" autocomplete="off" />
				</div>
				<div class="quick-amounts">
					<button class="quick-amount" type="button" data-amount="${cr.balance}">Full balance · ${peso(cr.balance)}</button>
					${oldest && oldestBal < cr.balance ? `<button class="quick-amount" type="button" data-amount="${oldestBal}">Oldest invoice · ${peso(oldestBal)}</button>` : ''}
					<button class="quick-amount" type="button" data-amount="${round2(Math.floor(cr.balance / 2))}">Half · ${peso(round2(Math.floor(cr.balance / 2)))}</button>
				</div>
			</div>
			<div class="field">
				<span class="field-label">Payment method</span>
				<div class="seg pay-method-seg" id="pay-method" role="group" aria-label="Payment method">
					<button type="button" data-method="cash" class="active">${icon('cash')}Cash</button>
					<button type="button" data-method="gcash">${icon('gcash')}GCash</button>
					<button type="button" data-method="bank">${icon('doc')}Bank</button>
				</div>
			</div>
			<div class="form-grid">
				<div class="field">
					<label for="pay-ref">Reference no. <span class="muted">(optional)</span></label>
					<input class="input" id="pay-ref" type="text" placeholder="GCash / bank reference" autocomplete="off" />
				</div>
				<div class="field">
					<label for="pay-note">Note <span class="muted">(optional)</span></label>
					<input class="input" id="pay-note" type="text" placeholder="e.g. partial bayad" autocomplete="off" />
				</div>
			</div>
			<div class="pay-preview" id="pay-preview"></div>
		</div>
		<div class="modal-foot">
			<span class="foot-left" id="pay-foot-note">Cash payments raise today’s expected drawer total.</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
			<button class="btn btn-primary" type="button" id="pay-submit" disabled>${icon('check')} Post payment</button>
		</div>`, { className: 'modal-md', label: 'Record utang payment' });

	const amountInput = document.getElementById('pay-amount') as HTMLInputElement;
	const refInput = document.getElementById('pay-ref') as HTMLInputElement;
	const noteInput = document.getElementById('pay-note') as HTMLInputElement;
	const submit = document.getElementById('pay-submit') as HTMLButtonElement;
	const preview = document.getElementById('pay-preview')!;
	const footNote = document.getElementById('pay-foot-note')!;
	const methodSeg = document.getElementById('pay-method')!;
	let method: 'cash' | 'gcash' | 'bank' = 'cash';

	function parseAmount(): number {
		const raw = amountInput.value.trim();
		if (!raw) return NaN;
		return Number(raw);
	}

	function allocationPreview(amount: number): { lines: string[]; remaining: number } {
		let left = round2(amount);
		const lines: string[] = [];
		for (const inv of open) {
			if (left <= 0.004) break;
			const bal = invoiceBalance(inv);
			const apply = Math.min(bal, left);
			left = round2(left - apply);
			lines.push(`<div class="summary-line"><span>${esc(inv.id)} <small class="muted">due ${fmtDate(inv.dueDate)}</small></span><strong>${peso(apply)}</strong></div>`);
		}
		return { lines, remaining: left };
	}

	function updatePreview(): void {
		const amount = parseAmount();
		footNote.textContent = method === 'cash'
			? 'Cash payments raise today’s expected drawer total.'
			: method === 'gcash'
				? 'GCash payments are recorded against the ledger but do not affect the cash drawer.'
				: 'Bank transfers do not affect the cash drawer.';

		if (!Number.isFinite(amount) || amount <= 0) {
			preview.innerHTML = `<div class="summary-line"><span>Enter an amount to see how it will be applied.</span></div>`;
			submit.disabled = true;
			submit.innerHTML = `${icon('check')} Post payment`;
			return;
		}
		if (amount > cr.balance + 0.001) {
			preview.innerHTML = `<div class="form-error">${icon('alert')}<span>Payment is more than the outstanding balance of ${peso(cr.balance)}.</span></div>`;
			submit.disabled = true;
			submit.innerHTML = `${icon('check')} Post payment`;
			return;
		}
		const { lines, remaining } = allocationPreview(amount);
		const after = round2(cr.balance - amount);
		preview.innerHTML = `
			<div class="summary-line" style="margin-bottom:2px"><span><strong>Applied to</strong> (oldest due first)</span></div>
			${lines.join('')}
			<div class="summary-line total"><span>New outstanding balance</span><strong>${peso(after)}</strong></div>
			<div class="summary-line"><span>Credit available after payment</span><strong>${peso(round2(cr.limit - after))}</strong></div>
			${remaining > 0.004 ? `<div class="form-error">${icon('alert')}<span>${peso(remaining)} could not be allocated.</span></div>` : ''}`;
		submit.disabled = remaining > 0.004;
		submit.innerHTML = `${icon('check')} Post ${peso(amount)} · ${method === 'cash' ? 'Cash' : method === 'gcash' ? 'GCash' : 'Bank'}`;
	}

	amountInput.addEventListener('input', updatePreview);
	methodSeg.addEventListener('click', (e) => {
		const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-method]');
		if (!btn) return;
		method = (btn.dataset.method ?? 'cash') as 'cash' | 'gcash' | 'bank';
		methodSeg.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('active', b === btn));
		updatePreview();
	});
	preview.addEventListener('click', () => undefined);
	document.querySelectorAll<HTMLButtonElement>('.quick-amount').forEach((btn) => {
		btn.addEventListener('click', () => {
			amountInput.value = btn.dataset.amount ?? '';
			updatePreview();
			amountInput.focus();
		});
	});
	refInput.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') submit.click();
	});

	function post(): void {
		if (submit.disabled) return;
		const amount = parseAmount();
		const res = recordPayment(state, {
			customerId: custId,
			amount,
			method,
			reference: refInput.value,
			note: noteInput.value,
		});
		if (!res.ok) {
			toast(res.error ?? 'Could not record the payment.', 'error');
			return;
		}
		closeModal();
		state = loadState();
		renderAll();
		const cr2 = customerCredit(state, custId);
		toast(`${peso(amount)} ${method === 'cash' ? 'cash' : method === 'gcash' ? 'GCash' : 'bank'} payment posted for ${custName}. Remaining utang ${peso(cr2.balance)}.`);
	}

	submit.addEventListener('click', post);
	amountInput.addEventListener('keydown', (e) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			post();
		}
	});
	updatePreview();
	window.setTimeout(() => amountInput.focus(), 60);
}

/* ---------------------------- Statement (SOA) ------------------------ */

function openSoaModal(): void {
	const c = customerOf(selectedId);
	if (!c) {
		toast('Add a farm account first to generate a statement of account.', 'warn');
		return;
	}
	const cr = customerCredit(state, c.id);
	const od = overdueFor(c.id);
	const open = outstandingInvoices(state, c.id);
	const allInvoices = state.invoices
		.filter((i) => i.customerId === c.id)
		.sort((a, b) => a.date.localeCompare(b.date));
	const payments = paymentHistory(c).filter((p) => {
		const days = Math.abs(dayDiff(p.date.slice(0, 10), state.demoDate));
		return days <= 45;
	});
	const soaNo = `SOA-${c.id.toUpperCase()}-${yymm(state.demoDate)}`;

	const invoiceRows = allInvoices.map((inv) => {
		const bal = invoiceBalance(inv);
		const st = invoiceStatus(inv);
		return `<tr${bal <= 0 ? ' style="opacity:.62"' : ''}>
			<td><strong>${esc(inv.id)}</strong><br /><small class="muted">${esc(inv.summary)}${inv.source ? ` · ${esc(inv.source)}` : ''}</small></td>
			<td class="num">${fmtDate(inv.date)}</td>
			<td class="num">${fmtDate(inv.dueDate)}</td>
			<td class="num">${peso(inv.amount)}</td>
			<td class="num">${inv.paid > 0 ? peso(inv.paid) : '—'}</td>
			<td class="num"><strong>${bal > 0 ? peso(bal) : 'Settled'}</strong><br /><small class="muted">${st.tone === 'danger' ? st.label : ''}</small></td>
		</tr>`;
	}).join('') || `<tr><td colspan="6" style="text-align:center;color:var(--muted)">No invoices on record.</td></tr>`;

	const paymentRows = payments.map((p) => `<tr>
			<td>${fmtDate(p.date.slice(0, 10), { year: true })}</td>
			<td>${payMethodText(p)}${p.reference ? ` · ${esc(p.reference)}` : ''}</td>
			<td>${esc(p.allocations.map((a) => a.invoiceId).join(', ') || '—')}</td>
			<td class="num"><strong>${peso(p.amount)}</strong></td>
		</tr>`).join('');

	const totalBilled = round2(allInvoices.reduce((s, i) => s + i.amount, 0));
	const totalPaid = round2(allInvoices.reduce((s, i) => s + i.paid, 0));

	openModal(`<div class="modal-head no-print">
			<p class="eyebrow">${icon('doc')} Statement of account</p>
			<h2>${esc(c.name)}</h2>
			<p>Ready-to-print summary of utang, due dates and payments. Give a copy to the farm owner when collecting.</p>
		</div>
		<div class="modal-body">
			<div class="soa-sheet" id="soa-sheet">
				<div class="soa-top">
					<div class="soa-store">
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
					<div class="soa-title">
						<h3>Statement of Account</h3>
						<p>${esc(soaNo)} · ${fmtDate(state.demoDate, { year: true })}</p>
					</div>
				</div>
				<div class="soa-parties">
					<div class="soa-party">
						<span>Billed to</span>
						<strong>${esc(c.name)}</strong>
						<small>Attn: ${esc(c.owner)} · ${esc(c.phone)}<br />${esc(c.address)}</small>
					</div>
					<div class="soa-party">
						<span>Terms &amp; credit line</span>
						<strong>${c.terms} days from invoice date</strong>
						<small>Credit limit ${peso(c.limit)} · available ${peso(cr.available)}<br />Oldest past-due balance: ${od.amount > 0 ? `${od.oldestDays} days` : 'none'}</small>
					</div>
				</div>
				<div class="soa-summary">
					<div><span>Total outstanding</span><strong>${peso(cr.balance)}</strong></div>
					<div class="pastdue"><span>Past due</span><strong>${peso(od.amount)}</strong></div>
					<div><span>Billed / paid to date</span><strong>${peso(totalBilled)} <small style="font-family:var(--font-sans);font-size:10.5px;font-weight:600;color:var(--muted)">/ ${peso(totalPaid)}</small></strong></div>
				</div>
				<div class="soa-section">
					<h4>Outstanding &amp; settled invoices</h4>
					<div class="soa-table-wrap">
						<table class="soa-table">
							<thead><tr><th>Invoice</th><th class="num">Date</th><th class="num">Due</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead>
							<tbody>${invoiceRows}</tbody>
						</table>
					</div>
				</div>
				${payments.length ? `<div class="soa-section">
					<h4>Recent payments (last 45 days)</h4>
					<div class="soa-table-wrap">
						<table class="soa-table">
							<thead><tr><th>Date</th><th>Method</th><th>Applied to</th><th class="num">Amount</th></tr></thead>
							<tbody>${paymentRows}</tbody>
						</table>
					</div>
				</div>` : ''}
				<p class="soa-note">Please settle past-due balances on or before the due dates to keep your credit line open. Payments are applied to the oldest-due invoice first. This statement is generated from the store’s utang ledger as of ${fmtDate(state.demoDate, { year: true })}. Salamat po!</p>
			</div>
		</div>
		<div class="modal-foot no-print">
			<span class="foot-left">${open.length} open invoice${open.length === 1 ? '' : 's'} · ${peso(cr.balance)} outstanding</span>
			<button class="btn btn-ghost" type="button" data-modal-close>Close</button>
			<button class="btn btn-primary" type="button" data-print>${icon('printer')} Print statement</button>
		</div>`, { className: 'modal-lg', label: 'Statement of account' });
}

/* ------------------------------- Events ------------------------------ */

$('farm-list').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-customer]');
	if (!btn) return;
	selectedId = btn.dataset.customer ?? selectedId;
	const url = new URL(window.location.href);
	url.searchParams.set('customer', selectedId);
	window.history.replaceState({}, '', url);
	renderFarmList();
	renderDetail();
});

$('credit-detail').addEventListener('click', (e) => {
	const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
	if (!btn) return;
	if (btn.dataset.action === 'pay') openPaymentModal();
	if (btn.dataset.action === 'soa') openSoaModal();
});

$('record-payment-top').addEventListener('click', openPaymentModal);

document.addEventListener('click', (e) => {
	if ((e.target as HTMLElement).closest('[data-print]')) window.print();
});

initShell(state);
renderAll();
