import fs from 'node:fs';
import path from 'node:path';
import {
	CATEGORIES,
	CATEGORY_LABELS,
	DISHES,
	INGREDIENTS,
	INGREDIENT_MAP,
	PACKAGES,
} from '../data/catalog';
import { buildDerived } from './engine';
import { createSeedDb } from './seed';
import type {
	AdminState,
	DbShape,
	Dish,
	PublicDish,
	PublicPackage,
	StorefrontState,
} from './types';

const DATA_DIR = process.env.MISE_DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const ALLERGENS: Record<string, string[]> = {
	'miso-salmon': ['Fish', 'Soy', 'Sesame'],
	'herb-chicken': [],
	'short-rib': ['Sulfites'],
	'grain-bowl': ['Gluten', 'Dairy'],
	'little-gem': ['Gluten', 'Dairy', 'Fish'],
	'whipped-feta': ['Dairy'],
	'miso-mushrooms': ['Dairy', 'Soy'],
	'charred-orzo': ['Gluten', 'Dairy'],
	'chocolate-cake': ['Gluten', 'Dairy', 'Egg'],
	'pot-de-creme': ['Dairy', 'Egg'],
};

function freshDb(): DbShape {
	const db = createSeedDb();
	db.stock = Object.fromEntries(INGREDIENTS.map((ingredient) => [ingredient.id, ingredient.openingStock]));
	return db;
}

function persist(db: DbShape): void {
	fs.mkdirSync(DATA_DIR, { recursive: true });
	const payload = JSON.stringify(db, null, 2);
	const tmp = `${DB_FILE}.tmp`;
	fs.writeFileSync(tmp, payload, 'utf8');
	try {
		fs.renameSync(tmp, DB_FILE);
	} catch {
		// Windows can refuse a rename over an open file handle; fall back to a direct write.
		fs.writeFileSync(DB_FILE, payload, 'utf8');
		try {
			fs.unlinkSync(tmp);
		} catch {
			/* ignore */
		}
	}
}

let cached: DbShape | null = null;
let cachedMtime = 0;

export function loadDb(): DbShape {
	if (!fs.existsSync(DB_FILE)) {
		const db = freshDb();
		persist(db);
		cached = db;
		cachedMtime = fs.statSync(DB_FILE).mtimeMs;
		return db;
	}
	const mtime = fs.statSync(DB_FILE).mtimeMs;
	if (cached && cachedMtime === mtime) return cached;

	let db: DbShape;
	try {
		db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as DbShape;
		if (!db || db.version !== 1 || !Array.isArray(db.orders) || typeof db.stock !== 'object') {
			throw new Error('Unrecognised database shape');
		}
	} catch (error) {
		console.error('[mise] Could not read data/db.json — reseeding.', error);
		db = freshDb();
		persist(db);
	}

	// Keep stock keys aligned with the ingredient catalog if it changes.
	let changed = false;
	for (const ingredient of INGREDIENTS) {
		if (typeof db.stock[ingredient.id] !== 'number' || Number.isNaN(db.stock[ingredient.id])) {
			db.stock[ingredient.id] = ingredient.openingStock;
			changed = true;
		}
	}
	if (!Array.isArray(db.stockLog)) db.stockLog = [];
	if (typeof db.nextOrderNumber !== 'number') db.nextOrderNumber = 1046;
	if (typeof db.revision !== 'number') db.revision = 1;
	if (changed) persist(db);

	cached = db;
	cachedMtime = fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).mtimeMs : Date.now();
	return db;
}

export function saveDb(db: DbShape): void {
	db.revision += 1;
	persist(db);
	cached = db;
	try {
		cachedMtime = fs.statSync(DB_FILE).mtimeMs;
	} catch {
		cachedMtime = Date.now();
	}
}

export function resetDb(): DbShape {
	cached = null;
	const db = freshDb();
	persist(db);
	cached = db;
	cachedMtime = fs.statSync(DB_FILE).mtimeMs;
	return db;
}

export function buildAdminState(db: DbShape = loadDb()): AdminState {
	return {
		revision: db.revision,
		syncedAt: new Date().toISOString(),
		ingredients: INGREDIENTS,
		dishes: DISHES,
		packages: PACKAGES,
		categories: CATEGORIES,
		orders: [...db.orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
		stock: { ...db.stock },
		stockLog: [...db.stockLog].sort((a, b) => b.at.localeCompare(a.at)),
		derived: buildDerived(db.orders, db.stock),
	};
}

function toPublicDish(dish: Dish): PublicDish {
	return {
		id: dish.id,
		name: dish.name,
		category: dish.category,
		description: dish.description,
		price: dish.price,
		image: dish.image,
		tags: dish.tags,
		popular: dish.popular,
		badge: dish.badge,
		method: dish.method,
		keyIngredients: dish.recipe.map((line) => INGREDIENT_MAP[line.ingredientId]?.name ?? line.ingredientId),
		allergens: ALLERGENS[dish.id] ?? [],
	};
}

export function getStorefrontState(): StorefrontState {
	const dishes = DISHES.map(toPublicDish);
	const packages: PublicPackage[] = PACKAGES.map((pkg) => ({
		id: pkg.id,
		name: pkg.name,
		tagline: pkg.tagline,
		description: pkg.description,
		pricePerGuest: pkg.pricePerGuest,
		minGuests: pkg.minGuests,
		image: pkg.image,
		badge: pkg.badge,
		includes: pkg.includes.map((entry) => ({
			dishId: entry.dishId,
			name: DISHES.find((dish) => dish.id === entry.dishId)?.name ?? entry.dishId,
			servingsPerGuest: entry.servingsPerGuest,
		})),
	}));
	return {
		dishes,
		packages,
		categories: CATEGORIES.map((category) => ({
			id: category.id,
			label: CATEGORY_LABELS[category.id],
		})),
	};
}
