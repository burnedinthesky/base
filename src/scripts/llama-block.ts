import { clamp, lerp, reduced, smooth } from './motion';
import { halfBits, llama, meanSize, N, ternary } from './ternary';

// A model as a block: its face is a picture made of weights, its height is how many bits each weight takes.
// Squeezing it throws bits away until every weight is −1, 0 or 1, and the picture survives.
const FULL = 16, SMALL = Math.log2(3);
const DARK = [23, 32, 74], MID = [240, 86, 62], LIGHT = [255, 243, 226];
const css = (c: number[], a = 1) => `rgb(${c[0]} ${c[1]} ${c[2]} / ${a})`;
const tone = (w: number) => {
	const v = clamp(w, -1, 1), to = v < 0 ? DARK : LIGHT;
	return MID.map((m, i) => lerp(m, to[i], Math.abs(v)));
};

export const CYCLE = 10, SQUEEZE = 1.9, RESTORE = 8.4;

export function block() {
	const poses = [{}, { blink: true }, { chew: true }, { ear: true }].map(llama);
	const scale = meanSize(poses[0]);
	const small = poses.map((pose) => ternary(pose, scale));

	const picture = (w: number, h: number) => {
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d')!;
		return { canvas, ctx, image: ctx.createImageData(w, h) };
	};
	const face = picture(N, N), front = picture(N, FULL), side = picture(N, FULL);
	const edge = (at: (i: number) => number) => Array.from({ length: N }, (_, i) => ({ at: at(i), bits: halfBits(poses[0][at(i)]) }));
	const frontEdge = edge((i) => (N - 1) * N + i), sideEdge = edge((i) => (N - 1 - i) * N + N - 1);

	let squeezed = reduced, wind = 0, wave = 9, now = 0;
	const spring = (v: number) => ({ v, speed: 0 });
	const height = spring(squeezed ? SMALL : FULL), tilt = spring(squeezed ? 1 : 0), jelly = spring(0);
	const pull = (s: { v: number; speed: number }, to: number, k: number, d: number, dt: number) => {
		s.speed += ((to - s.v) * k - s.speed * d) * dt;
		s.v += s.speed * dt;
	};
	interface Crumb { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; color: string }
	let crumbs: Crumb[] = [], spill = 0;

	/** Back to a full 16-bit model. */
	const reset = () => {
		squeezed = reduced;
		wind = 0;
		wave = 9;
		height.v = squeezed ? SMALL : FULL;
		tilt.v = squeezed ? 1 : 0;
		height.speed = tilt.speed = jelly.v = jelly.speed = spill = 0;
		crumbs = [];
	};

	/** `age` is the time since the slide came up. */
	const step = (dt: number, age: number) => {
		now = age;
		const at = age % CYCLE, want = at > SQUEEZE && at < RESTORE;
		if (want !== squeezed) {
			squeezed = want;
			wind = want ? 0.2 : 0;
			wave = want ? -0.2 : 0;
		}
		wave += dt;
		wind -= dt;
		const goal = wind > 0 ? FULL + 2.4 : squeezed ? SMALL : FULL;
		const before = height.v;
		pull(height, goal, squeezed ? 420 : 170, squeezed ? 30 : 15, dt);
		if (height.v < SMALL) {
			jelly.speed += height.speed * -0.035;
			height.v = SMALL;
			height.speed *= -0.25;
		}
		pull(tilt, squeezed && wind <= 0 ? 1 : 0, 60, 11, dt);
		pull(jelly, 0, 330, 13, dt);

		// The bits that no longer fit are pushed out along the two near edges
		if (squeezed && wind <= 0) spill += Math.max(0, before - height.v) * 7;
		for (; spill >= 1; spill--) {
			const along = Math.random() - 0.5, onSide = Math.random() < 0.35, out = 0.3 + Math.random() * (onSide ? 0.5 : 1);
			crumbs.push({
				x: onSide ? 0.5 : along, z: onSide ? Math.abs(along) : 0.5, y: Math.random() * 0.3,
				vx: onSide ? out : along * 1.6, vz: onSide ? along * 1.6 : out, vy: 0.2 + Math.random() * 1.4,
				age: 0, life: 0.6 + Math.random() * 0.7, size: 0.018 + Math.random() * 0.014, color: css(tone(Math.random() * 2 - 1)),
			});
		}
		for (const c of crumbs) {
			c.age += dt;
			c.vy -= 6.5 * dt;
			c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
		}
		crumbs = crumbs.filter((c) => c.age < c.life);
	};

	/** Draws the block standing at x0, y0, and the key to its shades with its right edge at keyX. */
	const draw = (ctx: CanvasRenderingContext2D, x0: number, y0: number, s: number, keyX: number, keyY: number) => {
		const size = 138 * s * (1 + jelly.v * 0.5), layer = 6.3 * s;
		const yaw = -0.4, pitch = lerp(0.7, 1.04, tilt.v), cx = x0, cy = y0 - 21 * s * tilt.v;
		const ax = [Math.cos(yaw), -Math.sin(yaw) * Math.sin(pitch)], az = [Math.sin(yaw), Math.cos(yaw) * Math.sin(pitch)], up = Math.cos(pitch);
		const tall = height.v * layer;
		const at = (x: number, y: number, z: number) => [cx + (x * ax[0] + z * az[0]) * size, cy + (x * ax[1] + z * az[1]) * size - y * up];
		const quad = (...points: number[][]) => {
			ctx.beginPath();
			points.forEach(([x, y]) => ctx.lineTo(x, y));
			ctx.closePath();
		};

		// How far each weight has gone from its own shade to one of the three
		const settled = (i: number) => {
			const k = smooth((wave - 0.02 - Math.hypot((i % N) / N - 0.5, Math.floor(i / N) / N - 0.5) * 0.5) / 0.16);
			return squeezed ? k : 1 - k;
		};
		const beat = now % 5.2, pose = beat > 4.9 && beat < 5.05 ? 1 : beat > 3.3 && beat < 3.6 ? 3 : beat > 0.6 && beat < 2.7 && beat % 0.5 < 0.25 ? 2 : 0;
		const shade = (i: number, p: number) => tone(lerp(poses[p][i], small[p][i], settled(i)));
		for (let i = 0; i < N * N; i++) face.image.data.set([...shade(i, pose), 255], i * 4);
		face.ctx.putImageData(face.image, 0, 0);
		for (const [strip, column, light] of [[front, frontEdge, 0.86], [side, sideEdge, 0.66]] as const) {
			column.forEach(({ at: i, bits }, x) => {
				const c = shade(i, 0);
				bits.forEach((bit, y) => strip.image.data.set([...c.map((v) => v * light * (bit ? 1 : 0.86)), 255], (y * N + x) * 4));
			});
			strip.ctx.putImageData(strip.image, 0, 0);
		}

		ctx.save();
		ctx.imageSmoothingEnabled = false;
		ctx.save();
		ctx.shadowColor = 'rgb(23 32 74 / 0.4)';
		ctx.shadowBlur = 26 * s * Math.min(devicePixelRatio, 2);
		ctx.shadowOffsetY = 9 * s * Math.min(devicePixelRatio, 2);
		ctx.fillStyle = css(DARK);
		quad(at(-0.48, 0, -0.48), at(0.48, 0, -0.48), at(0.48, 0, 0.48), at(-0.48, 0, 0.48));
		ctx.fill();
		ctx.restore();

		const lay = (image: HTMLCanvasElement, rows: number, o: number[], u: number[], v: number[]) => {
			ctx.save();
			ctx.transform(u[0] / N, u[1] / N, v[0] / rows, v[1] / rows, o[0], o[1]);
			ctx.drawImage(image, 0, 0, N, rows, 0, 0, N, rows);
			ctx.beginPath();
			for (let i = 1; i < N; i++) { ctx.moveTo(i, 0); ctx.lineTo(i, rows); }
			for (let i = 1; i < rows; i++) { ctx.moveTo(0, i); ctx.lineTo(N, i); }
			ctx.strokeStyle = css(DARK, 0.13);
			ctx.lineWidth = 0.12;
			ctx.stroke();
			ctx.restore();
		};
		const X = ax.map((v) => v * size), Z = az.map((v) => v * size), minusZ = Z.map((v) => -v);
		const rows = Math.min(FULL, height.v), drop = [0, tall * up];
		lay(front.canvas, rows, at(-0.5, tall, 0.5), X, drop);
		lay(side.canvas, rows, at(0.5, tall, 0.5), minusZ, drop);
		lay(face.canvas, N, at(-0.5, tall, -0.5), X, Z);
		// A lit rim where the faces meet
		ctx.beginPath();
		[at(-0.5, tall, 0.5), at(0.5, tall, 0.5), at(0.5, tall, -0.5)].forEach(([x, y]) => ctx.lineTo(x, y));
		ctx.strokeStyle = css(LIGHT, 0.55);
		ctx.lineWidth = 1 * s;
		ctx.lineJoin = 'round';
		ctx.stroke();

		for (const c of crumbs) {
			const [x, y] = at(c.x, c.y * size, c.z), d = c.size * size * 2 * (1 - smooth(c.age / c.life - 0.4));
			ctx.fillStyle = c.color;
			ctx.fillRect(x - d / 2, y - d, d, d);
		}

		// Measure of the block's height
		const [mx, foot] = at(0.5, 0, -0.5), top = foot - tall * up, gx = mx + 11 * s;
		ctx.strokeStyle = css(DARK);
		ctx.lineWidth = 1.5 * s;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.moveTo(gx - 3 * s, top); ctx.lineTo(gx + 3 * s, top);
		ctx.moveTo(gx, top); ctx.lineTo(gx, foot);
		ctx.moveTo(gx - 3 * s, foot); ctx.lineTo(gx + 3 * s, foot);
		ctx.stroke();
		const bits = clamp(height.v, SMALL, FULL), mid = (top + foot) / 2;
		ctx.fillStyle = css(DARK);
		ctx.textBaseline = 'alphabetic';
		ctx.textAlign = 'left';
		ctx.font = `600 ${22 * s}px 'Geist Variable', sans-serif`;
		ctx.fillText(bits > 15.4 ? '16' : bits < 1.7 ? '1.58' : bits.toFixed(1), gx + 9 * s, mid - 3 * s);
		ctx.font = `450 ${13 * s}px 'Geist Variable', sans-serif`;
		ctx.fillText('bits per', gx + 9 * s, mid + 12 * s);
		ctx.fillText('weight', gx + 9 * s, mid + 27 * s);

		// Every shade there is, which parts into the only three left
		const w = 96, h = 26, gap = 5, part = clamp(squeezed ? (wave - 0.1) / 0.3 : 1 - wave / 0.3), open = smooth(part);
		for (let i = 0; i < 3; i++) {
			const cw = (w - gap * 2 * open) / 3, x = keyX - w + i * (cw + gap * open);
			const g = ctx.createLinearGradient(x, 0, x + cw, 0);
			for (let j = 0; j <= 4; j++) g.addColorStop(j / 4, css(tone(lerp(((i + j / 4) / 3) * 2 - 1, i - 1, open))));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.roundRect(x, keyY, cw + (open < 0.02 && i < 2 ? 0.5 : 0), h, [i ? 8 * open : 8, i < 2 ? 8 * open : 8, i < 2 ? 8 * open : 8, i ? 8 * open : 8]);
			ctx.fill();
			ctx.globalAlpha = smooth(part * 2 - 1);
			ctx.fillStyle = css(i === 2 ? DARK : LIGHT);
			ctx.font = `600 ${13.5}px 'Geist Variable', sans-serif`;
			ctx.textAlign = 'center';
			ctx.fillText(['−1', '0', '1'][i], x + cw / 2, keyY + h / 2 + 4.8);
			ctx.globalAlpha = 1;
		}
		ctx.restore();
	};

	return { reset, step, draw };
}
