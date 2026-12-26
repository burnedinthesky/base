import type { APIRoute } from 'astro';
import { calendars } from '../../calendars';
import { load, read, tidy } from '../../feed';

export const prerender = false;

const DAY = 86400_000, FRESH = 180_000;
let kept: { at: number; body: string } | undefined;

export const GET: APIRoute = async () => {
	const now = Date.now();
	if (!kept || now - kept.at > FRESH) {
		const results = await Promise.allSettled(calendars.map(async (link) => read(await load(link), now - 40 * DAY, now + 130 * DAY)));
		results.forEach((r, i) => { if (r.status === 'rejected') console.error(`Calendar ${i + 1} failed:`, r.reason); });
		const partial = results.some((r) => r.status === 'rejected');
		const events = tidy(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
		const body = JSON.stringify({ events, partial });
		// A partial answer goes out, but isn't kept
		if (partial) return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
		kept = { at: now, body };
	}
	return new Response(kept.body, { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' } });
};
