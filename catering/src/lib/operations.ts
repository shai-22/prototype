import { DISH_MAP, INGREDIENTS, INGREDIENT_MAP, PACKAGE_MAP } from '../data/catalog';
import { loadDb, saveDb } from './db';
import { buildDerived, expandPackage, orderIngredientNeeds } from './engine';
import { todayISO } from './format';
import { roundQty } from './units';
import type { Order, OrderCustomer, OrderEvent, OrderItem, OrderStatus, StockLogEntry } from './types';

export class ApiError extends Error {
	status: number;
	fields?: Record<string, string>;

	constructor(status: number, message: string, fields?: Record<string, string>) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
		this.fields = fields;
	}
}

const ORDER_STATUSES: OrderStatus[] = ['new', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'];
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
	new: ['confirmed', 'cancelled'],
	confirmed: ['preparing', 'cancelled'],
	preparing: ['ready', 'cancelled'],
	ready: ['completed', 'cancelled'],
	cancelled: ['new'],
	completed: [],
};

const PICKUP_ADDRESS = 'Mise Kitchen · 48 Foundry Lane';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown, max: number): string {
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function makeId(prefix: string): string {
	return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function logId(): string {
	return `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function validateCustomer(raw: unknown, existing?: OrderCustomer): { customer: OrderCustomer; errors: Record<string, string> } {
	const record = asRecord(raw);
	const customer: OrderCustomer = {
		name: str(record.name ?? existing?.name, 80),
		email: str(record.email ?? existing?.email, 120).toLowerCase(),
		phone: str(record.phone ?? existing?.phone, 30),
	};
	const errors: Record<string, string> = {};
	if (customer.name.length < 2) errors.customerName = 'Please enter a full name.';
	if (!EMAIL_RE.test(customer.email)) errors.customerEmail = 'Enter a valid email address.';
	const digits = customer.phone.replace(/\D/g, '');
	if (digits.length < 7 || digits.length > 15) errors.customerPhone = 'Enter a valid phone number.';
	return { customer, errors };
}

function validateEvent(
	raw: unknown,
	existing?: OrderEvent,
	options: { minDate?: string } = {},
): { event: OrderEvent; errors: Record<string, string> } {
	const record = asRecord(raw);
	const fulfillmentRaw = record.fulfillment ?? existing?.fulfillment ?? 'delivery';
	const fulfillment: OrderEvent['fulfillment'] = fulfillmentRaw === 'pickup' ? 'pickup' : 'delivery';
	const event: OrderEvent = {
		date: str(record.date ?? existing?.date, 10),
		time: str(record.time ?? existing?.time, 5),
		fulfillment,
		address: str(record.address ?? existing?.address, 160),
		notes: str(record.notes ?? existing?.notes, 600),
	};
	const errors: Record<string, string> = {};
	if (!DATE_RE.test(event.date) || Number.isNaN(new Date(`${event.date}T12:00:00`).getTime())) {
		errors.eventDate = 'Choose a valid event date.';
	} else if (options.minDate && event.date < options.minDate) {
		errors.eventDate =
			options.minDate === todayISO()
				? 'Event date cannot be in the past.'
				: 'We need at least 48 hours’ notice. Please choose a later date.';
	}
	if (!TIME_RE.test(event.time)) errors.eventTime = 'Choose a serving or pickup time.';
	if (fulfillment === 'delivery') {
		if (event.address.length < 6) errors.eventAddress = 'A delivery address is required.';
	} else if (!event.address) {
		event.address = PICKUP_ADDRESS;
	}
	return { event, errors };
}

interface ValidatedItem {
	dishId: string;
	servings: number;
	sourcePackageId?: string;
	sourcePackageName?: string;
}

function validateItems(raw: unknown, options: { minOne?: boolean } = {}): { items: ValidatedItem[]; errors: Record<string, string> } {
	const errors: Record<string, string> = {};
	if (!Array.isArray(raw)) {
		if (options.minOne) errors.items = 'Add at least one dish to the order.';
		return { items: [], errors };
	}
	if (raw.length > 40) {
		errors.items = 'An order can contain at most 40 line items.';
		return { items: [], errors };
	}
	const items: ValidatedItem[] = [];
	for (const entry of raw) {
		const record = asRecord(entry);
		const dishId = str(record.dishId, 60);
		const dish = DISH_MAP[dishId];
		const servings = Number(record.servings);
		if (!dish) {
			errors.items = 'One of the dishes is no longer on the menu.';
			continue;
		}
		if (!Number.isFinite(servings) || servings < 0.25 || servings > 500) {
			errors.items = `Servings for ${dish.name} must be between 0.25 and 500.`;
			continue;
		}
		const sourcePackageId = str(record.sourcePackageId, 60) || undefined;
		const sourcePackageName = str(record.sourcePackageName, 80) || undefined;
		items.push({
			dishId,
			servings: roundQty(servings, 2),
			...(sourcePackageId && PACKAGE_MAP[sourcePackageId] ? { sourcePackageId, sourcePackageName } : {}),
		});
	}
	if (options.minOne && items.length === 0 && !errors.items) {
		errors.items = 'Add at least one dish to the order.';
	}
	return { items, errors };
}

export interface CreateOrderPayload {
	customer?: unknown;
	event?: unknown;
	items?: unknown;
}

export function createOrder(payload: CreateOrderPayload, source: 'storefront' | 'admin' = 'storefront'): Order {
	const db = loadDb();
	const { customer, errors: customerErrors } = validateCustomer(payload.customer);
	const { event, errors: eventErrors } = validateEvent(payload.event, undefined, { minDate: todayISO(2) });
	const errors = { ...customerErrors, ...eventErrors };

	const lines = Array.isArray(payload.items) ? payload.items : [];
	const directItems: ValidatedItem[] = [];
	const rawDishLines: unknown[] = [];

	for (const rawLine of lines) {
		const line = asRecord(rawLine);
		if (line.kind === 'package' || (line.packageId && line.kind !== 'dish')) {
			const pkg = PACKAGE_MAP[str(line.packageId, 60)];
			if (!pkg) {
				errors.items = 'One of the selected packages is no longer available.';
				continue;
			}
			const guests = Number(line.guests ?? line.quantity);
			if (!Number.isFinite(guests) || !Number.isInteger(guests) || guests < pkg.minGuests || guests > 500) {
				errors.items = `${pkg.name} is available for between ${pkg.minGuests} and 500 guests.`;
				continue;
			}
			const expanded = expandPackage(pkg, guests);
			for (const piece of expanded) {
				const existing = directItems.find(
					(item) => item.dishId === piece.dishId && item.sourcePackageId === piece.sourcePackageId,
				);
				if (existing) existing.servings = roundQty(existing.servings + piece.servings, 2);
				else directItems.push({ ...piece });
			}
		} else {
			rawDishLines.push(line);
		}
	}

	const { items: dishItems, errors: itemErrors } = validateItems(rawDishLines, { minOne: false });
	if (itemErrors.items) errors.items = itemErrors.items;
	for (const item of dishItems) {
		const existing = directItems.find((entry) => entry.dishId === item.dishId && !entry.sourcePackageId);
		if (existing) existing.servings = roundQty(existing.servings + item.servings, 2);
		else directItems.push(item);
	}
	if (directItems.length === 0 && !errors.items) errors.items = 'Add at least one dish or package to the order.';

	if (Object.keys(errors).length > 0) {
		throw new ApiError(400, 'Please check the highlighted details.', errors);
	}

	const now = new Date().toISOString();
	const number = db.nextOrderNumber++;
	const id = `ord-${number}`;
	const ref = `MISE-${number}`;
	const items: OrderItem[] = directItems.map((item, index) => ({
		id: `${id}-itm-${index + 1}`,
		...item,
	}));
	const order: Order = {
		id,
		ref,
		customer,
		event,
		items,
		status: 'new',
		source,
		createdAt: now,
		updatedAt: now,
		statusHistory: [{ status: 'new', at: now }],
	};
	db.orders.push(order);
	saveDb(db);
	return order;
}

export interface UpdateOrderPayload {
	status?: unknown;
	customer?: unknown;
	event?: unknown;
	items?: unknown;
}

export function updateOrder(orderId: string, payload: UpdateOrderPayload): Order {
	const db = loadDb();
	const order = db.orders.find((entry) => entry.id === orderId);
	if (!order) throw new ApiError(404, 'That order could not be found.');

	const now = new Date().toISOString();
	const wantsEdit = payload.items !== undefined || payload.customer !== undefined || payload.event !== undefined;
	let newStatus: OrderStatus | undefined;

	if (payload.status !== undefined) {
		if (typeof payload.status !== 'string' || !ORDER_STATUSES.includes(payload.status as OrderStatus)) {
			throw new ApiError(400, 'Unknown order status.');
		}
		newStatus = payload.status as OrderStatus;
		if (newStatus !== order.status && !TRANSITIONS[order.status].includes(newStatus)) {
			throw new ApiError(409, `An order that is ${order.status} cannot move to ${newStatus}.`);
		}
	}

	if (wantsEdit) {
		if (order.status === 'completed') {
			throw new ApiError(409, 'Completed orders are locked for stock accuracy.');
		}
		if (order.status === 'cancelled') {
			throw new ApiError(409, 'Restore this cancelled order before editing it.');
		}
	}

	const errors: Record<string, string> = {};
	let updatedItems = order.items;
	let updatedCustomer = order.customer;
	let updatedEvent = order.event;

	if (payload.items !== undefined) {
		const result = validateItems(payload.items, { minOne: true });
		Object.assign(errors, result.errors);
		if (!result.errors.items) {
			const existingById = new Map(order.items.map((item) => [item.id, item]));
			updatedItems = result.items.map((item, index) => {
				const source = existingById.get(str(asRecord((payload.items as unknown[])[index]).id, 80));
				const keepSource = source && source.dishId === item.dishId;
				return {
					id: keepSource ? source.id : makeId('itm'),
					dishId: item.dishId,
					servings: item.servings,
					...(item.sourcePackageId && keepSource && source.sourcePackageId === item.sourcePackageId
						? { sourcePackageId: source.sourcePackageId, sourcePackageName: source.sourcePackageName }
						: {}),
				};
			});
		}
	}
	if (payload.customer !== undefined) {
		const result = validateCustomer(payload.customer, order.customer);
		Object.assign(errors, result.errors);
		updatedCustomer = result.customer;
	}
	if (payload.event !== undefined) {
		const result = validateEvent(payload.event, order.event, {
			minDate: order.status !== 'completed' ? todayISO() : undefined,
		});
		Object.assign(errors, result.errors);
		updatedEvent = result.event;
	}
	if (Object.keys(errors).length > 0) {
		throw new ApiError(400, 'Please check the highlighted details.', errors);
	}

	order.items = updatedItems;
	order.customer = updatedCustomer;
	order.event = updatedEvent;

	if (newStatus && newStatus !== order.status) {
		const previous = order.status;
		order.status = newStatus;
		order.statusHistory.push({ status: newStatus, at: now });
		if (newStatus === 'completed') {
			order.completedAt = now;
			const needs = orderIngredientNeeds({ items: order.items });
			for (const ingredient of INGREDIENTS) {
				const needed = needs[ingredient.id] ?? 0;
				if (needed <= 0) continue;
				const before = roundQty(db.stock[ingredient.id] ?? 0, 4);
				const after = Math.max(0, roundQty(before - needed, 3));
				const delta = roundQty(after - before, 3);
				if (delta === 0) continue;
				db.stock[ingredient.id] = after;
				const entry: StockLogEntry = {
					id: logId(),
					at: now,
					ingredientId: ingredient.id,
					delta,
					unit: ingredient.unit,
					quantityAfter: after,
					kind: 'order',
					note: `Consumed by ${order.ref} · ${order.customer.name}`,
					orderRef: order.ref,
				};
				db.stockLog.push(entry);
			}
		}
		if (previous === 'cancelled' && newStatus === 'new') {
			order.completedAt = undefined;
		}
	}

	order.updatedAt = now;
	saveDb(db);
	return order;
}

export interface AdjustStockPayload {
	ingredientId?: unknown;
	mode?: unknown;
	quantity?: unknown;
	note?: unknown;
}

export function adjustStock(payload: AdjustStockPayload): { ingredientId: string; quantityAfter: number; delta: number } {
	const db = loadDb();
	const ingredient = INGREDIENT_MAP[str(payload.ingredientId, 60)];
	if (!ingredient) throw new ApiError(404, 'That ingredient could not be found.');
	const mode = payload.mode;
	if (mode !== 'add' && mode !== 'remove' && mode !== 'set') {
		throw new ApiError(400, 'Choose whether to add, remove or set stock.');
	}
	const quantity = Number(payload.quantity);
	if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000) {
		throw new ApiError(400, 'Enter a valid quantity.');
	}
	if (mode !== 'set' && quantity <= 0) {
		throw new ApiError(400, 'Enter a quantity greater than zero.');
	}
	if (ingredient.unit === 'pcs' && Math.abs(quantity - Math.round(quantity)) > 1e-9) {
		throw new ApiError(400, `${ingredient.name} is counted in whole pieces.`);
	}

	const before = roundQty(db.stock[ingredient.id] ?? 0, 4);
	let after = before;
	if (mode === 'add') after = before + quantity;
	if (mode === 'remove') after = Math.max(0, before - quantity);
	if (mode === 'set') after = quantity;
	after = roundQty(after, 3);
	const delta = roundQty(after - before, 3);
	if (Math.abs(delta) < 1e-9) {
		throw new ApiError(400, 'Stock level is unchanged.');
	}
	db.stock[ingredient.id] = after;

	const note = str(payload.note, 140);
	const defaultNote =
		mode === 'add' ? 'Stock received' : mode === 'remove' ? 'Stock adjusted down' : 'Stock count updated';
	db.stockLog.push({
		id: logId(),
		at: new Date().toISOString(),
		ingredientId: ingredient.id,
		delta,
		unit: ingredient.unit,
		quantityAfter: after,
		kind: mode === 'add' ? 'restock' : 'adjustment',
		note: note || defaultNote,
	});
	saveDb(db);
	return { ingredientId: ingredient.id, quantityAfter: after, delta };
}

export function fulfillShortfalls(): { count: number; total: number } {
	const db = loadDb();
	const derived = buildDerived(db.orders, db.stock);
	if (derived.shopping.count === 0) {
		throw new ApiError(400, 'Nothing to buy — stock already covers every active order.');
	}
	const now = new Date().toISOString();
	for (const item of derived.shopping.items) {
		const ingredient = INGREDIENT_MAP[item.ingredientId];
		const before = roundQty(db.stock[item.ingredientId] ?? 0, 4);
		const after = roundQty(before + item.shortfall, 3);
		db.stock[item.ingredientId] = after;
		db.stockLog.push({
			id: logId(),
			at: now,
			ingredientId: item.ingredientId,
			delta: roundQty(after - before, 3),
			unit: ingredient.unit,
			quantityAfter: after,
			kind: 'restock',
			note: 'Market run — bought to cover active orders',
		});
	}
	saveDb(db);
	return { count: derived.shopping.count, total: derived.shopping.total };
}
