import type { APIRoute } from 'astro';
import { handleError, json, readJson } from '../../lib/api';
import { buildAdminState } from '../../lib/db';
import { adjustStock } from '../../lib/operations';

export const prerender = false;

export const PATCH: APIRoute = async ({ request }) => {
	try {
		const body = await readJson(request);
		const result = adjustStock(body);
		return json({ ok: true, ...result, state: buildAdminState() });
	} catch (error) {
		return handleError(error);
	}
};
