import type { RecipeUnit, StockUnit, Unit } from './types';

type Dimension = 'weight' | 'volume' | 'count';

const UNITS: Record<Unit, { dimension: Dimension; factor: number }> = {
	g: { dimension: 'weight', factor: 1 },
	kg: { dimension: 'weight', factor: 1000 },
	ml: { dimension: 'volume', factor: 1 },
	L: { dimension: 'volume', factor: 1000 },
	pcs: { dimension: 'count', factor: 1 },
};

export function convertUnit(amount: number, from: Unit, to: Unit): number {
	const a = UNITS[from];
	const b = UNITS[to];
	if (!a || !b || a.dimension !== b.dimension) {
		throw new Error(`Incompatible units: ${from} → ${to}`);
	}
	return (amount * a.factor) / b.factor;
}

/** Convert a recipe amount into the unit an ingredient is stocked in. */
export function toStockQty(amount: number, from: RecipeUnit, stockUnit: StockUnit): number {
	return convertUnit(amount, from, stockUnit);
}

/** Clean floating point noise from recipe scaling. */
export function roundQty(value: number, places = 4): number {
	const factor = 10 ** places;
	return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Pieces are bought whole; weights and volumes keep sensible decimals. */
export function roundDemand(value: number, unit: StockUnit): number {
	if (unit === 'pcs') return Math.ceil(value - 1e-9);
	return roundQty(value, 3);
}

/** Choose a friendly display unit for a scaled recipe quantity. */
export function friendlyDisplay(
	amount: number,
	unit: RecipeUnit,
): { amount: number; unit: Unit } {
	if (unit === 'g' && amount >= 1000) return { amount: roundQty(amount / 1000, 3), unit: 'kg' };
	if (unit === 'ml' && amount >= 1000) return { amount: roundQty(amount / 1000, 3), unit: 'L' };
	if (unit === 'pcs') return { amount: Math.ceil(amount - 1e-9), unit: 'pcs' };
	return { amount: roundQty(amount, 2), unit };
}
