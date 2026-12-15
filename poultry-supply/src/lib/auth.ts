/* HIKARI Supply OS — prototype access control.
   Credentials are salted + hashed (PBKDF2-SHA-256 via Web Crypto, with a small
   non-cryptographic fallback for insecure contexts) and kept in this browser's
   localStorage. Sessions live in sessionStorage with a sliding idle expiry.
   This is client-side protection for a prototype — production needs a server. */
import { appPath } from './routes';

export const AUTH_KEY = 'hikari-auth-v1';
export const SESSION_KEY = 'hikari-session-v1';
export const SESSION_TTL_MS = 30 * 60 * 1000;

const PBKDF2_ITERATIONS = 120_000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 60 * 1000;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

export interface AuthRecord {
	version: 1;
	username: string;
	displayName: string;
	salt: string;
	hash: string;
	iterations: number;
	algo: 'pbkdf2-sha256' | 'fnv-fallback';
	failedAttempts: number;
	lockedUntil: number;
	createdAt: string;
	updatedAt: string;
	lastLoginAt: string | null;
}

export interface SessionRecord {
	token: string;
	username: string;
	fp: string;
	issuedAt: number;
	expiresAt: number;
}

export interface AuthResult {
	ok: boolean;
	error?: string;
	record?: AuthRecord;
}

/* ------------------------------ Storage ------------------------------ */

function safeGet(storage: 'local' | 'session', key: string): string | null {
	try {
		return (storage === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
	} catch {
		return null;
	}
}

function safeSet(storage: 'local' | 'session', key: string, value: string): void {
	try {
		(storage === 'local' ? window.localStorage : window.sessionStorage).setItem(key, value);
	} catch {
		/* storage unavailable — auth falls back to in-memory only for this page load */
	}
}

function safeRemove(storage: 'local' | 'session', key: string): void {
	try {
		(storage === 'local' ? window.localStorage : window.sessionStorage).removeItem(key);
	} catch {
		/* ignore */
	}
}

export function readAuth(): AuthRecord | null {
	const raw = safeGet('local', AUTH_KEY);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as AuthRecord;
		if (parsed && parsed.version === 1 && parsed.username && parsed.hash && parsed.salt) return parsed;
	} catch {
		/* corrupted record */
	}
	return null;
}

function saveAuth(record: AuthRecord): void {
	safeSet('local', AUTH_KEY, JSON.stringify(record));
}

function readSession(): SessionRecord | null {
	const raw = safeGet('session', SESSION_KEY);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as SessionRecord;
		if (parsed && parsed.token && parsed.fp) return parsed;
	} catch {
		/* ignore */
	}
	return null;
}

function fpOf(record: AuthRecord): string {
	return record.hash.slice(0, 16);
}

function writeSession(record: AuthRecord): SessionRecord {
	const now = Date.now();
	const session: SessionRecord = {
		token: randomHex(24),
		username: record.username,
		fp: fpOf(record),
		issuedAt: now,
		expiresAt: now + SESSION_TTL_MS,
	};
	safeSet('session', SESSION_KEY, JSON.stringify(session));
	return session;
}

/* ----------------------------- Hashing ------------------------------- */

function randomHex(bytes: number): string {
	const arr = new Uint8Array(bytes);
	if (globalThis.crypto?.getRandomValues) {
		globalThis.crypto.getRandomValues(arr);
	} else {
		for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
	}
	return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	return out;
}

function bytesToHex(bytes: Uint8Array): string {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministic fallback for insecure contexts where SubtleCrypto is unavailable. */
function fallbackHash(password: string, saltHex: string, iterations: number): string {
	let h1 = 0x811c9dc5;
	let h2 = 0x9e3779b9 ^ saltHex.length;
	const input = `${saltHex}:${password}`;
	for (let round = 0; round < Math.min(iterations, 5000); round++) {
		for (let i = 0; i < input.length; i++) {
			const c = input.charCodeAt(i) ^ (round & 0xff);
			h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
			h2 = Math.imul(h2 ^ (c + round), 0x85ebca6b) >>> 0;
			h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
		}
	}
	return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
}

async function derive(password: string, saltHex: string, iterations: number): Promise<{ hash: string; algo: AuthRecord['algo'] }> {
	const subtle = globalThis.crypto?.subtle;
	if (subtle) {
		try {
			const enc = new TextEncoder();
			const keyMaterial = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
			const salt = hexToBytes(saltHex) as unknown as BufferSource;
			const bits = await subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, 256);
			return { hash: bytesToHex(new Uint8Array(bits)), algo: 'pbkdf2-sha256' };
		} catch {
			/* fall through to fallback */
		}
	}
	return { hash: fallbackHash(password, saltHex, iterations), algo: 'fnv-fallback' };
}

function safeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/* ----------------------------- Policy -------------------------------- */

export function usernameProblem(username: string): string | null {
	const u = username.trim();
	if (!u) return 'Choose a username.';
	if (!USERNAME_RE.test(u)) return 'Username must be 3–32 characters — letters, numbers, dots, dashes or underscores only.';
	return null;
}

export function passwordProblem(password: string): string | null {
	if (!password) return 'Enter a password.';
	if (password.length < 8) return 'Password must be at least 8 characters.';
	if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must include at least one letter and one number.';
	return null;
}

export function passwordStrength(password: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
	let score = 0;
	if (password.length >= 8) score++;
	if (password.length >= 12) score++;
	if (/[A-Za-z]/.test(password) && /\d/.test(password)) score++;
	if (/[^A-Za-z0-9]/.test(password) || (/[a-z]/.test(password) && /[A-Z]/.test(password))) score++;
	const labels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const;
	return { score: Math.min(4, score) as 0 | 1 | 2 | 3 | 4, label: labels[Math.min(4, score)] };
}

/* ----------------------------- Account ------------------------------- */

export function hasAccount(): boolean {
	return readAuth() !== null;
}

export function getAuthStatus(): { configured: boolean; locked: boolean; lockRemainingMs: number; failedAttempts: number } {
	const auth = readAuth();
	if (!auth) return { configured: false, locked: false, lockRemainingMs: 0, failedAttempts: 0 };
	const remaining = Math.max(0, auth.lockedUntil - Date.now());
	return { configured: true, locked: remaining > 0, lockRemainingMs: remaining, failedAttempts: auth.failedAttempts };
}

export async function createAccount(input: { username: string; password: string; confirm: string; displayName: string }): Promise<AuthResult> {
	if (readAuth()) return { ok: false, error: 'An owner account already exists in this browser. Sign in instead.' };
	const username = input.username.trim();
	const uErr = usernameProblem(username);
	if (uErr) return { ok: false, error: uErr };
	const pErr = passwordProblem(input.password);
	if (pErr) return { ok: false, error: pErr };
	if (input.password !== input.confirm) return { ok: false, error: 'Passwords do not match.' };
	const displayName = input.displayName.trim();
	if (!displayName) return { ok: false, error: 'Enter the owner’s full name.' };
	if (displayName.length > 80) return { ok: false, error: 'Owner name is too long.' };

	const salt = randomHex(16);
	const { hash, algo } = await derive(input.password, salt, PBKDF2_ITERATIONS);
	const now = new Date().toISOString();
	const record: AuthRecord = {
		version: 1, username, displayName, salt, hash, iterations: algo === 'pbkdf2-sha256' ? PBKDF2_ITERATIONS : 5000, algo,
		failedAttempts: 0, lockedUntil: 0, createdAt: now, updatedAt: now, lastLoginAt: now,
	};
	saveAuth(record);
	writeSession(record);
	return { ok: true, record };
}

export async function login(input: { username: string; password: string }): Promise<AuthResult> {
	const record = readAuth();
	if (!record) return { ok: false, error: 'No owner account exists yet. Create one to get started.' };
	const now = Date.now();
	if (record.lockedUntil > now) {
		const secs = Math.ceil((record.lockedUntil - now) / 1000);
		return { ok: false, error: `Too many failed attempts. Try again in ${secs} second${secs === 1 ? '' : 's'}.` };
	}
	if (record.lockedUntil && record.lockedUntil <= now) {
		record.lockedUntil = 0;
		record.failedAttempts = 0;
	}

	const { hash, algo } = await derive(input.password, record.salt, record.iterations);
	const usernameOk = input.username.trim().toLowerCase() === record.username.toLowerCase();
	const passwordOk = safeEqual(hash, record.hash) && algo === record.algo;

	if (!usernameOk || !passwordOk) {
		record.failedAttempts += 1;
		if (record.failedAttempts >= MAX_ATTEMPTS) {
			record.lockedUntil = now + LOCK_MS;
			record.failedAttempts = 0;
			saveAuth(record);
			return { ok: false, error: 'Too many failed attempts. Sign-in is locked for 60 seconds.' };
		}
		saveAuth(record);
		const left = MAX_ATTEMPTS - record.failedAttempts;
		return { ok: false, error: `Incorrect username or password. ${left} attempt${left === 1 ? '' : 's'} left before a temporary lock.` };
	}

	record.failedAttempts = 0;
	record.lockedUntil = 0;
	record.lastLoginAt = new Date().toISOString();
	saveAuth(record);
	writeSession(record);
	return { ok: true, record };
}

export function logout(): void {
	safeRemove('session', SESSION_KEY);
}

/** Invalidate the session only when it is missing, expired or tied to an old password. */
export function getValidSession(): SessionRecord | null {
	const auth = readAuth();
	const session = readSession();
	if (!auth || !session) return null;
	if (session.fp !== fpOf(auth)) return null;
	if (session.expiresAt <= Date.now()) return null;
	return session;
}

export function isAuthenticated(): boolean {
	return getValidSession() !== null;
}

let lastTouch = 0;

/** Sliding idle expiry: any interaction extends the session by another TTL window. */
export function touchSession(force = false): void {
	const session = getValidSession();
	if (!session) return;
	const now = Date.now();
	if (!force && now - lastTouch < 30_000) return;
	lastTouch = now;
	session.expiresAt = now + SESSION_TTL_MS;
	safeSet('session', SESSION_KEY, JSON.stringify(session));
}

export function sessionRemainingMs(): number {
	const session = getValidSession();
	return session ? Math.max(0, session.expiresAt - Date.now()) : 0;
}

export function currentAuth(): AuthRecord | null {
	return isAuthenticated() ? readAuth() : null;
}

export async function verifyPassword(password: string): Promise<boolean> {
	const record = readAuth();
	if (!record) return false;
	const { hash, algo } = await derive(password, record.salt, record.iterations);
	return algo === record.algo && safeEqual(hash, record.hash);
}

export async function changePassword(input: { current: string; next: string; confirm: string }): Promise<AuthResult> {
	const record = readAuth();
	if (!record) return { ok: false, error: 'No owner account found. Sign in again.' };
	if (!(await verifyPassword(input.current))) return { ok: false, error: 'Current password is incorrect.' };
	const pErr = passwordProblem(input.next);
	if (pErr) return { ok: false, error: pErr };
	if (input.next !== input.confirm) return { ok: false, error: 'New password and confirmation do not match.' };
	if (await verifyPassword(input.next)) return { ok: false, error: 'Choose a password different from the current one.' };

	const salt = randomHex(16);
	const { hash, algo } = await derive(input.next, salt, PBKDF2_ITERATIONS);
	const updated: AuthRecord = {
		...record, salt, hash, algo, iterations: algo === 'pbkdf2-sha256' ? PBKDF2_ITERATIONS : 5000,
		failedAttempts: 0, lockedUntil: 0, updatedAt: new Date().toISOString(),
	};
	saveAuth(updated);
	// Old session fingerprint no longer matches, so write a fresh session for this tab.
	writeSession(updated);
	return { ok: true, record: updated };
}

/** Wipe the local account, the store and every stored key. Used for a full reset from the login screen. */
export function eraseEverything(): void {
	for (const key of [AUTH_KEY, SESSION_KEY, 'hikari-supply-v1']) {
		safeRemove('local', key);
		safeRemove('session', key);
	}
}

/** Only allow same-origin relative redirect targets after sign-in. */
export function safeNext(raw: string | null | undefined): string {
	if (!raw) return appPath('/');
	if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith(appPath('/login'))) return appPath('/');
	return raw;
}
