import { clamp, lerp, smooth } from './motion';
import { type C, type RGB, type Shape, back, cherry, css, glassBack, glassFront, hex, ice, inside, interior, mix, morph, peel, place, seg, shapes, steamPlume, sugar } from './drink-tools';

export type Kind = 'coffee' | 'whiskey';
/** Liquid from the surface down, then the band floating on it and how thick that is. */
export interface Look { liquid: string[]; band: string[]; thick: number }
/** `in` is behind the drink, `stir` over it but behind the glass, `front` over everything. */
export type Layer = 'in' | 'stir' | 'front';
export interface Recipe {
	name: string;
	kind: Kind;
	shape: Shape;
	look: Look;
	zoom: number;
	dur: number;
	stages: [number, string][];
	fizz?: boolean;
	tick(b: Bar, t: number, dt: number): void;
	draw(c: C, layer: Layer, b: Bar, t: number): void;
}
interface Solid {
	type: 'ice' | 'ball' | 'sugar' | 'cherry' | 'orange' | 'lemon' | 'dash';
	x: number; y: number; w: number; h: number; vx: number; vy: number; rot: number; vr: number; lie: number;
	on?: Solid; home?: [number, number, number]; floats?: boolean; wet?: boolean; gone?: number; stain: number; melt: number; clear: number;
}
interface Bit { type: 'drop' | 'ground' | 'cloud' | 'bubble' | 'mist'; x: number; y: number; vx: number; vy: number; r: number; age: number; life: number; color: RGB; to?: number }

const N = 44, PULL = 1500, PACE = 1.12;
const palette = (l: Look) => [...l.liquid, ...l.band].map(hex);

export class Bar {
	recipe: Recipe;
	t = 0;
	level = 0;
	shape: Shape;
	/** Pointer movement, in pixels, still to be felt by the surface. */
	push = 0;
	steam = 0;
	private was = 0;
	private clock = 0;
	private draining = false;
	private from: Shape;
	private want: RGB[];
	private colors: RGB[];
	private thick = 0;
	private wantThick = 0;
	private dark = 0;
	private old: { recipe: Recipe; t: number; gone: number } | null = null;
	private y = new Float32Array(N);
	private v = new Float32Array(N);
	private solids: Solid[] = [];
	private bits: Bit[] = [];
	private cam = { x: 0, z: 1, vx: 0, vz: 0 };
	private aim = { x: 0, z: 1 };

	constructor(recipe: Recipe) {
		this.recipe = recipe;
		this.shape = this.from = recipe.shape;
		this.want = this.colors = palette(recipe.look);
		this.dark = recipe.kind === 'whiskey' ? 1 : 0;
		this.start(recipe);
		this.finish();
	}
	get busy() { return this.t < this.recipe.dur; }

	start(recipe: Recipe) {
		if (this.busy && this.t > 0) this.old = { recipe: this.recipe, t: this.t, gone: 0 };
		this.recipe = recipe;
		this.from = this.shape;
		this.t = this.was = 0;
		this.draining = true;
		for (const s of this.solids) if (s.gone === undefined) Object.assign(s, { gone: 0, vy: -430 - Math.random() * 90, vx: 60 + s.x * 1.5, vr: 3 + Math.random() * 2 });
	}
	/** Skips to the finished drink by running the whole recipe without drawing it. */
	finish() {
		for (let i = (this.recipe.dur + 3) * 60; i > 0; i--) this.step(1 / 60);
		this.y.fill(0);
		this.v.fill(0);
	}

	// What recipes can do
	at(t: number) { return this.was < t && this.t >= t; }
	fill(a: number, b: number, to: number, dt: number, x = 0) {
		if (this.t < a || this.t > b) return;
		this.level += (to - this.level) * Math.min(1, dt / Math.max(dt, b - this.t));
		const i = this.index(x);
		for (let k = -2; k <= 2; k++) this.v[clamp(i + k, 0, N - 1)] += (Math.random() - 0.35) * 26;
	}
	become(look: Look) { this.want = palette(look); this.wantThick = look.thick; }
	look(x: number, z: number) { this.aim.x = x; this.aim.z = z; }
	add(type: Solid['type'], x: number, y: number, w: number, h: number, more: Partial<Solid> = {}) {
		const s: Solid = { type, x, y, w, h, vx: 0, vy: 0, rot: 0, vr: 0, lie: 0, stain: 0, melt: 0, clear: 1, ...more };
		this.solids.push(s);
		return s;
	}
	find(type: Solid['type']) { return this.solids.findLast((s) => s.type === type && s.gone === undefined); }
	bit(type: Bit['type'], x: number, y: number, vx: number, vy: number, r: number, color: RGB, life = 1.5, to?: number) {
		this.bits.push({ type, x, y, vx, vy, r, age: 0, life, color, to });
	}
	surface(x = 0) { return -(this.shape.floor + this.level * (this.shape.h - this.shape.floor)) + this.y[this.index(x)]; }
	get half() { return Math.max(8, inside(this.shape, this.level * (this.shape.h - this.shape.floor))); }
	swirl(dir: number, dt: number) {
		for (let i = 0; i < N; i++) this.v[i] += (dir * (i / (N - 1) - 0.5) * 420 + 130 * Math.exp(-(((i - N / 2) / 7) ** 2))) * dt;
	}
	splash(x: number, power: number) {
		const mid = this.index(x);
		for (let i = Math.max(0, mid - 8); i <= Math.min(N - 1, mid + 8); i++) this.v[i] -= power;
		for (let i = 0; i < power / 9; i++) this.bit('drop', x + (Math.random() - 0.5) * 34, this.surface(x) - 4, (Math.random() - 0.5) * 130, -power * (1.1 + Math.random() * 1.3), 1.2 + Math.random() * 1.9, this.colors[3]);
	}
	private index(x: number) { return clamp(Math.round((x / this.half / 2 + 0.5) * (N - 1)), 0, N - 1); }

	step(dt: number) {
		const r = this.recipe;
		this.clock += dt;
		this.was = this.t;
		this.t += dt * PACE;
		if (this.old && (this.old.gone += dt * 3.2) >= 1) this.old = null;
		this.dark = lerp(this.dark, r.kind === 'whiskey' ? 1 : 0, dt * 4.5);
		if (this.draining) {
			this.level = Math.max(0, this.level - dt * 1.7);
			if (!this.level) {
				this.draining = false;
				this.become(r.look);
				this.colors = this.want;
				this.thick = this.wantThick;
			}
		}
		this.shape = morph(this.from, r.shape, back(seg(this.t, 0.12, 0.72)));
		this.aim = { x: 0, z: r.zoom };
		if (this.busy || this.was < r.dur) r.tick(this, this.t, dt * PACE);
		this.colors = this.colors.map((c, i) => mix(c, this.want[i], 1 - Math.exp(-dt * 3.4)));
		this.thick = lerp(this.thick, this.wantThick, 1 - Math.exp(-dt * 3.4));
		this.steam = lerp(this.steam, r.kind === 'coffee' && !this.draining && this.level > 0.3 ? 1 : 0, dt * 2);
		for (const [k, v] of [['x', 'vx'], ['z', 'vz']] as const) {
			this.cam[v] += ((this.aim[k] - this.cam[k]) * 34 - this.cam[v] * 11) * dt;
			this.cam[k] += this.cam[v] * dt;
		}
		if (r.fizz && !this.draining && this.level > 0.05 && Math.random() < dt * (this.busy ? 70 : 17)) {
			const x = (Math.random() - 0.5) * 78;
			this.bit('bubble', x, -this.shape.floor - Math.random() * 30, 0, -45 - Math.random() * 45, 0.8 + Math.random() * 1.5, [255, 250, 232], 6);
		}
		this.waves(dt);
		this.fall(dt);
	}

	// The surface is a row of springs. Moving the pointer tilts it, pouring disturbs it.
	private waves(dt: number) {
		const { y, v } = this, most = 16 * Math.min(1, this.half / 64);
		for (let k = 0; k < 3; k++) {
			for (let i = 0; i < N; i++) {
				const l = y[Math.max(0, i - 1)], r = y[Math.min(N - 1, i + 1)];
				v[i] += (-26 * y[i] + 900 * (l + r - 2 * y[i])) * (dt / 3) + this.push * (0.5 - i / (N - 1)) * 0.9;
			}
			for (let i = 0; i < N; i++) { v[i] *= 0.985; y[i] = clamp(y[i] + v[i] * (dt / 3), -most, most); }
		}
		this.push = 0;
	}
	private fall(dt: number) {
		const tilt = this.y[30] - this.y[14];
		for (const s of this.solids) {
			if (s.gone !== undefined) {
				s.gone += dt * 2.5;
				s.vy += PULL * 0.55 * dt;
				s.x += s.vx * dt;
				s.y += s.vy * dt;
				s.rot += s.vr * dt;
				continue;
			}
			const top = this.surface(s.x), under = this.level > 0.02 ? clamp((s.y + s.h / 2 - top) / s.h) : 0;
			if (s.type === 'dash') { s.y = top + 3; continue; }
			if (s.home) {
				const [x, y, rot] = s.home, k = s.wet ? 1 : clamp((s.y - y + 60) / 60);
				if (s.y > y) s.wet = true;
				s.vy += (s.wet ? (y - s.y) * 260 - s.vy * 16 : PULL * 0.6) * dt;
				s.y += s.vy * dt;
				s.x = lerp(s.x, x, k * dt * 11);
				s.rot = lerp(s.rot, rot + tilt * 0.012, (0.3 + k) * dt * 9);
				continue;
			}
			const base = (s.on ? s.on.y - s.on.h / 2 : -this.shape.floor) - s.h / 2;
			s.vy += PULL * dt;
			if (under) {
				if (!s.wet && s.vy > 80) this.splash(s.x, Math.min(95, s.vy * s.w * 0.0036) * clamp(this.level * 3));
				s.wet = true;
				if (s.floats) s.vy -= (under * PULL * dt) / 0.77;
				s.vy -= s.vy * Math.min(1, (s.floats ? 7 : 11) * under * dt);
			}
			s.y += s.vy * dt;
			if (s.y > base) { s.y = base; s.vy *= -0.24; }
			const free = s.floats && s.y < base - 2 && under > 0.2;
			s.rot = lerp(s.rot, free ? 0.16 + tilt * 0.045 + Math.sin(this.clock * 0.9) * 0.03 : s.lie, dt * (free ? 5 : 9));
		}
		this.solids = this.solids.filter((s) => (s.gone ?? 0) < 1 && s.melt < 1);
		const half = this.half;
		for (const b of this.bits) {
			b.age += dt;
			b.x += b.vx * dt;
			b.y += b.vy * dt;
			if (b.type === 'drop' || b.type === 'ground') b.vy += 1150 * dt;
			if (b.type === 'cloud') { b.vy *= 1 - 2.6 * dt; b.vx *= 1 - 1.6 * dt; b.r += dt * 17; }
			if (b.type === 'mist') { b.vx *= 1 - 5 * dt; b.vy = b.vy * (1 - 5 * dt) + 60 * dt; }
			if (b.type === 'bubble') {
				b.x += Math.sin(b.age * 6 + b.r * 9) * 9 * dt;
				if (b.y < this.surface(b.x) + 3) b.life = 0;
			}
			if (b.type === 'drop' && b.vy > 0) {
				const within = Math.abs(b.x) < half && b.y < 0;
				if (b.y > (within ? (this.level > 0.02 ? this.surface(b.x) : -this.shape.floor) : 0)) {
					b.life = 0;
					if (within) this.v[this.index(b.x)] += 26;
				}
			}
			if (b.to !== undefined && b.y > b.to) b.life = 0;
		}
		this.bits = this.bits.filter((b) => b.age < b.life);
	}

	private solid(c: C, s: Solid) {
		c.save();
		if (s.gone !== undefined) c.globalAlpha *= 1 - smooth(s.gone);
		c.globalAlpha *= (1 - s.melt) * s.clear;
		place(c, s.x, s.y + s.melt * s.h * 0.4, s.rot, 1, () => {
			if (s.type === 'ice') ice(c, s.w, s.h);
			else if (s.type === 'ball') ice(c, s.w, s.h, true);
			else if (s.type === 'cherry') cherry(c, s.w / 2);
			else if (s.type === 'sugar') sugar(c, (s.w / 2) * (1 - s.melt * 0.3), s.stain);
			else if (s.type === 'dash') { c.fillStyle = '#9c3a1c'; c.beginPath(); c.ellipse(0, 0, s.w / 2, s.h / 2, 0, 0, 7); c.fill(); }
			else peel(c, s.type, s.type === 'orange' ? 3 : 7.6, s.type === 'orange' ? 1.5 : 2.4, s.w);
		});
		c.restore();
	}
	private specks(c: C, types: Bit['type'][]) {
		for (const b of this.bits) {
			if (!types.includes(b.type)) continue;
			const left = 1 - b.age / b.life;
			if (b.type === 'cloud') {
				const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
				g.addColorStop(0, css(b.color, 0.55 * left));
				g.addColorStop(1, css(b.color, 0));
				c.fillStyle = g;
			} else c.fillStyle = css(b.color, b.type === 'mist' ? 0.85 * left : b.type === 'bubble' ? 0.7 : 1);
			c.beginPath();
			const long = b.type === 'drop' ? 1 + Math.min(0.9, Math.abs(b.vy) / 420) : 1;
			c.ellipse(b.x, b.y, b.r, b.r * long, 0, 0, 7);
			c.fill();
		}
	}

	draw(c: C, W: number, H: number) {
		const { shape: g, recipe: r, dark, t } = this, z = this.cam.z, s = Math.min(W, H) / 312;
		c.clearRect(0, 0, W, H);
		c.save();
		c.translate(W * 0.57, H * lerp(0.876, 0.815, clamp((0.95 - z) / 0.3)));
		c.scale(s * z, s * z);
		c.translate(-this.cam.x, 0);

		const wide = Math.max(g.out[0], g.out[g.out.length >> 1], g.saucer * 42), glow = this.colors[1];
		c.fillStyle = css(mix([110, 60, 25], mix([255, 160, 50], glow, 0.4), dark), 0.16);
		for (const k of [1, 0.8]) { c.beginPath(); c.ellipse(4, 2, wide * 1.24 * k, 9 * k, 0, 0, 7); c.fill(); }

		steamPlume(c, 0, -g.h + 40, 32 * Math.min(1, g.out.at(-1)! / 71), 106 * lerp(0.75, 1, g.h / 158), this.clock, this.steam * (1 - dark));
		glassBack(c, g, dark);
		if (this.busy) r.draw(c, 'in', this, t);

		c.save();
		interior(c, g);
		c.clip();
		if (this.level > 0.004) {
			const top = this.surface() - this.y[this.index(0)], half = this.half + 3, [a, m, z2, f1, f2] = this.colors;
			const edge = (off: number) => { for (let i = 0; i < N; i++) c.lineTo(lerp(-half, half, i / (N - 1)), top + this.y[i] + off); };
			let q = c.createLinearGradient(0, top, 0, -g.floor);
			q.addColorStop(0, css(a)); q.addColorStop(0.5, css(m)); q.addColorStop(1, css(z2));
			c.fillStyle = q;
			c.beginPath();
			edge(0);
			c.lineTo(90, -g.floor + 4);
			c.lineTo(-90, -g.floor + 4);
			c.fill();
			// light bends through the drink: brighter down the lit side, darker at the far wall
			c.save();
			c.clip();
			q = c.createLinearGradient(-half, 0, half, 0);
			for (const [at, color, o] of [[0, '0 0 0', 0.12], [0.07, '255 236 200', 0.2], [0.24, '255 236 200', 0], [0.8, '20 5 0', 0], [0.95, '20 5 0', 0.17], [1, '255 230 190', 0.14]] as const) q.addColorStop(at, `rgb(${color} / ${o})`);
			c.fillStyle = q;
			c.fillRect(-90, top - 20, 180, 220);
			this.specks(c, ['cloud', 'bubble']);
			c.restore();
			const foam = this.wantThick > 12, thick = this.thick * smooth(this.level * 2);
			q = c.createLinearGradient(0, top, 0, top + thick);
			q.addColorStop(0, css(f1)); q.addColorStop(1, css(f2));
			c.fillStyle = q;
			c.beginPath();
			edge(0);
			for (let i = N - 1; i >= 0; i--) c.lineTo(lerp(-half, half, i / (N - 1)), top + this.y[i] + thick * (foam ? 1 + Math.sin(i * 0.52) * 0.05 + Math.sin(i * 0.21 + 1) * 0.05 : 1));
			c.fill();
			if (foam && thick > 7) for (let i = 0; i < 26; i++) {
				const x = Math.sin(i * 47.3) * half * 0.94, e = 0.7 + Math.abs(Math.sin(i * 9.1)) * 1.1;
				c.fillStyle = `rgb(255 255 255 / ${0.12 + 0.24 * Math.abs(Math.sin(i * 5.7))})`;
				c.beginPath();
				c.arc(x, top + this.y[this.index(x)] + 2 + Math.abs(Math.sin(i * 21.7)) * (thick - 5), e, 0, 7);
				c.fill();
			}
		}
		c.restore();
		c.save();
		interior(c, g);
		c.rect(-g.inn.at(-1)!, -g.h - 600, g.inn.at(-1)! * 2, 600.5);
		c.clip();
		for (const o of this.solids) if (o.gone === undefined && !o.home) this.solid(c, o);
		c.restore();
		for (const o of this.solids) if (o.gone !== undefined || o.home) this.solid(c, o);
		if (this.busy) r.draw(c, 'stir', this, t);
		this.specks(c, ['drop']);
		glassFront(c, g, dark);
		this.specks(c, ['ground', 'mist']);
		if (this.busy) r.draw(c, 'front', this, t);
		if (this.old) {
			c.globalAlpha = 1 - smooth(this.old.gone);
			c.translate(0, -90 * this.old.gone ** 2);
			this.old.recipe.draw(c, 'front', this, this.old.t);
		}
		c.restore();
	}
}
export { shapes };
