import type { APIRoute } from 'astro';
import { handleError, json, readJson } from '../../../lib/api';
import { buildAdminState } from '../../../lib/db';
import { updateOrder } from '../../../lib/operations';

export const prerender = false;

export const PATCH: APIRoute = async ({ params, request }) => {
	try {
		const id = params.id;
		if (!id) return json({ error: 'Missing order id.' }, 400);
		const body = await readJson(request);
		const order = updateOrder(id, body);
		return json({ ok: true, order, state: buildAdminState() });
	} catch (error) {
		return handleError(error);
	}
};
