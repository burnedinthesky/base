import { clamp, lerp, smooth } from './motion';

// Everything the drink tile draws. Units are design units: the table is y = 0, up is negative, light comes from the upper left.
export type C = CanvasRenderingContext2D;
export type RGB = [number, number, number];
const TAU = Math.PI * 2;

export const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
export const css = (c: RGB, a = 1) => `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0} / ${a})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Progress of `t` from `a` to `b`, 0 to 1. */
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const back = (p: number) => 1 + 2.3 * (p - 1) ** 3 + 1.3 * (p - 1) ** 2;
/** An offset that eases from `far` to 0 at `a`, then back out to `far` at `b`. */
export const visit = (t: number, a: number, b: number, far: number, inn = 0.5, out = 0.45) =>
	far * (1 - back(seg(t, a, a + inn)) + seg(t, b, b + out) ** 2.4);

export function place(c: C, x: number, y: number, rot: number, scale: number, fn: () => void) {
	c.save();
	c.translate(x, y);
	c.rotate(rot);
	c.scale(scale, Math.abs(scale));
	fn();
	c.restore();
}
function ramp(c: C, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
	const g = c.createLinearGradient(x0, y0, x1, y1);
	for (const [at, color] of stops) g.addColorStop(at, color);
	return g;
}
const steel = (c: C, r: number) => ramp(c, -r, 0, r, 0, [[0, '#8b847d'], [0.2, '#f6f1ea'], [0.36, '#d0c9c1'], [0.68, '#8f8780'], [0.9, '#c5bdb4'], [1, '#776f68']]);
const brass = (c: C, r: number) => ramp(c, -r, 0, r, 0, [[0, '#94611f'], [0.22, '#ffe3a6'], [0.42, '#dca146'], [0.75, '#99631f'], [0.92, '#d9a650'], [1, '#83551a']]);
const walnut = (c: C, r: number) => ramp(c, -r, 0, r, 0, [[0, '#54301b'], [0.24, '#a86d45'], [0.5, '#7d4a2b'], [0.85, '#4c2a17'], [1, '#5d3520']]);

function box(c: C, x: number, y: number, w: number, h: number, r: number | number[], fill: string | CanvasGradient) {
	c.fillStyle = fill;
	c.beginPath();
	c.roundRect(x, y, w, h, r);
	c.fill();
}
function poly(c: C, points: number[][], fill?: string | CanvasGradient) {
	c.beginPath();
	for (const [x, y] of points) c.lineTo(x, y);
	c.closePath();
	if (fill) { c.fillStyle = fill; c.fill(); }
}
function line(c: C, points: number[][], width: number, stroke: string | CanvasGradient) {
	c.strokeStyle = stroke;
	c.lineWidth = width;
	c.beginPath();
	for (const [x, y] of points) c.lineTo(x, y);
	c.stroke();
}
function disc(c: C, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0) {
	c.fillStyle = fill;
	c.beginPath();
	c.ellipse(x, y, rx, ry, rot, 0, TAU);
	c.fill();
}

// Glasses are profiles: half-widths sampled from the bottom up, so any glass can melt into any other.
const K = 72;
export interface Shape { h: number; floor: number; out: number[]; inn: number[]; handle: number; saucer: number; shine: number[] }
const round = (y: number, r: number) => (y < r ? r - Math.sqrt(r * r - (r - y) ** 2) : 0);
function shape(h: number, floor: number, out: (y: number) => number, inn: (y: number) => number, shine = [0.44, 0.9], handle = 0, saucer = 0): Shape {
	const row = Array.from({ length: K + 1 }, (_, i) => i / K);
	return { h, floor, out: row.map((p) => out(p * h)), inn: row.map((p) => inn(p * (h - floor))), handle, saucer, shine };
}
const stem = (y: number, foot: number) => 3 + (foot - 3) * Math.exp(-Math.max(0, y - 2.5) / 3.6);
const bowl = (y: number, r: number, d: number, pow = 2) => (y <= 0 ? 0 : r * (1 - (1 - clamp(y / d)) ** pow) ** (1 / pow));
export const shapes = {
	tumbler: shape(158, 17, (y) => 71 - round(y, 19) - round(158 - y, 4), (y) => 64 - round(y, 13)),
	rocks: shape(126, 20, (y) => 71 + y * 0.035 - round(y, 15), (y) => 65 + y * 0.035 - round(y, 11), [0.4, 0.88]),
	demitasse: shape(84, 11, (y) => 37 + y * 0.09 - round(y, 24), (y) => 32 + y * 0.09 - round(y, 20), [0.42, 0.86], 0.72, 1),
	cup: shape(100, 13, (y) => 58 + y * 0.12 - round(y, 44), (y) => 52 + y * 0.12 - round(y, 38), [0.46, 0.88], 1, 1.35),
	highball: shape(198, 16, (y) => 46 + y * 0.02 - round(y, 9), (y) => 41 + y * 0.02 - round(y, 7), [0.4, 0.92]),
	coupe: shape(160, 88, (y) => Math.max(stem(y, 38), bowl(y - 80, 69, 76, 2.1)), (y) => bowl(y + 0.6, 66, 69, 2.1), [0.74, 0.93]),
	sour: shape(164, 62, (y) => Math.max(stem(y, 35), bowl(y - 54, 47, 56, 2.3)), (y) => bowl(y + 0.6, 43.5, 50, 2.3), [0.6, 0.92]),
	mixer: shape(132, 13, (y) => 51 + y * 0.02 - round(y, 10), (y) => 46 + y * 0.02 - round(y, 8), [0.4, 0.88]),
};
export function morph(a: Shape, b: Shape, t: number): Shape {
	const l = (p: number[], q: number[]) => p.map((v, i) => Math.max(0, lerp(v, q[i], t)));
	return { h: lerp(a.h, b.h, t), floor: lerp(a.floor, b.floor, t), out: l(a.out, b.out), inn: l(a.inn, b.inn), handle: Math.max(0, lerp(a.handle, b.handle, t)), saucer: Math.max(0, lerp(a.saucer, b.saucer, t)), shine: l(a.shine, b.shine) };
}
/** Half-width inside the glass, `y` above its inner floor. */
export const inside = (g: Shape, y: number) => {
	const p = clamp(y / (g.h - g.floor)) * K, i = Math.min(K - 1, p | 0);
	return lerp(g.inn[i], g.inn[i + 1], p - i);
};
function outline(c: C, r: number[], from: number, to: number) {
	const y = (i: number) => -lerp(from, to, i / K);
	c.beginPath();
	c.moveTo(0, y(0));
	c.lineTo(r[0], y(0));
	for (let i = 1; i < K; i++) c.quadraticCurveTo(r[i], y(i), (r[i] + r[i + 1]) / 2, (y(i) + y(i + 1)) / 2);
	c.lineTo(r[K], y(K));
	c.lineTo(-r[K], y(K));
	for (let i = K - 1; i > 0; i--) c.quadraticCurveTo(-r[i], y(i), -(r[i] + r[i - 1]) / 2, (y(i) + y(i - 1)) / 2);
	c.lineTo(-r[0], y(0));
	c.closePath();
}
export const interior = (c: C, g: Shape) => outline(c, g.inn, g.floor, g.h);

export function glassBack(c: C, g: Shape, dark: number) {
	const tint = `rgb(255 ${lerp(255, 235, dark) | 0} ${lerp(255, 210, dark) | 0}`;
	if (g.saucer > 0.02) {
		c.save();
		c.globalAlpha *= Math.min(1, g.saucer ** 2);
		const r = 58 * g.saucer;
		poly(c, [[-r, -7], [r, -7], [r * 0.5, 1], [-r * 0.5, 1]], ramp(c, -r, 0, r, 0, [[0, `${tint} / 0.55)`], [0.3, `${tint} / 0.85)`], [1, `${tint} / 0.4)`]]));
		line(c, [[-r, -7], [r, -7]], 1.4, `${tint} / 0.9)`);
		line(c, [[-r, -6], [-r * 0.5, 1.4], [r * 0.5, 1.4], [r, -6]], 1.1, 'rgb(120 70 35 / 0.24)');
		c.restore();
	}
	if (g.handle > 0.02) {
		const x = g.out[(K * 0.6) | 0], q = g.handle, y = -g.h * 0.56;
		for (const [w, color] of [[11, `rgb(120 70 35 / ${0.26 * (1 - dark)})`], [8.6, css(mix([246, 231, 211], [70, 50, 42], dark))], [2, `${tint} / ${lerp(0.9, 0.4, dark)})`]] as const) {
			c.strokeStyle = color;
			c.lineWidth = w * Math.min(1, q);
			c.beginPath();
			c.ellipse(x + 2, y, 25 * q, 24 * q, 0.1, -1.45, 1.4);
			c.stroke();
		}
	}
	outline(c, g.out, 0, g.h);
	c.fillStyle = `${tint} / ${lerp(0.34, 0.09, dark)})`;
	c.fill();
}
export function glassFront(c: C, g: Shape, dark: number) {
	const tint = `rgb(255 ${lerp(255, 235, dark) | 0} ${lerp(255, 210, dark) | 0}`;
	const wide = g.out[K];
	// the solid glass under the drink
	c.save();
	c.beginPath();
	c.rect(-wide - 20, -g.floor - 1, wide * 2 + 40, g.floor + 2);
	c.clip();
	c.scale(0.965, 1);
	c.translate(0, -1.6);
	outline(c, g.out, 0, g.h);
	c.fillStyle = ramp(c, -wide, 0, wide, 0, [[0, `${tint} / ${lerp(0.62, 0.26, dark)})`], [0.35, `${tint} / ${lerp(0.5, 0.2, dark)})`], [1, `${tint} / ${lerp(0.38, 0.13, dark)})`]]);
	c.fill();
	c.restore();
	outline(c, g.out, 0, g.h);
	c.strokeStyle = css(mix([120, 70, 35], [255, 235, 210], dark), lerp(0.32, 0.42, dark));
	c.lineWidth = 1.5;
	c.stroke();
	c.lineCap = 'round';
	const run = (side: number, lo: number, hi: number, w: number, a: number) => {
		c.strokeStyle = `rgb(255 255 255 / ${a})`;
		c.lineWidth = w;
		c.beginPath();
		for (let i = 0; i <= 14; i++) {
			const p = lerp(lo, hi, i / 14), r = g.out[Math.round(p * K)];
			c.lineTo(side * Math.max(0, r - 10 - r * 0.1), -p * g.h);
		}
		c.stroke();
	};
	run(-1, g.shine[0], g.shine[1], 5, lerp(0.5, 0.4, dark));
	run(1, lerp(g.shine[0], g.shine[1], 0.5), g.shine[1], 2, lerp(0.34, 0.2, dark));
	c.lineCap = 'butt';
}

export function steamPlume(c: C, x: number, y: number, wide: number, tall: number, t: number, a: number) {
	if (a < 0.02) return;
	// layered strokes, widest and faintest first, stand in for a blur
	const g = ramp(c, 0, y, 0, y - tall, [[0, 'rgb(255 255 255 / 0)'], [0.45, `rgb(255 255 255 / ${0.2 * a})`], [1, 'rgb(255 255 255 / 0)']]);
	for (let k = -1; k < 2; k++) for (const w of [22, 15, 9, 4]) {
		c.strokeStyle = g;
		c.lineWidth = w * (0.4 + wide * 0.019);
		c.beginPath();
		for (let j = 0; j <= 24; j++) {
			const p = j / 24;
			c.lineTo(x + k * wide + Math.sin(p * 5 - t * 1.7 + (k + 1) * 1.9) * (3 + p * 11) * (tall / 106), y - p * tall);
		}
		c.stroke();
	}
}

/** Liquid that left (x, y) during the seconds `from` to `to`, falling until it reaches `hit`. */
export const G = 1150;
export function jet(c: C, t: number, from: number, to: number, x: number, y: number, vx: number, hit: number, w: number, color: RGB) {
	const end = Math.sqrt(Math.max(1, 2 * (hit - y)) / G), head = Math.min(end, t - from), tail = Math.max(0, t - to);
	if (head <= tail) return;
	const n = 16, left: number[][] = [], right: number[][] = [], mid: number[][] = [];
	for (let i = 0; i <= n; i++) {
		const q = lerp(tail, head, i / n), thin = w / (1 + q * 1.5) * 0.5 * Math.min(1, (t - from) * 8 + 0.3);
		const pinch = tail > 0 ? smooth(i / 4) : 1, tip = head < end ? smooth((n - i) / 3) * 0.7 + 0.3 : 1;
		const r = thin * pinch * tip, px = x + vx * q + Math.sin(i * 1.1 + t * 17) * 0.5, py = y + (G * q * q) / 2;
		left.push([px - r, py]);
		right.unshift([px + r, py]);
		mid.push([px - r * 0.35, py]);
	}
	poly(c, [...left, ...right], css(color));
	c.lineCap = 'round';
	line(c, mid.slice(1, -1), w * 0.16, css(mix(color, [255, 255, 255], 0.5), 0.75));
	c.lineCap = 'butt';
}

export function bean(c: C, x: number, y: number, rot: number, r = 6.4) {
	place(c, x, y, rot, 1, () => {
		const g = c.createRadialGradient(-r * 0.3, -r * 0.4, 0.5, 0, 0, r * 1.15);
		g.addColorStop(0, '#9a5c34');
		g.addColorStop(0.55, '#5f3219');
		g.addColorStop(1, '#371a0c');
		disc(c, 0, 0, r, r * 0.7, g);
		c.strokeStyle = 'rgb(30 12 5 / 0.75)';
		c.lineWidth = 1.1;
		c.beginPath();
		c.moveTo(-r * 0.86, 0.4);
		c.bezierCurveTo(-r * 0.3, -r * 0.32, r * 0.3, r * 0.36, r * 0.86, -0.4);
		c.stroke();
	});
}

const pile = Array.from({ length: 34 }, (_, i) => {
	const row = (i / 6) | 0, col = i % 6, wob = Math.sin(i * 12.9) * 0.5;
	return { x: (col - 2.5 + (row % 2) * 0.5) * (8.4 + row * 0.7) + wob * 3, y: -73 - row * 7.2 + wob * 2, rot: i * 2.4, at: row * 0.055 + ((i * 7) % 6) * 0.02 };
});
/** A hand mill. Origin is the mouth of its chute. `beans` counts seconds since they were tipped in, `ground` runs 0 to 1. */
export function grinder(c: C, beans: number, ground: number, turn: number) {
	poly(c, [[-15, -13], [15, -13], [8, 0], [-8, 0]], steel(c, 15));
	// hopper
	const hop = [[-34, -112], [34, -112], [22, -68], [-22, -68]];
	poly(c, hop, 'rgb(255 255 255 / 0.3)');
	c.save();
	c.beginPath();
	c.moveTo(-60, -420);
	c.lineTo(60, -420);
	for (const [x, y] of [hop[1], hop[2], hop[3], hop[0]]) c.lineTo(x, y);
	c.clip();
	for (const b of pile) {
		const age = beans - b.at;
		if (age <= 0) continue;
		const start = -330, land = Math.sqrt((2 * (b.y - start)) / 2300), sunk = ground * 52;
		const hop = age > land ? Math.abs(Math.sin((age - land) * 17)) * 7 * Math.exp(-(age - land) * 9) : 0;
		const y = (age < land ? start + 1150 * age * age : b.y - hop) + sunk;
		const squeeze = clamp((-112 - y) / -44) * 0.36;
		if (y < -62) bean(c, b.x * (1 - (y > -112 ? squeeze : 0)), y, b.rot + (age < land ? age * 9 : land * 9) + sunk * 0.05 * (b.x > 0 ? 1 : -1));
	}
	c.restore();
	poly(c, hop);
	c.strokeStyle = 'rgb(120 70 35 / 0.3)';
	c.lineWidth = 3.4;
	c.stroke();
	c.strokeStyle = 'rgb(255 255 255 / 0.85)';
	c.lineWidth = 1.7;
	c.stroke();
	line(c, [[-27, -106], [-19, -76]], 3, 'rgb(255 255 255 / 0.6)');
	// body with a window onto the burrs
	box(c, -31, -66, 62, 54, [6, 6, 10, 10], walnut(c, 31));
	c.strokeStyle = 'rgb(40 18 8 / 0.16)';
	c.lineWidth = 1;
	for (const x of [-22, -9, 15, 24]) { c.beginPath(); c.moveTo(x, -62); c.quadraticCurveTo(x + 3, -38, x - 1, -14); c.stroke(); }
	box(c, -34, -71, 68, 7, 3, brass(c, 34));
	c.save();
	c.beginPath();
	c.roundRect(-18, -58, 36, 38, 9);
	c.fillStyle = '#26130a';
	c.fill();
	c.clip();
	const cone = [[-7, -58], [7, -58], [17, -22], [-17, -22]];
	poly(c, cone, steel(c, 16));
	poly(c, cone);
	c.clip();
	for (let i = -5; i < 6; i++) {
		const x = ((i + ((turn * 0.9) % 1)) * 8);
		line(c, [[x - 7, -60], [x + 7, -20]], 2.2, 'rgb(45 30 22 / 0.62)');
		line(c, [[x - 5, -60], [x + 9, -20]], 0.9, 'rgb(255 255 255 / 0.6)');
	}
	c.restore();
	c.beginPath();
	c.roundRect(-18, -58, 36, 38, 9);
	c.strokeStyle = brass(c, 18);
	c.lineWidth = 2;
	c.stroke();
	// crank, seen edge on as it goes round
	const reach = Math.cos(turn * TAU) * 36, near = 1 + Math.sin(turn * TAU) * 0.16;
	box(c, -3.5, -122, 7, 12, 2, steel(c, 3.5));
	c.lineCap = 'round';
	line(c, [[0, -121], [reach, -123]], 4.4, '#8f8780');
	line(c, [[0, -122], [reach, -124]], 1.4, '#f1ece5');
	c.lineCap = 'butt';
	place(c, reach, -124, 0, near, () => { box(c, -5, -13, 10, 13, 5, walnut(c, 5)); disc(c, -1.6, -10, 1.6, 2, 'rgb(255 255 255 / 0.35)'); });
}

const grit = Array.from({ length: 40 }, (_, i) => [Math.sin(i * 78.2), Math.abs(Math.sin(i * 37.7)), 0.7 + Math.abs(Math.sin(i * 11.3))]);
/** A glass cone on the rim. Origin is its outlet. `coffee`, `wet`, `bloom`, `water` run 0 to 1. */
export function dripper(c: C, coffee: number, wet: number, bloom: number, water: number, t: number) {
	const wide = (y: number) => 5 + y * 0.82;
	box(c, -15, -8, 30, 12, [2, 2, 6, 6], 'rgb(255 255 255 / 0.62)');
	poly(c, [[-wide(2), -2], [wide(2), -2], [wide(70), -70], [-wide(70), -70]], 'rgb(255 255 255 / 0.42)');
	// paper
	const paper = [[-wide(4) + 3, -5], [wide(4) - 3, -5], [wide(77) - 4, -77], [-wide(77) + 4, -77]];
	poly(c, paper, ramp(c, -66, 0, 66, 0, [[0, '#ecdcc4'], [0.3, '#fffaf0'], [0.62, '#f8ead6'], [1, '#dcc5a6']]));
	c.save();
	poly(c, paper);
	c.clip();
	if (coffee > 0.01) {
		const top = 44 * Math.cbrt(coffee), dome = lerp(9 * coffee, 2, wet) + bloom * 10, soak = mix([92, 54, 31], [58, 29, 15], wet);
		const wave = (x: number) => -top - dome * (1 - (x / wide(top)) ** 2);
		if (water > 0.01) {
			const rise = top + 5 + water * 17;
			poly(c, [[-70, -rise], [70, -rise], [0, 0]], ramp(c, 0, -rise, 0, -top, [[0, '#b98046'], [0.3, '#7a4522'], [1, '#4a2511']]));
			line(c, [[-70, -rise + 1], [70, -rise + 1]], 2.6, '#dcab70');
			for (let i = 0; i < 9; i++) disc(c, grit[i][0] * wide(rise) * 0.8, -rise + 1.5, 1.6 + grit[i][2] * 1.5, 1.5, 'rgb(243 214 168 / 0.8)');
		}
		const g = ramp(c, -50, 0, 50, 0, [[0, css(mix(soak, [20, 8, 3], 0.25))], [0.35, css(mix(soak, [190, 130, 80], 0.2))], [1, css(mix(soak, [20, 8, 3], 0.4))]]);
		c.fillStyle = g;
		c.beginPath();
		c.moveTo(0, 0);
		for (let i = -12; i <= 12; i++) { const x = (i / 12) * wide(top); c.lineTo(x, wave(x)); }
		c.fill();
		for (const [x, y, r] of grit) disc(c, x * wide(top * y), -top * y - 2, r, r * 0.8, x > 0.1 ? 'rgb(25 10 4 / 0.4)' : 'rgb(190 130 85 / 0.35)');
		if (bloom > 0.02) for (let i = 0; i < 11; i++) {
			const x = grit[i][0] * wide(top) * 0.74, life = (t * 1.7 + i * 0.37) % 1, r = (1.4 + grit[i][2] * 2.6) * Math.sin(life * Math.PI) * bloom;
			disc(c, x, wave(x) + 0.8, r, r * 0.8, 'rgb(214 162 104 / 0.9)');
			disc(c, x - r * 0.3, wave(x) + 0.4 - r * 0.3, r * 0.25, r * 0.2, 'rgb(255 245 225 / 0.9)');
		}
	}
	c.restore();
	// ribs, wall and flange over the paper
	for (const k of [-0.62, -0.24, 0.2, 0.6]) line(c, [[k * wide(8), -8], [k * wide(70) + k * 5, -70]], 1.4, 'rgb(255 255 255 / 0.32)');
	c.lineCap = 'round';
	for (const k of [-1, 1]) line(c, [[k * wide(3), -3], [k * wide(70), -70]], 2.6, k < 0 ? 'rgb(255 255 255 / 0.95)' : 'rgb(226 205 178 / 0.95)');
	c.lineCap = 'butt';
	box(c, -79, -4, 158, 6, 3, ramp(c, -79, 0, 79, 0, [[0, '#e9dac5'], [0.25, '#ffffff'], [0.6, '#f3e6d3'], [1, '#cdb698']]));
}

const spout: [number, number] = [84, -66];
/** Where the kettle has to stand, tilted by `rot`, for its spout to be at (x, y). */
export const kettleAt = (x: number, y: number, rot: number, k: number): [number, number] => [x - (spout[0] * Math.cos(rot) - spout[1] * Math.sin(rot)) * k, y - (spout[0] * Math.sin(rot) + spout[1] * Math.cos(rot)) * k];
/** A glass gooseneck. Origin is the middle of its base. `boil` runs 0 to 1. */
export function kettle(c: C, rot: number, boil: number, full: number, t: number) {
	const neck = () => { c.beginPath(); c.moveTo(31, -17); c.bezierCurveTo(62, -20, 48, -56, 66, -66); c.quadraticCurveTo(74, -71, 84, -66); };
	const body = () => { c.beginPath(); c.moveTo(-36, 0); c.lineTo(36, 0); c.quadraticCurveTo(43, -2, 41, -11); c.lineTo(29, -54); c.quadraticCurveTo(27, -60, 20, -60); c.lineTo(-20, -60); c.quadraticCurveTo(-27, -60, -29, -54); c.lineTo(-41, -11); c.quadraticCurveTo(-43, -2, -36, 0); };
	// handle
	c.lineCap = 'round';
	c.lineJoin = 'round';
	for (const [w, color] of [[8.5, '#5b331d'], [2.4, '#b57a50']] as const) {
		c.strokeStyle = color;
		c.lineWidth = w;
		c.beginPath();
		c.moveTo(-27, -55);
		c.bezierCurveTo(-46, -68, -68, -62, -65, -38);
		c.quadraticCurveTo(-63, -22, -57, -15);
		c.stroke();
	}
	c.lineWidth = 10;
	c.strokeStyle = 'rgb(120 70 35 / 0.24)';
	neck(); c.stroke();
	c.lineWidth = 8.4;
	c.strokeStyle = '#fbf3e8';
	neck(); c.stroke();
	c.lineWidth = 4.8;
	c.strokeStyle = 'rgb(140 188 202 / 0.85)';
	neck(); c.stroke();
	body();
	c.fillStyle = 'rgb(255 255 255 / 0.42)';
	c.fill();
	c.save();
	c.clip();
	c.save();
	c.rotate(-rot);
	const y = lerp(-44, -36, smooth(rot * 2)) + (1 - full) * 20, slosh = 1 + boil * 1.6;
	c.fillStyle = ramp(c, 0, y, 0, 14, [[0, 'rgb(190 222 228 / 0.82)'], [1, 'rgb(122 172 188 / 0.85)']]);
	c.beginPath();
	c.moveTo(-90, 60);
	for (let x = -90; x <= 90; x += 6) c.lineTo(x, y + Math.sin(x * 0.17 + t * 9) * slosh * 0.7 + Math.sin(x * 0.31 - t * 13) * slosh * 0.5);
	c.lineTo(90, 60);
	c.fill();
	for (let i = 0; i < 26; i++) {
		const on = clamp(boil * 1.5 - i / 26), life = (t * (0.9 + grit[i][2] * 0.7) + grit[i][1] * 3) % 1, r = (1 + grit[i][2] * 2.4) * (0.4 + life * 0.7) * on;
		if (on <= 0) continue;
		const bx = grit[i][0] * 34 + Math.sin(life * 9 + i) * 2, by = lerp(-2, y + 2, life);
		disc(c, bx, by, r, r, 'rgb(255 255 255 / 0.5)');
		disc(c, bx - r * 0.3, by - r * 0.3, r * 0.35, r * 0.35, 'rgb(255 255 255 / 0.95)');
	}
	c.restore();
	c.restore();
	body();
	c.strokeStyle = 'rgb(120 70 35 / 0.28)';
	c.lineWidth = 3.2;
	c.stroke();
	c.strokeStyle = 'rgb(255 255 255 / 0.9)';
	c.lineWidth = 1.7;
	c.stroke();
	line(c, [[-31, -14], [-22, -50]], 4, 'rgb(255 255 255 / 0.65)');
	box(c, -39, -5, 78, 6, 3, steel(c, 39));
	box(c, -24, -65, 48, 7, [4, 4, 1, 1], steel(c, 24));
	box(c, -5, -75, 10, 11, 5, walnut(c, 5));
	c.lineCap = 'butt';
	c.lineJoin = 'miter';
}
export function hob(c: C, heat: number) {
	if (heat > 0.01) for (const [r, a] of [[78, 0.1], [60, 0.14], [46, 0.2]]) disc(c, 0, -8, r, r * 0.26, `rgb(255 120 30 / ${a * heat})`);
	box(c, -46, -9, 92, 9, [4, 4, 5, 5], ramp(c, -46, 0, 46, 0, [[0, '#3a2418'], [0.25, '#7a5742'], [0.5, '#4d3224'], [1, '#2c190f']]));
	box(c, -40, -11, 80, 3, 1.5, css(mix([92, 66, 52], [255, 132, 40], heat)));
	disc(c, 36, -4.5, 1.6, 1.6, css(mix([150, 110, 80], [255, 190, 90], heat)));
}

/** Portafilter. Origin is between its two spouts. `turn` swings the handle round into the lock. */
export function portafilter(c: C, coffee: number, tamped: number, turn: number) {
	const reach = lerp(0.62, 1, turn);
	box(c, 32, -36, 16 * reach + 6, 9, 2, steel(c, 60));
	c.save();
	c.translate(46 * reach + 4, -31.5);
	c.scale(reach, 1);
	const g = ramp(c, 0, -9, 0, 9, [[0, '#7d4a2b'], [0.25, '#b0744b'], [0.6, '#6d3f24'], [1, '#3f2212']]);
	c.fillStyle = g;
	c.beginPath();
	c.moveTo(0, -5.5);
	c.bezierCurveTo(16, -9, 40, -8, 62, -9);
	c.quadraticCurveTo(74, -8, 74, 0);
	c.quadraticCurveTo(74, 8, 62, 9);
	c.bezierCurveTo(40, 8, 16, 8, 0, 5.5);
	c.fill();
	c.restore();
	if (coffee > 0.01) {
		const lift = lerp(15 * coffee, 1.5, tamped);
		c.save();
		c.beginPath();
		c.rect(-40, -80, 80, 80 - 43);
		c.clip();
		disc(c, 0, -43, 32 * Math.min(1, 0.35 + coffee), lift, ramp(c, -30, 0, 30, 0, [[0, '#6d4125'], [0.35, '#8b5633'], [1, '#4a2714']]));
		for (let i = 0; i < 22; i++) if (tamped < 0.5) disc(c, grit[i][0] * 26 * coffee, -43 - grit[i][1] * lift * 0.8 * (1 - grit[i][0] ** 2), 1, 0.8, i % 2 ? 'rgb(35 15 6 / 0.55)' : 'rgb(200 140 95 / 0.5)');
		c.restore();
	}
	c.strokeStyle = '#9c948c';
	c.lineWidth = 7;
	c.lineJoin = 'round';
	c.beginPath();
	c.moveTo(-10, 0); c.lineTo(-10, -7); c.quadraticCurveTo(-9, -13, 0, -14); c.quadraticCurveTo(9, -13, 10, -7); c.lineTo(10, 0);
	c.stroke();
	c.strokeStyle = 'rgb(255 255 255 / 0.65)';
	c.lineWidth = 1.7;
	c.beginPath();
	c.moveTo(-12, -1); c.lineTo(-12, -7); c.moveTo(8, -1); c.lineTo(8, -7);
	c.stroke();
	c.lineJoin = 'miter';
	box(c, -9, -21, 18, 9, 3, steel(c, 9));
	box(c, -34, -39, 68, 21, [2, 2, 12, 12], steel(c, 34));
	box(c, -37, -44, 74, 7, 2.5, steel(c, 37));
}
export function tamper(c: C) {
	box(c, -31, -9, 62, 9, 2.5, steel(c, 31));
	poly(c, [[-13, -9], [13, -9], [6, -20], [-6, -20]], steel(c, 13));
	c.fillStyle = walnut(c, 15);
	c.beginPath();
	c.moveTo(-6, -19);
	c.bezierCurveTo(-7, -32, -16, -36, -15, -48);
	c.bezierCurveTo(-14, -60, 14, -60, 15, -48);
	c.bezierCurveTo(16, -36, 7, -32, 6, -19);
	c.fill();
	disc(c, -6, -49, 3, 5, 'rgb(255 255 255 / 0.28)', 0.4);
}
/** Espresso group. Origin is where the portafilter locks in. */
export function group(c: C, bars: number) {
	box(c, -30, -420, 60, 390, 4, steel(c, 30));
	box(c, -48, -46, 96, 34, [12, 12, 4, 4], steel(c, 48));
	box(c, -42, -13, 84, 15, [2, 2, 6, 6], steel(c, 42));
	box(c, -48, -16, 96, 3, 1, 'rgb(60 45 36 / 0.4)');
	const x = 0, y = -78, a = 2.4 + bars * 3.5;
	disc(c, x, y, 21, 21, brass(c, 21));
	disc(c, x, y, 17.5, 17.5, '#fff8ec');
	for (let i = 0; i <= 8; i++) {
		const q = 2.4 + (i / 8) * 4.6;
		line(c, [[x + Math.cos(q) * 12, y + Math.sin(q) * 12], [x + Math.cos(q) * 15.5, y + Math.sin(q) * 15.5]], 1.3, i > 6 ? '#d8482b' : '#6f5444');
	}
	c.lineCap = 'round';
	line(c, [[x - Math.cos(a) * 4, y - Math.sin(a) * 4], [x + Math.cos(a) * 13, y + Math.sin(a) * 13]], 1.9, '#c23a1e');
	c.lineCap = 'butt';
	disc(c, x, y, 2.6, 2.6, '#4a3226');
}

export const pitcherLip: [number, number] = [41, -77];
export function pitcher(c: C) {
	c.lineCap = 'round';
	for (const [w, color] of [[7, '#8a827b'], [2, '#efe9e2']] as const) {
		c.strokeStyle = color;
		c.lineWidth = w;
		c.beginPath();
		c.moveTo(-28, -64);
		c.bezierCurveTo(-60, -72, -62, -22, -34, -17);
		c.stroke();
	}
	c.lineCap = 'butt';
	c.fillStyle = steel(c, 38);
	c.beginPath();
	c.moveTo(-34, 0);
	c.lineTo(34, 0);
	c.quadraticCurveTo(40, -1, 39, -10);
	c.bezierCurveTo(37, -40, 27, -46, 29, -62);
	c.quadraticCurveTo(32, -72, 42, -78);
	c.lineTo(-28, -76);
	c.bezierCurveTo(-26, -46, -37, -40, -39, -10);
	c.quadraticCurveTo(-40, -1, -34, 0);
	c.fill();
	c.strokeStyle = 'rgb(255 255 255 / 0.85)';
	c.lineWidth = 1.8;
	c.beginPath();
	c.moveTo(-28, -76);
	c.lineTo(42, -78);
	c.stroke();
	disc(c, -20, -20, 4, 13, 'rgb(255 255 255 / 0.5)', 0.1);
}
/** A steam wand reaching over from the group. Origin is its tip. */
export function wand(c: C) {
	c.lineCap = 'round';
	for (const [w, color, off] of [[7, '#8a827b', 0], [2, '#f7f2ec', -1.6]] as const) {
		c.strokeStyle = color;
		c.lineWidth = w;
		c.beginPath();
		c.moveTo(off, 0);
		c.lineTo(8 + off, -92);
		c.quadraticCurveTo(14 + off, -158 + off, 60, -161 + off);
		c.lineTo(130, -161 + off);
		c.stroke();
	}
	c.lineCap = 'butt';
}

export interface Bottle { glass: string; drink: [string, string]; label: string; ink: string; slim?: boolean; fizz?: boolean }
export const bottles: Record<string, Bottle> = {
	whiskey: { glass: '255 236 210', drink: ['#ffb84d', '#c8620f'], label: '#f4e6cd', ink: '#8c3b1c' },
	vermouth: { glass: '120 160 110', drink: ['#8c3a22', '#4a160f'], label: '#efe7d3', ink: '#3f6a45' },
	campari: { glass: '255 236 226', drink: ['#ff4a30', '#c3141b'], label: '#fdf4e4', ink: '#2c4a86' },
	soda: { glass: '222 240 246', drink: ['#e6f5fa', '#a9d2e0'], label: '#dcebee', ink: '#3a7f98', slim: true, fizz: true },
};
/** Origin is the mouth, the body hangs below. `rot` past a quarter turn pours. */
export function bottle(c: C, b: Bottle, rot: number, t: number) {
	const r = b.slim ? 20 : 27, end = b.slim ? 118 : 132;
	const path = () => {
		c.beginPath();
		c.moveTo(-7, 0); c.lineTo(7, 0); c.lineTo(7.5, 32);
		c.bezierCurveTo(8, 48, r, 44, r, 62);
		c.lineTo(r, end - 7); c.quadraticCurveTo(r, end, r - 7, end);
		c.lineTo(7 - r, end); c.quadraticCurveTo(-r, end, -r, end - 7);
		c.lineTo(-r, 62);
		c.bezierCurveTo(-r, 44, -8, 48, -7.5, 32);
		c.closePath();
	};
	path();
	c.fillStyle = `rgb(${b.glass} / 0.24)`;
	c.fill();
	c.save();
	c.clip();
	c.save();
	c.rotate(-rot);
	const y = 88 * Math.cos(rot) - 9;
	c.fillStyle = ramp(c, 0, y, 0, y + 80, [[0, b.drink[0]], [1, b.drink[1]]]);
	c.beginPath();
	c.moveTo(-170, 200);
	for (let x = -170; x <= 170; x += 10) c.lineTo(x, y + Math.sin(x * 0.12 + t * 8) * 1.2);
	c.lineTo(170, 200);
	c.fill();
	c.restore();
	if (b.fizz) for (let i = 0; i < 16; i++) disc(c, grit[i][0] * 15, 40 + ((grit[i][1] * 70 + t * 40) % 74), 1.3, 1.3, 'rgb(255 255 255 / 0.85)');
	// label
	c.fillStyle = ramp(c, -r, 0, r, 0, [[0, b.label], [0.3, '#fffaf0'], [0.7, b.label], [1, '#b9a184']]);
	c.fillRect(-r, 70, r * 2, 40);
	c.fillStyle = b.ink;
	c.fillRect(-r, 73, r * 2, 1.6);
	c.fillRect(-r, 105.4, r * 2, 1.6);
	c.beginPath();
	c.arc(0, 85, 6, 0, TAU);
	c.fill();
	c.globalAlpha *= 0.55;
	c.fillRect(-11, 96, 22, 1.8);
	c.fillRect(-7, 100, 14, 1.5);
	c.restore();
	path();
	c.strokeStyle = `rgb(${b.glass} / 0.6)`;
	c.lineWidth = 1.5;
	c.stroke();
	c.lineCap = 'round';
	line(c, [[-r + 6, 60], [-r + 6, end - 14]], 3, 'rgb(255 255 255 / 0.5)');
	line(c, [[-3.5, 6], [-3.5, 32]], 2, 'rgb(255 255 255 / 0.5)');
	c.lineCap = 'butt';
	box(c, -9, -1, 18, 7, 2.5, `rgb(${b.glass} / 0.85)`);
}
/** Bitters: a small bottle in an oversized paper label. Origin is the dasher. */
export function bitters(c: C) {
	box(c, -3, 0, 6, 8, 2, '#f6ead2');
	box(c, -7.5, 6, 15, 12, 3, ramp(c, -7.5, 0, 7.5, 0, [[0, '#e2a321'], [0.3, '#ffdf6b'], [1, '#bd7d12']]));
	box(c, -6, 17, 12, 8, 1, '#4a2412');
	box(c, -15, 40, 30, 46, 4, ramp(c, -15, 0, 15, 0, [[0, '#3a1b0d'], [0.3, '#83451f'], [1, '#2b1208']]));
	poly(c, [[-15, 25], [-7, 21], [7, 23], [15, 26], [14.5, 80], [-14.5, 80]], ramp(c, -15, 0, 15, 0, [[0, '#e6d5b6'], [0.3, '#fffaee'], [1, '#c8b28f']]));
	c.fillStyle = 'rgb(90 45 25 / 0.55)';
	for (const y of [34, 40, 58, 63, 68]) c.fillRect(-9, y, 18, 1.5);
	c.fillStyle = '#a8431f';
	c.fillRect(-10, 47, 20, 5);
}

/** A bar spoon going round in a glass. (x, y) is the bowl; below `surface` it is seen through the drink. */
export function spoon(c: C, x: number, y: number, lean: number, surface: number) {
	const draw = () => {
		c.lineCap = 'round';
		const top: [number, number] = [x + lean, y - 235];
		line(c, [[x, y - 8], top], 3.6, '#9a9189');
		line(c, [[x - 0.8, y - 8], [top[0] - 0.8, top[1]]], 1.2, '#fffaf2');
		for (let i = 0; i < 24; i++) {
			const p = 0.2 + i * 0.027, px = lerp(x, top[0], p), py = lerp(y - 8, top[1], p);
			line(c, [[px - 1.8, py + 1.4], [px + 1.8, py - 1.4]], 1, 'rgb(75 62 54 / 0.7)');
		}
		disc(c, top[0], top[1], 4.5, 4.5, brass(c, 4));
		disc(c, x, y - 3, 6, 9, ramp(c, x - 6, 0, x + 6, 0, [[0, '#8b847d'], [0.35, '#fbf6ef'], [1, '#8f8780']]), lean * 0.003);
		c.lineCap = 'butt';
	};
	c.save();
	c.beginPath();
	c.rect(-500, -700, 1000, 700 + surface);
	c.clip();
	draw();
	c.restore();
	c.save();
	c.beginPath();
	c.rect(-500, surface, 1000, 300);
	c.clip();
	c.globalAlpha *= 0.42;
	c.translate(3, 0);
	draw();
	c.restore();
}
export function muddler(c: C) {
	box(c, -9, -150, 18, 150, [7, 7, 4, 4], walnut(c, 9));
	box(c, -11, -16, 22, 16, [3, 3, 5, 5], walnut(c, 11));
	box(c, -9.5, -128, 19, 3, 1, 'rgb(40 18 8 / 0.35)');
}
/** Cobbler shaker, origin at its base. `lid` lifts the cap off. */
export const shakerLip: [number, number] = [19, -112];
export function shaker(c: C, lid: number, frost: number) {
	const body = [[-30, -4], [30, -4], [38, -86], [-38, -86]];
	poly(c, body, steel(c, 38));
	box(c, -30, -7, 60, 7, [2, 2, 5, 5], steel(c, 30));
	if (frost > 0.01) {
		c.save();
		poly(c, body);
		c.clip();
		box(c, -40, -78, 80, 80, 0, ramp(c, 0, -78, 0, 0, [[0, 'rgb(255 255 255 / 0)'], [0.4, `rgb(236 246 250 / ${0.28 * frost})`], [1, `rgb(236 246 250 / ${0.42 * frost})`]]));
		for (let i = 0; i < 30; i++) disc(c, grit[i][0] * 33, -8 - grit[i][1] * 66, grit[i][2] * 0.9, grit[i][2] * 1.2, `rgb(255 255 255 / ${0.7 * frost})`);
		c.restore();
	}
	if (lid < 1) {
		c.fillStyle = steel(c, 38);
		c.beginPath();
		c.moveTo(-39, -86);
		c.bezierCurveTo(-38, -104, -20, -104, -19, -113);
		c.lineTo(19, -113);
		c.bezierCurveTo(20, -104, 38, -104, 39, -86);
		c.fill();
		box(c, -40, -90, 80, 5, 2, steel(c, 40));
	}
}
export function shakerCap(c: C) {
	box(c, -19, -26, 38, 27, [13, 13, 2, 2], steel(c, 19));
	box(c, -20, -4, 40, 5, 2, steel(c, 20));
}
export function citrus(c: C, squeeze: number) {
	c.scale(1 + squeeze * 0.1, 1 - squeeze * 0.2);
	c.fillStyle = ramp(c, -24, -20, 24, 0, [[0, '#ffe45c'], [0.5, '#ffd02e'], [1, '#e0a011']]);
	c.beginPath();
	c.moveTo(-24, 0);
	c.bezierCurveTo(-24, -18, -9, -23, -4, -24);
	c.quadraticCurveTo(0, -30, 4, -24);
	c.bezierCurveTo(9, -23, 24, -18, 24, 0);
	c.fill();
	disc(c, 0, 0, 24, 5.5, '#fff6d2');
	disc(c, 0, 0.4, 21, 4.4, '#ffe27a');
	for (let i = 0; i < 8; i++) line(c, [[0, 0.4], [Math.cos(i * 0.785 + 0.3) * 21, 0.4 + Math.sin(i * 0.785 + 0.3) * 4.4]], 1, '#fff6d2');
	disc(c, -11, -13, 3, 5, 'rgb(255 255 255 / 0.5)', 0.7);
}
/** An egg, cracked `gap` apart. */
export function egg(c: C, gap: number) {
	const fill = ramp(c, -18, -14, 16, 14, [[0, '#fffaf0'], [0.6, '#f2dcc0'], [1, '#cfa983']]);
	for (const side of [-1, 1]) {
		c.save();
		c.translate(side * gap, 0);
		c.rotate(side * gap * 0.04);
		c.fillStyle = fill;
		c.beginPath();
		c.moveTo(0, -17);
		c.bezierCurveTo(side * 26, -17, side * 26, 17, 0, 17);
		for (const [x, y] of [[-3, 11], [3, 5], [-3, -1], [3, -7], [-2, -12]]) c.lineTo(x + side * -0.3, y);
		c.fill();
		c.restore();
	}
}

const zests = { orange: { skin: [244, 124, 26] as RGB, pith: [255, 232, 196] as RGB }, lemon: { skin: [255, 212, 52] as RGB, pith: [255, 248, 220] as RGB } };
/** A strip of peel along a curve, its faces turning over as it twists. */
export function peel(c: C, kind: 'orange' | 'lemon', twist: number, curl: number, long = 62) {
	const { skin, pith } = zests[kind], n = 44, w = kind === 'orange' ? 8 : 6;
	const at = (i: number) => {
		const u = i / n, a = (u - 0.5) * curl, face = Math.cos(u * twist - 0.75);
		const r = (Math.abs(face) * w + 1.3) * Math.min(1, Math.sqrt(Math.sin(Math.PI * clamp(u, 0.012, 0.988))) * 1.5);
		return { x: (Math.sin(a) / curl) * long, y: ((1 - Math.cos(a)) / curl) * long, nx: Math.sin(a) * r, ny: Math.cos(a) * r, face, u };
	};
	for (let i = 0; i < n; i++) {
		const p = at(i), q = at(i + 1), f = p.face;
		const lit = mix(f > 0 ? skin : pith, f > 0 ? [255, 214, 150] : [255, 255, 255], clamp(0.42 * f * f * (1 - p.u)));
		c.strokeStyle = css(mix(lit, [120, 40, 10], 0.32 * (1 - Math.abs(f))));
		c.lineWidth = 0.7;
		poly(c, [[p.x + p.nx, p.y - p.ny], [q.x + q.nx, q.y - q.ny], [q.x - q.nx, q.y + q.ny], [p.x - p.nx, p.y + p.ny]], c.strokeStyle as string);
		c.stroke();
	}
}
export function cherry(c: C, r: number) {
	const g = c.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r * 1.1);
	g.addColorStop(0, '#d2303a');
	g.addColorStop(0.45, '#8d1020');
	g.addColorStop(1, '#3f040c');
	disc(c, 0, 0, r, r * 0.96, g);
	disc(c, -r * 0.35, -r * 0.42, r * 0.26, r * 0.17, 'rgb(255 255 255 / 0.85)', -0.6);
	disc(c, 1, -r * 0.82, r * 0.3, r * 0.12, 'rgb(40 2 8 / 0.7)');
}
export function sugar(c: C, r: number, stain: number) {
	const w = r * 2;
	box(c, -r, -r, w, w, 2.5, ramp(c, -r, -r, r, r, [[0, css(mix([255, 255, 255], [214, 120, 62], stain))], [1, css(mix([226, 208, 186], [138, 58, 24], stain))]]));
	for (let i = 0; i < 14; i++) disc(c, grit[i][0] * r * 0.8, (grit[i][1] - 0.5) * w * 0.8, 0.8, 0.8, i % 2 ? 'rgb(255 255 255 / 0.9)' : 'rgb(150 110 80 / 0.3)');
}
export function ice(c: C, w: number, h: number, ball = false) {
	const path = (k: number) => { c.beginPath(); if (ball) c.arc(0, 0, (w / 2) * k, 0, TAU); else c.roundRect((-w / 2) * k, (-h / 2) * k, w * k, h * k, Math.min(w, h) * 0.177 * k); };
	path(1);
	c.fillStyle = ramp(c, -w / 2, -h / 2, w / 2, h / 2, [[0, 'rgb(255 255 255 / 0.78)'], [0.45, 'rgb(255 236 205 / 0.3)'], [1, 'rgb(255 255 255 / 0.5)']]);
	c.fill();
	c.strokeStyle = 'rgb(255 255 255 / 0.65)';
	c.lineWidth = 1.5;
	c.stroke();
	path(0.78);
	c.strokeStyle = ramp(c, -w / 2, -h / 2, w / 2, h / 2, [[0, 'rgb(255 255 255 / 0.5)'], [0.5, 'rgb(255 255 255 / 0)'], [1, 'rgb(255 255 255 / 0.3)']]);
	c.lineWidth = 1.2;
	c.stroke();
	if (ball) disc(c, -w * 0.2, -h * 0.24, w * 0.13, h * 0.07, 'rgb(255 255 255 / 0.7)', -0.7);
}
