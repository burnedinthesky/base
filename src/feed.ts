import ICAL from 'ical.js';

/** A busy stretch. Times are in milliseconds, or 'YYYY-MM-DD' for whole days, with `end` as the first day after. */
export interface Block { start: number | string; end: number | string }

export async function load(link: string) {
	const id = atob(new URL(link).searchParams.get('cid')!);
	const res = await fetch(`https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`, { signal: AbortSignal.timeout(8000) });
	if (!res.ok) throw new Error(`Google Calendar answered ${res.status}`);
	return res.text();
}

/** When a calendar is busy between two moments, with repeating events written out one by one. Nothing else about an event is kept. */
export function read(ics: string, from: number, to: number): Block[] {
	const root = new ICAL.Component(ICAL.parse(ics));
	for (const zone of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(zone);

	const blocks: Block[] = [];
	const add = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
		const status = item.component.getFirstPropertyValue('status'), shows = item.component.getFirstPropertyValue('transp');
		const a = start.toJSDate().getTime(), b = end.toJSDate().getTime();
		if (status === 'CANCELLED' || shows === 'TRANSPARENT' || b <= a || b < from || a > to) return;
		blocks.push(start.isDate ? { start: start.toString(), end: end.toString() } : { start: a, end: b });
	};

	const all = root.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
	const repeating = new Map(all.filter((e) => !e.isRecurrenceException() && e.isRecurring()).map((e) => [e.uid, e]));
	for (const event of all) {
		const parent = repeating.get(event.uid);
		if (!parent) add(event, event.startDate, event.endDate);
		else if (event !== parent) parent.relateException(event);
	}
	for (const event of repeating.values()) {
		const next = event.iterator();
		for (let at = next.next(); at && at.toJSDate().getTime() <= to; at = next.next()) {
			const { item, startDate, endDate } = event.getOccurrenceDetails(at);
			add(item, startDate, endDate);
		}
	}
	return blocks;
}

/** Joins stretches that touch or overlap, whichever calendars they came from. */
export function tidy(blocks: Block[]) {
	const out: Block[] = [];
	for (const kind of ['string', 'number']) {
		let last: Block | undefined;
		for (const block of blocks.filter((b) => typeof b.start === kind).sort((a, b) => (a.start < b.start ? -1 : 1))) {
			if (last && block.start <= last.end) { if (block.end > last.end) last.end = block.end; }
			else out.push(last = { ...block });
		}
	}
	return out;
}
