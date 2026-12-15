import { ApiError } from './operations';

export function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'no-store',
		},
	});
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
	try {
		const body = await request.json();
		if (!body || typeof body !== 'object' || Array.isArray(body)) {
			throw new Error('Body must be an object');
		}
		return body as Record<string, unknown>;
	} catch {
		throw new ApiError(400, 'The request body must be valid JSON.');
	}
}

export function handleError(error: unknown): Response {
	if (error instanceof ApiError) {
		return json({ error: error.message, fields: error.fields }, error.status);
	}
	console.error('[mise] API error:', error);
	return json({ error: 'Something went wrong in the kitchen. Please try again.' }, 500);
}
