export interface Level { name: string; options: Record<string, string | number | boolean>; go: string; loose?: number }
export interface Reply { move: string; /** Win chance for the side that moved, 0 to 1 */ odds: number }

export const levels: Level[] = [
	{ name: 'Gentle', options: { MultiPV: 12, UCI_LimitStrength: false, 'Skill Level': 20 }, go: 'depth 4', loose: 0.09 },
	{ name: 'Club', options: { MultiPV: 1, UCI_LimitStrength: true, UCI_Elo: 1400 }, go: 'movetime 250' },
	{ name: 'Expert', options: { MultiPV: 1, UCI_LimitStrength: true, UCI_Elo: 2100 }, go: 'movetime 450' },
	{ name: 'Full', options: { MultiPV: 1, UCI_LimitStrength: false, 'Skill Level': 20 }, go: 'movetime 900' },
];

const file = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/stockfish/stockfish-19-lite-single`;
const size = 1845971; // Of the .wasm, unpacked. A compressed response doesn't say.

interface Job { moves: string[]; level: Level; done: (reply: Reply | null) => void }

/** Stockfish in a worker. One search runs at a time: asking again, or cancelling, resolves the earlier ask with null. */
export class Engine {
	state: 'loading' | 'ready' | 'failed' = 'loading';
	private worker?: Worker;
	private active: Job | null = null;
	private queued: Job | null = null;
	private lines = new Map<number, Reply>();

	private leaving = new AbortController();

	constructor(private changed: (state: Engine['state'], progress: number) => void) {
		this.start().catch(() => this.fail());
	}

	// The worker says nothing when its own download fails, so the page fetches the .wasm and hands it over
	private async start() {
		const { signal } = this.leaving;
		const response = await fetch(`${file}.wasm`, { signal });
		if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
		const parts: BlobPart[] = [];
		const reader = response.body.getReader();
		for (let got = 0; ;) {
			const { done, value } = await reader.read();
			if (done) break;
			parts.push(value);
			got += value.length;
			this.changed('loading', Math.min(got / size, 1));
		}
		if (signal.aborted) return;
		const wasm = URL.createObjectURL(new Blob(parts, { type: 'application/wasm' }));
		this.worker = new Worker(`${file}.js#${encodeURIComponent(wasm)}`);
		this.worker.onerror = (e) => { e.preventDefault(); this.fail(); };
		this.worker.onmessage = (e) => {
			if (e.data === 'uciok') URL.revokeObjectURL(wasm);
			this.hear(String(e.data));
		};
		this.send('uci');
		setTimeout(() => { if (this.state === 'loading' && !signal.aborted) this.fail(); }, 20000);
	}

	think(moves: string[], level: Level) {
		this.cancel();
		return new Promise<Reply | null>((done) => {
			if (this.state === 'failed') return done(null);
			this.queued = { moves, level, done };
			this.next();
		});
	}

	cancel() {
		this.queued?.done(null);
		this.queued = null;
		if (this.active) {
			this.active.done(null);
			this.send('stop');
		}
	}

	quit() {
		this.cancel();
		this.leaving.abort();
		this.worker?.terminate();
	}

	private send(line: string) { this.worker?.postMessage(line); }

	private fail() {
		if (this.state === 'failed' || this.leaving.signal.aborted) return;
		this.state = 'failed';
		this.quit();
		this.changed('failed', 0);
	}

	private next() {
		if (this.state !== 'ready' || this.active || !this.queued) return;
		const { moves, level } = (this.active = this.queued);
		this.queued = null;
		this.lines.clear();
		for (const [name, value] of Object.entries(level.options)) this.send(`setoption name ${name} value ${value}`);
		this.send(`position startpos${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
		this.send(`go ${level.go}`);
	}

	private hear(line: string) {
		if (line === 'uciok') {
			this.state = 'ready';
			this.changed('ready', 1);
			this.next();
		} else if (line.startsWith('info ')) {
			const [, score] = line.match(/ score ((?:cp|mate) -?\d+)/) ?? [];
			const [, move] = line.match(/ pv (\S+)/) ?? [];
			if (!score || !move) return;
			const [unit, value] = [score.split(' ')[0], +score.split(' ')[1]];
			const odds = unit === 'mate' ? +(value > 0) : 1 / (1 + 10 ** (-value / 400));
			this.lines.set(+(line.match(/ multipv (\d+)/)?.[1] ?? 1), { move, odds });
		} else if (line.startsWith('bestmove ')) {
			const job = this.active;
			this.active = null;
			const best = this.lines.get(1);
			const reply = { move: line.split(' ')[1], odds: best?.odds ?? 0.5 };
			job?.done(job.level.loose ? this.wander(job.level.loose) ?? reply : reply);
			this.next();
		}
	}

	/** Better moves are likelier, but blunders happen. A forced mate is always taken, so games do end. */
	private wander(loose: number) {
		const all = [...this.lines.values()];
		const top = Math.max(...all.map((l) => l.odds));
		if (!all.length || top === 1) return null;
		const weights = all.map((l) => Math.exp((l.odds - top) / loose));
		let at = Math.random() * weights.reduce((a, b) => a + b);
		return all.find((_, i) => (at -= weights[i]) <= 0) ?? all[0];
	}
}
