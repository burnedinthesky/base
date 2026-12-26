import { clamp, lerp, loop, reduced, smooth } from './motion';

type Box = [x: number, y: number, w: number, h: number];
type Pose = { x: number; y: number; turn: number };

const tile = document.querySelector<HTMLElement>('#datalab')!;
const PAGE = { x: 44, y: 78, w: 232, h: 246 };
const SHEET = { x: 160, y: 190 };

// One document's life, in seconds
const LAND = 0.95, FIND = 0.85, READ = 1.95, STEP = 0.5, FLIGHT = 1.25, SETTLED = READ + 3 * STEP + FLIGHT, HOLD = SETTLED + 2.6, NEXT = HOLD + 0.2, GONE = HOLD + 0.75;

const box = (value = '') => value.split(',').map(Number) as Box;
const out = (t: number) => 1 - (1 - clamp(t)) ** 4;
const inOut = (t: number) => { const c = clamp(t); return c < 0.5 ? 8 * c ** 4 : 1 - (-2 * c + 2) ** 4 / 2; };
/** Rises to 1, overshoots a little and rings out */
const spring = (t: number, speed = 9, wobble = 11) => t <= 0 ? 0 : 1 - Math.exp(-speed * t) * Math.cos(wobble * t);

const docs = [...tile.querySelectorAll<HTMLElement>('.doc')].map((el, d) => ({
	el,
	tilt: [-4.5, 3.5, -3][d],
	page: el.querySelector<HTMLElement>('.page')!,
	sheet: el.querySelector<HTMLElement>('.sheet')!,
	blocks: [...el.querySelectorAll<HTMLElement>('.block')].map((el) => ({
		el,
		from: box(el.dataset.scan),
		to: box(el.dataset.slot),
		scan: el.querySelector<HTMLElement>('.scan')!,
		clean: el.querySelector<HTMLElement>('.clean')!,
		seam: el.querySelector<HTMLElement>('.seam')!,
		box: el.querySelector<HTMLElement>('.box')!,
		read: 1,
	})),
}));

let unit = 1, clock = 0, current = 0, previous = -1;
const pointer = { over: false, x: 160, y: 160, dx: 0, dy: 0 };

const place = (el: HTMLElement, x: number, y: number, turn: number, scale = 1) => {
	el.style.translate = `${x * unit}px ${y * unit}px`;
	el.style.rotate = `${turn}deg`;
	el.style.scale = String(scale);
};

function draw(d: number, t: number, dt: number) {
	const { page, sheet, blocks, el, tilt } = docs[d];

	// The scan is tossed in, lies there while it's read, then drops away
	const fall = clamp((t - READ - 3 * STEP - 0.42) / 0.75) ** 2;
	const lie: Pose = {
		x: lerp(300, 0, out(t / LAND)) + pointer.dx * 3 - fall * 30,
		y: lerp(-70, 0, out(t / (LAND * 0.8))) + pointer.dy * 3 + fall * 290,
		turn: lerp(26, tilt, spring(t, 5, 7)) + pointer.dx * 1.2 + fall * tilt * 4,
	};
	place(page, PAGE.x + lie.x, PAGE.y + lie.y, lie.turn);
	page.style.visibility = fall < 1 ? 'visible' : 'hidden';

	// The clean sheet comes up underneath, and is flicked away when it's done
	const rise = spring(t - READ - 3 * STEP - 0.3, 6.5, 6);
	const leave = clamp((t - HOLD) / (GONE - HOLD)) ** 2.4;
	const off: Pose = { x: -360 * leave, y: 26 * leave, turn: -14 * leave };
	place(sheet, off.x, lerp(260, 0, rise) + off.y, off.turn + (1 - rise) * 5);
	sheet.style.visibility = rise ? 'visible' : 'hidden';
	el.classList.toggle('waiting', t < SETTLED - 0.35);

	const a = (lie.turn * Math.PI) / 180, o = (off.turn * Math.PI) / 180;
	blocks.forEach((b, i) => {
		const start = READ + i * STEP, p = (t - start) / FLIGHT, move = inOut(p), air = Math.sin(Math.PI * clamp(p) ** 0.65);
		const w = lerp(b.from[2], b.to[2], move), h = lerp(b.from[3], b.to[3], move);

		// Where the block's centre sits on the tilted page, and in the sheet
		const px = b.from[0] + b.from[2] / 2 - PAGE.w / 2, py = b.from[1] + b.from[3] / 2 - PAGE.h / 2;
		const sx = b.to[0] + b.to[2] / 2 - SHEET.x, sy = b.to[1] + b.to[3] / 2 - SHEET.y;
		const fx = PAGE.x + PAGE.w / 2 + lie.x + px * Math.cos(a) - py * Math.sin(a);
		const fy = PAGE.y + PAGE.h / 2 + lie.y + px * Math.sin(a) + py * Math.cos(a);
		const tx = SHEET.x + off.x + sx * Math.cos(o) - sy * Math.sin(o);
		const ty = SHEET.y + off.y + sx * Math.sin(o) + sy * Math.cos(o);

		const settled = t > SETTLED && t < HOLD;
		const inside = settled && pointer.over && Math.abs(pointer.x - tx) < w / 2 + 3 && Math.abs(pointer.y - ty) < h / 2 + 3;
		// Pointing at a finished block slides the scan it came from back over it
		b.read = lerp(b.read, inside ? clamp((pointer.x - tx) / w + 0.5) : 1, reduced ? 1 : 1 - Math.exp(-dt * 11));
		const read = Math.min(smooth((p - 0.22) / 0.56), b.read);

		place(b.el, lerp(fx, tx, move) - w / 2 + pointer.dx * air * 9, lerp(fy, ty, move) - h / 2 - air * 12 + pointer.dy * air * 9, p < 1 ? lerp(lie.turn, 0, spring(p * 1.1, 5, 7)) + off.turn : off.turn, 1 + air * 0.1);
		b.el.style.width = `${w * unit}px`;
		b.el.style.height = `${h * unit}px`;
		b.el.style.zIndex = p > 0 && p < 1 ? '2' : '1';
		b.el.style.boxShadow = air > 0.01 ? `0 ${air * 16 * unit}px ${air * 26 * unit}px rgb(15 18 23 / ${air * 0.34})` : '';

		b.scan.style.visibility = read < 0.999 ? 'visible' : 'hidden';
		b.clean.style.visibility = read > 0 ? 'visible' : 'hidden';
		b.scan.style.clipPath = `inset(0 0 0 ${read * 100}%)`;
		b.seam.style.left = `${read * 100}%`;
		b.seam.style.opacity = String(clamp(Math.min(read, 1 - read) * 30));

		const found = (t - FIND - i * 0.17) / 0.4, done = smooth((p - 0.72) / 0.28);
		b.box.style.opacity = String(clamp(found * 4) * (1 - done));
		b.box.style.scale = String(lerp(1.35, 1, spring(found * 0.4, 13, 15)));
	});

	el.style.setProperty('--sway', Math.cos((t - READ) * 2.7).toFixed(3));
}

function frame(dt: number, t: number) {
	unit = tile.clientWidth / 320;
	const tx = pointer.over ? (pointer.x - 160) / 160 : 0, ty = pointer.over ? (pointer.y - 160) / 160 : 0, follow = 1 - Math.exp(-dt * 7);
	pointer.dx = lerp(pointer.dx, tx, follow);
	pointer.dy = lerp(pointer.dy, ty, follow);

	// Finished output waits for as long as someone is looking at it
	const next = clock + dt;
	if (reduced) clock = t;
	else if (!(pointer.over && clock <= HOLD && next > HOLD)) clock = next;

	if (clock >= NEXT) {
		previous = current;
		current = (current + 1) % docs.length;
		clock -= NEXT;
	}
	if (previous >= 0) {
		if (clock + NEXT < GONE) draw(previous, clock + NEXT, dt);
		else previous = -1;
	}
	draw(current, clock, dt);
	docs.forEach(({ el }, d) => {
		const shown = d === current || d === previous;
		el.style.display = shown ? '' : 'none';
		el.style.visibility = 'visible';
		el.style.zIndex = d === current ? '1' : '0';
	});
}

tile.addEventListener('pointermove', (e) => {
	if (e.pointerType !== 'mouse') return;
	const r = tile.getBoundingClientRect();
	Object.assign(pointer, { over: true, x: (e.clientX - r.left) / r.width * 320, y: (e.clientY - r.top) / r.width * 320 });
});
tile.addEventListener('pointerleave', () => { pointer.over = false; });

loop(tile, frame, READ + 1.6 * STEP);
