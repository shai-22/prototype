import {
	createAccount,
	eraseEverything,
	getAuthStatus,
	hasAccount,
	login,
	passwordProblem,
	passwordStrength,
	safeNext,
} from '../lib/auth';
import { applyOnboarding } from '../lib/store';
import { appPath } from '../lib/routes';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const next = safeNext(new URLSearchParams(window.location.search).get('next'));
const setupForm = $<HTMLFormElement>('setup-form');
const loginForm = $<HTMLFormElement>('login-form');
const setupError = $('setup-error');
const loginError = $('login-error');
const loginSubmit = $<HTMLButtonElement>('login-submit');
const setupSubmit = $<HTMLButtonElement>('setup-submit');
const lockHint = $('lock-hint');
const banner = $('auth-banner');

let lockTimer: number | null = null;
let lockMessageShowing = false;

function showError(el: HTMLElement, message: string): void {
	el.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-alert"></use></svg><span>${escapeHtml(message)}</span>`;
	el.hidden = false;
}

function clearError(el: HTMLElement): void {
	el.hidden = true;
	el.innerHTML = '';
	if (el === loginError) lockMessageShowing = false;
}

function escapeHtml(v: string): string {
	return v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function setBusy(btn: HTMLButtonElement, busy: boolean, busyText: string): void {
	if (!btn.dataset.label) btn.dataset.label = btn.innerHTML;
	btn.disabled = busy;
	btn.innerHTML = busy ? `${busyText}` : btn.dataset.label;
}

/* ------------------------------ Banner ------------------------------- */

const reason = new URLSearchParams(window.location.search).get('reason');
if (reason === 'expired') {
	banner.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-clock"></use></svg><span>Your session expired after 30 minutes of inactivity. Sign in again to continue where you left off.</span>`;
	banner.hidden = false;
} else if (reason === 'signout') {
	banner.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-check"></use></svg><span>You’ve been signed out. Your store data is still saved in this browser.</span>`;
	banner.hidden = false;
} else if (reason === 'reset') {
	banner.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-shield"></use></svg><span>Local account and store data were erased from this browser. Create a fresh store and owner account below.</span>`;
	banner.hidden = false;
}

/* --------------------------- Password toggles ------------------------ */

document.querySelectorAll<HTMLButtonElement>('[data-toggle-pass]').forEach((btn) => {
	btn.addEventListener('click', () => {
		const input = document.getElementById(btn.dataset.togglePass ?? '') as HTMLInputElement | null;
		if (!input) return;
		const show = input.type === 'password';
		input.type = show ? 'text' : 'password';
		btn.textContent = show ? 'Hide' : 'Show';
		btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
		input.focus();
	});
});

/* ---------------------------- Setup: strength ------------------------ */

const pwInput = $<HTMLInputElement>('su-pass');
const meter = $('pw-meter');
const pwLabel = $('pw-label');

function updateStrength(): void {
	const pw = pwInput.value;
	const s = passwordStrength(pw);
	meter.dataset.score = String(pw ? s.score : 0);
	pwLabel.textContent = pw ? s.label : 'Too short';
}

pwInput.addEventListener('input', updateStrength);
updateStrength();

/* ------------------------------- Setup ------------------------------- */

setupForm.addEventListener('submit', async (e) => {
	e.preventDefault();
	clearError(setupError);
	const name = $<HTMLInputElement>('su-name').value.trim();
	const store = $<HTMLInputElement>('su-store').value.trim();
	const username = $<HTMLInputElement>('su-user').value.trim();
	const password = pwInput.value;
	const confirm = $<HTMLInputElement>('su-pass2').value;

	if (!name) {
		showError(setupError, 'Enter the owner’s full name.');
		$<HTMLInputElement>('su-name').focus();
		return;
	}
	const pErr = passwordProblem(password);
	if (pErr) {
		showError(setupError, pErr);
		pwInput.focus();
		return;
	}
	if (password !== confirm) {
		showError(setupError, 'Passwords do not match.');
		$<HTMLInputElement>('su-pass2').focus();
		return;
	}

	setBusy(setupSubmit, true, 'Securing your account…');
	const res = await createAccount({ username, password, confirm, displayName: name });
	setBusy(setupSubmit, false, '');
	if (!res.ok) {
		if (res.error?.includes('already exists')) {
			document.documentElement.classList.add('has-account');
			showError(loginError, res.error);
			$<HTMLInputElement>('li-user').focus();
			return;
		}
		showError(setupError, res.error ?? 'Could not create the account.');
		return;
	}

	const cashier = [name.split(/\s+/)[0], name.split(/\s+/)[1]?.[0] ? `${name.split(/\s+/)[1][0]}.` : ''].filter(Boolean).join(' ');
	applyOnboarding({ owner: name, storeName: store || 'My Poultry Supply', cashier });
	window.location.replace(next);
});

/* ------------------------------- Login ------------------------------- */

function stopLockTimer(): void {
	if (lockTimer !== null) {
		window.clearInterval(lockTimer);
		lockTimer = null;
	}
}

function tickLock(): void {
	const status = getAuthStatus();
	if (!status.configured) {
		stopLockTimer();
		return;
	}
	if (status.locked) {
		const secs = Math.ceil(status.lockRemainingMs / 1000);
		loginSubmit.disabled = true;
		lockMessageShowing = true;
		showError(loginError, `Too many failed attempts. Sign-in is locked for ${secs} more second${secs === 1 ? '' : 's'}.`);
		lockHint.hidden = false;
		lockHint.textContent = `Locked · ${secs}s`;
	} else {
		stopLockTimer();
		loginSubmit.disabled = false;
		lockHint.hidden = true;
		if (lockMessageShowing) clearError(loginError);
	}
}

function syncLock(): void {
	tickLock();
	if (lockTimer === null && getAuthStatus().locked) {
		lockTimer = window.setInterval(tickLock, 500);
	}
}

loginForm.addEventListener('submit', async (e) => {
	e.preventDefault();
	const status = getAuthStatus();
	if (status.locked) {
		syncLock();
		return;
	}
	clearError(loginError);
	const username = $<HTMLInputElement>('li-user').value.trim();
	const password = $<HTMLInputElement>('li-pass').value;
	if (!username || !password) {
		showError(loginError, 'Enter your username and password.');
		return;
	}
	setBusy(loginSubmit, true, 'Checking credentials…');
	const res = await login({ username, password });
	if (!res.ok) {
		setBusy(loginSubmit, false, '');
		if (getAuthStatus().locked) {
			syncLock();
			loginSubmit.disabled = true;
		} else {
			showError(loginError, res.error ?? 'Sign-in failed.');
			$<HTMLInputElement>('li-pass').value = '';
			$<HTMLInputElement>('li-pass').focus();
		}
		return;
	}
	window.location.replace(next);
});

/* --------------------------- Erase local data ------------------------ */

$('erase-local').addEventListener('click', () => {
	const sure = window.confirm('Erase the owner account and every product, customer and transaction saved in this browser? This cannot be undone.');
	if (!sure) return;
	eraseEverything();
	window.location.href = appPath('/login?reason=reset');
});

/* ------------------------------- Boot -------------------------------- */

if (hasAccount()) {
	setBusy(loginSubmit, false, '');
	syncLock();
	$<HTMLInputElement>('li-user').focus();
} else {
	$<HTMLInputElement>('su-name').focus();
}
