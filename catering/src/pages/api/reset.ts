import type { APIRoute } from 'astro';
import { handleError, json } from '../../lib/api';
import { buildAdminState, resetDb } from '../../lib/db';

export const prerender = false;

export const POST: APIRoute = async () => {
	try {
		resetDb();
		return json({ ok: true, state: buildAdminState() });
	} catch (error) {
		return handleError(error);
	}
};
