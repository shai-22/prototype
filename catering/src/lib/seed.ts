import { PACKAGE_MAP } from '../data/catalog';
import { expandPackage } from './engine';
import { todayISO } from './format';
import type {
	DbShape,
	Order,
	OrderEvent,
	OrderItem,
	OrderStatus,
	OrderStatusEvent,
	StockLogEntry,
} from './types';

function isoOffset(days: number, hours = 0, minutes = 0): string {
	const d = new Date();
	d.setDate(d.getDate() + days);
	d.setHours(d.getHours() - hours, d.getMinutes() - minutes, 0, 0);
	return d.toISOString();
}

interface SeedOrderInput {
	ref: string;
	status: OrderStatus;
	customer: Order['customer'];
	event: OrderEvent;
	items: { dishId: string; servings: number; sourcePackageId?: string; sourcePackageName?: string }[];
	createdAt: string;
	history: { status: OrderStatus; at: string }[];
	source?: Order['source'];
	completedAt?: string;
}

function makeOrder(input: SeedOrderInput): Order {
	const id = `ord-${input.ref.replace('MISE-', '')}`;
	const items: OrderItem[] = input.items.map((item, index) => ({
		id: `${id}-itm-${index + 1}`,
		...item,
	}));
	const history: OrderStatusEvent[] = input.history.map((entry) => ({ ...entry }));
	return {
		id,
		ref: input.ref,
		customer: input.customer,
		event: input.event,
		items,
		status: input.status,
		source: input.source ?? 'storefront',
		createdAt: input.createdAt,
		updatedAt: history[history.length - 1]?.at ?? input.createdAt,
		completedAt: input.completedAt,
		statusHistory: history,
	};
}

export function createSeedDb(): DbShape {
	const now = new Date().toISOString();
	const dinnerParty = PACKAGE_MAP['dinner-party'];
	const grazingTable = PACKAGE_MAP['grazing-table'];

	const items1043: SeedOrderInput['items'] = [
		...expandPackage(dinnerParty, 10),
		{ dishId: 'short-rib', servings: 6 },
		{ dishId: 'grain-bowl', servings: 6 },
		{ dishId: 'chocolate-cake', servings: 6 },
	];
	const items1044: SeedOrderInput['items'] = [
		...expandPackage(grazingTable, 20),
		{ dishId: 'little-gem', servings: 12 },
		{ dishId: 'pot-de-creme', servings: 10 },
		{ dishId: 'miso-salmon', servings: 8 },
	];

	const orders: Order[] = [
		makeOrder({
			ref: 'MISE-1040',
			status: 'completed',
			customer: { name: 'Cedar & Co. Launch', email: 'elena@cedarandco.example', phone: '(503) 555-0142' },
			event: {
				date: todayISO(-2),
				time: '12:00',
				fulfillment: 'pickup',
				address: 'Mise Kitchen · 48 Foundry Lane',
				notes: 'Picked up at the loading door. Ask for Elena.',
			},
			items: [
				{ dishId: 'miso-salmon', servings: 18 },
				{ dishId: 'grain-bowl', servings: 16 },
				{ dishId: 'charred-orzo', servings: 14 },
				{ dishId: 'chocolate-cake', servings: 12 },
			],
			createdAt: isoOffset(-9),
			history: [
				{ status: 'new', at: isoOffset(-9) },
				{ status: 'confirmed', at: isoOffset(-8) },
				{ status: 'preparing', at: isoOffset(-3) },
				{ status: 'ready', at: isoOffset(-2, -3) },
				{ status: 'completed', at: isoOffset(-2, -1) },
			],
			completedAt: isoOffset(-2, -1),
			source: 'admin',
		}),
		makeOrder({
			ref: 'MISE-1041',
			status: 'new',
			customer: { name: 'Priya & Dev Mehta', email: 'priya.mehta@example.com', phone: '(503) 555-0178' },
			event: {
				date: todayISO(4),
				time: '17:30',
				fulfillment: 'delivery',
				address: 'The Conservatory · 14 Willow Street',
				notes: 'Welcome toast at 6:00 PM. Two guests avoid gluten — keep sauces on the side.',
			},
			items: [
				{ dishId: 'whipped-feta', servings: 24 },
				{ dishId: 'miso-salmon', servings: 18 },
				{ dishId: 'herb-chicken', servings: 12 },
				{ dishId: 'charred-orzo', servings: 20 },
				{ dishId: 'chocolate-cake', servings: 16 },
				{ dishId: 'grain-bowl', servings: 12 },
			],
			createdAt: isoOffset(0, 1, 5),
			history: [{ status: 'new', at: isoOffset(0, 1, 5) }],
		}),
		makeOrder({
			ref: 'MISE-1042',
			status: 'confirmed',
			customer: { name: 'Larkspur Studio', email: 'ops@larkspurstudio.example', phone: '(503) 555-0119' },
			event: {
				date: todayISO(2),
				time: '11:30',
				fulfillment: 'pickup',
				address: 'Mise Kitchen · 48 Foundry Lane',
				notes: 'Team lunch for 20. Please label the vegetarian trays.',
			},
			items: [
				{ dishId: 'herb-chicken', servings: 20 },
				{ dishId: 'little-gem', servings: 20 },
				{ dishId: 'charred-orzo', servings: 16 },
				{ dishId: 'pot-de-creme', servings: 14 },
				{ dishId: 'miso-mushrooms', servings: 12 },
			],
			createdAt: isoOffset(-1, 2),
			history: [
				{ status: 'new', at: isoOffset(-1, 2) },
				{ status: 'confirmed', at: isoOffset(-1, -4) },
			],
		}),
		makeOrder({
			ref: 'MISE-1043',
			status: 'preparing',
			customer: { name: 'Nora & Sam Ellison', email: 'nora.ellison@example.com', phone: '(503) 555-0164' },
			event: {
				date: todayISO(1),
				time: '18:00',
				fulfillment: 'delivery',
				address: 'The Ellison Residence · 22 Orchard Row',
				notes: '10th anniversary dinner. Setup on the terrace; please ring the side gate.',
			},
			items: items1043,
			createdAt: isoOffset(-4),
			history: [
				{ status: 'new', at: isoOffset(-4) },
				{ status: 'confirmed', at: isoOffset(-3, 12) },
				{ status: 'preparing', at: isoOffset(-1) },
			],
		}),
		makeOrder({
			ref: 'MISE-1044',
			status: 'confirmed',
			customer: { name: 'Oakline Realty', email: 'events@oaklinerealty.example', phone: '(503) 555-0186' },
			event: {
				date: todayISO(6),
				time: '12:00',
				fulfillment: 'pickup',
				address: 'Mise Kitchen · 48 Foundry Lane',
				notes: 'Open house for 60 visitors. We will collect in two cars at 11:45.',
			},
			items: items1044,
			createdAt: isoOffset(-2),
			history: [
				{ status: 'new', at: isoOffset(-2) },
				{ status: 'confirmed', at: isoOffset(-1) },
			],
		}),
		makeOrder({
			ref: 'MISE-1045',
			status: 'new',
			customer: { name: 'The Henderson Family', email: 'claire.henderson@example.com', phone: '(503) 555-0133' },
			event: {
				date: todayISO(11),
				time: '16:30',
				fulfillment: 'delivery',
				address: '88 Larkspur Avenue',
				notes: "Mom's 70th birthday. Nut-free household — please double-check labels.",
			},
			items: [
				{ dishId: 'herb-chicken', servings: 14 },
				{ dishId: 'grain-bowl', servings: 14 },
				{ dishId: 'miso-mushrooms', servings: 10 },
				{ dishId: 'charred-orzo', servings: 10 },
				{ dishId: 'chocolate-cake', servings: 10 },
				{ dishId: 'pot-de-creme', servings: 8 },
			],
			createdAt: isoOffset(0, 0, 25),
			history: [{ status: 'new', at: isoOffset(0, 0, 25) }],
		}),
	];

	const stockLog: StockLogEntry[] = [
		{
			id: 'log-seed-1',
			at: isoOffset(-2, 5),
			ingredientId: 'salmon',
			delta: 3.5,
			unit: 'kg',
			quantityAfter: 7.5,
			kind: 'restock',
			note: 'Harbor Fish Co. delivery',
		},
		{
			id: 'log-seed-2',
			at: isoOffset(-2, 4),
			ingredientId: 'feta',
			delta: 2.0,
			unit: 'kg',
			quantityAfter: 4.2,
			kind: 'restock',
			note: 'Valley Creamery delivery',
		},
		{
			id: 'log-seed-3',
			at: isoOffset(-1, 3),
			ingredientId: 'orzo',
			delta: 1.8,
			unit: 'kg',
			quantityAfter: 2.4,
			kind: 'restock',
			note: 'Pantry Supply Co. delivery',
		},
		{
			id: 'log-seed-4',
			at: isoOffset(-1, 2),
			ingredientId: 'heavy_cream',
			delta: -0.5,
			unit: 'L',
			quantityAfter: 3.0,
			kind: 'adjustment',
			note: 'Spoilage — one carton returned',
		},
		{
			id: 'log-seed-5',
			at: isoOffset(0, 3),
			ingredientId: 'cremini_mushrooms',
			delta: 1.2,
			unit: 'kg',
			quantityAfter: 2.2,
			kind: 'restock',
			note: 'Green Row Produce delivery',
		},
		{
			id: 'log-seed-6',
			at: isoOffset(0, 2),
			ingredientId: 'strawberry',
			delta: 0.6,
			unit: 'kg',
			quantityAfter: 1.0,
			kind: 'restock',
			note: 'Green Row Produce delivery',
		},
	];

	return {
		version: 1,
		revision: 1,
		nextOrderNumber: 1046,
		createdAt: now,
		stock: {},
		orders,
		stockLog,
	};
}
