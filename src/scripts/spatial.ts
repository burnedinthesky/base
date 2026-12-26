/*
 * Draws one photo as Gaussian splats. The camera only slides (it never turns), so the splats keep their
 * depth order and are sorted once, on load. The file comes from scripts/spatial/pack.py.
 */
export interface Camera { x: number; y: number; z: number; zoom: number; shade: number }

const splatVert = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec3 place;
layout(location=2) in vec4 shape;
layout(location=3) in vec3 color;
uniform vec4 cam;
uniform vec2 depths, size;
out vec2 at;
out vec4 paint;
const float FOCAL = 0.98058, PIVOT = 1.2, REACH = 2.9;
const float LO = -12.28771, SPAN = 7.64386;
void main() {
	float inv = mix(depths.x, depths.y, place.z);
	float near = 1.0 / (1.0 - cam.z * inv), hold = 1.0 - cam.z / PIVOT;
	float grow = near * hold * cam.w, wide = max(size.x, size.y);
	vec2 p = (place.xy * 1.25 - 0.625) * near * hold + FOCAL * cam.xy * (1.0 / PIVOT - hold * near * inv);
	vec2 s = exp2(LO + SPAN * shape.xy) * grow * wide;
	float r = clamp(shape.z * 2.0 - 1.0, -0.98, 0.98);
	float a = s.x * s.x, b = r * s.x * s.y, d = s.y * s.y, soft = 0.06;
	float area = a * d - b * b;
	a += soft; d += soft;
	float lx = sqrt(a), ly = b / lx, lz = sqrt(d - ly * ly);
	at = corner * REACH;
	vec2 px = p * cam.w * wide + vec2(lx * at.x, ly * at.x + lz * at.y);
	gl_Position = vec4(px * 2.0 / size * vec2(1, -1), 0, 1);
	paint = vec4(pow((color + 0.055) / 1.055, vec3(2.4)), shape.w * sqrt(area / (a * d - b * b)));
	paint.rgb = mix(paint.rgb, color / 12.92, lessThan(color, vec3(0.04045)));
}`;

const splatFrag = `#version 300 es
precision mediump float;
in vec2 at;
in vec4 paint;
out vec4 o;
void main() {
	float e = dot(at, at);
	if (e > 8.41) discard;
	float a = paint.a * exp(-0.5 * e);
	o = vec4(paint.rgb * a, a);
}`;

const showVert = `#version 300 es
layout(location=0) in vec2 corner;
void main() { gl_Position = vec4(corner, 0, 1); }`;

const showFrag = `#version 300 es
precision highp float;
uniform sampler2D scene;
uniform vec2 size;
uniform float shade;
out vec4 o;
void main() {
	vec4 c = texelFetch(scene, ivec2(gl_FragCoord.xy), 0);
	vec2 q = abs(gl_FragCoord.xy / size * 2.0 - 1.0);
	float edge = pow(pow(q.x, 5.0) + pow(q.y, 5.0), 0.2);
	vec3 rgb = c.rgb / max(c.a, 0.01) * (1.0 - shade * smoothstep(0.6, 1.12, edge));
	o = vec4(mix(1.055 * pow(rgb, vec3(1.0 / 2.4)) - 0.055, rgb * 12.92, lessThan(rgb, vec3(0.0031308))), 1);
}`;

const STRIDE = 16;

async function read(url: string) {
	const res = await fetch(url);
	if (!res.ok || !res.body) throw new Error(`splats: ${res.status}`);
	const file = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
	const head = new DataView(file), n = head.getUint32(0, true);
	const src = new Uint8Array(file, 12);

	// u, v and depth are zigzag deltas, stored as a high byte plane then a low one
	const place = [0, 1, 2].map((k) => {
		const out = new Uint16Array(n), hi = k * 2 * n, lo = hi + n;
		for (let i = 0, sum = 0; i < n; i++) {
			const e = (src[hi + i] << 8) | src[lo + i];
			out[i] = sum = (sum + ((e >>> 1) ^ -(e & 1))) & 65535;
		}
		return out;
	});

	// Far to near: a counting sort on depth
	const slot = new Uint32Array(65537);
	for (let i = 0; i < n; i++) slot[place[2][i] + 1]++;
	for (let i = 0; i < 65536; i++) slot[i + 1] += slot[i];

	const data = new ArrayBuffer(n * STRIDE), wide = new Uint16Array(data), bytes = new Uint8Array(data);
	const plane = (k: number) => src.subarray(k * n, (k + 1) * n);
	const [sx, sy, lean, alpha, green, red, blue] = [6, 7, 8, 9, 10, 11, 12].map(plane);
	for (let i = 0, g = 0, r = 0, b = 0; i < n; i++) {
		const at = slot[place[2][i]]++;
		g += green[i]; r += red[i]; b += blue[i];
		wide.set([place[0][i], place[1][i], place[2][i]], at * 8);
		bytes.set([sx[i], sy[i], lean[i], alpha[i], r + g, g, b + g], at * STRIDE + 8);
	}
	return { n, data, depths: [head.getFloat32(4, true), head.getFloat32(8, true)] };
}

function link(gl: WebGL2RenderingContext, vert: string, frag: string) {
	const program = gl.createProgram();
	for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('splats: shader failed');
	return { program, u: (name: string) => gl.getUniformLocation(program, name) };
}

/** Loads the splats and returns a draw call, which reports whether it drew. Throws without WebGL 2 or the file. */
export async function spatial(canvas: HTMLCanvasElement, url: string) {
	const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
	if (!gl) throw new Error('splats: no WebGL 2');
	const { n, data, depths } = await read(url);
	const splat = link(gl, splatVert, splatFrag), show = link(gl, showVert, showFrag);

	gl.bindVertexArray(gl.createVertexArray());
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
	for (const [slot, count, type, offset] of [[1, 3, gl.UNSIGNED_SHORT, 0], [2, 4, gl.UNSIGNED_BYTE, 8], [3, 3, gl.UNSIGNED_BYTE, 12]]) {
		gl.enableVertexAttribArray(slot);
		gl.vertexAttribPointer(slot, count, type, true, STRIDE, offset);
		gl.vertexAttribDivisor(slot, 1);
	}

	// An sRGB target makes the GPU blend in linear light, which is how the splats were made
	const scene = gl.createTexture(), target = gl.createFramebuffer();
	let w = 0, h = 0;

	return (cam: Camera, density: number) => {
		const nw = Math.round(canvas.clientWidth * density), nh = Math.round(canvas.clientHeight * density);
		if (!nw || !nh || gl.isContextLost()) return false;
		if (nw !== w || nh !== h) {
			canvas.width = w = nw;
			canvas.height = h = nh;
			gl.bindTexture(gl.TEXTURE_2D, scene);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.bindFramebuffer(gl.FRAMEBUFFER, target);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0);
			gl.viewport(0, 0, w, h);
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, target);
		gl.clearColor(0, 0, 0, 0);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.useProgram(splat.program);
		gl.uniform4f(splat.u('cam'), cam.x, cam.y, cam.z, cam.zoom);
		gl.uniform2f(splat.u('depths'), depths[0], depths[1]);
		gl.uniform2f(splat.u('size'), w, h);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.disable(gl.BLEND);
		gl.useProgram(show.program);
		gl.uniform2f(show.u('size'), w, h);
		gl.uniform1f(show.u('shade'), cam.shade);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
		return true;
	};
}
