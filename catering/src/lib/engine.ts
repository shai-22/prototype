import {
	DISHES,
	DISH_MAP,
	INGREDIENTS,
	INGREDIENT_MAP,
	DELIVERY_FEE,
	FREE_DELIVERY_THRESHOLD,
	CATEGORIES,
	CATEGORY_LABELS,
} from '../data/catalog';
import type {
	DemandSummary,
	Dish,
	Ingredient,
	InventoryRow,
	MenuPackage,
	Order,
	OrderItem,
	PrepDish,
	PrepOrderRef,
	RecipeScaled,
	ShoppingGroup,
	ShoppingItem,
	StockUnit,
} from './types';
import { friendlyDisplay, roundDemand, roundQty, toStockQty } from './units';

export const ACTIVE_STATUSES = ['new', 'confirmed', 'preparing', 'ready'] as const;

export function isActiveOrder(order: Order): boolean {
	return !['completed', 'cancelled'].includes(order.status);
}

export function findIngredient(id: string): Ingredient {
	const ingredient = INGREDIENT_MAP[id];
	if (!ingredient) throw new Error(`Unknown ingredient: ${id}`);
	return ingredient;
}

export function findDish(id: string): Dish {
	const dish = DISH_MAP[id];
	if (!dish) throw new Error(`Unknown dish: ${id}`);
	return dish;
}

/** Expand a package order line into concrete dish servings for the kitchen. */
export function expandPackage(
	pkg: MenuPackage,
	guests: number,
): { dishId: string; servings: number; sourcePackageId: string; sourcePackageName: string }[] {
	return pkg.includes.map((entry) => ({
		dishId: entry.dishId,
		servings: roundQty(guests * entry.servingsPerGuest, 2),
		sourcePackageId: pkg.id,
		sourcePackageName: pkg.name,
	}));
}

/** Ingredient quantities (in stock units) needed for one order. */
export function orderIngredientNeeds(order: Pick<Order, 'items'>): Record<string, number> {
	const totals: Record<string, number> = {};
	for (const item of order.items) {
		const dish = DISH_MAP[item.dishId];
		if (!dish) continue;
		for (const line of dish.recipe) {
			const ingredient = findIngredient(line.ingredientId);
			const perServing = toStockQty(line.amount, line.unit, ingredient.unit);
			totals[ingredient.id] = (totals[ingredient.id] ?? 0) + perServing * item.servings;
		}
	}
	for (const ingredient of INGREDIENTS) {
		if (totals[ingredient.id] !== undefined) {
			totals[ingredient.id] = roundDemand(totals[ingredient.id], ingredient.unit);
		}
	}
	return totals;
}

/** Gross ingredient demand across all active (unfulfilled, uncancelled) orders. */
export function ingredientDemand(orders: Order[]): Record<string, number> {
	const raw: Record<string, number> = {};
	for (const order of orders) {
		if (!isActiveOrder(order)) continue;
		for (const item of order.items) {
			const dish = DISH_MAP[item.dishId];
			if (!dish) continue;
			for (const line of dish.recipe) {
				const ingredient = findIngredient(line.ingredientId);
				const perServing = toStockQty(line.amount, line.unit, ingredient.unit);
				raw[ingredient.id] = (raw[ingredient.id] ?? 0) + perServing * item.servings;
			}
		}
	}
	const demand: Record<string, number> = {};
	for (const ingredient of INGREDIENTS) {
		if (raw[ingredient.id] !== undefined) {
			demand[ingredient.id] = roundDemand(raw[ingredient.id], ingredient.unit);
		}
	}
	return demand;
}

/** Total servings per dish across active orders. */
export function dishDemand(orders: Order[]): Record<string, number> {
	const totals: Record<string, number> = {};
	for (const order of orders) {
		if (!isActiveOrder(order)) continue;
		for (const item of order.items) {
			totals[item.dishId] = roundQty((totals[item.dishId] ?? 0) + item.servings, 2);
		}
	}
	return totals;
}

export function orderServings(order: Pick<Order, 'items'>): number {
	return roundQty(
		order.items.reduce((sum, item) => sum + item.servings, 0),
		2,
	);
}

export interface OrderTotals {
	subtotal: number;
	delivery: number;
	total: number;
	servings: number;
	lineCount: number;
}

export function orderTotals(order: Pick<Order, 'items' | 'event'>): OrderTotals {
	let subtotal = 0;
	for (const item of order.items) {
		const dish = DISH_MAP[item.dishId];
		subtotal += (dish?.price ?? 0) * item.servings;
	}
	subtotal = Math.round((subtotal + Number.EPSILON) * 100) / 100;
	const delivery =
		order.event.fulfillment === 'delivery' && subtotal > 0 && subtotal < FREE_DELIVERY_THRESHOLD
			? DELIVERY_FEE
			: 0;
	return {
		subtotal,
		delivery,
		total: Math.round((subtotal + delivery + Number.EPSILON) * 100) / 100,
		servings: orderServings(order),
		lineCount: order.items.length,
	};
}

export function cartDelivery(subtotal: number, fulfillment: 'delivery' | 'pickup'): number {
	if (fulfillment === 'pickup' || subtotal <= 0) return 0;
	return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
}

function buildPrep(activeOrders: Order[]): { prep: PrepDish[]; recipes: RecipeScaled[] } {
	const byDish = new Map<
		string,
		{ totalServings: number; orders: Map<string, PrepOrderRef> }
	>();

	for (const order of activeOrders) {
		for (const item of order.items) {
			const dish = DISH_MAP[item.dishId];
			if (!dish) continue;
			let entry = byDish.get(dish.id);
			if (!entry) {
				entry = { totalServings: 0, orders: new Map() };
				byDish.set(dish.id, entry);
			}
			entry.totalServings = roundQty(entry.totalServings + item.servings, 2);
			const existing = entry.orders.get(order.id);
			if (existing) {
				existing.servings = roundQty(existing.servings + item.servings, 2);
				if (!existing.sourcePackageName && item.sourcePackageName) {
					existing.sourcePackageName = item.sourcePackageName;
				}
			} else {
				entry.orders.set(order.id, {
					orderId: order.id,
					ref: order.ref,
					customer: order.customer.name,
					servings: item.servings,
					date: order.event.date,
					time: order.event.time,
					fulfillment: order.event.fulfillment,
					status: order.status,
					sourcePackageName: item.sourcePackageName,
				});
			}
		}
	}

	const prep: PrepDish[] = [];
	const categoryOrder = { mains: 0, bowls: 1, sides: 2, desserts: 3 } as const;

	for (const dish of DISHES) {
		const entry = byDish.get(dish.id);
		if (!entry || entry.totalServings <= 0) continue;
		prep.push({
			dishId: dish.id,
			name: dish.name,
			category: dish.category,
			image: dish.image,
			totalServings: entry.totalServings,
			orders: [...entry.orders.values()].sort((a, b) =>
				`${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
			),
		});
	}
	prep.sort((a, b) => {
		const c = categoryOrder[a.category] - categoryOrder[b.category];
		return c !== 0 ? c : b.totalServings - a.totalServings;
	});

	const recipes: RecipeScaled[] = DISHES.map((dish) => {
		const entry = byDish.get(dish.id);
		const activeServings = entry?.totalServings ?? 0;
		return {
			dishId: dish.id,
			activeServings,
			orders: entry
				? [...entry.orders.values()].sort((a, b) =>
						`${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`),
					)
				: [],
			lines: dish.recipe.map((line) => {
				const ingredient = findIngredient(line.ingredientId);
				const rawScaled = line.amount * activeServings;
				const display = friendlyDisplay(
					line.unit === 'pcs' ? Math.ceil(rawScaled - 1e-9) : rawScaled,
					line.unit,
				);
				return {
					ingredientId: ingredient.id,
					ingredientName: ingredient.name,
					perServing: line.amount,
					perServingUnit: line.unit,
					scaledDisplay: display.amount,
					scaledDisplayUnit: display.unit,
					scaledStockQty: roundDemand(
						toStockQty(line.amount, line.unit, ingredient.unit) * activeServings,
						ingredient.unit,
					),
					stockUnit: ingredient.unit,
					onHand: roundQty(0, 4),
				};
			}),
		};
	});

	return { prep, recipes };
}

export function buildDerived(orders: Order[], stock: Record<string, number>): DemandSummary {
	const activeOrders = orders
		.filter(isActiveOrder)
		.sort((a, b) =>
			`${a.event.date}${a.event.time}`.localeCompare(`${b.event.date}${b.event.time}`),
		);
	const demand = ingredientDemand(activeOrders);
	const servingsOnOrder = roundQty(
		activeOrders.reduce((sum, order) => sum + orderServings(order), 0),
		2,
	);

	const inventory: InventoryRow[] = INGREDIENTS.map((ingredient) => {
		const onHand = roundQty(stock[ingredient.id] ?? 0, 4);
		const required = demand[ingredient.id] ?? 0;
		const shortfallRaw = required - onHand;
		const shortfall = shortfallRaw > 1e-9 ? roundQty(shortfallRaw, 3) : 0;
		const surplus = shortfallRaw < -1e-9 ? roundQty(-shortfallRaw, 3) : 0;
		return {
			ingredientId: ingredient.id,
			name: ingredient.name,
			category: ingredient.category,
			unit: ingredient.unit,
			supplier: ingredient.supplier,
			stock: onHand,
			par: ingredient.par,
			required,
			shortfall,
			surplus,
			coverage: required > 0 ? onHand / required : 1,
			status: shortfall > 0 ? 'short' : 'covered',
			belowPar: onHand < ingredient.par - 1e-9,
			costPerUnit: ingredient.costPerUnit,
			shortfallCost: roundQty(shortfall * ingredient.costPerUnit, 2),
			stockValue: roundQty(onHand * ingredient.costPerUnit, 2),
		};
	});

	const shortfallRows = inventory.filter((row) => row.status === 'short');
	const shoppingItems: ShoppingItem[] = shortfallRows
		.map((row) => ({
			ingredientId: row.ingredientId,
			name: row.name,
			category: row.category,
			unit: row.unit,
			supplier: row.supplier,
			required: row.required,
			stock: row.stock,
			shortfall: row.shortfall,
			costPerUnit: row.costPerUnit,
			estimatedCost: row.shortfallCost,
		}))
		.sort((a, b) => a.supplier.localeCompare(b.supplier) || a.name.localeCompare(b.name));

	const groupMap = new Map<string, ShoppingItem[]>();
	for (const item of shoppingItems) {
		const list = groupMap.get(item.supplier) ?? [];
		list.push(item);
		groupMap.set(item.supplier, list);
	}
	const groups: ShoppingGroup[] = [...groupMap.entries()]
		.map(([supplier, items]) => ({
			supplier,
			items,
			total: Math.round(items.reduce((s, i) => s + i.estimatedCost, 0) * 100) / 100,
		}))
		.sort((a, b) => a.supplier.localeCompare(b.supplier));

	const shoppingTotal = Math.round(shoppingItems.reduce((s, i) => s + i.estimatedCost, 0) * 100) / 100;

	const { prep, recipes } = buildPrep(activeOrders);
	const stockById = Object.fromEntries(INGREDIENTS.map((i) => [i.id, stock[i.id] ?? 0]));
	for (const recipe of recipes) {
		for (const line of recipe.lines) {
			line.onHand = roundQty(stockById[line.ingredientId] ?? 0, 4);
		}
	}

	const nextEventOrder = activeOrders[0];

	return {
		activeOrders,
		activeOrderCount: activeOrders.length,
		servingsOnOrder,
		inventory,
		shopping: {
			items: shoppingItems,
			groups,
			total: shoppingTotal,
			count: shoppingItems.length,
		},
		prep,
		recipes,
		stats: {
			newOrders: activeOrders.filter((o) => o.status === 'new').length,
			openOrders: activeOrders.length,
			shortfallCount: shortfallRows.length,
			shortfallCost: shoppingTotal,
			belowParCount: inventory.filter((row) => row.belowPar).length,
			lowCoverageCount: inventory.filter((row) => row.required > 0 && row.coverage < 0.5).length,
			nextEvent: nextEventOrder
				? {
						orderId: nextEventOrder.id,
						ref: nextEventOrder.ref,
						customer: nextEventOrder.customer.name,
						date: nextEventOrder.event.date,
						time: nextEventOrder.event.time,
					}
				: undefined,
			stockValue: Math.round(inventory.reduce((s, r) => s + r.stockValue, 0) * 100) / 100,
			committedValue: Math.round(
				inventory.reduce((s, r) => s + r.required * r.costPerUnit, 0) * 100,
			) / 100,
		},
	};
}

/** Public cookbook/catalog payload helpers. */
export const CATALOG_META = {
	ingredients: INGREDIENTS.length,
	dishes: DISHES.length,
	categories: CATEGORIES,
	categoryLabels: CATEGORY_LABELS,
};

/** Build stock units comment used by seed + tests. */
export function stockUnitOf(ingredientId: string): StockUnit {
	return findIngredient(ingredientId).unit;
}
