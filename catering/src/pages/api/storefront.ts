import type { APIRoute } from 'astro';
import { handleError, json } from '../../lib/api';
import { getStorefrontState } from '../../lib/db';

export const prerender = false;

export const GET: APIRoute = async () => {
	try {
		return json(getStorefrontState());
	} catch (error) {
		return handleError(error);
	}
};
