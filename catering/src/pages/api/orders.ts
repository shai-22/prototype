import type { APIRoute } from 'astro';
import { handleError, json, readJson } from '../../lib/api';
import { createOrder } from '../../lib/operations';

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
	try {
		const body = await readJson(request);
		const source = url.searchParams.get('channel') === 'admin' ? 'admin' : 'storefront';
		const order = createOrder(body, source);
		return json({ ok: true, order }, 201);
	} catch (error) {
		return handleError(error);
	}
};
