/** A small painting of a llama, stored the way a model is: a square of weights between −1 (dark) and 1 (light). */
export const N = 36;
const FINE = 8;

interface Pose { blink?: boolean; chew?: boolean; ear?: boolean }

function paint(ctx: CanvasRenderingContext2D, { blink, chew, ear }: Pose) {
	const tone = (v: number) => `rgb(${v * 255} ${v * 255} ${v * 255})`;
	const fade = (x0: number, y0: number, x1: number, y1: number, ...stops: number[]) => {
		const g = ctx.createLinearGradient(x0, y0, x1, y1);
		stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), tone(v)));
		return g;
	};
	const shape = (fill: string | CanvasGradient, path: string) => { ctx.fillStyle = fill; ctx.fill(new Path2D(path)); };
	const jaw = chew ? 0.9 : 0, flick = ear ? 2 : 0;

	ctx.fillStyle = fade(0, 0, 36, 36, 0.55, 0.5, 0.45);
	ctx.fillRect(0, 0, N, N);
	ctx.translate(0, 2);
	// Far ear, near ear
	shape(fade(18, 1, 19, 9, 0.3, 0.05), 'M17.2 9.4C15.2 6 14.8 2 16.4 -1.4 19.4 1 20.8 5 20.4 9.4Z');
	shape(fade(22, 1, 27, 10, 1, 0.8), `M20.8 9.6C20.2 5.6 ${21 + flick} 1.4 ${23.8 + flick} -1.6 ${27 + flick} 1.4 27.4 6.6 25 10.8Z`);
	shape(tone(0.12), `M22.6 8.4C22.3 5.6 ${22.6 + flick} 3.4 ${23.8 + flick} 1.4 ${25.3 + flick} 3.6 25.2 6.4 24 8.6Z`);
	// Long neck and chest, the wool falling into shadow at the back
	shape(fade(15, 24, 30, 26, 1, 0.95, 0.78, 0.12), 'M17.2 15C17.8 21 17.4 25 15.6 28.4 14 31.4 13.4 33.6 13.2 36.5L34 36.5C33.4 31.4 31 28 29.4 24.6 28 21 27.6 17 26.6 11.6Z');
	for (const [x, y] of [[20.6, 24], [23, 28.4], [18.8, 31.4]]) shape(tone(0.72), `M${x} ${y}q1.6 2 3.4 0q-1.4 3.6 -3.4 0Z`);
	// Shadow the head throws on the neck
	shape(fade(18, 17, 19, 22, 0.02, 0.26), 'M17 17.2C19.4 18 22 17.2 23.8 14.8 23.6 18.6 21 20.8 17.6 20.6Z');
	// Jaw, head and the mop between the ears
	shape(tone(0.86), `M8.4 ${15.4 + jaw}C8.4 ${18.4 + jaw} 10.2 ${19 + jaw} 12.6 ${18.6 + jaw}L20 17.6 18 13Z`);
	shape(fade(9, 8, 23, 19, 1, 0.98, 0.84), 'M6.8 14.2C6.4 11.6 8 10.6 10.4 10.4 13 10.2 14.4 8.6 16.4 7.6 21 5.6 26.8 7.8 27 12.6 27.2 16.6 23.6 18.6 19.8 18 16.4 17.5 13.6 17.5 11 17.6 8.4 17.7 7.2 16.6 6.8 14.2Z');
	shape(fade(15, 5, 25, 10, 1, 0.86), 'M14.8 9.6C13.8 7.4 15.4 6 16.6 6.2 17.2 4.4 19.4 4.4 20.2 5.4 21.8 4.8 23.4 6 23.2 7.6 24.4 9.2 22.8 11 21.4 10.4 20.4 12 18.4 11.6 18 10.6 17 11.4 15.2 11 14.8 9.6Z');
	// Nostril, split lip, eye
	shape(tone(0.02), 'M8 12h2v1h-2Z');
	ctx.strokeStyle = tone(0.02);
	ctx.lineCap = 'round';
	ctx.lineWidth = 1.05;
	ctx.stroke(new Path2D(`M8 ${15.7 + jaw * 0.3}C9.6 ${16.4 + jaw * 0.5} 11.6 16.3 13.4 15.4`));
	if (blink) ctx.stroke(new Path2D('M16 13.5H19'));
	else shape(tone(0.02), 'M16 12h3v2h-3Z');
}

export function llama(pose: Pose) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = N * FINE;
	const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
	ctx.scale(FINE, FINE);
	paint(ctx, pose);
	const { data } = ctx.getImageData(0, 0, N * FINE, N * FINE);
	return Float32Array.from({ length: N * N }, (_, i) => {
		const x0 = (i % N) * FINE, y0 = Math.floor(i / N) * FINE;
		let sum = 0;
		for (let y = 0; y < FINE; y++) for (let x = 0; x < FINE; x++) sum += data[((y0 + y) * N * FINE + x0 + x) * 4];
		return sum / (FINE * FINE * 127.5) - 1;
	});
}

/** BitNet's rule: divide by the average size of a weight, round, and clip to −1, 0 or 1. */
export function ternary(weights: Float32Array, scale: number) {
	return weights.map((w) => Math.max(-1, Math.min(1, Math.round(w / scale))));
}
export const meanSize = (weights: Float32Array) => weights.reduce((sum, w) => sum + Math.abs(w), 0) / weights.length;

/** The sixteen bits of a half-precision float, sign first. */
export function halfBits(w: number) {
	const a = Math.abs(w), e = a < 2 ** -14 ? -15 : Math.floor(Math.log2(a));
	const word = (w < 0 ? 0x8000 : 0) | ((e + 15) << 10) | (e < -14 ? 0 : Math.min(1023, Math.floor((a / 2 ** e - 1) * 1024)));
	return Array.from({ length: 16 }, (_, i) => (word >> (15 - i)) & 1);
}
