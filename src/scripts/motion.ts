export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };

/** Runs `frame` only while `el` is on screen. With reduced motion it draws one still frame, `stillAt` seconds in. */
export function loop(el: Element, frame: (dt: number, t: number) => void, stillAt = 0) {
	let raf = 0, last = 0, t = 0;
	const tick = (now: number) => {
		const dt = Math.min((now - last) / 1000, 0.05);
		last = now;
		t += dt;
		frame(dt, t);
		raf = requestAnimationFrame(tick);
	};
	new IntersectionObserver(([entry]) => {
		cancelAnimationFrame(raf);
		if (!entry.isIntersecting) return;
		if (reduced) return frame(0, stillAt);
		last = performance.now();
		raf = requestAnimationFrame(tick);
	}).observe(el);
}

/** Keeps a canvas matched to its box and the screen's pixel density. Drawing units are CSS pixels. */
export function fit(canvas: HTMLCanvasElement, onResize: (w: number, h: number) => void) {
	const ctx = canvas.getContext('2d')!;
	new ResizeObserver(() => {
		const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2);
		if (!w || !h) return;
		canvas.width = w * d;
		canvas.height = h * d;
		ctx.setTransform(d, 0, 0, d, 0, 0);
		onResize(w, h);
	}).observe(canvas);
	return ctx;
}
