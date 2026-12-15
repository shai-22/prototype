export type StockUnit = 'kg' | 'L' | 'pcs';
export type RecipeUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';
export type Unit = StockUnit | RecipeUnit;

export type IngredientCategory = 'Produce' | 'Protein' | 'Dairy & eggs' | 'Pantry';

export interface Ingredient {
	id: string;
	name: string;
	category: IngredientCategory;
	unit: StockUnit;
	/** Default opening stock when the demo database is first created. */
	openingStock: number;
	par: number;
	costPerUnit: number;
	supplier: string;
}

export interface RecipeLine {
	ingredientId: string;
	amount: number;
	unit: RecipeUnit;
}

export type DishCategory = 'mains' | 'bowls' | 'sides' | 'desserts';

export interface Dish {
	id: string;
	name: string;
	shortName?: string;
	category: DishCategory;
	description: string;
	price: number;
	image: string;
	tags: string[];
	popular: number;
	badge?: string;
	recipe: RecipeLine[];
	method: string[];
	prepNote: string;
}

export interface PackageItem {
	dishId: string;
	servingsPerGuest: number;
}

export interface MenuPackage {
	id: string;
	name: string;
	tagline: string;
	description: string;
	pricePerGuest: number;
	minGuests: number;
	image: string;
	badge?: string;
	includes: PackageItem[];
}

export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';

export interface OrderItem {
	id: string;
	dishId: string;
	servings: number;
	sourcePackageId?: string;
	sourcePackageName?: string;
}

export interface OrderEvent {
	date: string; // YYYY-MM-DD
	time: string; // HH:MM (24h)
	fulfillment: 'delivery' | 'pickup';
	address: string;
	notes: string;
}

export interface OrderCustomer {
	name: string;
	email: string;
	phone: string;
}

export interface OrderStatusEvent {
	status: OrderStatus;
	at: string;
}

export interface Order {
	id: string;
	ref: string;
	customer: OrderCustomer;
	event: OrderEvent;
	items: OrderItem[];
	status: OrderStatus;
	source: 'storefront' | 'admin';
	createdAt: string;
	updatedAt: string;
	completedAt?: string;
	statusHistory: OrderStatusEvent[];
}

export interface StockLogEntry {
	id: string;
	at: string;
	ingredientId: string;
	delta: number;
	unit: StockUnit;
	quantityAfter: number;
	kind: 'restock' | 'adjustment' | 'order';
	note: string;
	orderRef?: string;
}

export interface DbShape {
	version: number;
	revision: number;
	nextOrderNumber: number;
	createdAt: string;
	stock: Record<string, number>;
	orders: Order[];
	stockLog: StockLogEntry[];
}

/* ---------- Public / storefront payloads ---------- */

export interface PublicDish {
	id: string;
	name: string;
	category: DishCategory;
	description: string;
	price: number;
	image: string;
	tags: string[];
	popular: number;
	badge?: string;
	method: string[];
	keyIngredients: string[];
	allergens: string[];
}

export interface PublicPackage {
	id: string;
	name: string;
	tagline: string;
	description: string;
	pricePerGuest: number;
	minGuests: number;
	image: string;
	badge?: string;
	includes: { dishId: string; name: string; servingsPerGuest: number }[];
}

export interface StorefrontState {
	dishes: PublicDish[];
	packages: PublicPackage[];
	categories: { id: DishCategory; label: string }[];
}

/* ---------- Admin derived payloads ---------- */

export type DemandStatus = 'short' | 'covered';

export interface InventoryRow {
	ingredientId: string;
	name: string;
	category: IngredientCategory;
	unit: StockUnit;
	supplier: string;
	stock: number;
	par: number;
	required: number;
	shortfall: number;
	surplus: number;
	coverage: number; // 0..1 (or above)
	status: DemandStatus;
	belowPar: boolean;
	costPerUnit: number;
	shortfallCost: number;
	stockValue: number;
}

export interface ShoppingItem {
	ingredientId: string;
	name: string;
	category: IngredientCategory;
	unit: StockUnit;
	supplier: string;
	required: number;
	stock: number;
	shortfall: number;
	costPerUnit: number;
	estimatedCost: number;
}

export interface ShoppingGroup {
	supplier: string;
	items: ShoppingItem[];
	total: number;
}

export interface PrepOrderRef {
	orderId: string;
	ref: string;
	customer: string;
	servings: number;
	date: string;
	time: string;
	fulfillment: 'delivery' | 'pickup';
	status: OrderStatus;
	sourcePackageName?: string;
}

export interface PrepDish {
	dishId: string;
	name: string;
	category: DishCategory;
	image: string;
	totalServings: number;
	orders: PrepOrderRef[];
}

export interface RecipeScaledLine {
	ingredientId: string;
	ingredientName: string;
	perServing: number;
	perServingUnit: RecipeUnit;
	scaledDisplay: number;
	scaledDisplayUnit: Unit;
	scaledStockQty: number;
	stockUnit: StockUnit;
	onHand: number;
}

export interface RecipeScaled {
	dishId: string;
	activeServings: number;
	orders: PrepOrderRef[];
	lines: RecipeScaledLine[];
}

export interface DemandSummary {
	activeOrders: Order[];
	activeOrderCount: number;
	servingsOnOrder: number;
	inventory: InventoryRow[];
	shopping: {
		items: ShoppingItem[];
		groups: ShoppingGroup[];
		total: number;
		count: number;
	};
	prep: PrepDish[];
	recipes: RecipeScaled[];
	stats: {
		newOrders: number;
		openOrders: number;
		shortfallCount: number;
		shortfallCost: number;
		belowParCount: number;
		lowCoverageCount: number;
		nextEvent?: { orderId: string; ref: string; customer: string; date: string; time: string };
		stockValue: number;
		committedValue: number;
	};
}

export interface AdminState {
	revision: number;
	syncedAt: string;
	ingredients: Ingredient[];
	dishes: Dish[];
	packages: MenuPackage[];
	categories: { id: DishCategory; label: string }[];
	orders: Order[];
	stock: Record<string, number>;
	stockLog: StockLogEntry[];
	derived: DemandSummary;
}
