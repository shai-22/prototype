/* HIKARI Supply OS — demo data store.
   Everything is persisted in localStorage so the prototype can be clicked through end to end. */

export type Category = 'Feeds' | 'Vet Supplies' | 'Equipment';
export type PaymentMethod = 'cash' | 'gcash' | 'split' | 'utang';
export type Variant = 'sack' | 'kilo' | 'unit';
export type PoStatus = 'Scheduled' | 'In transit' | 'Received';
export type DeliveryStatus = 'Scheduled' | 'Out for delivery' | 'Delivered';
export type DeliveryPayment = 'COD' | 'Charge to account' | 'Paid';

export interface Batch {
	id: string;
	lot: string;
	expiry: string;
	qty: number;
}

export interface Product {
	id: string;
	sku: string;
	name: string;
	shortName: string;
	brand: string;
	category: Category;
	description: string;
	kind: 'dual' | 'unit';
	unitLabel: string;
	sackKg: number;
	sacks: number;
	looseKg: number;
	stock: number;
	priceSack: number;
	priceKilo: number;
	price: number;
	costSack: number;
	cost: number;
	reorderPoint: number;
	batches: Batch[];
	tint: string;
}

export interface SaleItem {
	productId: string;
	name: string;
	variant: Variant;
	qty: number;
	unitLabel: string;
	unitPrice: number;
	unitCost: number;
	lineTotal: number;
}

export interface Sale {
	id: string;
	at: string;
	customerId: string | null;
	customerName: string;
	items: SaleItem[];
	total: number;
	paymentMethod: PaymentMethod;
	cash: number;
	gcash: number;
	cashReceived: number;
	change: number;
	reference?: string;
	cashier: string;
}

export interface Invoice {
	id: string;
	customerId: string;
	date: string;
	dueDate: string;
	amount: number;
	paid: number;
	summary: string;
	source?: string;
}

export interface Payment {
	id: string;
	customerId: string;
	date: string;
	amount: number;
	method: 'cash' | 'gcash' | 'bank';
	reference?: string;
	note?: string;
	allocations: { invoiceId: string; amount: number }[];
}

export interface Customer {
	id: string;
	name: string;
	owner: string;
	contact: string;
	phone: string;
	address: string;
	limit: number;
	terms: number;
	initials: string;
	tint: string;
}

export interface Supplier {
	id: string;
	name: string;
	contact: string;
	phone: string;
	categories: string;
	terms: string;
	onTime: number;
}

export interface PoLine {
	productId: string;
	qty: number;
	unitCost: number;
	lot: string;
	expiry: string;
	receivedGood?: number;
	receivedDamaged?: number;
}

export interface PurchaseOrder {
	id: string;
	supplierId: string;
	createdAt: string;
	expectedDate: string;
	status: PoStatus;
	lines: PoLine[];
	invoiceNo?: string;
	receivedDate?: string;
	receivedValue?: number;
	notes?: string;
}

export interface DeliveryItem {
	productId: string;
	qty: number;
	/** Snapshot so completed delivery slips stay readable if the product is later removed. */
	name?: string;
	unit?: string;
	unitPrice?: number;
}

export interface Delivery {
	id: string;
	customerId: string;
	date: string;
	window: string;
	status: DeliveryStatus;
	items: DeliveryItem[];
	driver: string;
	vehicle: string;
	route: string;
	payment: DeliveryPayment;
	total: number;
	note?: string;
	dispatchedAt?: string;
	deliveredAt?: string;
	receivedBy?: string;
	podNote?: string;
	collected?: number;
	reference?: string;
	invoiceId?: string;
}

export interface Breakdown {
	id: string;
	productId: string;
	sacks: number;
	kgAdded: number;
	reason: string;
	by: string;
	at: string;
}

export interface CashMovement {
	id: string;
	date: string;
	label: string;
	amount: number;
	by: string;
}

export interface DayPoint {
	date: string;
	sales: number;
	profit: number;
}

export interface EodCount {
	counted: number | null;
	expectedAtCount: number | null;
	reconciledAt: string | null;
}

export interface AppState {
	version: number;
	demoDate: string;
	openingFloat: number;
	settings: { storeName: string; shortName: string; location: string; owner: string; cashier: string; address: string; phone: string };
	products: Product[];
	customers: Customer[];
	invoices: Invoice[];
	payments: Payment[];
	suppliers: Supplier[];
	purchaseOrders: PurchaseOrder[];
	deliveries: Delivery[];
	sales: Sale[];
	breakdowns: Breakdown[];
	cashMovements: CashMovement[];
	history: DayPoint[];
	eod: EodCount;
	counters: { sale: number; invoice: number; po: number; delivery: number; payment: number; breakdown: number };
}

export interface CartLine {
	productId: string;
	variant: Variant;
	qty: number;
}

export interface SaleInput {
	customerId: string | null;
	items: CartLine[];
	paymentMethod: PaymentMethod;
	cashReceived?: number;
	cashAmount?: number;
	reference?: string;
}

export interface Result<T = undefined> {
	ok: boolean;
	error?: string;
	data?: T;
}

const VERSION = 4;
const STORAGE_KEY = 'hikari-supply-v1';

/* ------------------------------------------------------------------ */
/* Dates & formatting helpers                                          */
/* ------------------------------------------------------------------ */

export function localISO(d: Date = new Date()): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function parseISO(iso: string): Date {
	const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
	return new Date(y, m - 1, d);
}

export function addDays(iso: string, n: number): string {
	const d = parseISO(iso);
	d.setDate(d.getDate() + n);
	return localISO(d);
}

export function dayDiff(from: string, to: string): number {
	return Math.round((parseISO(to).getTime() - parseISO(from).getTime()) / 86400000);
}

export function yymm(iso: string): string {
	return iso.slice(2, 4) + iso.slice(5, 7);
}

function stamp(date: string, time: string): string {
	return `${date}T${time}:00`;
}

function clockTime(): string {
	const d = new Date();
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function nowStamp(state: AppState): string {
	return `${state.demoDate}T${clockTime()}`;
}

export function round2(n: number): number {
	return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function peso(n: number, cents = false): string {
	const abs = Math.abs(n);
	const hasCents = cents || Math.abs(abs - Math.round(abs)) > 0.004;
	return `${n < 0 ? '−' : ''}₱${abs.toLocaleString('en-PH', {
		minimumFractionDigits: hasCents ? 2 : 0,
		maximumFractionDigits: 2,
	})}`;
}

export function fmtKg(n: number): string {
	const rounded = Math.round(n * 100) / 100;
	return `${rounded.toLocaleString('en-PH', { maximumFractionDigits: 2 })} kg`;
}

export function fmtDate(iso: string, opts: { year?: boolean; weekday?: boolean } = {}): string {
	const d = parseISO(iso);
	return d.toLocaleDateString('en-PH', {
		month: 'short',
		day: 'numeric',
		year: opts.year ? 'numeric' : undefined,
		weekday: opts.weekday ? 'short' : undefined,
	});
}

export function fmtTime(iso: string): string {
	const d = new Date(iso);
	return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
}

export function relDate(iso: string, today: string): string {
	const diff = dayDiff(today, iso);
	if (diff === 0) return 'Today';
	if (diff === 1) return 'Tomorrow';
	if (diff === -1) return 'Yesterday';
	return fmtDate(iso);
}

export function timeAgo(isoDateTime: string, today: string): string {
	const mins = Math.max(0, Math.round((new Date(today + 'T23:59:00').getTime() - new Date(isoDateTime).getTime()) / 60000));
	if (mins < 1) return 'Just now';
	if (mins < 60) return `${mins} min ago`;
	const hrs = Math.floor(mins / 60);
	return `${hrs} hr${hrs > 1 ? 's' : ''} ago`;
}

export function esc(v: unknown): string {
	return String(v ?? '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

/* ------------------------------------------------------------------ */
/* Seed data                                                           */
/* ------------------------------------------------------------------ */

function createSeed(): AppState {
	const D = localISO();
	const day = (n: number) => addDays(D, n);
	const ymNow = yymm(D);
	const cashier = 'Rosa M.';

	const products: Product[] = [
		{
			id: 'f-chick', sku: 'FW-CHK-50', name: 'Farmwell Chick Booster Crumble 50 kg', shortName: 'Chick Booster', brand: 'Farmwell', category: 'Feeds',
			description: 'Broiler starter crumble · 50 kg sack', kind: 'dual', unitLabel: 'sack', sackKg: 50, sacks: 14, looseKg: 32.5, stock: 0,
			priceSack: 1780, priceKilo: 40, price: 0, costSack: 1580, cost: 0, reorderPoint: 500, tint: 'gold',
			batches: [
				{ id: 'b-fc-1', lot: `FW-${ymNow}A`, expiry: day(128), qty: 8 },
				{ id: 'b-fc-2', lot: `FW-${ymNow}B`, expiry: day(162), qty: 6 },
			],
		},
		{
			id: 'f-starter', sku: 'FW-STR-50', name: 'Farmwell Starter Pellet 50 kg', shortName: 'Starter Pellet', brand: 'Farmwell', category: 'Feeds',
			description: 'Broiler starter pellet · 50 kg sack', kind: 'dual', unitLabel: 'sack', sackKg: 50, sacks: 9, looseKg: 41, stock: 0,
			priceSack: 1820, priceKilo: 42, price: 0, costSack: 1610, cost: 0, reorderPoint: 600, tint: 'gold',
			batches: [
				{ id: 'b-fs-1', lot: `FW-${yymm(day(-31))}A`, expiry: day(46), qty: 5 },
				{ id: 'b-fs-2', lot: `FW-${ymNow}C`, expiry: day(132), qty: 4 },
			],
		},
		{
			id: 'f-grower', sku: 'FW-GRW-50', name: 'Farmwell Grower Pellet 50 kg', shortName: 'Grower Pellet', brand: 'Farmwell', category: 'Feeds',
			description: 'Broiler grower pellet · 50 kg sack', kind: 'dual', unitLabel: 'sack', sackKg: 50, sacks: 18, looseKg: 15, stock: 0,
			priceSack: 1790, priceKilo: 41, price: 0, costSack: 1590, cost: 0, reorderPoint: 500, tint: 'gold',
			batches: [
				{ id: 'b-fg-1', lot: `FW-${ymNow}A`, expiry: day(136), qty: 10 },
				{ id: 'b-fg-2', lot: `FW-${ymNow}B`, expiry: day(171), qty: 8 },
			],
		},
		{
			id: 'f-finisher', sku: 'FW-FIN-50', name: 'Farmwell Finisher Pellet 50 kg', shortName: 'Finisher Pellet', brand: 'Farmwell', category: 'Feeds',
			description: 'Broiler finisher pellet · 50 kg sack', kind: 'dual', unitLabel: 'sack', sackKg: 50, sacks: 7, looseKg: 50, stock: 0,
			priceSack: 1760, priceKilo: 40, price: 0, costSack: 1560, cost: 0, reorderPoint: 500, tint: 'gold',
			batches: [{ id: 'b-ff-1', lot: `FW-${ymNow}D`, expiry: day(142), qty: 7 }],
		},
		{
			id: 'f-layer', sku: 'FW-LAY-50', name: 'Farmwell Layer Mash 50 kg', shortName: 'Layer Mash', brand: 'Farmwell', category: 'Feeds',
			description: 'Layer mash · 50 kg sack', kind: 'dual', unitLabel: 'sack', sackKg: 50, sacks: 22, looseKg: 28, stock: 0,
			priceSack: 1700, priceKilo: 39, price: 0, costSack: 1510, cost: 0, reorderPoint: 600, tint: 'gold',
			batches: [
				{ id: 'b-fl-1', lot: `FW-${yymm(day(-20))}A`, expiry: day(112), qty: 12 },
				{ id: 'b-fl-2', lot: `FW-${ymNow}B`, expiry: day(153), qty: 10 },
			],
		},
		{
			id: 'v-lasota', sku: 'AV-LAS-1K', name: 'Lasota ND Vaccine 1,000 doses', shortName: 'Lasota ND Vaccine', brand: 'AgriVet', category: 'Vet Supplies',
			description: 'Newcastle disease live vaccine · vial', kind: 'unit', unitLabel: 'vial', sackKg: 0, sacks: 0, looseKg: 0, stock: 18,
			priceSack: 0, priceKilo: 0, price: 420, costSack: 0, cost: 340, reorderPoint: 12, tint: 'teal',
			batches: [
				{ id: 'b-vl-1', lot: 'AV-LS-0601', expiry: day(24), qty: 6 },
				{ id: 'b-vl-2', lot: 'AV-LS-0912', expiry: day(176), qty: 12 },
			],
		},
		{
			id: 'v-ade', sku: 'AV-ADE-1L', name: 'Vitamin ADE Oral 1 L', shortName: 'Vitamin ADE Oral', brand: 'AgriVet', category: 'Vet Supplies',
			description: 'Water-soluble vitamin supplement · 1 L bottle', kind: 'unit', unitLabel: 'bottle', sackKg: 0, sacks: 0, looseKg: 0, stock: 11,
			priceSack: 0, priceKilo: 0, price: 385, costSack: 0, cost: 300, reorderPoint: 10, tint: 'teal',
			batches: [
				{ id: 'b-va-1', lot: 'AV-ADE-0518', expiry: day(18), qty: 4 },
				{ id: 'b-va-2', lot: 'AV-ADE-1004', expiry: day(212), qty: 7 },
			],
		},
		{
			id: 'v-enro', sku: 'AV-ENR-100', name: 'Enrofloxacin 10% 100 ml', shortName: 'Enrofloxacin 10%', brand: 'AgriVet', category: 'Vet Supplies',
			description: 'Oral antibiotic solution · 100 ml bottle', kind: 'unit', unitLabel: 'bottle', sackKg: 0, sacks: 0, looseKg: 0, stock: 26,
			priceSack: 0, priceKilo: 0, price: 295, costSack: 0, cost: 225, reorderPoint: 15, tint: 'teal',
			batches: [{ id: 'b-ve-1', lot: 'AV-ENR-0811', expiry: day(152), qty: 26 }],
		},
		{
			id: 'v-ampro', sku: 'AV-AMP-100', name: 'Amprolium 20% 100 g', shortName: 'Amprolium 20%', brand: 'AgriVet', category: 'Vet Supplies',
			description: 'Coccidiosis control powder · 100 g pack', kind: 'unit', unitLabel: 'pack', sackKg: 0, sacks: 0, looseKg: 0, stock: 8,
			priceSack: 0, priceKilo: 0, price: 260, costSack: 0, cost: 195, reorderPoint: 12, tint: 'teal',
			batches: [{ id: 'b-vp-1', lot: 'AV-AMP-0619', expiry: day(22), qty: 8 }],
		},
		{
			id: 'v-electro', sku: 'AV-ELC-100', name: 'Electrolyte + Multivitamin 100 g', shortName: 'Electrolyte + Vitamins', brand: 'AgriVet', category: 'Vet Supplies',
			description: 'Heat-stress and recovery support · 100 g pack', kind: 'unit', unitLabel: 'pack', sackKg: 0, sacks: 0, looseKg: 0, stock: 34,
			priceSack: 0, priceKilo: 0, price: 115, costSack: 0, cost: 78, reorderPoint: 20, tint: 'teal',
			batches: [{ id: 'b-vx-1', lot: 'AV-ELC-0902', expiry: day(96), qty: 34 }],
		},
		{
			id: 'e-lamp', sku: 'FT-LMP-250', name: 'Infrared Brooder Lamp 250 W', shortName: 'Infrared Brooder Lamp', brand: 'FarmTech', category: 'Equipment',
			description: 'Hard-glass heat lamp for brooding · piece', kind: 'unit', unitLabel: 'pc', sackKg: 0, sacks: 0, looseKg: 0, stock: 16,
			priceSack: 0, priceKilo: 0, price: 620, costSack: 0, cost: 480, reorderPoint: 10, tint: 'slate',
			batches: [{ id: 'b-el-1', lot: 'FT-LMP-2607', expiry: day(720), qty: 16 }],
		},
		{
			id: 'e-nipple', sku: 'FT-NIP-10', name: 'Nipple Drinker Set (10 pcs)', shortName: 'Nipple Drinker Set', brand: 'FarmTech', category: 'Equipment',
			description: 'Gravity-fed nipple drinker kit · set of 10', kind: 'unit', unitLabel: 'set', sackKg: 0, sacks: 0, looseKg: 0, stock: 6,
			priceSack: 0, priceKilo: 0, price: 850, costSack: 0, cost: 650, reorderPoint: 8, tint: 'slate',
			batches: [{ id: 'b-en-1', lot: 'FT-NIP-2605', expiry: day(720), qty: 6 }],
		},
		{
			id: 'e-feeder', sku: 'FT-FED-10', name: 'Hanging Feeder 10 kg', shortName: 'Hanging Feeder 10 kg', brand: 'FarmTech', category: 'Equipment',
			description: 'Durable hanging pan feeder · piece', kind: 'unit', unitLabel: 'pc', sackKg: 0, sacks: 0, looseKg: 0, stock: 9,
			priceSack: 0, priceKilo: 0, price: 540, costSack: 0, cost: 410, reorderPoint: 12, tint: 'slate',
			batches: [{ id: 'b-ef-1', lot: 'FT-FED-2604', expiry: day(720), qty: 9 }],
		},
	];

	const customers: Customer[] = [
		{ id: 'c1', name: 'San Isidro Broiler Farm', owner: 'Tino Salazar', contact: 'Tino Salazar', phone: '0917 842 1103', address: 'Brgy. San Isidro, Purok 4', limit: 30000, terms: 15, initials: 'SI', tint: 'green' },
		{ id: 'c2', name: 'Liwayway Egg Farm', owner: 'Cely Bautista', contact: 'Cely Bautista', phone: '0920 775 4418', address: 'Brgy. Liwayway, Gate 2', limit: 18000, terms: 15, initials: 'LE', tint: 'gold' },
		{ id: 'c3', name: 'Gregorio Contract Growers', owner: 'Nestor Gregorio', contact: 'Nestor Gregorio', phone: '0918 633 9027', address: 'Sta. Maria, Bulacan', limit: 60000, terms: 30, initials: 'GC', tint: 'teal' },
		{ id: 'c4', name: 'Marcelo Backyard Farm', owner: 'Marcelo Reyes', contact: 'Marcelo Reyes', phone: '0995 318 7740', address: 'Brgy. San Isidro, Purok 2', limit: 15000, terms: 7, initials: 'MB', tint: 'terra' },
		{ id: 'c5', name: 'Jun & Nena Poultry', owner: 'Jun Alvarez', contact: 'Jun Alvarez', phone: '0917 301 5582', address: 'Brgy. Sto. Niño, Purok 1', limit: 25000, terms: 15, initials: 'JN', tint: 'plum' },
	];

	const inv = (seq: number, when: string) => `INV-${yymm(when)}-${String(seq).padStart(3, '0')}`;
	const invoices: Invoice[] = [
		// c1 — San Isidro Broiler Farm
		{ id: inv(41, day(-48)), customerId: 'c1', date: day(-48), dueDate: day(-33), amount: 4200, paid: 4200, summary: '2 sacks feeds · 1 vet item' },
		{ id: inv(58, day(-22)), customerId: 'c1', date: day(-22), dueDate: day(-7), amount: 6840, paid: 2000, summary: 'Feed restock — 5 sacks' },
		{ id: inv(64, day(-5)), customerId: 'c1', date: day(-5), dueDate: day(10), amount: 12480, paid: 0, summary: 'Grower, Layer, Chick Booster + electrolytes' },
		{ id: inv(8, D), customerId: 'c1', date: D, dueDate: day(15), amount: 5690, paid: 0, summary: '3× Starter Pellet, 2× Electrolyte + Vitamins', source: 'SI-10483' },
		// c2 — Liwayway Egg Farm
		{ id: inv(72, day(-19)), customerId: 'c2', date: day(-19), dueDate: day(-4), amount: 4620, paid: 1500, summary: 'Layer mash + vitamin restock' },
		{ id: inv(86, day(-3)), customerId: 'c2', date: day(-3), dueDate: day(12), amount: 9360, paid: 0, summary: '6 sacks Layer Mash, 1 vet item' },
		// c3 — Gregorio Contract Growers
		{ id: inv(33, day(-55)), customerId: 'c3', date: day(-55), dueDate: day(-25), amount: 5600, paid: 1000, summary: 'Starter pellets + brooder supplies' },
		{ id: inv(50, day(-37)), customerId: 'c3', date: day(-37), dueDate: day(-7), amount: 11250, paid: 3000, summary: 'Feed allocation — week 2' },
		{ id: inv(69, day(-12)), customerId: 'c3', date: day(-12), dueDate: day(18), amount: 24600, paid: 0, summary: 'Grower & Finisher pellets — 14 sacks' },
		// c4 — Marcelo Backyard Farm
		{ id: inv(67, day(-9)), customerId: 'c4', date: day(-9), dueDate: day(-2), amount: 2750, paid: 0, summary: 'Chick booster + feeder' },
		{ id: inv(9, day(-2)), customerId: 'c4', date: day(-2), dueDate: day(5), amount: 1180, paid: 0, summary: 'Vet supplies — vitamins & electrolytes' },
		// c5 — Jun & Nena Poultry
		{ id: inv(29, day(-52)), customerId: 'c5', date: day(-52), dueDate: day(-37), amount: 5200, paid: 1500, summary: 'Starter feed + dewormer' },
		{ id: inv(7, day(-2)), customerId: 'c5', date: day(-2), dueDate: day(13), amount: 4560, paid: 0, summary: 'Feed & vet restock — 3 sacks' },
	];

	const payments: Payment[] = [
		{ id: `PAY-${ymNow}-21`, customerId: 'c2', date: stamp(D, '09:20'), amount: 1500, method: 'cash', note: 'Partial payment — Layer mash restock', allocations: [{ invoiceId: inv(72, day(-19)), amount: 1500 }] },
		{ id: `PAY-${ymNow}-22`, customerId: 'c3', date: stamp(D, '10:10'), amount: 3000, method: 'gcash', reference: 'GC-771903', note: 'Partial payment — week 2 allocation', allocations: [{ invoiceId: inv(50, day(-37)), amount: 3000 }] },
		{ id: `PAY-${ymNow}-20`, customerId: 'c1', date: stamp(day(-1), '14:35'), amount: 4200, method: 'bank', reference: 'BPI-902118', note: 'Full payment — previous month balance', allocations: [{ invoiceId: inv(41, day(-48)), amount: 4200 }] },
		{ id: `PAY-${ymNow}-18`, customerId: 'c3', date: stamp(day(-5), '11:05'), amount: 1000, method: 'cash', note: 'Partial payment', allocations: [{ invoiceId: inv(33, day(-55)), amount: 1000 }] },
		{ id: `PAY-${ymNow}-15`, customerId: 'c1', date: stamp(day(-10), '16:20'), amount: 2000, method: 'cash', note: 'Partial payment — feed restock', allocations: [{ invoiceId: inv(58, day(-22)), amount: 2000 }] },
		{ id: `PAY-${ymNow}-11`, customerId: 'c5', date: stamp(day(-20), '08:45'), amount: 1500, method: 'gcash', reference: 'GC-640281', note: 'Partial payment', allocations: [{ invoiceId: inv(29, day(-52)), amount: 1500 }] },
	];

	const suppliers: Supplier[] = [
		{ id: 's1', name: 'Valley Mill Feeds Inc.', contact: 'Edgar Lim', phone: '0917 555 0142', categories: 'Feeds', terms: '15 days', onTime: 96 },
		{ id: 's2', name: 'AgriVet Distribution', contact: 'Dr. Maya Cruz', phone: '0918 555 0188', categories: 'Vet supplies', terms: '30 days', onTime: 91 },
		{ id: 's3', name: 'FarmTech Equipment', contact: 'Ramon Tan', phone: '0920 555 0127', categories: 'Equipment', terms: 'COD / 7 days', onTime: 88 },
		{ id: 's4', name: 'Golden Harvest Nutrition', contact: 'Liza Uy', phone: '0917 555 0166', categories: 'Feeds · premixes', terms: '15 days', onTime: 93 },
	];

	const purchaseOrders: PurchaseOrder[] = [
		{
			id: `PO-${ymNow}-31`, supplierId: 's1', createdAt: stamp(day(-2), '10:15'), expectedDate: D, status: 'In transit',
			lines: [
				{ productId: 'f-starter', qty: 20, unitCost: 1610, lot: `VM-${ymNow}-S1`, expiry: day(140) },
				{ productId: 'f-finisher', qty: 20, unitCost: 1560, lot: `VM-${ymNow}-F1`, expiry: day(145) },
				{ productId: 'f-layer', qty: 25, unitCost: 1510, lot: `VM-${ymNow}-L1`, expiry: day(155) },
			],
			notes: 'Morning drop-off, 8–10 AM. Bring hand truck.',
		},
		{
			id: `PO-${ymNow}-32`, supplierId: 's2', createdAt: stamp(day(-1), '15:40'), expectedDate: day(2), status: 'Scheduled',
			lines: [
				{ productId: 'v-lasota', qty: 24, unitCost: 340, lot: `AV-${ymNow}-L1`, expiry: day(210) },
				{ productId: 'v-ade', qty: 15, unitCost: 300, lot: `AV-${ymNow}-A1`, expiry: day(260) },
				{ productId: 'v-ampro', qty: 20, unitCost: 195, lot: `AV-${ymNow}-M1`, expiry: day(230) },
				{ productId: 'v-electro', qty: 30, unitCost: 78, lot: `AV-${ymNow}-E1`, expiry: day(180) },
			],
			notes: 'Cold-chain delivery — check ice packs before signing.',
		},
		{
			id: `PO-${ymNow}-33`, supplierId: 's3', createdAt: stamp(day(-1), '09:05'), expectedDate: day(4), status: 'Scheduled',
			lines: [
				{ productId: 'e-lamp', qty: 12, unitCost: 480, lot: `FT-${ymNow}-L1`, expiry: day(720) },
				{ productId: 'e-nipple', qty: 10, unitCost: 650, lot: `FT-${ymNow}-N1`, expiry: day(720) },
			],
			notes: 'Counter pickup if delivery slot is full.',
		},
		{
			id: `PO-${yymm(day(-2))}-29`, supplierId: 's1', createdAt: stamp(day(-5), '11:20'), expectedDate: day(-2), status: 'Received',
			invoiceNo: 'VM-88412', receivedDate: day(-2), receivedValue: 69950,
			lines: [
				{ productId: 'f-grower', qty: 25, unitCost: 1590, lot: `VM-${yymm(day(-2))}-G2`, expiry: day(136), receivedGood: 25, receivedDamaged: 0 },
				{ productId: 'f-layer', qty: 20, unitCost: 1510, lot: `VM-${yymm(day(-2))}-L2`, expiry: day(112), receivedGood: 20, receivedDamaged: 0 },
			],
		},
		{
			id: `PO-${yymm(day(-4))}-27`, supplierId: 's2', createdAt: stamp(day(-7), '14:00'), expectedDate: day(-4), status: 'Received',
			invoiceNo: 'AV-2291', receivedDate: day(-4), receivedValue: 12120, notes: '2 Lasota vials rejected — cold pack was broken.',
			lines: [
				{ productId: 'v-lasota', qty: 20, unitCost: 340, lot: 'AV-LS-0601', expiry: day(24), receivedGood: 18, receivedDamaged: 2 },
				{ productId: 'v-ade', qty: 20, unitCost: 300, lot: 'AV-ADE-0518', expiry: day(18), receivedGood: 20, receivedDamaged: 0 },
			],
		},
	];

	const deliveries: Delivery[] = [
		{
			id: `DR-${ymNow}-11`, customerId: 'c2', date: D, window: '8:00 – 9:00 AM', status: 'Out for delivery',
			items: [{ productId: 'f-layer', qty: 8 }], driver: 'Ben Castillo', vehicle: 'Isuzu Elf · ABC 1234', route: 'San Isidro → Liwayway Egg Farm',
			payment: 'COD', total: 13600, note: 'Gate 2 — look for Aling Cely.', dispatchedAt: stamp(D, '07:45'),
		},
		{
			id: `DR-${ymNow}-12`, customerId: 'c4', date: D, window: '1:30 – 2:30 PM', status: 'Scheduled',
			items: [{ productId: 'f-grower', qty: 2 }, { productId: 'f-chick', qty: 1 }], driver: 'Joel Ramos', vehicle: 'Tricycle · 8421', route: 'Purok 2, San Isidro',
			payment: 'Charge to account', total: 5360, note: 'Drop at the coop shed beside the gate.',
		},
		{
			id: `DR-${ymNow}-13`, customerId: 'c3', date: D, window: '3:00 – 4:30 PM', status: 'Scheduled',
			items: [{ productId: 'f-grower', qty: 10 }], driver: 'Ben Castillo', vehicle: 'Isuzu Elf · ABC 1234', route: 'San Isidro → Gregorio Farm, Sta. Maria',
			payment: 'Charge to account', total: 17900, note: 'Weigh-in at the gate. Contact Nestor on arrival.',
		},
		{
			id: `DR-${ymNow}-14`, customerId: 'c2', date: D, window: '6:30 – 7:00 AM', status: 'Delivered',
			items: [{ productId: 'f-layer', qty: 5 }], driver: 'Joel Ramos', vehicle: 'Tricycle · 8421', route: 'San Isidro → Liwayway Egg Farm',
			payment: 'Paid', total: 8500, reference: 'GC-552018', dispatchedAt: stamp(D, '06:20'), deliveredAt: stamp(D, '06:58'),
			receivedBy: 'Cely Bautista', podNote: 'Received in good condition. Paid via GCash.',
		},
		{
			id: `DR-${ymNow}-15`, customerId: 'c4', date: D, window: '7:00 – 7:30 AM', status: 'Delivered',
			items: [{ productId: 'f-chick', qty: 2 }], driver: 'Joel Ramos', vehicle: 'Tricycle · 8421', route: 'Purok 2, San Isidro',
			payment: 'COD', total: 3560, collected: 3560, dispatchedAt: stamp(D, '06:35'), deliveredAt: stamp(D, '07:22'),
			receivedBy: 'Marcelo Reyes', podNote: 'COD collected in full. Sacks dry and intact.',
		},
	];

	const sale = (
		id: string,
		time: string,
		customerId: string | null,
		customerName: string,
		items: SaleItem[],
		paymentMethod: PaymentMethod,
		opts: { cashReceived?: number; cash?: number; gcash?: number; reference?: string } = {},
	): Sale => {
		const total = round2(items.reduce((sum, i) => sum + i.lineTotal, 0));
		const cash = opts.cash ?? (paymentMethod === 'cash' ? total : 0);
		const gcash = opts.gcash ?? (paymentMethod === 'gcash' ? total : 0);
		const cashReceived = opts.cashReceived ?? cash;
		return {
			id, at: stamp(D, time), customerId, customerName, items, total, paymentMethod, cash, gcash,
			cashReceived, change: round2(Math.max(0, cashReceived - cash)), reference: opts.reference, cashier,
		};
	};
	const si = (productId: string, variant: Variant, qty: number, unitPrice: number, unitCost: number, name: string, unitLabel: string): SaleItem => ({
		productId, name, variant, qty, unitLabel, unitPrice, unitCost, lineTotal: round2(unitPrice * qty),
	});

	const sales: Sale[] = [
		sale('SI-10481', '07:12', null, 'Walk-in customer', [
			si('f-chick', 'sack', 2, 1780, 1580, 'Farmwell Chick Booster Crumble 50 kg', 'sack'),
			si('f-grower', 'kilo', 5, 41, 31.8, 'Farmwell Grower Pellet 50 kg', 'kg'),
		], 'cash', { cashReceived: 4000 }),
		sale('SI-10482', '07:40', null, 'Walk-in customer', [
			si('f-layer', 'sack', 1, 1700, 1510, 'Farmwell Layer Mash 50 kg', 'sack'),
			si('v-ade', 'unit', 1, 385, 300, 'Vitamin ADE Oral 1 L', 'bottle'),
		], 'gcash', { reference: 'GC-118402' }),
		sale('SI-10483', '08:25', 'c1', 'San Isidro Broiler Farm', [
			si('f-starter', 'sack', 3, 1820, 1610, 'Farmwell Starter Pellet 50 kg', 'sack'),
			si('v-electro', 'unit', 2, 115, 78, 'Electrolyte + Multivitamin 100 g', 'pack'),
		], 'utang'),
		sale('SI-10484', '09:05', null, 'Walk-in customer', [
			si('f-layer', 'kilo', 10, 39, 30.2, 'Farmwell Layer Mash 50 kg', 'kg'),
			si('v-ampro', 'unit', 2, 260, 195, 'Amprolium 20% 100 g', 'pack'),
		], 'cash', { cashReceived: 1000 }),
		sale('SI-10485', '09:50', null, 'Walk-in customer', [
			si('e-lamp', 'unit', 1, 620, 480, 'Infrared Brooder Lamp 250 W', 'pc'),
			si('e-nipple', 'unit', 1, 850, 650, 'Nipple Drinker Set (10 pcs)', 'set'),
		], 'split', { cash: 500, gcash: 970, reference: 'GC-882104' }),
		sale('SI-10486', '10:35', null, 'Walk-in customer', [
			si('f-finisher', 'sack', 1, 1760, 1560, 'Farmwell Finisher Pellet 50 kg', 'sack'),
			si('f-grower', 'sack', 1, 1790, 1590, 'Farmwell Grower Pellet 50 kg', 'sack'),
		], 'cash', { cashReceived: 4000 }),
		sale('SI-10487', '11:42', null, 'Walk-in customer', [
			si('f-layer', 'sack', 1, 1700, 1510, 'Farmwell Layer Mash 50 kg', 'sack'),
			si('f-grower', 'kilo', 4, 41, 31.8, 'Farmwell Grower Pellet 50 kg', 'kg'),
			si('v-enro', 'unit', 2, 295, 225, 'Enrofloxacin 10% 100 ml', 'bottle'),
		], 'gcash', { reference: 'GC-882655' }),
	];

	const breakdowns: Breakdown[] = [
		{ id: 'BRK-021', productId: 'f-layer', sacks: 1, kgAdded: 50, reason: 'Morning tingi prep', by: 'Rosa M.', at: stamp(D, '06:55') },
		{ id: 'BRK-020', productId: 'f-grower', sacks: 1, kgAdded: 50, reason: 'Walk-in kilo request', by: 'Rosa M.', at: stamp(day(-1), '16:20') },
	];

	const cashMovements: CashMovement[] = [
		{ id: 'CM-091', date: stamp(D, '09:05'), label: 'Tricycle fare — bank deposit', amount: -120, by: 'Rosa M.' },
		{ id: 'CM-092', date: stamp(D, '10:15'), label: 'Merienda & ice', amount: -180, by: 'Rosa M.' },
	];

	const history: DayPoint[] = [
		{ date: day(-6), sales: 18640, profit: 2690 },
		{ date: day(-5), sales: 21320, profit: 3120 },
		{ date: day(-4), sales: 16980, profit: 2530 },
		{ date: day(-3), sales: 24150, profit: 3580 },
		{ date: day(-2), sales: 27430, profit: 4060 },
		{ date: day(-1), sales: 21450, profit: 3190 },
	];

	return {
		version: VERSION,
		demoDate: D,
		openingFloat: 2000,
		settings: {
			storeName: 'San Isidro Feeds & Vet Supply',
			shortName: 'San Isidro Feeds',
			location: 'San Isidro, Nueva Ecija',
			address: 'Poblacion, San Isidro, Nueva Ecija',
			phone: '(044) 456 0182',
			owner: 'Rosa Mendoza',
			cashier: cashier,
		},
		products, customers, invoices, payments, suppliers, purchaseOrders, deliveries, sales, breakdowns, cashMovements, history,
		eod: { counted: null, expectedAtCount: null, reconciledAt: null },
		counters: { sale: 10488, invoice: 10, po: 34, delivery: 16, payment: 23, breakdown: 22 },
	};
}

/* ------------------------------------------------------------------ */
/* Blank store + persistence                                           */
/* ------------------------------------------------------------------ */

function readRaw(): AppState | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as AppState;
		return parsed && parsed.version === VERSION ? parsed : null;
	} catch {
		return null;
	}
}

export function defaultSettings(): AppState['settings'] {
	return { storeName: 'My Poultry Supply', shortName: 'My Poultry', location: '', address: '', phone: '', owner: '', cashier: '' };
}

/** A genuinely blank store: no stock, no customers, no ledger, no float. */
export function createEmptyState(patch: Partial<AppState['settings']> = {}): AppState {
	return {
		version: VERSION,
		demoDate: localISO(),
		openingFloat: 0,
		settings: { ...defaultSettings(), ...patch },
		products: [],
		customers: [],
		invoices: [],
		payments: [],
		suppliers: [],
		purchaseOrders: [],
		deliveries: [],
		sales: [],
		breakdowns: [],
		cashMovements: [],
		history: [],
		eod: { counted: null, expectedAtCount: null, reconciledAt: null },
		counters: { sale: 1, invoice: 1, po: 1, delivery: 1, payment: 1, breakdown: 1 },
	};
}

export function saveState(state: AppState): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		/* storage may be unavailable (private mode) — the current page still works in memory */
	}
}

export function loadState(): AppState {
	const existing = readRaw();
	if (existing) return existing;
	const fresh = createEmptyState();
	saveState(fresh);
	return fresh;
}

/** Load the full sample store used for demos and walkthroughs. */
export function resetDemoData(): AppState {
	const fresh = createSeed();
	saveState(fresh);
	return fresh;
}

/** Wipe every product, account and transaction, keeping the store profile unless asked otherwise. */
export function resetStoreData(keepProfile = true): AppState {
	const existing = readRaw();
	const fresh = createEmptyState(keepProfile && existing ? { ...existing.settings } : {});
	saveState(fresh);
	return fresh;
}

/** Called right after first-run account setup so the new store carries the owner's name. */
export function applyOnboarding(profile: { owner?: string; storeName?: string; cashier?: string }): AppState {
	const state = loadState();
	if (profile.owner?.trim()) state.settings.owner = profile.owner.trim();
	if (profile.storeName?.trim()) {
		state.settings.storeName = profile.storeName.trim();
		state.settings.shortName = shortNameFrom(state.settings.storeName);
	}
	if (profile.cashier?.trim()) state.settings.cashier = profile.cashier.trim();
	saveState(state);
	return state;
}

export function shortNameFrom(storeName: string): string {
	const cleaned = storeName
		.replace(/\b(feeds?|and|vet|supply|supplies|agri|trading|store)\b/gi, ' ')
		.replace(/&/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^[\s\-–—,·&]+|[\s\-–—,·&]+$/g, '')
		.trim();
	return cleaned || storeName.trim();
}

/* ------------------------------------------------------------------ */
/* Editable master data                                                */
/* ------------------------------------------------------------------ */

function makeId(prefix: string): string {
	return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function shelfLifeDays(category: Category): number {
	return category === 'Feeds' ? 150 : category === 'Vet Supplies' ? 240 : 720;
}

function cleanText(v: unknown): string {
	return String(v ?? '').trim();
}

export function updateSettings(state: AppState, input: AppState['settings'] & { openingFloat: number }): Result {
	const storeName = cleanText(input.storeName);
	if (!storeName) return { ok: false, error: 'Store name is required.' };
	const owner = cleanText(input.owner);
	if (!owner) return { ok: false, error: 'Owner name is required.' };
	if (!Number.isFinite(input.openingFloat) || input.openingFloat < 0) return { ok: false, error: 'Opening float must be zero or more.' };
	state.settings = {
		storeName,
		shortName: cleanText(input.shortName) || shortNameFrom(storeName),
		location: cleanText(input.location),
		address: cleanText(input.address),
		phone: cleanText(input.phone),
		owner,
		cashier: cleanText(input.cashier) || owner.split(/\s+/)[0],
	};
	state.openingFloat = round2(input.openingFloat);
	saveState(state);
	return { ok: true };
}

export interface ProductInput {
	name: string;
	shortName: string;
	brand: string;
	sku: string;
	category: Category;
	description: string;
	kind: 'dual' | 'unit';
	unitLabel: string;
	sackKg: number;
	priceSack: number;
	priceKilo: number;
	costSack: number;
	price: number;
	cost: number;
	reorderPoint: number;
	sacks: number;
	looseKg: number;
	stock: number;
	lot?: string;
	expiry?: string;
	tint?: string;
}

const PRODUCT_TINTS = ['gold', 'teal', 'slate'];

/** Resize a product's lot list so the batch quantities always add up to the sack / unit count on hand. */
function syncBatches(p: Product, state: AppState, target: number, lot?: string, expiry?: string): void {
	p.batches = p.batches.filter((b) => b.qty > 0.0001).map((b) => ({ ...b }));
	const total = round2(p.batches.reduce((s, b) => s + b.qty, 0));
	if (target > total) {
		p.batches.push({
			id: `b-${p.id}-${Date.now().toString(36)}`,
			lot: cleanText(lot) || `OPEN-${yymm(state.demoDate)}`,
			expiry: cleanText(expiry) || addDays(state.demoDate, shelfLifeDays(p.category)),
			qty: round2(target - total),
		});
	} else if (target < total) {
		let remove = round2(total - target);
		// Trim newest-expiring lots first so the oldest FEFO lots stay intact.
		const newestFirst = [...p.batches].sort((a, b) => b.expiry.localeCompare(a.expiry));
		for (const batch of newestFirst) {
			if (remove <= 0.0001) break;
			const take = Math.min(batch.qty, remove);
			batch.qty = round2(batch.qty - take);
			remove = round2(remove - take);
		}
		p.batches = p.batches.filter((b) => b.qty > 0.0001);
	}
}

export function saveProduct(state: AppState, input: ProductInput, existingId?: string): Result<{ product: Product }> {
	const existing = existingId ? productById(state, existingId) : undefined;
	if (existingId && !existing) return { ok: false, error: 'That product no longer exists.' };

	const name = cleanText(input.name);
	const shortName = cleanText(input.shortName) || name;
	const kind: Product['kind'] = existing ? existing.kind : input.kind === 'unit' ? 'unit' : 'dual';
	if (!name) return { ok: false, error: 'Product name is required.' };
	if (!shortName) return { ok: false, error: 'Short name is required — it is what shows on the POS tiles.' };
	if (!['Feeds', 'Vet Supplies', 'Equipment'].includes(input.category)) return { ok: false, error: 'Choose a product category.' };

	const num = (v: number, label: string, min: number, opts: { integer?: boolean; positive?: boolean } = {}): string | null => {
		if (!Number.isFinite(v)) return `${label} must be a number.`;
		if (opts.positive ? v <= 0 : v < min) return opts.positive ? `${label} must be greater than zero.` : `${label} must be ${min === 0 ? 'zero or more' : `at least ${min}`}.`;
		if (opts.integer && !Number.isInteger(v)) return `${label} must be a whole number.`;
		return null;
	};

	let error: string | null = null;
	if (kind === 'dual') {
		error = error
			?? num(input.sackKg, 'Kilos per sack', 0, { positive: true })
			?? num(input.priceSack, 'Price per sack', 0, { positive: true })
			?? num(input.priceKilo, 'Price per kilo', 0, { positive: true })
			?? num(input.costSack, 'Sack cost', 0)
			?? num(input.sacks, 'Whole sacks on hand', 0, { integer: true })
			?? num(input.looseKg, 'Loose kilos on hand', 0)
			?? num(input.reorderPoint, 'Reorder point (kg)', 0, { positive: true });
	} else {
		error = error
			?? (cleanText(input.unitLabel) ? null : 'Unit label is required (pc, bottle, pack…).')
			?? num(input.price, 'Selling price', 0, { positive: true })
			?? num(input.cost, 'Unit cost', 0)
			?? num(input.stock, 'Units on hand', 0, { integer: true })
			?? num(input.reorderPoint, 'Reorder point (units)', 0, { positive: true });
	}
	if (error) return { ok: false, error };

	const sku = cleanText(input.sku).toUpperCase() || `${input.category === 'Feeds' ? 'FW' : input.category === 'Vet Supplies' ? 'VT' : 'EQ'}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
	if (state.products.some((p) => p.id !== existing?.id && p.sku.toUpperCase() === sku)) {
		return { ok: false, error: `SKU ${sku} is already used by another product.` };
	}
	const expiry = cleanText(input.expiry);
	if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { ok: false, error: 'Expiry must be a valid date.' };

	const tint = cleanText(input.tint);
	const next: Product = existing
		? { ...existing }
		: {
				id: makeId('p'), sku, name, shortName, brand: '', category: input.category, description: '', kind,
				unitLabel: 'pc', sackKg: 0, sacks: 0, looseKg: 0, stock: 0, priceSack: 0, priceKilo: 0, price: 0,
				costSack: 0, cost: 0, reorderPoint: 0, batches: [], tint: kind === 'dual' ? 'gold' : input.category === 'Vet Supplies' ? 'teal' : 'slate',
			};

	next.sku = sku;
	next.name = name;
	next.shortName = shortName;
	next.brand = cleanText(input.brand) || 'Generic';
	next.category = input.category;
	next.description = cleanText(input.description);
	next.kind = kind;
	next.reorderPoint = round2(input.reorderPoint);
	if (PRODUCT_TINTS.includes(tint)) next.tint = tint;

	if (kind === 'dual') {
		next.sackKg = round2(input.sackKg);
		next.priceSack = round2(input.priceSack);
		next.priceKilo = round2(input.priceKilo);
		next.costSack = round2(input.costSack);
		next.price = 0;
		next.cost = 0;
		next.stock = 0;
		next.sacks = round2(input.sacks);
		next.looseKg = round2(input.looseKg);
		next.unitLabel = 'sack';
		syncBatches(next, state, next.sacks, input.lot, input.expiry);
	} else {
		next.unitLabel = cleanText(input.unitLabel) || 'pc';
		next.price = round2(input.price);
		next.cost = round2(input.cost);
		next.priceSack = 0;
		next.priceKilo = 0;
		next.costSack = 0;
		next.sackKg = 0;
		next.sacks = 0;
		next.looseKg = 0;
		next.stock = round2(input.stock);
		syncBatches(next, state, next.stock, input.lot, input.expiry);
	}

	if (existing) {
		const idx = state.products.findIndex((p) => p.id === existing.id);
		state.products[idx] = next;
	} else {
		state.products.push(next);
	}
	saveState(state);
	return { ok: true, data: { product: next } };
}

export function deleteProduct(state: AppState, productId: string): Result {
	const p = productById(state, productId);
	if (!p) return { ok: false, error: 'That product no longer exists.' };
	const openPo = state.purchaseOrders.find((po) => po.status !== 'Received' && po.lines.some((l) => l.productId === productId));
	if (openPo) return { ok: false, error: `${p.shortName} is on open purchase order ${openPo.id}. Receive or remove it first.` };
	const openDelivery = state.deliveries.find((d) => d.status !== 'Delivered' && d.items.some((i) => i.productId === productId));
	if (openDelivery) return { ok: false, error: `${p.shortName} is on delivery ${openDelivery.id}. Complete or remove that drop first.` };
	state.products = state.products.filter((x) => x.id !== productId);
	saveState(state);
	return { ok: true };
}

export interface CustomerInput {
	name: string;
	owner: string;
	contact: string;
	phone: string;
	address: string;
	limit: number;
	terms: number;
	initials: string;
	tint: string;
}

const CUSTOMER_TINTS = ['green', 'gold', 'teal', 'terra', 'plum'];

function initialsFrom(name: string): string {
	const words = name.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
	return (words.slice(0, 2).map((w) => w[0]).join('') || 'FM').toUpperCase();
}

export function saveCustomer(state: AppState, input: CustomerInput, existingId?: string): Result<{ customer: Customer }> {
	const existing = existingId ? customerById(state, existingId) : undefined;
	if (existingId && !existing) return { ok: false, error: 'That customer account no longer exists.' };
	const name = cleanText(input.name);
	if (!name) return { ok: false, error: 'Farm or customer name is required.' };
	const owner = cleanText(input.owner) || cleanText(input.contact) || name;
	if (!Number.isFinite(input.limit) || input.limit < 0) return { ok: false, error: 'Credit limit must be zero or more.' };
	if (!Number.isInteger(input.terms) || input.terms < 0 || input.terms > 365) return { ok: false, error: 'Payment terms must be a whole number of days between 0 and 365.' };
	const balance = existing ? customerBalance(state, existing.id) : 0;
	if (existing && input.limit < balance - 0.001) return { ok: false, error: `Credit limit cannot be lower than the current utang balance of ${peso(balance)}.` };
	if (state.customers.some((c) => c.id !== existing?.id && c.name.toLowerCase() === name.toLowerCase())) {
		return { ok: false, error: `A customer named “${name}” already exists.` };
	}
	const tint = cleanText(input.tint);
	const next: Customer = {
		id: existing?.id ?? makeId('c'),
		name,
		owner,
		contact: cleanText(input.contact) || owner,
		phone: cleanText(input.phone),
		address: cleanText(input.address),
		limit: round2(input.limit),
		terms: input.terms,
		initials: (cleanText(input.initials) || initialsFrom(name)).slice(0, 3).toUpperCase(),
		tint: CUSTOMER_TINTS.includes(tint) ? tint : existing?.tint ?? 'green',
	};
	if (existing) {
		state.customers = state.customers.map((c) => (c.id === existing.id ? next : c));
	} else {
		state.customers.push(next);
	}
	saveState(state);
	return { ok: true, data: { customer: next } };
}

export function deleteCustomer(state: AppState, customerId: string): Result {
	const c = customerById(state, customerId);
	if (!c) return { ok: false, error: 'That customer account no longer exists.' };
	if (state.invoices.some((i) => i.customerId === customerId) || state.payments.some((p) => p.customerId === customerId)) {
		return { ok: false, error: `${c.name} has invoices or payments in the utang ledger. Keep the account so the ledger stays auditable.` };
	}
	const delivery = state.deliveries.find((d) => d.customerId === customerId);
	if (delivery) return { ok: false, error: `${c.name} is on delivery ${delivery.id}. Remove that drop before deleting the account.` };
	state.customers = state.customers.filter((x) => x.id !== customerId);
	saveState(state);
	return { ok: true };
}

export interface SupplierInput {
	name: string;
	contact: string;
	phone: string;
	categories: string;
	terms: string;
	onTime: number;
}

export function saveSupplier(state: AppState, input: SupplierInput, existingId?: string): Result<{ supplier: Supplier }> {
	const existing = existingId ? supplierById(state, existingId) : undefined;
	if (existingId && !existing) return { ok: false, error: 'That supplier no longer exists.' };
	const name = cleanText(input.name);
	if (!name) return { ok: false, error: 'Supplier name is required.' };
	if (!cleanText(input.categories)) return { ok: false, error: 'List what this supplier carries (e.g. Feeds, Vet Supplies).' };
	if (!Number.isFinite(input.onTime) || input.onTime < 0 || input.onTime > 100) return { ok: false, error: 'On-time delivery must be between 0 and 100%.' };
	if (state.suppliers.some((s) => s.id !== existing?.id && s.name.toLowerCase() === name.toLowerCase())) {
		return { ok: false, error: `A supplier named “${name}” already exists.` };
	}
	const next: Supplier = {
		id: existing?.id ?? makeId('s'),
		name,
		contact: cleanText(input.contact),
		phone: cleanText(input.phone),
		categories: cleanText(input.categories),
		terms: cleanText(input.terms) || 'COD',
		onTime: Math.round(input.onTime),
	};
	if (existing) {
		state.suppliers = state.suppliers.map((s) => (s.id === existing.id ? next : s));
	} else {
		state.suppliers.push(next);
	}
	saveState(state);
	return { ok: true, data: { supplier: next } };
}

export function deleteSupplier(state: AppState, supplierId: string): Result {
	const s = supplierById(state, supplierId);
	if (!s) return { ok: false, error: 'That supplier no longer exists.' };
	const po = state.purchaseOrders.find((p) => p.supplierId === supplierId);
	if (po) return { ok: false, error: `${s.name} has purchase order history (${po.id}). Keep the supplier for audit history.` };
	state.suppliers = state.suppliers.filter((x) => x.id !== supplierId);
	saveState(state);
	return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Derived values                                                      */
/* ------------------------------------------------------------------ */

export function productById(state: AppState, id: string): Product | undefined {
	return state.products.find((p) => p.id === id);
}

export function customerById(state: AppState, id: string | null | undefined): Customer | undefined {
	return state.customers.find((c) => c.id === id);
}

export function supplierById(state: AppState, id: string): Supplier | undefined {
	return state.suppliers.find((s) => s.id === id);
}

export function totalKg(p: Product): number {
	return p.kind === 'dual' ? round2(p.sacks * p.sackKg + p.looseKg) : 0;
}

export function stockUnits(p: Product): number {
	return p.kind === 'dual' ? totalKg(p) : p.stock;
}

export function kgCost(p: Product): number {
	return p.costSack / p.sackKg;
}

export function stockValue(p: Product): number {
	return p.kind === 'dual' ? p.sacks * p.costSack + p.looseKg * kgCost(p) : p.stock * p.cost;
}

export function totalStockValue(state: AppState): number {
	return state.products.reduce((sum, p) => sum + stockValue(p), 0);
}

export function isLowStock(p: Product): boolean {
	return stockUnits(p) < p.reorderPoint;
}

export function lowStockProducts(state: AppState): Product[] {
	return state.products.filter(isLowStock);
}

/** 0–100 health bar. Full marks at 2× the reorder point. */
export function stockHealth(p: Product): number {
	return Math.max(4, Math.min(100, Math.round((stockUnits(p) / (p.reorderPoint * 2)) * 100)));
}

export function unitPrice(p: Product, variant: Variant): number {
	if (variant === 'sack') return p.priceSack;
	if (variant === 'kilo') return p.priceKilo;
	return p.price;
}

export function unitCost(p: Product, variant: Variant): number {
	if (variant === 'sack') return p.costSack;
	if (variant === 'kilo') return kgCost(p);
	return p.cost;
}

export function variantLabel(p: Product, variant: Variant): string {
	if (variant === 'sack') return 'sack';
	if (variant === 'kilo') return 'kg';
	return p.unitLabel;
}

export interface ExpiryInfo {
	days: number;
	label: string;
	tone: 'danger' | 'warn' | 'neutral';
}

export function expiryInfo(expiry: string, today: string): ExpiryInfo {
	const days = dayDiff(today, expiry);
	if (days < 0) return { days, label: `Expired ${Math.abs(days)}d ago`, tone: 'danger' };
	if (days === 0) return { days, label: 'Expires today', tone: 'danger' };
	if (days <= 30) return { days, label: `${days} days left`, tone: 'danger' };
	if (days <= 60) return { days, label: `${days} days left`, tone: 'warn' };
	return { days, label: `${days} days left`, tone: 'neutral' };
}

export interface BatchView {
	product: Product;
	batch: Batch;
	days: number;
	label: string;
	tone: ExpiryInfo['tone'];
	isFefo: boolean;
}

export function allBatches(state: AppState): BatchView[] {
	const rows: BatchView[] = [];
	for (const p of state.products) {
		const sorted = [...p.batches].sort((a, b) => a.expiry.localeCompare(b.expiry));
		sorted.forEach((batch, idx) => {
			const info = expiryInfo(batch.expiry, state.demoDate);
			if (batch.qty <= 0) return;
			rows.push({ product: p, batch, days: info.days, label: info.label, tone: info.tone, isFefo: idx === 0 });
		});
	}
	return rows.sort((a, b) => a.batch.expiry.localeCompare(b.batch.expiry));
}

export function expiringBatches(state: AppState, maxDays = 30): BatchView[] {
	return allBatches(state).filter((b) => b.days >= 0 && b.days <= maxDays);
}

/* --------------------------- Credit / AR --------------------------- */

export function invoiceBalance(inv: Invoice): number {
	return round2(Math.max(0, inv.amount - inv.paid));
}

export function customerBalance(state: AppState, customerId: string): number {
	return round2(state.invoices.filter((i) => i.customerId === customerId).reduce((sum, i) => sum + invoiceBalance(i), 0));
}

export function customerCredit(state: AppState, customerId: string): { limit: number; balance: number; available: number; usedPct: number } {
	const c = customerById(state, customerId);
	const limit = c?.limit ?? 0;
	const balance = customerBalance(state, customerId);
	return { limit, balance, available: round2(limit - balance), usedPct: limit ? Math.min(100, Math.round((balance / limit) * 100)) : 0 };
}

export function overdueDays(inv: Invoice, today: string): number {
	return Math.max(0, dayDiff(inv.dueDate, today));
}

export type AgingBucket = 'current' | '1-15' | '16-30' | '31+';

export function agingBucket(inv: Invoice, today: string): AgingBucket {
	const od = overdueDays(inv, today);
	if (od <= 0) return 'current';
	if (od <= 15) return '1-15';
	if (od <= 30) return '16-30';
	return '31+';
}

export function agingSummary(state: AppState): Record<AgingBucket | 'total', number> {
	const out: Record<AgingBucket | 'total', number> = { current: 0, '1-15': 0, '16-30': 0, '31+': 0, total: 0 };
	for (const inv of state.invoices) {
		const bal = invoiceBalance(inv);
		if (bal <= 0) continue;
		out[agingBucket(inv, state.demoDate)] += bal;
		out.total += bal;
	}
	return out;
}

export function outstandingInvoices(state: AppState, customerId: string): Invoice[] {
	return state.invoices
		.filter((i) => i.customerId === customerId && invoiceBalance(i) > 0)
		.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function overdueCustomers(state: AppState): Customer[] {
	return state.customers.filter((c) =>
		state.invoices.some((i) => i.customerId === c.id && invoiceBalance(i) > 0 && overdueDays(i, state.demoDate) > 0),
	);
}

/* --------------------------- Cash / Sales --------------------------- */

export function todaySales(state: AppState): Sale[] {
	return state.sales.filter((s) => s.at.slice(0, 10) === state.demoDate).sort((a, b) => b.at.localeCompare(a.at));
}

export function saleProfit(s: Sale): number {
	return round2(s.items.reduce((sum, i) => sum + (i.unitPrice - i.unitCost) * i.qty, 0));
}

export function salesSummary(_state: AppState, sales: Sale[]): { total: number; profit: number; count: number; cash: number; gcash: number; utang: number } {
	const total = round2(sales.reduce((s, x) => s + x.total, 0));
	const profit = round2(sales.reduce((s, x) => s + saleProfit(x), 0));
	const cashSales = round2(sales.reduce((s, x) => s + x.cash, 0));
	const gcash = round2(sales.reduce((s, x) => s + x.gcash, 0));
	const utang = round2(sales.filter((s) => s.paymentMethod === 'utang').reduce((s, x) => s + x.total, 0));
	return { total, profit, count: sales.length, cash: cashSales, gcash, utang };
}

export function weekSeries(state: AppState): DayPoint[] {
	const t = salesSummary(state, todaySales(state));
	const byDate = new Map(state.history.map((h) => [h.date, h]));
	const points: DayPoint[] = [];
	for (let i = 6; i >= 1; i--) {
		const date = addDays(state.demoDate, -i);
		const h = byDate.get(date);
		points.push({ date, sales: h?.sales ?? 0, profit: h?.profit ?? 0 });
	}
	points.push({ date: state.demoDate, sales: t.total, profit: t.profit });
	return points;
}

export interface CashBreakdown {
	opening: number;
	cashSales: number;
	collections: number;
	payouts: { label: string; amount: number }[];
	payoutTotal: number;
	expected: number;
}

export function expectedCash(state: AppState): CashBreakdown {
	const t = salesSummary(state, todaySales(state));
	const collections = round2(
		state.payments
			.filter((p) => p.date.slice(0, 10) === state.demoDate && p.method === 'cash')
			.reduce((sum, p) => sum + p.amount, 0),
	);
	const payouts = state.cashMovements
		.filter((m) => m.date.slice(0, 10) === state.demoDate)
		.map((m) => ({ label: m.label, amount: m.amount }));
	const payoutTotal = round2(payouts.reduce((sum, m) => sum + m.amount, 0));
	return {
		opening: state.openingFloat,
		cashSales: t.cash,
		collections,
		payouts,
		payoutTotal,
		expected: round2(state.openingFloat + t.cash + collections + payoutTotal),
	};
}

/* ------------------------------------------------------------------ */
/* Stock movement primitives                                           */
/* ------------------------------------------------------------------ */

function takeFromBatches(p: Product, qty: number): void {
	let remaining = qty;
	const sorted = [...p.batches].sort((a, b) => a.expiry.localeCompare(b.expiry));
	for (const batch of sorted) {
		if (remaining <= 0) break;
		const take = Math.min(batch.qty, remaining);
		batch.qty = round2(batch.qty - take);
		remaining = round2(remaining - take);
	}
	p.batches = p.batches.filter((b) => b.qty > 0.0001);
}

function openSacks(p: Product, count: number): void {
	if (count <= 0) return;
	takeFromBatches(p, count);
	p.sacks = Math.max(0, p.sacks - count);
	p.looseKg = round2(p.looseKg + count * p.sackKg);
}

function summarizeSale(items: SaleItem[]): string {
	const shown = items.slice(0, 2).map((i) => `${i.qty}× ${i.name.replace(/ Farmwell | AgriVet /g, ' ').replace(/ \d+ kg$/, '')}`);
	return shown.join(', ') + (items.length > 2 ? ` +${items.length - 2} more` : '');
}

function nextInvoiceId(state: AppState, date: string): string {
	return `INV-${yymm(date)}-${String(state.counters.invoice++).padStart(3, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Public mutations                                                    */
/* ------------------------------------------------------------------ */

export function createSale(state: AppState, input: SaleInput): Result<{ sale: Sale; invoice?: Invoice }> {
	if (!input.items.length) return { ok: false, error: 'Add at least one item to the order.' };

	const customer = customerById(state, input.customerId);
	if (input.paymentMethod === 'utang' && !customer) return { ok: false, error: 'Select a farm customer before charging to utang.' };

	// Aggregate quantities per product so mixed sack + kilo lines are validated together.
	const grouped = new Map<string, { sack: number; kilo: number; unit: number }>();
	for (const line of input.items) {
		const p = productById(state, line.productId);
		if (!p) return { ok: false, error: 'One of the items is no longer available.' };
		if (!(line.qty > 0)) return { ok: false, error: `Enter a quantity greater than zero for ${p.shortName}.` };
		const g = grouped.get(p.id) ?? { sack: 0, kilo: 0, unit: 0 };
		g[line.variant] += line.qty;
		grouped.set(p.id, g);
	}

	for (const [id, g] of grouped) {
		const p = productById(state, id)!;
		if (p.kind === 'dual') {
			if (g.sack > p.sacks) return { ok: false, error: `Only ${p.sacks} whole sack${p.sacks === 1 ? '' : 's'} of ${p.shortName} left.` };
			const needOpen = Math.max(0, Math.ceil((g.kilo - p.looseKg - 0.0001) / p.sackKg));
			if (needOpen > p.sacks - g.sack) {
				return { ok: false, error: `Not enough ${p.shortName}. ${fmtKg(totalKg(p))} on hand, ${fmtKg(g.sack * p.sackKg + g.kilo)} requested.` };
			}
		} else if (g.unit > p.stock) {
			return { ok: false, error: `Only ${p.stock} ${p.unitLabel}${p.stock === 1 ? '' : 's'} of ${p.shortName} left in stock.` };
		}
	}

	const items: SaleItem[] = input.items.map((line) => {
		const p = productById(state, line.productId)!;
		const price = unitPrice(p, line.variant);
		return {
			productId: p.id, name: p.name, variant: line.variant, qty: line.qty, unitLabel: variantLabel(p, line.variant),
			unitPrice: price, unitCost: round2(unitCost(p, line.variant)), lineTotal: round2(price * line.qty),
		};
	});
	const total = round2(items.reduce((sum, i) => sum + i.lineTotal, 0));

	// Payment validation
	let cash = 0;
	let gcash = 0;
	let cashReceived = 0;
	let reference = input.reference?.trim() || undefined;
	if (input.paymentMethod === 'cash') {
		cashReceived = round2(input.cashReceived ?? 0);
		if (cashReceived + 0.001 < total) return { ok: false, error: `Cash received is short by ${peso(total - cashReceived, true)}.` };
		cash = total;
	} else if (input.paymentMethod === 'gcash') {
		gcash = total;
	} else if (input.paymentMethod === 'split') {
		const cashPart = round2(input.cashAmount ?? 0);
		if (cashPart <= 0) return { ok: false, error: 'Enter the cash portion for a split payment.' };
		if (cashPart + 0.001 >= total) return { ok: false, error: 'Cash portion must be less than the total for a split payment.' };
		cash = cashPart;
		gcash = round2(total - cashPart);
		reference = reference || `SPLIT-${Date.now().toString().slice(-6)}`;
	} else {
		if (!customer) return { ok: false, error: 'Select a farm customer before charging to utang.' };
		const credit = customerCredit(state, customer.id);
		if (total > credit.available + 0.001) {
			return { ok: false, error: `${customer.name} is over the credit limit by ${peso(total - credit.available)}. Collect a payment first or choose another payment method.` };
		}
	}

	// Deduct stock and open sacks where tingi needs more loose stock than is on hand.
	for (const [id, g] of grouped) {
		const p = productById(state, id)!;
		if (p.kind === 'dual') {
			if (g.sack > 0) {
				takeFromBatches(p, g.sack);
				p.sacks = round2(p.sacks - g.sack);
			}
			if (g.kilo > 0) {
				const needOpen = Math.max(0, Math.ceil((g.kilo - p.looseKg - 0.0001) / p.sackKg));
				if (needOpen > 0) {
					openSacks(p, needOpen);
					state.breakdowns.unshift({
						id: `BRK-${String(state.counters.breakdown++).padStart(3, '0')}`, productId: p.id, sacks: needOpen, kgAdded: needOpen * p.sackKg,
						reason: 'Auto-break at counter (tingi sale)', by: state.settings.cashier, at: nowStamp(state),
					});
				}
				p.looseKg = round2(Math.max(0, p.looseKg - g.kilo));
			}
		} else if (g.unit > 0) {
			p.stock = round2(p.stock - g.unit);
			takeFromBatches(p, g.unit);
		}
	}

	const sale: Sale = {
		id: `SI-${state.counters.sale++}`,
		at: nowStamp(state),
		customerId: customer?.id ?? null,
		customerName: customer?.name ?? 'Walk-in customer',
		items, total, paymentMethod: input.paymentMethod, cash, gcash, cashReceived,
		change: input.paymentMethod === 'cash' ? round2(Math.max(0, cashReceived - total)) : 0,
		reference, cashier: state.settings.cashier,
	};
	state.sales.push(sale);

	let invoice: Invoice | undefined;
	if (input.paymentMethod === 'utang' && customer) {
		invoice = {
			id: nextInvoiceId(state, state.demoDate), customerId: customer.id, date: state.demoDate, dueDate: addDays(state.demoDate, customer.terms),
			amount: total, paid: 0, summary: summarizeSale(items), source: sale.id,
		};
		state.invoices.push(invoice);
	}

	saveState(state);
	return { ok: true, data: { sale, invoice } };
}

export function breakSacks(state: AppState, productId: string, qty: number, reason: string): Result<Breakdown> {
	const p = productById(state, productId);
	if (!p || p.kind !== 'dual') return { ok: false, error: 'Only feed sacks can be broken down into kilos.' };
	if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: 'Enter at least one whole sack.' };
	if (qty > p.sacks) return { ok: false, error: `Only ${p.sacks} whole sacks of ${p.shortName} are available.` };
	openSacks(p, qty);
	const log: Breakdown = {
		id: `BRK-${String(state.counters.breakdown++).padStart(3, '0')}`, productId: p.id, sacks: qty, kgAdded: qty * p.sackKg,
		reason: reason.trim() || 'Tingi repack', by: state.settings.cashier, at: nowStamp(state),
	};
	state.breakdowns.unshift(log);
	saveState(state);
	return { ok: true, data: log };
}

export function recordPayment(
	state: AppState,
	input: { customerId: string; amount: number; method: 'cash' | 'gcash' | 'bank'; reference?: string; note?: string },
): Result<{ payment: Payment }> {
	const customer = customerById(state, input.customerId);
	if (!customer) return { ok: false, error: 'Select a farm account first.' };
	const balance = customerBalance(state, customer.id);
	if (!(input.amount > 0)) return { ok: false, error: 'Enter a payment amount greater than zero.' };
	if (input.amount > balance + 0.001) return { ok: false, error: `Payment is more than the outstanding balance of ${peso(balance)}.` };

	let remaining = round2(input.amount);
	const allocations: { invoiceId: string; amount: number }[] = [];
	for (const inv of outstandingInvoices(state, customer.id)) {
		if (remaining <= 0.004) break;
		const bal = invoiceBalance(inv);
		const apply = Math.min(bal, remaining);
		inv.paid = round2(inv.paid + apply);
		remaining = round2(remaining - apply);
		allocations.push({ invoiceId: inv.id, amount: apply });
	}
	const payment: Payment = {
		id: `PAY-${yymm(state.demoDate)}-${String(state.counters.payment++).padStart(2, '0')}`,
		customerId: customer.id, date: nowStamp(state), amount: round2(input.amount), method: input.method,
		reference: input.reference?.trim() || undefined, note: input.note?.trim() || undefined, allocations,
	};
	state.payments.push(payment);
	saveState(state);
	return { ok: true, data: { payment } };
}

export function createPurchaseOrder(
	state: AppState,
	input: { supplierId: string; expectedDate: string; lines: { productId: string; qty: number; unitCost: number }[]; notes?: string },
): Result<{ po: PurchaseOrder }> {
	const supplier = supplierById(state, input.supplierId);
	if (!supplier) return { ok: false, error: 'Choose a supplier.' };
	if (!input.lines.length) return { ok: false, error: 'Add at least one item to the purchase order.' };
	if (!input.expectedDate) return { ok: false, error: 'Choose an expected delivery date.' };
	for (const line of input.lines) {
		if (!productById(state, line.productId)) return { ok: false, error: 'A line item is missing a product.' };
		if (!Number.isInteger(line.qty) || line.qty < 1) return { ok: false, error: 'Order quantities must be whole numbers.' };
		if (!(line.unitCost > 0)) return { ok: false, error: 'Enter a unit cost greater than zero.' };
	}
	const id = `PO-${yymm(state.demoDate)}-${String(state.counters.po++).padStart(2, '0')}`;
	const lines: PoLine[] = input.lines.map((line, idx) => {
		const p = productById(state, line.productId)!;
		const shelfDays = p.category === 'Feeds' ? 150 : p.category === 'Vet Supplies' ? 240 : 720;
		return {
			productId: p.id, qty: line.qty, unitCost: round2(line.unitCost),
			lot: `${p.brand.slice(0, 2).toUpperCase()}-${yymm(state.demoDate)}-${String(idx + 1).padStart(2, '0')}${state.counters.po}`,
			expiry: addDays(state.demoDate, shelfDays),
		};
	});
	const po: PurchaseOrder = {
		id, supplierId: supplier.id, createdAt: nowStamp(state), expectedDate: input.expectedDate, status: 'Scheduled', lines, notes: input.notes?.trim() || undefined,
	};
	state.purchaseOrders.push(po);
	saveState(state);
	return { ok: true, data: { po } };
}

export function markPoInTransit(state: AppState, poId: string): Result<{ po: PurchaseOrder }> {
	const po = state.purchaseOrders.find((x) => x.id === poId);
	if (!po) return { ok: false, error: 'Purchase order not found.' };
	if (po.status !== 'Scheduled') return { ok: false, error: 'Only scheduled purchase orders can be marked in transit.' };
	po.status = 'In transit';
	saveState(state);
	return { ok: true, data: { po } };
}

export function receivePurchaseOrder(
	state: AppState,
	poId: string,
	input: { invoiceNo: string; notes?: string; lines: { productId: string; good: number; damaged: number; unitCost: number }[] },
): Result<{ po: PurchaseOrder }> {
	const po = state.purchaseOrders.find((x) => x.id === poId);
	if (!po) return { ok: false, error: 'Purchase order not found.' };
	if (po.status === 'Received') return { ok: false, error: 'This purchase order has already been received.' };
	if (!input.invoiceNo.trim()) return { ok: false, error: 'Enter the supplier invoice or delivery receipt number.' };
	let totalGood = 0;
	for (const receipt of input.lines) {
		const line = po.lines.find((l) => l.productId === receipt.productId);
		if (!line) return { ok: false, error: 'Received line does not match this purchase order.' };
		if (!Number.isInteger(receipt.good) || receipt.good < 0) return { ok: false, error: 'Good quantity must be a whole number.' };
		if (!Number.isInteger(receipt.damaged) || receipt.damaged < 0) return { ok: false, error: 'Damaged quantity must be a whole number.' };
		if (receipt.good + receipt.damaged > line.qty) return { ok: false, error: 'Good + damaged cannot be more than the ordered quantity.' };
		if (!(receipt.unitCost > 0)) return { ok: false, error: 'Actual unit cost must be greater than zero.' };
		totalGood += receipt.good + receipt.damaged;
	}
	if (totalGood === 0) return { ok: false, error: 'Record at least one received or rejected item.' };

	let receivedValue = 0;
	for (const receipt of input.lines) {
		const line = po.lines.find((l) => l.productId === receipt.productId)!;
		const p = productById(state, line.productId)!;
		const actualCost = round2(receipt.unitCost);
		line.receivedGood = receipt.good;
		line.receivedDamaged = receipt.damaged;
		line.unitCost = actualCost;
		if (receipt.good > 0) {
			line.lot = line.lot || `${p.brand.slice(0, 2).toUpperCase()}-${yymm(state.demoDate)}`;
			line.expiry = line.expiry || addDays(state.demoDate, 180);
			if (p.kind === 'dual') p.sacks = round2(p.sacks + receipt.good);
			else p.stock = round2(p.stock + receipt.good);
			p.batches.push({ id: `b-${p.id}-${Date.now()}-${receipt.productId}`, lot: line.lot, expiry: line.expiry, qty: receipt.good });
		}
		if (p.kind === 'dual') p.costSack = actualCost;
		else p.cost = actualCost;
		receivedValue += round2(receipt.good * actualCost);
	}
	po.status = 'Received';
	po.invoiceNo = input.invoiceNo.trim();
	po.receivedDate = state.demoDate;
	po.receivedValue = round2(receivedValue);
	po.notes = input.notes?.trim() || po.notes;
	saveState(state);
	return { ok: true, data: { po } };
}

function deliveryNeeds(state: AppState, items: DeliveryItem[]): { productId: string; qty: number; name: string; available: number; unitLabel: string }[] {
	return items.map((item) => {
		const p = productById(state, item.productId)!;
		const available = p.kind === 'dual' ? p.sacks : p.stock;
		return { productId: p.id, qty: item.qty, name: p.shortName, available, unitLabel: p.kind === 'dual' ? 'sack' : p.unitLabel };
	});
}

function deliveryTotal(state: AppState, items: DeliveryItem[]): number {
	return round2(items.reduce((sum, item) => {
		const p = productById(state, item.productId)!;
		return sum + (p.kind === 'dual' ? p.priceSack : p.price) * item.qty;
	}, 0));
}

function stockProblems(state: AppState, items: DeliveryItem[]): string | null {
	for (const need of deliveryNeeds(state, items)) {
		if (need.qty > need.available) {
			return `Only ${need.available} ${need.unitLabel}${need.available === 1 ? '' : 's'} of ${need.name} on hand — ${need.qty} needed for this delivery.`;
		}
	}
	return null;
}

export function createDelivery(
	state: AppState,
	input: { customerId: string; date: string; window: string; items: DeliveryItem[]; driver: string; vehicle: string; route?: string; payment: DeliveryPayment; note?: string },
): Result<{ delivery: Delivery }> {
	const customer = customerById(state, input.customerId);
	if (!customer) return { ok: false, error: 'Choose a farm customer.' };
	if (!input.items.length) return { ok: false, error: 'Add at least one item to deliver.' };
	for (const item of input.items) {
		if (!productById(state, item.productId)) return { ok: false, error: 'A delivery item is missing a product.' };
		if (!Number.isInteger(item.qty) || item.qty < 1) return { ok: false, error: 'Delivery quantities must be whole numbers.' };
	}
	if (!input.driver.trim()) return { ok: false, error: 'Assign a driver.' };
	if (!input.vehicle.trim()) return { ok: false, error: 'Assign a vehicle.' };
	if (!input.window.trim()) return { ok: false, error: 'Set a delivery time window.' };
	const total = deliveryTotal(state, input.items);
	if (input.payment === 'Charge to account') {
		const credit = customerCredit(state, customer.id);
		if (total > credit.available + 0.001) {
			return { ok: false, error: `${customer.name} has only ${peso(credit.available)} available credit. This ${peso(total)} delivery would go over the limit.` };
		}
	}
	const stockError = stockProblems(state, input.items);
	if (stockError) return { ok: false, error: stockError };

	const delivery: Delivery = {
		id: `DR-${yymm(state.demoDate)}-${String(state.counters.delivery++).padStart(2, '0')}`,
		customerId: customer.id, date: input.date, window: input.window.trim(), status: 'Scheduled',
		items: input.items.map((i) => {
			const p = productById(state, i.productId);
			return {
				...i,
				name: p?.shortName,
				unit: p ? (p.kind === 'dual' ? 'sack' : p.unitLabel) : undefined,
				unitPrice: p ? (p.kind === 'dual' ? p.priceSack : p.price) : undefined,
			};
		}),
		driver: input.driver.trim(), vehicle: input.vehicle.trim(), route: input.route?.trim() || `${state.settings.location} → ${customer.address}`,
		payment: input.payment, total, note: input.note?.trim() || undefined,
	};
	state.deliveries.push(delivery);
	saveState(state);
	return { ok: true, data: { delivery } };
}

export function dispatchDelivery(state: AppState, deliveryId: string): Result<{ delivery: Delivery }> {
	const d = state.deliveries.find((x) => x.id === deliveryId);
	if (!d) return { ok: false, error: 'Delivery not found.' };
	if (d.status !== 'Scheduled') return { ok: false, error: 'Only scheduled deliveries can be dispatched.' };
	const stockError = stockProblems(state, d.items);
	if (stockError) return { ok: false, error: stockError };
	d.status = 'Out for delivery';
	d.dispatchedAt = nowStamp(state);
	saveState(state);
	return { ok: true, data: { delivery: d } };
}

export function completeDelivery(
	state: AppState,
	deliveryId: string,
	input: { receivedBy: string; note?: string; collected?: number; reference?: string },
): Result<{ delivery: Delivery; invoice?: Invoice; overLimitBy?: number }> {
	const d = state.deliveries.find((x) => x.id === deliveryId);
	if (!d) return { ok: false, error: 'Delivery not found.' };
	if (d.status !== 'Out for delivery') return { ok: false, error: 'Start the trip first, then record proof of delivery.' };
	if (!input.receivedBy.trim()) return { ok: false, error: 'Record who received the delivery.' };
	const stockError = stockProblems(state, d.items);
	if (stockError) return { ok: false, error: stockError + ' Adjust stock before completing this delivery.' };

	for (const item of d.items) {
		const p = productById(state, item.productId)!;
		if (p.kind === 'dual') {
			takeFromBatches(p, item.qty);
			p.sacks = round2(p.sacks - item.qty);
		} else {
			p.stock = round2(p.stock - item.qty);
			takeFromBatches(p, item.qty);
		}
	}

	d.status = 'Delivered';
	d.deliveredAt = nowStamp(state);
	d.receivedBy = input.receivedBy.trim();
	d.podNote = input.note?.trim() || undefined;
	d.reference = input.reference?.trim() || d.reference;

	let invoice: Invoice | undefined;
	let overLimitBy: number | undefined;
	if (d.payment === 'COD') {
		d.collected = round2(input.collected ?? d.total);
	}
	if (d.payment === 'Charge to account' && !d.invoiceId) {
		const customer = customerById(state, d.customerId)!;
		const credit = customerCredit(state, d.customerId);
		if (d.total > credit.available) overLimitBy = round2(d.total - credit.available);
		const lines = d.items.map((i) => {
			const p = productById(state, i.productId)!;
			return `${i.qty}× ${p.shortName}`;
		});
		invoice = {
			id: nextInvoiceId(state, state.demoDate), customerId: d.customerId, date: state.demoDate, dueDate: addDays(state.demoDate, customer.terms),
			amount: d.total, paid: 0, summary: lines.join(', '), source: d.id,
		};
		state.invoices.push(invoice);
		d.invoiceId = invoice.id;
	}
	saveState(state);
	return { ok: true, data: { delivery: d, invoice, overLimitBy } };
}

export function reconcileDrawer(state: AppState, counted: number): Result<EodCount> {
	if (!Number.isFinite(counted) || counted < 0) return { ok: false, error: 'Enter the actual cash counted in the drawer.' };
	const cash = expectedCash(state);
	state.eod = {
		counted: round2(counted),
		expectedAtCount: cash.expected,
		reconciledAt: nowStamp(state),
	};
	saveState(state);
	return { ok: true, data: state.eod };
}

export function deliveryItemsSummary(state: AppState, items: DeliveryItem[]): string {
	return items.map((i) => {
		const p = productById(state, i.productId);
		return `${i.qty}× ${p?.shortName ?? i.name ?? 'Item'}`;
	}).join(', ');
}

export function deliveryTotalValue(state: AppState, items: DeliveryItem[]): number {
	return deliveryTotal(state, items);
}
