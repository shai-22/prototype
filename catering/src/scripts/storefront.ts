import type { Order, PublicDish, PublicPackage, StorefrontState } from '../lib/types';
import { formatDateShort, formatTime, money, todayISO } from '../lib/format';
import { icon } from '../lib/icons';

const DELIVERY_FEE = 35;
const FREE_DELIVERY_THRESHOLD = 600;
const STORAGE_KEY = 'mise.cart.v1';
const DEFAULT_SERVINGS = 8;
const MAX_SERVINGS = 500;

type CartKind = 'dish' | 'package';
type Fulfillment = 'delivery' | 'pickup';

interface CartLine {
	kind: CartKind;
	id: string;
	qty: number;
}

interface ConfirmedOrder {
	id: string;
	ref: string;
	customer: { name: string; email: string };
	event: { date: string; time: string; fulfillment: Fulfillment };
	itemsCount: number;
	servings: number;
	total: number;
}

function esc(value: unknown): string {
	return String(value ?? '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function boot(): void {
	const dataEl = document.getElementById('storefrontData');
	if (!dataEl) return;

	let state: StorefrontState;
	try {
		state = JSON.parse(dataEl.textContent || '{}') as StorefrontState;
	} catch {
		return;
	}
	if (!state.dishes?.length) return;

	const dishMap = new Map(state.dishes.map((dish) => [dish.id, dish]));
	const packageMap = new Map(state.packages.map((pkg) => [pkg.id, pkg]));
	const categoryLabels = new Map(state.categories.map((c) => [c.id, c.label]));

	const dishModal = document.getElementById('dishModal');
	const cartLayer = document.getElementById('cartLayer');
	const cartBody = document.getElementById('cartBody');
	const cartFoot = document.getElementById('cartFoot');
	const cartTitle = document.getElementById('cartTitle');
	const cartEyebrow = document.getElementById('cartEyebrow');
	const cartCount = document.getElementById('cartCount');
	const menuGrid = document.getElementById('menuGrid');
	const menuCount = document.getElementById('menuCount');
	const menuCta = document.getElementById('menuCta');
	const toastStack = document.getElementById('toastStack');
	const nav = document.getElementById('nav');
	const mobileMenu = document.getElementById('mobileMenu') as HTMLDetailsElement | null;

	if (!dishModal || !cartLayer || !cartBody || !cartFoot || !cartTitle || !cartEyebrow || !cartCount) {
		return;
	}

	/* ----------------------------------------------------------------------
	   Cart state
	   ---------------------------------------------------------------------- */

	let cart: CartLine[] = loadCart();
	let activeDishId: string | null = null;
	let dishModalQty = DEFAULT_SERVINGS;
	let lastDishTrigger: HTMLElement | null = null;
	let lastCartTrigger: HTMLElement | null = null;
	let cartOpen = false;
	let cartStep: 'items' | 'details' | 'success' = 'items';
	let checkoutFulfillment: Fulfillment = 'delivery';
	let submitting = false;
	let lastOrder: ConfirmedOrder | null = null;

	function loadCart(): CartLine[] {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) return [];
			const parsed: unknown = JSON.parse(raw);
			if (!Array.isArray(parsed)) return [];
			const lines: CartLine[] = [];
			for (const entry of parsed) {
				if (!entry || typeof entry !== 'object') continue;
				const record = entry as Record<string, unknown>;
				const kind = record.kind === 'package' ? 'package' : record.kind === 'dish' ? 'dish' : null;
				const id = typeof record.id === 'string' ? record.id : '';
				const qty = Number(record.qty);
				if (!kind || !Number.isFinite(qty) || qty <= 0) continue;
				if (kind === 'dish' && !dishMap.has(id)) continue;
				if (kind === 'package' && !packageMap.has(id)) continue;
				const min = kind === 'package' ? (packageMap.get(id) as PublicPackage).minGuests : 1;
				lines.push({ kind, id, qty: Math.max(min, Math.min(MAX_SERVINGS, Math.round(qty))) });
			}
			return lines;
		} catch {
			return [];
		}
	}

	function saveCart(): void {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
		} catch {
			/* private mode or storage full — the cart still works for this visit */
		}
	}

	function syncBodyLock(): void {
		document.body.classList.toggle('is-locked', Boolean(activeDishId) || cartOpen);
	}

	function lineQtyBounds(line: CartLine): { min: number; max: number } {
		const min = line.kind === 'package' ? (packageMap.get(line.id)?.minGuests ?? 1) : 1;
		return { min, max: MAX_SERVINGS };
	}

	function cartSubtotal(): number {
		let subtotal = 0;
		for (const line of cart) {
			if (line.kind === 'dish') subtotal += (dishMap.get(line.id)?.price ?? 0) * line.qty;
			else subtotal += (packageMap.get(line.id)?.pricePerGuest ?? 0) * line.qty;
		}
		return Math.round((subtotal + Number.EPSILON) * 100) / 100;
	}

	function deliveryFor(fulfillment: Fulfillment, subtotal: number): number {
		if (fulfillment === 'pickup' || subtotal <= 0) return 0;
		return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
	}

	function updateCartBadge(bump = false): void {
		const count = cart.length;
		cartCount.textContent = String(count);
		(cartCount as HTMLElement).hidden = count === 0;
		if (bump && count > 0) {
			cartCount.classList.remove('is-bumped');
			void cartCount.offsetWidth;
			cartCount.classList.add('is-bumped');
		}
	}

	function toast(message: string, tone: 'success' | 'error' = 'success'): void {
		if (!toastStack) return;
		const el = document.createElement('div');
		el.className = `toast${tone === 'error' ? ' toast-error' : ''}`;
		el.innerHTML = `<span class="toast-icon">${icon(tone === 'error' ? 'alert' : 'check', 14)}</span><span></span>`;
		const label = el.querySelector('span:last-child');
		if (label) label.textContent = message;
		toastStack.appendChild(el);
		window.setTimeout(() => {
			el.classList.add('is-leaving');
			window.setTimeout(() => el.remove(), 280);
		}, 3400);
	}

	function broadcastChange(): void {
		try {
			const channel = new BroadcastChannel('mise-sync');
			channel.postMessage({ type: 'orders:changed', at: Date.now() });
			channel.close();
		} catch {
			/* BroadcastChannel is a progressive enhancement */
		}
	}

	/* ----------------------------------------------------------------------
	   Dish modal
	   ---------------------------------------------------------------------- */

	function updateDishQtyUi(): void {
		if (!activeDishId || !dishModal) return;
		const dish = dishMap.get(activeDishId);
		if (!dish) return;
		const qtyEl = dishModal.querySelector<HTMLElement>('#dishQty');
		const totalEl = dishModal.querySelector<HTMLElement>('#dishAddTotal');
		const minusBtn = dishModal.querySelector<HTMLButtonElement>('[data-action="dish-minus"]');
		const plusBtn = dishModal.querySelector<HTMLButtonElement>('[data-action="dish-plus"]');
		if (qtyEl) qtyEl.textContent = String(dishModalQty);
		if (totalEl) totalEl.textContent = money(dish.price * dishModalQty);
		if (minusBtn) minusBtn.disabled = dishModalQty <= 1;
		if (plusBtn) plusBtn.disabled = dishModalQty >= 200;
	}

	function openDish(id: string): void {
		const dish = dishMap.get(id);
		if (!dish) return;
		lastDishTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		activeDishId = id;
		dishModalQty = DEFAULT_SERVINGS;

		const tags = dish.tags.map((tag) => `<span>${esc(tag)}</span>`).join('');
		const allergens = dish.allergens.length
			? `Contains ${dish.allergens.join(', ').toLowerCase()}. Made in a kitchen that also handles gluten, dairy, eggs, peanuts and tree nuts.`
			: 'No major allergens in this dish. Made in a kitchen that also handles gluten, dairy, eggs, fish, soy, sesame and nuts.';

		dishModal!.innerHTML = `
			<div class="dish-modal-scrim" data-action="close-dish"></div>
			<div class="dish-modal" role="dialog" aria-modal="true" aria-labelledby="dishModalTitle">
				<button class="dish-modal-close" type="button" data-action="close-dish" aria-label="Close dish details">${icon('x', 20)}</button>
				<div class="dish-modal-media">
					<img src="${esc(dish.image)}" alt="${esc(dish.name)}" width="900" height="900" />
					${dish.badge ? `<span class="dish-badge">${esc(dish.badge)}</span>` : ''}
				</div>
				<div class="dish-modal-content">
					<div class="dish-modal-kicker">
						<span>${esc(categoryLabels.get(dish.category) ?? dish.category)}</span>
						<span>${money(dish.price)} / serving</span>
					</div>
					<h2 id="dishModalTitle">${esc(dish.name)}</h2>
					<p class="dish-modal-desc">${esc(dish.description)}</p>
					<div class="dish-tags">${tags}</div>
					<div class="dm-block">
						<span class="dm-label">What's in it</span>
						<p class="dm-ingredients">${esc(dish.keyIngredients.join(', '))}.</p>
					</div>
					<div class="dm-block">
						<span class="dm-label">Allergens</span>
						<p class="dm-allergens">${esc(allergens)}</p>
					</div>
					<div class="dm-reheat">
						${icon('chef', 18)}
						<span><strong>Good to know:</strong> arrives chilled in oven-ready trays with a simple reheat-and-serve card.</span>
					</div>
					<div class="dm-order-row">
						<div class="dm-qty">
							<span class="field-label">Servings</span>
							<div class="stepper">
								<button type="button" data-action="dish-minus" aria-label="Fewer servings">${icon('minus', 15)}</button>
								<span class="stepper-value" id="dishQty" aria-live="polite">${dishModalQty}</span>
								<button type="button" data-action="dish-plus" aria-label="More servings">${icon('plus', 15)}</button>
							</div>
						</div>
						<button type="button" class="btn btn-primary btn-lg dm-add" data-action="dish-add">
							Add to order · <span id="dishAddTotal">${money(dish.price * dishModalQty)}</span>
						</button>
					</div>
				</div>
			</div>`;

		dishModal!.hidden = false;
		syncBodyLock();
		document.body.classList.add('is-locked');
		updateDishQtyUi();
		requestAnimationFrame(() => {
			dishModal!.querySelector<HTMLButtonElement>('.dish-modal-close')?.focus();
		});
	}

	function closeDish(restoreFocus = true): void {
		if (!activeDishId) return;
		activeDishId = null;
		dishModal!.hidden = true;
		dishModal!.innerHTML = '';
		syncBodyLock();
		if (restoreFocus && lastDishTrigger?.isConnected) lastDishTrigger.focus();
	}

	/* ----------------------------------------------------------------------
	   Cart drawer
	   ---------------------------------------------------------------------- */

	function openCart(): void {
		if (!cartOpen) {
			lastCartTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		}
		cartOpen = true;
		cartStep = 'items';
		checkoutFulfillment = 'delivery';
		cartLayer!.hidden = false;
		syncBodyLock();
		document.body.classList.add('is-locked');
		renderCart();
		requestAnimationFrame(() => {
			cartLayer!.querySelector<HTMLButtonElement>('.cart-head .modal-close')?.focus();
		});
	}

	function closeCart(restoreFocus = true): void {
		if (!cartOpen) return;
		cartOpen = false;
		cartLayer!.hidden = true;
		syncBodyLock();
		if (cartStep === 'success') {
			closeDish(false);
		}
		cartStep = 'items';
		if (restoreFocus && lastCartTrigger?.isConnected) lastCartTrigger.focus();
	}

	function lineMeta(line: CartLine): { name: string; image: string; meta: string; total: number } {
		if (line.kind === 'dish') {
			const dish = dishMap.get(line.id) as PublicDish;
			return {
				name: dish.name,
				image: dish.image,
				meta: `${money(dish.price)} / serving`,
				total: dish.price * line.qty,
			};
		}
		const pkg = packageMap.get(line.id) as PublicPackage;
		return {
			name: pkg.name,
			image: pkg.image,
			meta: `${money(pkg.pricePerGuest)} / guest · ${pkg.minGuests}+ guests`,
			total: pkg.pricePerGuest * line.qty,
		};
	}

	function renderCart(): void {
		if (!cartBody || !cartFoot) return;

		if (cartStep === 'success' && lastOrder) {
			cartEyebrow.textContent = 'Order received';
			cartTitle.textContent = 'Thank you!';
			renderSuccess(lastOrder);
			return;
		}

		if (cart.length === 0) {
			cartEyebrow.textContent = 'Your order';
			cartTitle.textContent = 'Your order';
			cartBody.innerHTML = `
				<div class="cart-empty">
					<div class="cart-empty-icon">${icon('bag', 30)}</div>
					<h3>Your table is waiting</h3>
					<p>Add a few dishes or a curated package and we'll scale everything to your guest list.</p>
					<button type="button" class="btn btn-primary" data-action="browse-menu">Browse the menu ${icon('arrow-right', 16)}</button>
				</div>`;
			cartFoot.innerHTML = '';
			return;
		}

		if (cartStep === 'details') {
			cartEyebrow.textContent = 'Checkout · Step 2 of 2';
			cartTitle.textContent = 'Event details';
			renderCheckout();
			return;
		}

		cartEyebrow.textContent = 'Your order';
		cartTitle.textContent = 'Your order';
		renderItems();
	}

	function renderItems(): void {
		if (!cartBody || !cartFoot) return;
		const subtotal = cartSubtotal();
		const delivery = deliveryFor('delivery', subtotal);
		const total = subtotal + delivery;

		const linesHtml = cart
			.map((line, index) => {
				const info = lineMeta(line);
				const { min, max } = lineQtyBounds(line);
				const unit = line.kind === 'dish' ? 'servings' : 'guests';
				return `
				<div class="cart-line">
					<div class="cart-line-thumb"><img src="${esc(info.image)}" alt="" width="68" height="68" loading="lazy" /></div>
					<div>
						<div class="cart-line-top">
							<div>
								<h3>${esc(info.name)}</h3>
								<span class="cart-line-kind">${line.kind === 'package' ? 'Curated package' : 'À la carte'} · ${esc(info.meta)}</span>
							</div>
							<button type="button" class="cart-line-remove" data-action="cart-remove" data-line="${index}" aria-label="Remove ${esc(info.name)}">${icon('trash', 16)}</button>
						</div>
						<div class="cart-line-controls">
							<div class="stepper">
								<button type="button" data-action="cart-minus" data-line="${index}" aria-label="Fewer ${unit}" ${line.qty <= min ? 'disabled' : ''}>${icon('minus', 14)}</button>
								<span class="stepper-value" aria-label="${line.qty} ${unit}">${line.qty}</span>
								<button type="button" data-action="cart-plus" data-line="${index}" aria-label="More ${unit}" ${line.qty >= max ? 'disabled' : ''}>${icon('plus', 14)}</button>
							</div>
							<span class="cart-line-price">${money(info.total)}</span>
						</div>
					</div>
				</div>`;
			})
			.join('');

		cartBody.innerHTML = linesHtml;
		cartFoot.innerHTML = `
			<div class="cart-summary">
				<div class="cart-summary-row"><span>Subtotal · ${cart.length} ${cart.length === 1 ? 'item' : 'items'}</span><span>${money(subtotal)}</span></div>
				<div class="cart-summary-row"><span>Delivery estimate</span><span>${delivery === 0 ? 'Free' : money(delivery)}</span></div>
				<div class="cart-summary-row total"><span>Estimated total</span><strong>${money(total)}</strong></div>
			</div>
			<button type="button" class="btn btn-primary btn-lg btn-block" data-action="cart-continue">
				Continue to event details ${icon('arrow-right', 18)}
			</button>
			<p class="cart-note">Free delivery on orders over $600 · No payment due today</p>`;
		cartBody.scrollTop = 0;
	}

	function renderCheckout(): void {
		if (!cartBody || !cartFoot) return;
		const subtotal = cartSubtotal();
		const delivery = deliveryFor(checkoutFulfillment, subtotal);
		const total = subtotal + delivery;
		const minDate = todayISO(2);
		const defaultDate = todayISO(4);

		cartBody.innerHTML = `
			<div class="checkout-banner">
				${icon('calendar', 18)}
				<span><strong>Almost there.</strong> Tell us when and where. We'll email you within 2 business hours to confirm availability.</span>
			</div>
			<div class="form-error-banner" id="checkoutError" role="alert" hidden></div>
			<form class="checkout-form" id="checkoutForm" novalidate autocomplete="on">
				<div class="form-grid">
					<div class="field span-2">
						<label class="field-label" for="coName">Full name<span class="req">*</span></label>
						<input class="input" id="coName" name="name" type="text" autocomplete="name" placeholder="Priya Mehta" maxlength="80" />
						<span class="field-error" data-error-for="customerName"></span>
					</div>
					<div class="field">
						<label class="field-label" for="coEmail">Email<span class="req">*</span></label>
						<input class="input" id="coEmail" name="email" type="email" autocomplete="email" placeholder="you@example.com" maxlength="120" />
						<span class="field-error" data-error-for="customerEmail"></span>
					</div>
					<div class="field">
						<label class="field-label" for="coPhone">Phone<span class="req">*</span></label>
						<input class="input" id="coPhone" name="phone" type="tel" autocomplete="tel" placeholder="(503) 555-0123" maxlength="30" />
						<span class="field-error" data-error-for="customerPhone"></span>
					</div>
					<div class="field span-2">
						<span class="field-label">How would you like it?</span>
						<div class="segment fulfillment-segment" role="group" aria-label="Fulfillment method">
							<button type="button" class="${checkoutFulfillment === 'delivery' ? 'is-active' : ''}" data-action="set-fulfillment" data-value="delivery" aria-pressed="${checkoutFulfillment === 'delivery'}">
								${icon('truck', 16)} Delivery
							</button>
							<button type="button" class="${checkoutFulfillment === 'pickup' ? 'is-active' : ''}" data-action="set-fulfillment" data-value="pickup" aria-pressed="${checkoutFulfillment === 'pickup'}">
								${icon('store', 16)} Pickup
							</button>
						</div>
					</div>
					<div class="field">
						<label class="field-label" for="coDate">Event date<span class="req">*</span></label>
						<input class="input" id="coDate" name="date" type="date" min="${minDate}" value="${defaultDate}" />
						<span class="field-error" data-error-for="eventDate"></span>
					</div>
					<div class="field">
						<label class="field-label" for="coTime">Ready for<span class="req">*</span></label>
						<input class="input" id="coTime" name="time" type="time" value="17:30" />
						<span class="field-error" data-error-for="eventTime"></span>
					</div>
					<div class="field span-2" id="addressField" ${checkoutFulfillment === 'pickup' ? 'hidden' : ''}>
						<label class="field-label" for="coAddress">Delivery address<span class="req">*</span></label>
						<input class="input" id="coAddress" name="address" type="text" autocomplete="street-address" placeholder="Venue or home address, including city" maxlength="160" />
						<span class="field-error" data-error-for="eventAddress"></span>
					</div>
					<div class="pickup-note span-2" id="pickupNote" ${checkoutFulfillment === 'delivery' ? 'hidden' : ''}>
						${icon('store', 18)}
						<span><strong>Pickup is free.</strong> Collect from Mise Kitchen, 48 Foundry Lane, Portland, OR. We'll email your pickup window.</span>
					</div>
					<div class="field span-2">
						<label class="field-label" for="coNotes">Notes for the kitchen <span class="field-hint">(optional)</span></label>
						<textarea class="textarea" id="coNotes" name="notes" rows="3" maxlength="600" placeholder="Allergies, venue access, serving time — anything we should know."></textarea>
					</div>
				</div>
			</form>`;

		cartFoot.innerHTML = `
			<div class="cart-summary">
				<div class="cart-summary-row"><span>Subtotal · ${cart.length} ${cart.length === 1 ? 'item' : 'items'}</span><span>${money(subtotal)}</span></div>
				<div class="cart-summary-row"><span id="cartFootFulfillment">${checkoutFulfillment === 'delivery' ? 'Delivery' : 'Pickup'}</span><span id="cartFootDelivery">${delivery === 0 ? (checkoutFulfillment === 'delivery' ? 'Free' : money(0)) : money(delivery)}</span></div>
				<div class="cart-summary-row total"><span>Total</span><strong id="cartFootTotal">${money(total)}</strong></div>
			</div>
			<div class="checkout-actions">
				<button type="button" class="btn btn-ghost" data-action="cart-back">${icon('arrow-left', 16)} Back</button>
				<button type="submit" form="checkoutForm" class="btn btn-primary btn-lg" id="placeOrderBtn">Place order · ${money(total)}</button>
			</div>
			<p class="cart-note">No payment due today · 48 hours' notice required</p>`;

		cartBody.scrollTop = 0;
		requestAnimationFrame(() => {
			cartBody.querySelector<HTMLInputElement>('#coName')?.focus({ preventScroll: true });
		});
	}

	function renderSuccess(order: ConfirmedOrder): void {
		if (!cartBody || !cartFoot) return;
		const firstName = order.customer.name.split(/\s+/)[0] || 'there';
		cartBody.innerHTML = `
			<div class="cart-success">
				<div class="success-badge">${icon('check', 36)}</div>
				<span class="eyebrow eyebrow--plain">Order received</span>
				<h3>You're on the calendar, ${esc(firstName)}.</h3>
				<p>Order <strong>${esc(order.ref)}</strong> is in our kitchen queue. We'll email ${esc(order.customer.email)} within 2 business hours to confirm availability and next steps.</p>
				<div class="success-card">
					<div class="success-row ref"><span>Reference</span><strong>${esc(order.ref)}</strong></div>
					<div class="success-row"><span>Event</span><strong>${esc(formatDateShort(order.event.date))} · ${esc(formatTime(order.event.time))}</strong></div>
					<div class="success-row"><span>Fulfillment</span><strong>${order.event.fulfillment === 'delivery' ? 'Delivery' : 'Pickup'}</strong></div>
					<div class="success-row"><span>Kitchen items</span><strong>${order.itemsCount} dishes · ${order.servings} servings</strong></div>
					<div class="success-row"><span>Total</span><strong>${money(order.total)}</strong></div>
				</div>
				<div class="success-next">
					${icon('chef', 18)}
					<span><strong>What happens next:</strong> we scale every recipe to your servings, check stock on hand and add only what's missing to our market list.</span>
				</div>
				<a class="link-arrow success-portal" href="/admin?view=orders&order=${encodeURIComponent(order.id)}">Peek at the kitchen board ${icon('arrow-up-right', 15)}</a>
			</div>`;
		cartFoot.innerHTML = `
			<button type="button" class="btn btn-primary btn-lg btn-block" data-action="close-success">
				Back to the menu ${icon('arrow-right', 18)}
			</button>`;
		cartBody.scrollTop = 0;
	}

	function setActiveFulfillment(value: Fulfillment): void {
		checkoutFulfillment = value;
		if (!cartBody || !cartFoot) return;
		cartBody.querySelectorAll<HTMLButtonElement>('[data-action="set-fulfillment"]').forEach((button) => {
			const active = button.dataset.value === value;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-pressed', String(active));
		});
		const addressField = cartBody.querySelector<HTMLElement>('#addressField');
		const pickupNote = cartBody.querySelector<HTMLElement>('#pickupNote');
		if (addressField) addressField.hidden = value === 'pickup';
		if (pickupNote) pickupNote.hidden = value === 'delivery';

		const subtotal = cartSubtotal();
		const delivery = deliveryFor(value, subtotal);
		const total = subtotal + delivery;
		const footLabel = cartFoot.querySelector<HTMLElement>('#cartFootFulfillment');
		const footDelivery = cartFoot.querySelector<HTMLElement>('#cartFootDelivery');
		const footTotal = cartFoot.querySelector<HTMLElement>('#cartFootTotal');
		const submitBtn = cartFoot.querySelector<HTMLButtonElement>('#placeOrderBtn');
		if (footLabel) footLabel.textContent = value === 'delivery' ? 'Delivery' : 'Pickup';
		if (footDelivery) footDelivery.textContent = delivery === 0 ? (value === 'delivery' ? 'Free' : money(0)) : money(delivery);
		if (footTotal) footTotal.textContent = money(total);
		if (submitBtn) submitBtn.textContent = `Place order · ${money(total)}`;
	}

	/* ----------------------------------------------------------------------
	   Cart mutations
	   ---------------------------------------------------------------------- */

	function addDish(id: string, servings: number): void {
		if (!dishMap.has(id)) return;
		const existing = cart.find((line) => line.kind === 'dish' && line.id === id);
		if (existing) existing.qty = Math.min(MAX_SERVINGS, existing.qty + servings);
		else cart.push({ kind: 'dish', id, qty: Math.min(MAX_SERVINGS, Math.max(1, servings)) });
		saveCart();
		updateCartBadge(true);
	}

	function quickAdd(id: string): void {
		const dish = dishMap.get(id);
		if (!dish) return;
		addDish(id, DEFAULT_SERVINGS);
		toast(`${dish.name} · ${DEFAULT_SERVINGS} servings added`);
	}

	function addPackage(id: string): void {
		const pkg = packageMap.get(id);
		if (!pkg) return;
		const existing = cart.find((line) => line.kind === 'package' && line.id === id);
		if (existing) {
			openCart();
			toast(`${pkg.name} is already in your order — adjust guests in your order.`);
			return;
		}
		cart.push({ kind: 'package', id, qty: pkg.minGuests });
		saveCart();
		updateCartBadge(true);
		openCart();
	}

	function changeLine(index: number, delta: number): void {
		const line = cart[index];
		if (!line) return;
		const { min, max } = lineQtyBounds(line);
		const next = Math.max(min, Math.min(max, line.qty + delta));
		if (next === line.qty) return;
		line.qty = next;
		saveCart();
		updateCartBadge();
		renderCart();
	}

	function removeLine(index: number): void {
		const line = cart[index];
		if (!line) return;
		cart.splice(index, 1);
		saveCart();
		updateCartBadge();
		renderCart();
		if (line.kind === 'dish') {
			const dish = dishMap.get(line.id);
			if (dish) toast(`${dish.name} removed from your order`);
		}
	}

	function itemsPayload(): unknown[] {
		return cart.map((line) =>
			line.kind === 'dish'
				? { kind: 'dish', dishId: line.id, servings: line.qty }
				: { kind: 'package', packageId: line.id, guests: line.qty },
		);
	}

	/* ----------------------------------------------------------------------
	   Checkout submit
	   ---------------------------------------------------------------------- */

	function fieldInputFor(form: HTMLFormElement, serverKey: string): HTMLInputElement | HTMLTextAreaElement | null {
		const map: Record<string, string> = {
			customerName: 'name',
			customerEmail: 'email',
			customerPhone: 'phone',
			eventDate: 'date',
			eventTime: 'time',
			eventAddress: 'address',
		};
		const name = map[serverKey];
		return name ? form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`) : null;
	}

	function showFieldError(form: HTMLFormElement, key: string, message: string): void {
		const slot = form.querySelector<HTMLElement>(`[data-error-for="${key}"]`);
		if (slot) slot.textContent = message;
		fieldInputFor(form, key)?.classList.add('has-error');
	}

	function clearFormErrors(form: HTMLFormElement): void {
		form.querySelectorAll('.has-error').forEach((el) => el.classList.remove('has-error'));
		form.querySelectorAll<HTMLElement>('[data-error-for]').forEach((el) => {
			el.textContent = '';
		});
		const banner = cartBody?.querySelector<HTMLElement>('#checkoutError');
		if (banner) {
			banner.hidden = true;
			banner.textContent = '';
		}
	}

	function showFormBanner(message: string): void {
		const banner = cartBody?.querySelector<HTMLElement>('#checkoutError');
		if (!banner) return;
		banner.textContent = message;
		banner.hidden = false;
		banner.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}

	function setSubmittingState(loading: boolean): void {
		submitting = loading;
		const button = cartFoot?.querySelector<HTMLButtonElement>('#placeOrderBtn');
		if (!button) return;
		button.disabled = loading;
		if (loading) {
			button.innerHTML = `<span class="spinner"></span> Sending to the kitchen…`;
		} else {
			button.textContent = `Place order · ${money(cartSubtotal() + deliveryFor(checkoutFulfillment, cartSubtotal()))}`;
		}
	}

	async function handleCheckoutSubmit(form: HTMLFormElement): Promise<void> {
		if (submitting) return;
		clearFormErrors(form);

		const data = new FormData(form);
		const value = (key: string) => String(data.get(key) ?? '').trim();
		const name = value('name');
		const email = value('email');
		const phone = value('phone');
		const date = value('date');
		const time = value('time');
		const address = value('address');
		const notes = value('notes');

		const localErrors: { key: string; message: string }[] = [];
		if (name.length < 2) localErrors.push({ key: 'customerName', message: 'Please enter your full name.' });
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) localErrors.push({ key: 'customerEmail', message: 'Enter a valid email address.' });
		const digits = phone.replace(/\D/g, '');
		if (digits.length < 7 || digits.length > 15) localErrors.push({ key: 'customerPhone', message: 'Enter a valid phone number.' });
		if (!date) localErrors.push({ key: 'eventDate', message: 'Choose your event date.' });
		else if (date < todayISO(2)) localErrors.push({ key: 'eventDate', message: 'We need at least 48 hours’ notice. Please choose a later date.' });
		if (!time) localErrors.push({ key: 'eventTime', message: 'Choose a ready-for time.' });
		if (checkoutFulfillment === 'delivery' && address.length < 6) {
			localErrors.push({ key: 'eventAddress', message: 'A delivery address is required.' });
		}

		if (localErrors.length > 0) {
			localErrors.forEach((error) => showFieldError(form, error.key, error.message));
			const firstInput = fieldInputFor(form, localErrors[0].key);
			firstInput?.focus();
			return;
		}

		setSubmittingState(true);
		try {
			const response = await fetch('/api/orders', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					customer: { name, email, phone },
					event: { date, time, fulfillment: checkoutFulfillment, address: checkoutFulfillment === 'pickup' ? '' : address, notes },
					items: itemsPayload(),
				}),
			});
			const payload = (await response.json().catch(() => ({}))) as {
				ok?: boolean;
				error?: string;
				fields?: Record<string, string>;
				order?: Order;
			};

			if (!response.ok || !payload.order) {
				const fields = payload.fields ?? {};
				const general: string[] = [];
				for (const [key, message] of Object.entries(fields)) {
					if (fieldInputFor(form, key)) showFieldError(form, key, message);
					else general.push(message);
				}
				showFormBanner(payload.error || general[0] || 'We could not place your order. Please try again.');
				const firstKey = Object.keys(fields).find((key) => fieldInputFor(form, key));
				if (firstKey) fieldInputFor(form, firstKey)?.focus();
				return;
			}

			const order = payload.order;
			let subtotal = 0;
			let servings = 0;
			for (const item of order.items) {
				subtotal += (dishMap.get(item.dishId)?.price ?? 0) * item.servings;
				servings += item.servings;
			}
			const delivery = deliveryFor(order.event.fulfillment, subtotal);
			lastOrder = {
				id: order.id,
				ref: order.ref,
				customer: { name: order.customer.name, email: order.customer.email },
				event: { date: order.event.date, time: order.event.time, fulfillment: order.event.fulfillment },
				itemsCount: order.items.length,
				servings: Math.round(servings * 10) / 10,
				total: Math.round((subtotal + delivery + Number.EPSILON) * 100) / 100,
			};
			cart = [];
			saveCart();
			updateCartBadge();
			cartStep = 'success';
			renderCart();
			broadcastChange();
		} catch {
			showFormBanner('We could not reach the kitchen just now. Check your connection and try again.');
		} finally {
			if (cartStep === 'details') setSubmittingState(false);
			else submitting = false;
		}
	}

	/* ----------------------------------------------------------------------
	   Menu filters, reveal animations, nav
	   ---------------------------------------------------------------------- */

	function applyFilter(filter: string): void {
		document.querySelectorAll<HTMLButtonElement>('.filter-pill').forEach((button) => {
			const active = button.dataset.filter === filter;
			button.classList.toggle('is-active', active);
			button.setAttribute('aria-pressed', String(active));
		});
		let visible = 0;
		document.querySelectorAll<HTMLElement>('.dish-card').forEach((card) => {
			const popular = Number(card.dataset.popular ?? 0);
			const show = filter === 'all' || (filter === 'popular' ? popular >= 80 : card.dataset.category === filter);
			card.classList.toggle('is-hidden', !show);
			if (show) {
				visible += 1;
				card.classList.add('is-visible');
			}
		});
		if (menuCta) menuCta.classList.toggle('is-hidden', filter !== 'all');
		if (menuCount) menuCount.textContent = `${visible} ${visible === 1 ? 'dish' : 'dishes'}`;
	}

	function initReveal(): void {
		const elements = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
		if (!('IntersectionObserver' in window)) {
			elements.forEach((el) => el.classList.add('is-visible'));
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				entries.forEach((entry) => {
					if (entry.isIntersecting) {
						entry.target.classList.add('is-visible');
						observer.unobserve(entry.target);
					}
				});
			},
			{ rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
		);
		elements.forEach((el) => observer.observe(el));
	}

	function initNav(): void {
		const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 12);
		onScroll();
		window.addEventListener('scroll', onScroll, { passive: true });

		mobileMenu?.querySelectorAll('a').forEach((link) => {
			link.addEventListener('click', () => {
				mobileMenu.open = false;
			});
		});
		document.addEventListener('click', (event) => {
			if (mobileMenu?.open && !mobileMenu.contains(event.target as Node)) mobileMenu.open = false;
		});
	}

	/* ----------------------------------------------------------------------
	   Events
	   ---------------------------------------------------------------------- */

	document.addEventListener('click', (event) => {
		const target = (event.target as Element | null)?.closest<HTMLElement>('[data-action]');
		const filterButton = (event.target as Element | null)?.closest<HTMLButtonElement>('.filter-pill');

		if (filterButton?.dataset.filter) {
			applyFilter(filterButton.dataset.filter);
			return;
		}
		if (!target) return;

		const action = target.dataset.action;
		const lineIndex = Number(target.dataset.line ?? -1);

		switch (action) {
			case 'open-dish':
				if (target.dataset.id) openDish(target.dataset.id);
				break;
			case 'close-dish':
				closeDish();
				break;
			case 'dish-minus':
				dishModalQty = Math.max(1, dishModalQty - 1);
				updateDishQtyUi();
				break;
			case 'dish-plus':
				dishModalQty = Math.min(200, dishModalQty + 1);
				updateDishQtyUi();
				break;
			case 'dish-add':
				if (activeDishId) {
					addDish(activeDishId, dishModalQty);
					closeDish(false);
					openCart();
				}
				break;
			case 'quick-add':
				if (target.dataset.id) quickAdd(target.dataset.id);
				break;
			case 'add-package':
				if (target.dataset.id) addPackage(target.dataset.id);
				break;
			case 'open-cart':
				openCart();
				break;
			case 'close-cart':
				closeCart();
				break;
			case 'browse-menu':
				closeCart();
				document.getElementById('menu')?.scrollIntoView({ behavior: 'smooth' });
				break;
			case 'cart-plus':
				changeLine(lineIndex, 1);
				break;
			case 'cart-minus':
				changeLine(lineIndex, -1);
				break;
			case 'cart-remove':
				removeLine(lineIndex);
				break;
			case 'cart-continue':
				if (cart.length > 0) {
					checkoutFulfillment = 'delivery';
					cartStep = 'details';
					renderCart();
				}
				break;
			case 'cart-back':
				cartStep = 'items';
				renderCart();
				break;
			case 'set-fulfillment':
				if (target.dataset.value === 'delivery' || target.dataset.value === 'pickup') {
					setActiveFulfillment(target.dataset.value);
				}
				break;
			case 'close-success':
				cartStep = 'items';
				lastOrder = null;
				closeCart();
				document.getElementById('menu')?.scrollIntoView({ behavior: 'smooth' });
				break;
			default:
				break;
		}
	});

	document.addEventListener('submit', (event) => {
		const form = event.target;
		if (form instanceof HTMLFormElement && form.id === 'checkoutForm') {
			event.preventDefault();
			void handleCheckoutSubmit(form);
		}
	});

	document.addEventListener('keydown', (event) => {
		if (event.key !== 'Escape') return;
		if (activeDishId) {
			event.preventDefault();
			closeDish();
		} else if (cartOpen) {
			event.preventDefault();
			closeCart();
		}
	});

	/* ----------------------------------------------------------------------
	   Init
	   ---------------------------------------------------------------------- */

	updateCartBadge();
	initReveal();
	initNav();
	if (window.location.hash) {
		// Make sure anchor targets that are already in view reveal cleanly.
		requestAnimationFrame(() => {
			document.querySelectorAll<HTMLElement>('.reveal').forEach((el) => {
				const rect = el.getBoundingClientRect();
				if (rect.top < window.innerHeight && rect.bottom > 0) el.classList.add('is-visible');
			});
		});
	}
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', boot);
} else {
	boot();
}
