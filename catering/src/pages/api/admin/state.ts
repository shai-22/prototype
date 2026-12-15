import type { APIRoute } from 'astro';
import { handleError, json } from '../../../lib/api';
import { buildAdminState } from '../../../lib/db';

export const prerender = false;

export const GET: APIRoute = async () => {
	try {
		return json(buildAdminState());
	} catch (error) {
		return handleError(error);
	}
};
