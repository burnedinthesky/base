import { lerp, smooth } from './motion';
import type { Bar, Look, Recipe } from './drink-bar';
import {
	type C, type RGB, back, bitters, bottle, bottles, citrus, dripper, egg, glassBack, glassFront, grinder, group, hex, hob, ice, interior, jet, kettle, kettleAt, mix, muddler,
	peel, pitcher, pitcherLip, place, portafilter, seg, shaker, shakerCap, shakerLip, shapes, spoon, steamPlume, tamper, visit, wand,
} from './drink-tools';

const BREW = hex('#5b2d15'), MILK = hex('#fff3e2'), rand = (n: number) => (Math.random() - 0.5) * n;
/** 0 to 1 between a and b, back to 0 between c and d. */
const hold = (t: number, a: number, b: number, c: number, d: number) => smooth(seg(t, a, b)) - smooth(seg(t, c, d));
/** Where something standing at `home` is when `p` of the way to pouring from its lip at (x, y), with a little lift on the way. */
function tip(p: number, home: [number, number], lip: [number, number], k: number, rot: number, x: number, y: number) {
	const cos = Math.cos(rot), sin = Math.sin(rot);
	const px = x - (lip[0] * cos - lip[1] * sin) * k, py = y - (lip[0] * sin + lip[1] * cos) * k;
	return [lerp(home[0], px, p), lerp(home[1], py, 1 - (1 - p) ** 1.8)] as const;
}

const grounds = (b: Bar, dt: number, from: number, to: number) => {
	for (let i = dt * 150; i > 0; i--) if (Math.random() < i) b.bit('ground', rand(11), from, rand(26), 40 + Math.random() * 60, 0.8 + Math.random() * 1.1, Math.random() < 0.5 ? [84, 46, 24] : [128, 78, 46], 1, to + rand(6));
};
/** The mill drops in at `a`, gets its beans, grinds from `g0` to `g1` and leaves. */
const mill = (c: C, t: number, a: number, g0: number, g1: number, y: number) => {
	const on = hold(t, g0 - 0.1, g0 + 0.1, g1 - 0.1, g1 + 0.1), turn = seg(t, g0 - 0.1, g1 + 0.12);
	place(c, Math.sin(t * 90) * 0.7 * on, y + visit(t, a, g1 + 0.08, -330, 0.5, 0.42), Math.sin(t * 13) * 0.012 * on, 1, () => grinder(c, t - a - 0.22, smooth(turn), smooth(turn) * 3.2));
};

interface Pour { a: number; from: number; to: number; x?: number; side?: number; kind: keyof typeof bottles; color: string; w?: number; rim: number; hit?: number }
/** A bottle swings in, pours from `from` to `to` and swings away. */
const bottlePour = (c: C, layer: 'jet' | 'bottle', b: { surface(x?: number): number }, t: number, p: Pour) => {
	const now = t;
	if (layer === 'jet') t = Math.min(Math.max(t, p.from), p.to); // what has left the bottle no longer follows it
	const side = p.side ?? 1, tilt = hold(t, p.a + 0.16, p.from + 0.06, p.to - 0.02, p.to + 0.34);
	const x = (p.x ?? 0) - side * (15 + visit(t, p.a, p.to + 0.08, 330, 0.5, 0.5)), y = p.rim - 20 - (1 - tilt) * 52 + visit(t, p.a, p.to + 0.08, 30, 0.5, 0.5);
	if (layer === 'jet') return jet(c, now, p.from, p.to, x + side * 3, y + 2, side * 46, p.hit ?? b.surface(x + side * 18), p.w ?? 9, hex(p.color));
	if (t > p.a && t < p.to + 0.6) place(c, x, y, side * lerp(0.62, 1.86, tilt), side, () => {
		bottle(c, bottles[p.kind], lerp(0.62, 1.86, tilt), t);
	});
};
const stirring = (c: C, b: Bar, t: number, a: number, z: number, floor: number, r: number, surface: number, x = 0) => {
	const q = (t - a) * 10.5, y = visit(t, a, z, -260, 0.35, 0.4);
	if (t > a && t < z + 0.45) spoon(c, x + Math.sin(q) * r, floor - 5 - Math.cos(q) * 2 + y, 26 - Math.sin(q) * r * 0.55, surface);
};
/** The peel comes in, is twisted so its oils spray, and falls into place. */
const express = (c: C, kind: 'orange' | 'lemon', t: number, a: number, drop: number, y: number, long: number) => {
	if (t < a || t >= drop) return;
	const wring = Math.sin(seg(t, a + 0.3, drop) * Math.PI);
	place(c, 10 + visit(t, a, 99, 230), y + visit(t, a, 99, -120), lerp(-0.7, 0.1, back(seg(t, a, a + 0.5))) + wring * 0.12, 1, () => peel(c, kind, lerp(kind === 'orange' ? 3 : 7.6, 9.5, wring), lerp(kind === 'orange' ? 1.5 : 2.4, 0.5, wring), long));
};
const oils = (b: Bar, t: number, a: number, drop: number, y: number, color: RGB) => {
	if (t > a + 0.4 && t < drop - 0.12) for (let i = 0; i < 2; i++) b.bit('mist', 10 + rand(36), y + 6, rand(210), 60 + Math.random() * 230, 0.6 + Math.random() * 0.9, color, 0.7);
};

const espressoLook: Look = { liquid: ['#6a3517', '#3a1a0c', '#1d0b05'], band: ['#dfa65e', '#a65f2a'], thick: 13 };

const pourOver: Recipe = {
	name: 'Pour-over', kind: 'coffee', shape: shapes.tumbler, zoom: 1, dur: 5.5,
	look: { liquid: ['#5b2d15', '#3e1d0e', '#210e07'], band: ['#cf8f4c', '#cf8f4c'], thick: 11 },
	stages: [[0, 'Grinding the beans'], [1.95, 'Boiling the water'], [2.6, 'Letting it bloom'], [3.25, 'Pouring slowly']],
	tick(b, t, dt) {
		if (t < 4.55) b.look(-34, 0.61);
		if (t > 1.05 && t < 1.9) grounds(b, dt, -250, -192);
		if (t > 2.75 && t < 4.6 && Math.random() < dt * 9) b.bit('drop', rand(5), -150, 0, 60, 2, BREW);
		b.fill(3.0, 4.75, 0.68, dt);
	},
	draw(c, layer, b, t) {
		const lift = visit(t, 0.28, 4.72, -330, 0.5, 0.6), rim = -158;
		const up = hold(t, 2.0, 2.55, 4.1, 4.6), circle = Math.sin((t - 2.6) * 8) * 15, rot = lerp(0, 0.6, up) + 0.07 * hold(t, 3.15, 3.3, 3.9, 4.1);
		const home: [number, number] = [-172 - visit(t, 0.5, 4.45, 330, 0.6, 0.5), -11];
		const [tx, ty] = kettleAt(circle - 8, rim - 94, rot, 1.16), x = lerp(home[0], tx, up), y = lerp(home[1], ty, 1 - (1 - up) ** 1.8);
		if (layer === 'in') jet(c, t, 2.85, 4.62, 0, rim + 4, 0, b.surface(), 4.6, BREW);
		if (layer !== 'front') return;
		const wet = smooth(seg(t, 2.85, 3.05)), water = hold(t, 3.3, 3.9, 4.15, 4.75);
		const jets = (a: number, z: number) => jet(c, t, a, z, circle - 7, rim - 92, 22, rim - 46 - water * 16 + lift, 6, [148, 200, 220]);
		jets(2.62, 2.88);
		jets(3.2, 4.12);
		if (t > 0.28) place(c, 0, rim + lift, 0, 1, () => dripper(c, seg(t, 1.2, 1.98), wet, hold(t, 2.9, 3.2, 3.4, 4), water, t));
		mill(c, t, 0.3, 1.05, 1.85, rim - 92);
		if (t > 0.45) {
			place(c, home[0], 0, 0, 1, () => hob(c, hold(t, 0.8, 1.6, 2.2, 3)));
			steamPlume(c, x + (84 * Math.cos(rot) + 66 * Math.sin(rot)) * 1.16, y + (84 * Math.sin(rot) - 66 * Math.cos(rot)) * 1.16 + 8, 7, 90, t * 2.4, smooth(seg(t, 1.3, 2)) * 1.1);
			place(c, x, y + Math.sin(t * 70) * 0.5 * hold(t, 1.5, 2, 2, 2.1), rot, 1.16, () => kettle(c, rot, smooth(seg(t, 0.8, 1.9)) * (1 - up * 0.65), 1 - seg(t, 2.6, 4.1) * 0.5, t));
		}
	},
};

const espresso: Recipe = {
	name: 'Espresso', kind: 'coffee', shape: shapes.demitasse, zoom: 1.36, dur: 5.4, look: espressoLook,
	stages: [[0, 'Grinding it fine'], [1.95, 'Tamping'], [2.7, 'Locking in'], [3.3, 'Pulling the shot']],
	tick(b, t, dt) {
		if (t < 2.4) b.look(8, 0.72);
		else if (t < 4.75) b.look(14, 0.94);
		if (t > 0.95 && t < 1.75) grounds(b, dt, -172, -150);
		b.fill(3.55, 4.85, 0.6, dt);
		if (t > 2.36 && t < 2.42) b.push += 9;
	},
	draw(c, layer, b, t) {
		const up = visit(t, 0.28, 4.85, -330, 0.01, 0.55), press = hold(t, 2.22, 2.38, 2.52, 2.62) * 4, y = -107 + press * 0.7 + up;
		if (layer === 'in') for (const k of [-10, 10]) jet(c, t, 3.36, 4.72, k, -107, -k * 1.2, b.surface(k), 4 + Math.sin(t * 9) * 0.3, mix(hex('#4a200d'), hex('#c98645'), smooth(seg(t, 3.5, 4.6))));
		if (layer !== 'front' || t < 0.28) return;
		const x = visit(t, 0.28, 99, 330, 0.55), turn = 1 - smooth(seg(t, 3.02, 3.24)) * 0.36;
		if (t > 2.6) place(c, 0, y - 43 + visit(t, 2.62, 99, -330, 0.42), 0, 1, () => group(c, hold(t, 3.12, 3.5, 4.5, 4.75) * 0.86));
		place(c, x, y, 0, 1, () => portafilter(c, seg(t, 1.05, 1.8), smooth(seg(t, 2.28, 2.4)), turn));
		mill(c, t, 0.32, 0.95, 1.72, -168);
		if (t > 1.95 && t < 2.95) place(c, visit(t, 1.92, 2.56, -260, 0.32, 0.35), y - 43 - 13 * (1 - seg(t, 2.26, 2.38)) - visit(t, 1.92, 2.5, 50, 0.32, 0.3), visit(t, 1.92, 2.56, -0.3, 0.32, 0.35), 1, () => tamper(c));
		steamPlume(c, -44, y - 40, 8, 80, t * 2, hold(t, 3.1, 3.5, 4.4, 4.9) * 0.9);
	},
};

const flatWhite: Recipe = {
	name: 'Flat white', kind: 'coffee', shape: shapes.cup, zoom: 1.12, dur: 5.7, look: espressoLook,
	stages: [[0, 'Grinding it fine'], [1.6, 'Pulling the shot'], [2.4, 'Steaming the milk'], [3.35, 'Pouring the milk']],
	tick(b, t, dt) {
		if (t < 4.75) b.look(-30, 0.7);
		if (t > 0.8 && t < 1.4) grounds(b, dt, -190, -168);
		b.fill(2.15, 3.0, 0.34, dt);
		b.fill(3.72, 4.9, 0.86, dt, 8);
		if (b.at(3.78)) b.become({ liquid: ['#c08a5a', '#8f5a35', '#5b2f17'], band: ['#e6bd8a', '#cb9560'], thick: 9 });
		if (b.at(4.25)) b.become({ liquid: ['#d2a273', '#c08d5f', '#a87548'], band: ['#fff8ee', '#f3dfc6'], thick: 14 });
		if (t > 3.74 && t < 4.82 && Math.random() < dt * 34) b.bit('cloud', 8 + rand(18), b.surface() + 6, rand(90), 90 + Math.random() * 90, 8 + Math.random() * 7, MILK, 1);
	},
	draw(c, layer, b, t) {
		const y = -126 + visit(t, 0.24, 3.02, -330, 0.5, 0.45), rim = -100;
		const up = hold(t, 3.0, 3.52, 4.78, 5.16), rot = lerp(0, 0.92, up) + 0.2 * seg(t, 3.5, 4.6) * up, lip = rim - lerp(44, 22, smooth(seg(t, 3.9, 4.4)));
		const [px, py] = tip(up, [-150 - visit(t, 0.34, 4.82, 330, 0.55, 0.5), -2], pitcherLip, 1.12, rot, -4 + Math.sin(t * 9) * 4 * up, lip);
		if (layer === 'in') {
			for (const k of [-10, 10]) jet(c, t, 1.95, 2.92, k, -126, -k, b.surface(k), 4.2, hex('#8f4f24'));
			jet(c, t, 3.52, 4.76, -4 + Math.sin(t * 9) * 4, lip + 1, 44, b.surface(8), lerp(8, 13, seg(t, 3.9, 4.5)), MILK);
		}
		if (layer !== 'front' || t < 0.24) return;
		if (t > 1.45 && t < 3.6) place(c, -152, -34 + visit(t, 1.45, 3.02, -330, 0.4, 0.45), 0, 1, () => wand(c));
		if (t > 1.45) place(c, 0, y - 43 + visit(t, 1.45, 99, -330, 0.4), 0, 1, () => group(c, hold(t, 1.75, 2.1, 2.75, 3) * 0.86));
		place(c, 0, y, 0, 1, () => portafilter(c, seg(t, 0.9, 1.45), smooth(seg(t, 1.6, 1.8)), 1 - smooth(seg(t, 1.76, 1.95)) * 0.36));
		mill(c, t, 0.26, 0.82, 1.34, -187);
		const swirl = hold(t, 1.75, 2.05, 2.8, 3.05);
		if (t > 0.34) place(c, px + Math.sin(t * 60) * 0.5 * swirl, py, rot, 1.12, () => pitcher(c));
		steamPlume(c, px, py - 66, 14, 105, t * 2.6, swirl * 1.3 + 0.4 * seg(t, 2.9, 3.1) * (1 - up));
	},
};

const bourbon: Look = { liquid: ['#ffb545', '#ee8a1b', '#b9520b'], band: ['#ffdc98', '#ffdc98'], thick: 2.2 };
const rocks: Recipe = {
	name: 'Whiskey on the rocks', kind: 'whiskey', shape: shapes.tumbler, zoom: 1, dur: 3.7, look: bourbon,
	stages: [[0, 'Pouring a measure'], [2.1, 'One big cube']],
	tick(b, t, dt) {
		if (t < 2.2) b.look(-26, 0.74);
		b.fill(1.2, 2.25, 0.46, dt, 4);
		if (b.at(2.35)) b.add('ice', 4, -300, 62, 62, { floats: true, rot: -0.5, vy: 60 });
	},
	draw(c, layer, b, t) {
		const p: Pour = { a: 0.35, from: 0.92, to: 1.98, kind: 'whiskey', color: '#f39a2b', rim: -158 };
		if (layer === 'in') bottlePour(c, 'jet', b, t, p);
		if (layer === 'front') bottlePour(c, 'bottle', b, t, p);
	},
};

const ORANGE: RGB = [255, 176, 84], LEMON: RGB = [255, 232, 130];
const oldFashioned: Recipe = {
	name: 'Old Fashioned', kind: 'whiskey', shape: shapes.rocks, zoom: 1.08, dur: 5.6,
	look: { liquid: ['#f9a03c', '#dd7420', '#99400c'], band: ['#ffd08a', '#ffc070'], thick: 2.2 },
	stages: [[0, 'Sugar and bitters'], [1.5, 'Muddling'], [2.1, 'Bourbon over a big cube'], [3.4, 'Stirring'], [4.2, 'Orange peel on top']],
	tick(b, t, dt) {
		if (t < 1.6) b.look(6, 0.95);
		else if (t < 3.2) b.look(-26, 0.78);
		else if (t < 4.6) b.look(0, 0.88);
		if (b.at(0.42)) b.add('sugar', 0, -300, 23, 23, { vy: 320, rot: 0.7, lie: 0.04 });
		const lump = b.find('sugar');
		for (const q of [0.98, 1.16, 1.34]) if (b.at(q)) for (let i = 0; i < 3; i++) b.bit('drop', 1 + rand(7), -148 - i * 7, 0, 160, 2.3, [150, 48, 20], 1, -40);
		if (lump) {
			lump.stain = seg(t, 1.15, 1.6);
			lump.melt = seg(t, 1.72, 2.1);
		}
		b.fill(1.75, 2.1, 0.06, dt);
		if (b.at(2.0)) b.add('ice', 0, -270, 60, 60, { floats: true, rot: 0.45, vy: 100 });
		b.fill(2.72, 3.55, 0.57, dt, 4);
		if (t > 3.5 && t < 4.15) b.swirl(Math.sin((t - 3.4) * 10.5), dt);
		oils(b, t, 4.05, 4.75, -196, ORANGE);
		if (b.at(4.75)) b.add('orange', 10, -192, 66, 16, { rot: 0.1, home: [37, -118, -1.12] });
	},
	draw(c, layer, b, t) {
		const p: Pour = { a: 2.0, from: 2.45, to: 3.3, x: -6, kind: 'whiskey', color: '#f39a2b', rim: -132 };
		if (layer === 'in') bottlePour(c, 'jet', b, t, p);
		if (layer === 'stir') {
			if (t > 1.5 && t < 2.35) place(c, Math.sin(t * 24) * 7, -20 - Math.abs(Math.sin(t * 13)) * 7 + visit(t, 1.5, 1.98, -330, 0.24, 0.35), Math.sin(t * 24) * 0.05 + 0.07, 1, () => muddler(c));
			stirring(c, b, t, 3.35, 4.1, -20, 40, b.surface());
		}
		if (layer !== 'front') return;
		const dash = [0.98, 1.16, 1.34].reduce((n, q) => n + Math.max(0, 1 - Math.abs(t - q) * 13), 0);
		if (t > 0.55 && t < 2) place(c, -3 - visit(t, 0.55, 1.38, 270, 0.36, 0.36), -162 + dash * 12, lerp(1.2, 2.7, smooth(seg(t, 0.6, 0.92))) - 1.3 * smooth(seg(t, 1.38, 1.7)), 1, () => bitters(c));
		bottlePour(c, 'bottle', b, t, p);
		express(c, 'orange', t, 4.05, 4.75, -192, 66);
	},
};

const chunks = [[-16, 24, 40, 0.12], [15, 52, 38, -0.2], [-13, 82, 36, 0.3]];
const manhattan: Recipe = {
	name: 'Manhattan', kind: 'whiskey', shape: shapes.coupe, zoom: 1, dur: 5.6,
	look: { liquid: ['#e4632f', '#b83a18', '#761c0c'], band: ['#ffa873', '#f28d55'], thick: 2.2 },
	stages: [[0, 'Rye and sweet vermouth'], [1.95, 'Stirring over ice'], [2.95, 'Straining'], [4.4, 'A cherry']],
	tick(b, t, dt) {
		if (t < 4.35) b.look(-58, 0.66);
		b.fill(3.72, 4.65, 0.78, dt, 4);
		if (b.at(4.5)) b.add('cherry', -4, -330, 21, 21, { vy: 60 });
	},
	draw(c, layer, b, t) {
		const g = shapes.mixer, up = hold(t, 2.85, 3.35, 4.5, 4.95), rot = (1.0 + 0.72 * seg(t, 3.4, 4.5)) * up, lip: [number, number] = [52, -132];
		const [x, y] = tip(up, [-172 - visit(t, 0.3, 4.6, 330, 0.55, 0.5), 0], lip, 1, rot, -14, -186);
		if (layer === 'in') jet(c, t, 3.42, 4.5, -11, -184, 40, b.surface(4), 7.5, [206, 74, 32]);
		if (layer !== 'front' || t < 0.3) return;
		const lv = 0.24 * seg(t, 1.05, 1.5) + 0.2 * seg(t, 1.55, 1.95), flat = -(13 + lv * 119), color = mix([240, 146, 40], [196, 60, 24], smooth(seg(t, 1.6, 2.5)));
		const rye: Pour = { a: 0.4, from: 0.85, to: 1.35, x: -174, kind: 'whiskey', color: '#f39a2b', rim: -136, hit: flat }, red: Pour = { a: 0.95, from: 1.4, to: 1.85, x: -168, side: -1, kind: 'vermouth', color: '#8c2f1c', rim: -136, hit: flat };
		place(c, x, y, rot, 1, () => {
			glassBack(c, g, 1);
			c.save();
			interior(c, g);
			c.clip();
			if (t < 2.4) c.save(), c.translate(-x, -y), bottlePour(c, 'jet', b, t, rye), bottlePour(c, 'jet', b, t, red), c.restore();
			if (lv > 0) {
				c.save();
				c.rotate(-rot);
				const line = lerp(flat, lip[0] * Math.sin(rot) + lip[1] * Math.cos(rot) + 2, smooth(seg(up, 0.45, 0.95))), left = 1 - seg(t, 4.35, 4.55), q = c.createLinearGradient(0, line, 0, line + 70);
				q.addColorStop(0, `rgb(${mix(color, [255, 190, 110], 0.35).map(Math.round).join(' ')} / ${left})`);
				q.addColorStop(1, `rgb(${mix(color, [90, 20, 5], 0.35).map(Math.round).join(' ')} / ${left})`);
				c.fillStyle = q;
				c.beginPath();
				c.moveTo(-220, 260);
				for (let i = -220; i <= 220; i += 8) c.lineTo(i, line + Math.sin(i * 0.09 + t * 11) * (1.4 + 1.6 * hold(t, 2, 2.2, 2.8, 3)));
				c.lineTo(220, 260);
				c.fill();
				c.restore();
			}
			const round = hold(t, 2.05, 2.3, 2.75, 3);
			for (const [i, [ix, iy, w, r]] of chunks.entries()) {
				const fall = visit(t, 0.42 + i * 0.07, 99, -170, 0.34), slide = up * (20 - i * 5);
				place(c, Math.min(25, ix + up * 30) * (1 - round) + Math.sin((t - 2.05) * 10.5 + i * 2.1) * 15 * round, -iy - lv * 10 + fall - slide, r + Math.sin(t * 7 + i) * 0.1 * round, 1, () => ice(c, w, w));
			}
			c.restore();
			if (t < 3) stirring(c, b, t, 1.9, 2.75, -13, 26, flat);
			if (t > 2.7) place(c, 0, -134 + visit(t, 2.7, 99, -150, 0.25), 0, 1, () => {
				c.fillStyle = '#b9b0a7';
				c.beginPath(); c.roundRect(-55, -4, 110, 6, 3); c.fill();
				c.strokeStyle = '#efe9e2'; c.lineWidth = 1.6;
				c.beginPath();
				for (let i = 0; i <= 60; i++) c.lineTo(-44 + i * 1.47, 4 + Math.sin(i * 1.3) * 3);
				c.stroke();
			});
			glassFront(c, g, 1);
		});
		bottlePour(c, 'bottle', b, t, rye);
		bottlePour(c, 'bottle', b, t, red);
	},
};

const whiskeySour: Recipe = {
	name: 'Whiskey Sour', kind: 'whiskey', shape: shapes.sour, zoom: 1, dur: 5.8,
	look: { liquid: ['#ffd06a', '#f7b544', '#e08f26'], band: ['#fffaf0', '#ffe6bb'], thick: 21 },
	stages: [[0, 'Bourbon and lemon'], [1.05, 'Egg white'], [1.8, 'Shaking hard'], [3.0, 'Straining'], [4.55, 'Three drops of bitters']],
	tick(b, t, dt) {
		if (t < 1.75) b.look(-66, 0.72);
		else if (t < 4.4) b.look(-52, 0.68);
		else if (t < 5.3) b.look(0, 0.94);
		if (t > 0.84 && t < 1.08 && Math.random() < dt * 40) b.bit('drop', -146 + rand(22), -152, rand(12), 40, 1.8, [255, 226, 90], 1, -108);
		b.fill(3.72, 4.55, 0.9, dt, 4);
		for (const [i, q] of [4.86, 5.02, 5.18].entries()) {
			if (b.at(q)) b.bit('drop', (i - 1) * 17, -216, 0, 60, 2.5, [142, 40, 18]);
			if (b.at(q + 0.24)) b.add('dash', (i - 1) * 17, 0, 9, 3.6);
		}
	},
	draw(c, layer, b, t) {
		const up = hold(t, 2.8, 3.32, 4.42, 4.9), shake = hold(t, 1.85, 2.05, 2.72, 2.95), beat = Math.sin(t * 52);
		const rot = up * (1.12 + 0.6 * seg(t, 3.4, 4.4)) + shake * (0.62 + beat * 0.1);
		const [tx, ty] = tip(up, [-160 - visit(t, 0.3, 4.52, 330, 0.55, 0.5), 0], shakerLip, 1.1, rot, -14, -190);
		const x = tx + shake * (6 + beat * 15), y = ty - shake * (72 - beat * 21);
		if (layer === 'in') {
			jet(c, t, 3.42, 4.42, -11, -188, 40, b.surface(4), 8, [255, 214, 130]);
			return;
		}
		if (layer !== 'front' || t < 0.3) return;
		const shut = seg(t, 1.56, 1.84), rye: Pour = { a: 0.36, from: 0.8, to: 1.2, x: -166, kind: 'whiskey', color: '#f39a2b', rim: -112, hit: -80 };
		if (t < 1.8) {
			bottlePour(c, 'jet', b, t, rye);
			const squeeze = hold(t, 0.8, 0.92, 1.02, 1.12);
			if (t > 0.42) place(c, -146 + visit(t, 0.42, 1.08, 330, 0.42, 0.36), -158 - visit(t, 0.42, 1.08, 120, 0.42, 0.36), 0.1, 1, () => citrus(c, squeeze));
			if (t > 0.95) {
				const gap = 13 * smooth(seg(t, 1.24, 1.32)), sx = -158, sy = -150 - visit(t, 0.96, 1.46, 330, 0.3, 0.3);
				jet(c, t, 1.27, 1.42, sx, -146, 0, -88, 15, [255, 250, 232]);
				place(c, sx, sy, 0, 1, () => egg(c, gap));
			}
		}
		if (t < 5.4) place(c, x, y, rot, 1.1, () => {
			place(c, 0, -112 + visit(t, 3.02, 99, 0) - (t < 3 ? (1 - back(shut)) * 250 : 170 * seg(t, 3.02, 3.4) ** 2), t < 3 ? 0 : seg(t, 3.02, 3.4) * 1.6, 1, () => { if (t > 1.56 && t < 3.4) shakerCap(c); });
			place(c, 0, (1 - back(shut)) * -200, 0, 1, () => { if (t > 1.56) { c.save(); c.beginPath(); c.rect(-60, -118, 120, 34); c.clip(); shaker(c, 0, 0); c.restore(); } });
			shaker(c, 1, smooth(seg(t, 2, 2.8)));
		});
		bottlePour(c, 'bottle', b, t, rye);
		const dash = [4.86, 5.02, 5.18].reduce((n, q) => n + Math.max(0, 1 - Math.abs(t - q) * 13), 0);
		if (t > 4.45) place(c, lerp(-17, 17, smooth(seg(t, 4.9, 5.18))) - 300 * (1 - back(seg(t, 4.45, 4.85))), -222 + dash * 10 - 200 * seg(t, 5.24, 5.7) ** 2, lerp(1.2, 2.6, smooth(seg(t, 4.5, 4.82))), 1, () => bitters(c));
	},
};

const highball: Recipe = {
	name: 'Highball', kind: 'whiskey', shape: shapes.highball, zoom: 0.96, dur: 5.3, fizz: true,
	look: { liquid: ['#ffbe55', '#f49c2c', '#d87a14'], band: ['#ffe2a6', '#ffe2a6'], thick: 2.2 },
	stages: [[0, 'Ice to the brim'], [0.95, 'A measure of whiskey'], [1.95, 'Topping with soda'], [3.25, 'One lift of the spoon'], [4.0, 'Lemon peel']],
	tick(b, t, dt) {
		if (t < 4.3) b.look(t < 1.8 ? -30 : 26, 0.68);
		for (const [i, q] of [0.36, 0.5, 0.64].entries()) if (b.at(q)) b.add('ice', (i % 2 ? 5 : -4), -340 - i * 20, 62 - i, 50, { vy: 520, clear: 0.72, rot: i % 2 ? 0.5 : -0.4, lie: [0.05, -0.07, 0.09][i], on: b.find('ice') });
		b.fill(1.4, 2.0, 0.24, dt, 6);
		b.fill(2.35, 3.4, 0.86, dt, -6);
		if (b.at(2.4)) b.become({ liquid: ['#ffd884', '#f9bf54', '#e9a036'], band: ['#fff4d6', '#ffeec4'], thick: 4 });
		if (b.at(3.6)) b.become({ liquid: ['#ffcf74', '#f5b445', '#e0932a'], band: ['#fff0c9', '#fff0c9'], thick: 2.2 });
		if (t > 2.4 && t < 3.3 && Math.random() < dt * 24) b.bit('cloud', rand(50), b.surface() + 10, rand(40), 130, 7, [255, 246, 220], 0.8);
		oils(b, t, 3.95, 4.55, -252, LEMON);
		if (b.at(4.55)) b.add('lemon', 10, -250, 74, 14, { rot: 0.1, home: [38, -196, -1.0] });
	},
	draw(c, layer, b, t) {
		const p: Pour = { a: 0.72, from: 1.16, to: 1.8, kind: 'whiskey', color: '#f39a2b', rim: -200 }, q: Pour = { a: 1.68, from: 2.1, to: 3.16, side: -1, kind: 'soda', color: '#f2f7f4', rim: -200, w: 7 };
		if (layer === 'in') bottlePour(c, 'jet', b, t, p), bottlePour(c, 'jet', b, t, q);
		if (layer === 'stir' && t > 3.2 && t < 4.3) spoon(c, 34, -22 - hold(t, 3.5, 3.68, 3.72, 3.9) * 46 + visit(t, 3.2, 3.86, -330, 0.3, 0.4), 14, b.surface());
		if (layer !== 'front') return;
		bottlePour(c, 'bottle', b, t, p);
		bottlePour(c, 'bottle', b, t, q);
		express(c, 'lemon', t, 3.95, 4.55, -250, 74);
	},
};

const boulevardier: Recipe = {
	name: 'Boulevardier', kind: 'whiskey', shape: shapes.rocks, zoom: 1.08, dur: 5.5, look: bourbon,
	stages: [[0, 'Bourbon first'], [1.4, 'Then Campari'], [2.2, 'And sweet vermouth'], [3.0, 'Stirring'], [3.95, 'Orange peel on top']],
	tick(b, t, dt) {
		if (t < 3.1) b.look([-24, 24, -24][+(t > 1.3) + +(t > 2.1)], 0.76);
		else if (t < 4.5) b.look(0, 0.88);
		if (b.at(0.4)) b.add('ball', 0, -300, 64, 64, { floats: true, vy: 460, rot: 0.3 });
		b.fill(1.12, 1.62, 0.26, dt, 4);
		b.fill(1.92, 2.36, 0.42, dt, -4);
		b.fill(2.66, 3.12, 0.58, dt, 4);
		const plume = (a: number, z: number, x: number, color: RGB) => { if (t > a && t < z && Math.random() < dt * 40) b.bit('cloud', x + rand(12), b.surface() + 5, rand(110), 110, 8, color, 1.1); };
		plume(1.92, 2.36, -6, [255, 40, 26]);
		plume(2.66, 3.12, 6, [110, 20, 14]);
		if (b.at(2.0)) b.become({ liquid: ['#ff8a35', '#f2551f', '#cf2f14'], band: ['#ffc08a', '#ffc08a'], thick: 2.2 });
		if (b.at(2.8)) b.become({ liquid: ['#ea4a28', '#c02a1a', '#7d1310'], band: ['#ff9a70', '#ff9a70'], thick: 2.2 });
		if (t > 3.15 && t < 3.8) b.swirl(Math.sin((t - 3.0) * 10.5), dt);
		oils(b, t, 3.8, 4.5, -196, ORANGE);
		if (b.at(4.5)) b.add('orange', 10, -192, 66, 16, { rot: 0.1, home: [38, -118, -1.12] });
	},
	draw(c, layer, b, t) {
		const pours: Pour[] = [
			{ a: 0.42, from: 0.84, to: 1.34, x: -6, kind: 'whiskey', color: '#f39a2b', rim: -132 },
			{ a: 1.18, from: 1.62, to: 2.08, x: 6, side: -1, kind: 'campari', color: '#f2301f', rim: -132 },
			{ a: 1.94, from: 2.36, to: 2.84, x: -6, kind: 'vermouth', color: '#7a2416', rim: -132 },
		];
		if (layer === 'in') for (const p of pours) bottlePour(c, 'jet', b, t, p);
		if (layer === 'stir') stirring(c, b, t, 3.0, 3.75, -20, 42, b.surface());
		if (layer !== 'front') return;
		for (const p of pours) bottlePour(c, 'bottle', b, t, p);
		express(c, 'orange', t, 3.8, 4.5, -192, 66);
	},
};

export const recipes: Recipe[] = [pourOver, espresso, flatWhite, rocks, oldFashioned, manhattan, whiskeySour, highball, boulevardier];
