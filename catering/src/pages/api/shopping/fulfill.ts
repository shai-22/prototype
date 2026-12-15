import type { APIRoute } from 'astro';
import { handleError, json } from '../../../lib/api';
import { buildAdminState } from '../../../lib/db';
import { fulfillShortfalls } from '../../../lib/operations';

export const prerender = false;

export const POST: APIRoute = async () => {
	try {
		const result = fulfillShortfalls();
		return json({ ok: true, ...result, state: buildAdminState() });
	} catch (error) {
		return handleError(error);
	}
};
