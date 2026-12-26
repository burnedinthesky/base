import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { Engine, levels } from './chess-engine';
import { drawing } from './chess-pieces';
import { reduced } from './motion';

type Man = SVGSVGElement & { kind: string; home: string };

const names: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const sides = { w: 'White', b: 'Black' };
const ease = 'cubic-bezier(0.32, 0.72, 0, 1)';

const dialog = document.querySelector<HTMLDialogElement>('.game')!;
const $ = <T extends Element = HTMLElement>(q: string) => dialog.querySelector<T>(q)!;
const [board, field, layer, promo, status, sub, retry, live, list, tide, undoButton] =
	['.game-board', '.field', '.men', '.promo', '.status', '.sub span', '.retry', '.live', '.moves', '.tide', '.undo'].map((q) => $(q));
const slots = [...field.querySelectorAll<HTMLButtonElement>('.slots button')];

const game = new Chess();
const men = new Map<string, Man>();
let engine: Engine | null = null;
let progress = 0;
let level = levels[1];
let me: 'w' | 'b' = 'w';
let picked: Square | null = null;
let cursor = 'e2';
let chances = [0.5]; // White's, after each half-move
let turn = 0; // Bumped whenever an answer from the engine would no longer fit the board

const alone = () => engine?.state === 'failed'; // Without an engine you move both sides
const mine = () => !game.isGameOver() && (alone() || game.turn() === me);
const spot = (at: string) => {
	const x = 'abcdefgh'.indexOf(at[0]), y = 8 - +at[1];
	return me === 'w' ? [x, y] : [7 - x, 7 - y];
};
const squareAt = (x: number, y: number) => {
	if (x < 0 || y < 0 || x > 7 || y > 7) return null;
	return (me === 'w' ? 'abcdefgh'[x] + (8 - y) : 'abcdefgh'[7 - x] + (y + 1)) as Square;
};
const place = (man: Man, [x, y]: number[]) => { man.style.translate = `${x * 100}% ${y * 100}%`; };

// ---- The men

const dress = (man: Man, kind: string) => {
	man.kind = kind;
	man.setAttribute('class', kind[0] === 'w' ? 'white' : 'black');
	man.innerHTML = drawing(kind[1]);
};
const lost: Man[] = []; // Taken men, so one that comes back still knows its square on the tile
const recruit = (kind: string, at: string) => {
	const man = document.createElementNS('http://www.w3.org/2000/svg', 'svg') as Man;
	man.setAttribute('viewBox', '0 0 40 40');
	const again = lost.findIndex((was) => was.kind === kind);
	man.home = again < 0 ? at : lost.splice(again, 1)[0].home;
	dress(man, kind);
	place(man, spot(at));
	layer.append(man);
	if (!reduced) man.animate({ opacity: [0, 1] }, 300);
	return man;
};
let top = 0;
const raise = (man: Man) => { man.style.zIndex = String(++top); };
const retire = (man: Man) => {
	man.classList.add('gone');
	lost.push(man);
	setTimeout(() => man.remove(), 450);
};

/** Brings the men in line with the game. A known move carries its own man; anything left over takes the shortest way. */
function arrange(move?: Move, back = false) {
	if (move) {
		const [from, to] = back ? [move.to, move.from] : [move.from, move.to];
		const man = men.get(from)!, taken = men.get(to);
		if (taken) retire(taken);
		men.delete(from);
		men.set(to, man);
		if (move.promotion) dress(man, move.color + (back ? 'p' : move.promotion));
		raise(man);
	}
	const want = new Map(game.board().flat().flatMap((p) => (p ? [[p.square as string, p.color + p.type]] : [])));
	const spare = [...men].filter(([at, man]) => want.get(at) !== man.kind);
	for (const [at] of spare) men.delete(at);
	for (const [at, kind] of want) {
		if (men.has(at)) continue;
		const far = (from: string) => { const [a, b] = [spot(from), spot(at)]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
		const near = spare.filter(([, man]) => man.kind === kind).sort((a, b) => far(a[0]) - far(b[0]))[0];
		if (near) spare.splice(spare.indexOf(near), 1);
		men.set(at, near?.[1] ?? recruit(kind, at));
	}
	for (const [, man] of spare) retire(man);
}

// ---- What it looks like now

const ending = () => {
	if (game.isCheckmate()) {
		const winner = game.turn() === 'w' ? 'b' : 'w';
		return `Checkmate. ${alone() ? `${sides[winner]} wins.` : winner === me ? 'You win.' : 'Stockfish wins.'}`;
	}
	if (game.isStalemate()) return 'Stalemate. It’s a draw.';
	if (game.isInsufficientMaterial()) return 'Draw. Too few pieces left.';
	if (game.isThreefoldRepetition()) return 'Draw by repetition.';
	return 'Draw by the fifty-move rule.';
};
const headline = () => {
	if (game.isGameOver()) return ending();
	if (alone()) return `${sides[game.turn()]} to move`;
	if (mine()) return game.isCheck() ? 'You’re in check' : 'Your move';
	return engine?.state === 'loading' ? 'Waiting for Stockfish' : 'Stockfish is thinking';
};
const footnote = () => {
	if (engine?.state === 'failed') return 'Stockfish couldn’t load, so you have both sides.';
	if (engine?.state === 'loading') return `Loading Stockfish${progress ? `, ${Math.round(progress * 100)}%` : ''}. You can start.`;
	return '';
};

function render() {
	const history = game.history({ verbose: true });
	const odds = chances.slice(0, history.length + 1).findLast((c) => c !== undefined) ?? 0.5;
	const last = history.at(-1);
	const over = game.isGameOver();
	const goals = new Map(picked ? game.moves({ square: picked, verbose: true }).map((m) => [m.to as string, m]) : []);
	const inCheck = game.isCheck();

	slots.forEach((slot, i) => {
		const at = squareAt(i % 8, i >> 3)!;
		const piece = game.get(at), goal = goals.get(at);
		const checked = inCheck && piece?.type === 'k' && piece.color === game.turn();
		slot.dataset.at = at;
		slot.tabIndex = at === cursor ? 0 : -1;
		slot.className = [
			at === picked && 'picked', (at === last?.from || at === last?.to) && 'last', checked && 'checked',
			goal && (goal.captured ? 'take' : 'go-to'), mine() && piece?.color === game.turn() && 'mine',
		].filter(Boolean).join(' ');
		slot.ariaLabel = [at, piece ? `${sides[piece.color].toLowerCase()} ${names[piece.type]}` : 'empty',
			at === picked && 'picked up', checked && 'in check', goal && (goal.captured ? 'can capture' : 'can move here')].filter(Boolean).join(', ');
	});
	for (const [at, man] of men) {
		place(man, spot(at));
		man.classList.toggle('fallen', game.isCheckmate() && man.kind === `${game.turn()}k`);
	}

	field.classList.toggle('waiting', !mine());
	dialog.classList.toggle('over', over);
	dialog.classList.toggle('thinking', !over && !mine());
	dialog.classList.toggle('flipped', me === 'b');
	status.textContent = headline();
	sub.textContent = footnote();
	retry.hidden = !alone();
	tide.hidden = alone();
	tide.style.setProperty('--white', String(odds));
	tide.ariaLabel = `White’s chances: ${Math.round(odds * 100)}%`;
	(undoButton as HTMLButtonElement).disabled = !history.some((m) => alone() || m.color === me);
	for (const [i, el] of [...$('.files').children].entries()) el.textContent = squareAt(i, 7)![0];
	for (const [i, el] of [...$('.ranks').children].entries()) el.textContent = squareAt(0, i)![1];

	if (list.childElementCount !== history.length) {
		list.replaceChildren(...history.map((m, i) => {
			const li = document.createElement('li');
			if (i % 2 === 0) li.dataset.n = `${i / 2 + 1}`;
			li.textContent = m.san;
			return li;
		}));
		list.scrollTo({ left: list.scrollWidth, top: list.scrollHeight });
	}
}

// ---- Playing

const tell = (move: Move) => {
	const who = alone() ? sides[move.color] : move.color === me ? 'You' : 'Stockfish';
	const what = move.isKingsideCastle() || move.isQueensideCastle() ? 'castles'
		: `${names[move.piece]} ${move.captured ? 'takes' : 'to'} ${move.to}${move.promotion ? `, promotes to ${names[move.promotion]}` : ''}`;
	live.textContent = `${who}: ${what}. ${headline()}.`;
};

function play(move: { from: string; to: string; promotion?: string }, chance?: number) {
	const made = game.move(move);
	picked = null;
	closePromo();
	arrange(made);
	const ply = game.history().length;
	chances.length = ply;
	if (chance !== undefined) chances[ply] = chance;
	if (game.isGameOver()) chances[ply] = game.isCheckmate() ? +(made.color === 'w') : 0.5;
	render();
	tell(made);
	answer();
}

async function answer() {
	const now = ++turn;
	if (!engine || mine() || game.isGameOver()) return;
	const moves = game.history({ verbose: true }).map((m) => m.lan);
	const [reply] = await Promise.all([engine.think(moves, level), new Promise((r) => setTimeout(r, 550))]);
	if (now !== turn || !reply) return;
	const chance = game.turn() === 'w' ? reply.odds : 1 - reply.odds;
	play({ from: reply.move.slice(0, 2), to: reply.move.slice(2, 4), promotion: reply.move[4] }, chance);
}

/** Forget any search in progress, then let the engine move if it should. */
function restart() {
	engine?.cancel();
	picked = null;
	closePromo();
	render();
	answer();
}

function undo() {
	do arrange(game.undo()!, true);
	while (!alone() && game.turn() !== me);
	restart();
}

function wake() {
	engine?.quit();
	progress = 0;
	const fresh: Engine = (engine = new Engine((_, amount) => {
		if (engine !== fresh) return;
		progress = amount;
		render();
	}));
	restart();
}

function tryMove(from: Square, to: Square) {
	const options = game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
	if (!options.length) return false;
	if (options[0].promotion) openPromo(from, to);
	else play({ from, to });
	return true;
}

function choose(at: Square) {
	cursor = at;
	if (!mine()) return render();
	if (picked && picked !== at && tryMove(picked, at)) return;
	picked = picked !== at && game.get(at)?.color === game.turn() ? at : null;
	render();
}

// ---- Promotion

function openPromo(from: Square, to: Square) {
	const [x, y] = spot(to);
	const color = game.turn();
	place(men.get(from)!, [x, y]);
	promo.style.setProperty('--x', String(x));
	promo.classList.toggle('low', y === 7);
	promo.replaceChildren(...(['q', 'n', 'r', 'b'] as PieceSymbol[]).map((kind) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.ariaLabel = `Promote to ${names[kind]}`;
		button.innerHTML = `<svg viewBox="0 0 40 40" class="${color === 'w' ? 'white' : 'black'}">${drawing(kind)}</svg>`;
		button.onclick = () => { play({ from, to, promotion: kind }); focusSquare(to); };
		return button;
	}));
	promo.hidden = false;
	(promo.firstElementChild as HTMLElement).focus();
}
function closePromo() { promo.hidden = true; }
function dropPromo() {
	closePromo();
	picked = null;
	render();
	focusSquare(cursor);
}
promo.addEventListener('keydown', (e) => {
	const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
	if (!step) return;
	e.preventDefault();
	const all = [...promo.children] as HTMLElement[];
	all[(all.indexOf(document.activeElement as HTMLElement) + step + 4) % 4].focus();
});

// ---- Hands: click, keys, drag

const focusSquare = (at: string) => {
	cursor = at;
	for (const slot of slots) slot.tabIndex = slot.dataset.at === at ? 0 : -1;
	slots.find((slot) => slot.dataset.at === at)!.focus({ preventScroll: true });
};

let justPicked = false;
let drag: { id: number; from: Square; man: Man; x: number; y: number; moving: boolean } | null = null;

const under = (e: PointerEvent) => {
	const box = field.getBoundingClientRect(), size = box.width / 8;
	const [x, y] = [e.clientX - box.left, e.clientY - box.top];
	return { x, y, size, at: squareAt(Math.floor(x / size), Math.floor(y / size)) };
};
const letGo = () => {
	drag?.man.classList.remove('held', 'touch');
	field.querySelector('.over')?.classList.remove('over');
	drag = null;
};

field.addEventListener('click', (e) => {
	const slot = (e.target as Element).closest<HTMLElement>('.slots button');
	if (!promo.hidden) { if (!promo.contains(e.target as Node)) dropPromo(); return; }
	if (!slot) return;
	if (justPicked && slot.dataset.at === picked) { justPicked = false; return; }
	choose(slot.dataset.at as Square);
});
field.addEventListener('pointerdown', (e) => {
	justPicked = false;
	if (e.button || drag || !promo.hidden || !mine()) return;
	const { at } = under(e);
	if (!at || game.get(at)?.color !== game.turn()) return;
	justPicked = picked !== at;
	drag = { id: e.pointerId, from: at, man: men.get(at)!, x: e.clientX, y: e.clientY, moving: false };
	if (justPicked) { picked = cursor = at; render(); }
});
field.addEventListener('pointermove', (e) => {
	if (drag?.id !== e.pointerId) return;
	if (!drag.moving) {
		if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
		drag.moving = true;
		field.setPointerCapture(e.pointerId);
		raise(drag.man);
		drag.man.classList.add('held');
		drag.man.classList.toggle('touch', e.pointerType === 'touch');
	}
	const { x, y, size, at } = under(e);
	drag.man.style.translate = `${x - size / 2}px ${y - size / 2}px`;
	for (const slot of slots) slot.classList.toggle('over', slot.dataset.at === at);
});
field.addEventListener('pointerup', (e) => {
	if (drag?.id !== e.pointerId) return;
	const { from, moving } = drag;
	letGo();
	if (!moving) return;
	const { at } = under(e);
	if (at) cursor = at;
	if (at && at !== from && tryMove(from, at)) return;
	picked = null;
	render();
});
field.addEventListener('pointercancel', () => { letGo(); picked = null; render(); });
field.addEventListener('keydown', (e) => {
	const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
	const slot = (e.target as Element).closest<HTMLElement>('.slots button');
	if (!step || !slot) return;
	e.preventDefault();
	const [x, y] = spot(slot.dataset.at!);
	const next = squareAt(x + step[0], y + step[1]);
	if (next) focusSquare(next);
});

undoButton.addEventListener('click', undo);
$('.new').addEventListener('click', () => {
	game.reset();
	live.textContent = 'New game.';
	arrange();
	restart();
});
retry.addEventListener('click', wake);
dialog.addEventListener('change', (e) => {
	const input = e.target as HTMLInputElement;
	if (input.name === 'level') level = levels[+input.value];
	if (input.name === 'side') { me = input.value as 'w' | 'b'; restart(); }
});

// ---- Growing out of the tile, and back into it

let closing = false;
let home: { tile: HTMLElement; done: () => void } | null = null;

/** Where the tile and its board are, as the dialog's clip and the big board's transform. */
function tileShape(tile: HTMLElement) {
	const small = tile.querySelector<HTMLElement>('.board')!;
	const t = tile.getBoundingClientRect(), s = small.getBoundingClientRect();
	const x = s.left + s.width / 2 - (board.offsetLeft + board.offsetWidth / 2);
	const y = s.top + s.height / 2 - (board.offsetTop + board.offsetHeight / 2);
	const turned = getComputedStyle(small).rotate;
	return {
		clip: `inset(${t.top}px ${dialog.offsetWidth - t.right}px ${dialog.offsetHeight - t.bottom}px ${t.left}px round 18px)`,
		transform: `translate(${x}px, ${y}px) rotate(${turned === 'none' ? '0deg' : turned}) scale(${small.offsetWidth / board.offsetWidth})`,
	};
}
/** Stands every man where its twin is on the tile. */
function mirror(tile: HTMLElement) {
	for (const man of men.values()) {
		const twin = tile.querySelector<HTMLElement>(`[data-at="${man.home}"]`);
		if (!twin) continue;
		const at = twin.dataset.now ?? man.home;
		place(man, ['abcdefgh'.indexOf(at[0]), 8 - +at[1]]);
		man.classList.remove('fallen');
	}
}

export function openGame(tile: HTMLElement) {
	return new Promise<void>((done) => {
		home = { tile, done };
		closing = false;
		$<HTMLImageElement>('.game-board img').style.backgroundImage = `url("${tile.querySelector<HTMLImageElement>('.board img')!.currentSrc}")`;
		if (!men.size) arrange();
		for (const man of men.values()) man.getAnimations().forEach((a) => a.cancel());
		render();
		dialog.showModal();
		focusSquare(cursor);
		if (!reduced) {
			const from = tileShape(tile);
			const move = { duration: 800, easing: ease };
			layer.classList.add('still');
			mirror(tile);
			void layer.offsetWidth;
			layer.classList.replace('still', 'travel');
			setTimeout(() => layer.classList.remove('travel'), 950);
			dialog.animate({ clipPath: [from.clip, 'inset(0px 0px 0px 0px round 0px)'] }, move);
			board.animate({ transform: [from.transform, 'translate(0px, 0px) rotate(0deg) scale(1)'] }, move);
			[...dialog.querySelectorAll('.game-side > *, .shut')].forEach((el, i) =>
				el.animate({ opacity: [0, 1], translate: ['0 14px', '0 0'] }, { duration: 600, delay: 260 + i * 55, easing: ease, fill: 'backwards' }));
		}
		wake();
	});
}

async function close() {
	if (closing || !home) return;
	closing = true;
	turn++;
	engine?.quit();
	letGo();
	closePromo();
	if (!reduced) {
		const to = tileShape(home.tile);
		const move = { duration: 620, easing: ease, fill: 'forwards' as const };
		for (const slot of slots) slot.className = '';
		layer.classList.add('travel');
		mirror(home.tile);
		for (const el of dialog.querySelectorAll('.game-side, .shut')) el.animate({ opacity: 0 }, { duration: 160, fill: 'forwards' });
		board.animate({ transform: to.transform }, move);
		await dialog.animate({ clipPath: to.clip }, move).finished.catch(() => {});
		await dialog.animate({ opacity: 0 }, { duration: 140, fill: 'forwards' }).finished.catch(() => {});
	}
	dialog.close();
}

$('.shut').addEventListener('click', close);
dialog.addEventListener('cancel', (e) => {
	e.preventDefault();
	if (promo.hidden) close();
	else dropPromo();
});
dialog.addEventListener('close', () => {
	turn++;
	engine?.quit();
	engine = null;
	layer.classList.remove('travel', 'still');
	for (const motion of dialog.getAnimations({ subtree: true })) motion.cancel();
	home?.done();
	home = null;
});
