"use strict";

const WORLD = Object.freeze({ width: 1280, height: 720 });
const STATES = Object.freeze({ menu: "menu", howTo: "howTo", levelSelect: "levelSelect", settings: "settings", credits: "credits", playing: "playing", paused: "paused", complete: "complete" });

const LEVELS = Object.freeze([
	{
		name: "THE MERIDIAN ROOM",
		start: { x: 70, y: 565 },
		platforms: [
			{ x: 0, y: 650, width: 1280, height: 70, ground: true },
			{ x: 190, y: 555, width: 175, height: 18 },
			{ x: 430, y: 475, width: 175, height: 18 },
			{ x: 685, y: 405, width: 185, height: 18 },
			{ x: 930, y: 500, width: 180, height: 18 },
		],
		readings: [{ x: 270, y: 516 }, { x: 500, y: 436 }, { x: 755, y: 366 }],
		exit: { x: 1135, y: 575, width: 48, height: 75 },
	},
	{
		name: "THE POLAR CHAMBER",
		start: { x: 70, y: 565 },
		platforms: [
			{ x: 0, y: 650, width: 1280, height: 70, ground: true },
			{ x: 155, y: 535, width: 160, height: 18 },
			{ x: 365, y: 440, width: 155, height: 18 },
			{ x: 565, y: 525, width: 160, height: 18 },
			{ x: 775, y: 420, width: 160, height: 18 },
			{ x: 990, y: 510, width: 155, height: 18 },
		],
		readings: [{ x: 220, y: 496 }, { x: 440, y: 401 }, { x: 850, y: 381 }],
		exit: { x: 1160, y: 575, width: 48, height: 75 },
	},
]);

class GameStateManager {
	constructor() { this.current = STATES.menu; }
	set(next) {
		if (!Object.values(STATES).includes(next)) throw new Error(`Unknown game state: ${next}`);
		this.current = next;
	}
}

class InputSystem {
	constructor() {
		this.held = new Set();
		this.pressed = new Set();
		window.addEventListener("keydown", (event) => {
			if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code)) event.preventDefault();
			if (!this.held.has(event.code)) this.pressed.add(event.code);
			this.held.add(event.code);
		});
		window.addEventListener("keyup", (event) => this.held.delete(event.code));
		window.addEventListener("blur", () => { this.held.clear(); this.pressed.clear(); });
	}
	down(...keys) { return keys.some((key) => this.held.has(key)); }
	tapped(...keys) { return keys.some((key) => this.pressed.has(key)); }
	endFrame() { this.pressed.clear(); }
}

class CanvasViewport {
	constructor(canvas, context) {
		this.canvas = canvas;
		this.context = context;
		this.resize = this.resize.bind(this);
		if ("ResizeObserver" in window) new ResizeObserver(this.resize).observe(canvas);
		window.addEventListener("resize", this.resize);
		this.resize();
	}
	resize() {
		const bounds = this.canvas.getBoundingClientRect();
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		if (!bounds.width || !bounds.height) return;
		this.canvas.width = Math.round(bounds.width * ratio);
		this.canvas.height = Math.round(bounds.height * ratio);
		this.context.setTransform(this.canvas.width / WORLD.width, 0, 0, this.canvas.height / WORLD.height, 0, 0);
	}
}

class LevelSystem {
	constructor() { this.index = 0; this.load(this.index); }
	load(index) {
		if (!Number.isInteger(index) || index < 0 || index >= LEVELS.length) throw new RangeError(`Unknown level: ${index}`);
		this.index = index;
		const source = LEVELS[index];
		this.name = source.name;
		this.platforms = source.platforms.map((platform) => ({ ...platform }));
		this.readings = source.readings.map((reading) => ({ ...reading, collected: false }));
		this.exit = { ...source.exit };
	}
	get collectedCount() { return this.readings.filter((reading) => reading.collected).length; }
	get readingTotal() { return this.readings.length; }
}

class PlayerSystem {
	constructor(level) { this.level = level; this.reset(); }
	reset() {
		const start = LEVELS[this.level.index].start;
		this.player = { x: start.x, y: start.y, width: 34, height: 48, vx: 0, vy: 0, grounded: false, facing: 1 };
	}
	update(input) {
		const left = input.down("ArrowLeft", "KeyA");
		const right = input.down("ArrowRight", "KeyD");
		this.player.vx = (Number(right) - Number(left)) * 320;
		if (this.player.vx) this.player.facing = Math.sign(this.player.vx);
		if (this.player.grounded && input.tapped("ArrowUp", "KeyW", "Space")) {
			this.player.vy = -610;
			this.player.grounded = false;
		}
	}
}

class PhysicsSystem {
	constructor() { this.gravity = 1600; }
	integrate(player, dt) {
		const previousY = player.y;
		player.x = Math.max(0, Math.min(WORLD.width - player.width, player.x + player.vx * dt));
		player.vy += this.gravity * dt;
		player.y += player.vy * dt;
		return previousY;
	}
}

class CollisionSystem {
	resolvePlatforms(player, previousY, platforms) {
		player.grounded = false;
		if (player.vy < 0) return;
		const previousBottom = previousY + player.height;
		for (const platform of platforms) {
			const overlapsX = player.x + player.width > platform.x && player.x < platform.x + platform.width;
			const crossedTop = previousBottom <= platform.y && player.y + player.height >= platform.y;
			if (overlapsX && crossedTop) {
				player.y = platform.y - player.height;
				player.vy = 0;
				player.grounded = true;
				return;
			}
		}
	}
	touches(player, rectangle) {
		return player.x < rectangle.x + rectangle.width && player.x + player.width > rectangle.x &&
			player.y < rectangle.y + rectangle.height && player.y + player.height > rectangle.y;
	}
	touchesCircle(player, x, y, radius) {
		const closestX = Math.max(player.x, Math.min(x, player.x + player.width));
		const closestY = Math.max(player.y, Math.min(y, player.y + player.height));
		return (x - closestX) ** 2 + (y - closestY) ** 2 <= radius ** 2;
	}
}

class BackgroundSystem {
	constructor() {
		this.motionEnabled = true;
		let seed = 1101;
		const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
		this.stars = Array.from({ length: 130 }, () => ({ x: random() * WORLD.width, y: random() * 520, r: 0.5 + random() * 1.4, phase: random() * Math.PI * 2, warm: random() > 0.8 }));
	}
	draw(ctx, time) {
		const motionTime = this.motionEnabled ? time : 0;
		const sky = ctx.createLinearGradient(0, 0, 0, WORLD.height);
		sky.addColorStop(0, "#172b32"); sky.addColorStop(0.58, "#1c3032"); sky.addColorStop(1, "#172321");
		ctx.fillStyle = sky; ctx.fillRect(0, 0, WORLD.width, WORLD.height);
		for (const star of this.stars) {
			ctx.globalAlpha = 0.35 + (Math.sin(motionTime * 1.5 + star.phase) + 1) * 0.3;
			ctx.fillStyle = star.warm ? "#f2d69a" : "#dce8df";
			ctx.beginPath(); ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2); ctx.fill();
		}
		ctx.globalAlpha = 1;
		this.drawOrrery(ctx, motionTime);
		ctx.fillStyle = "rgba(8, 17, 18, 0.58)";
		ctx.beginPath();
		ctx.moveTo(0, 575); ctx.lineTo(150, 535); ctx.lineTo(320, 578); ctx.lineTo(480, 540);
		ctx.lineTo(650, 581); ctx.lineTo(820, 542); ctx.lineTo(990, 579); ctx.lineTo(1130, 535);
		ctx.lineTo(1280, 575); ctx.lineTo(1280, 650); ctx.lineTo(0, 650); ctx.closePath(); ctx.fill();
	}
	drawOrrery(ctx, time) {
		ctx.save(); ctx.translate(930, 270); ctx.rotate(-0.15);
		ctx.strokeStyle = "rgba(211, 168, 92, 0.4)"; ctx.lineWidth = 2;
		for (const [rx, ry, angle] of [[255, 88, 0], [205, 143, 0.7], [145, 190, -0.5]]) {
			ctx.save(); ctx.rotate(angle + Math.sin(time * 0.12) * 0.025);
			ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
		}
		ctx.strokeStyle = "rgba(240, 208, 145, 0.7)"; ctx.lineWidth = 1;
		ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
		ctx.fillStyle = "#d7b56e"; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
		ctx.fillStyle = "#80c4b5"; ctx.beginPath(); ctx.arc(Math.cos(time * 0.32) * 205, Math.sin(time * 0.32) * 143, 8, 0, Math.PI * 2); ctx.fill();
		ctx.restore();
	}
}

class Renderer {
	constructor(context, background) { this.context = context; this.background = background; }
	draw(time, player, level) {
		const ctx = this.context;
		const motionTime = this.background.motionEnabled ? time : 0;
		ctx.clearRect(0, 0, WORLD.width, WORLD.height);
		this.background.draw(ctx, time);
		for (const platform of level.platforms) {
			ctx.fillStyle = platform.ground ? "#25332d" : "#435047";
			ctx.fillRect(platform.x, platform.y, platform.width, platform.height);
			ctx.fillStyle = "#d3a85c"; ctx.fillRect(platform.x, platform.y, platform.width, 3);
			ctx.fillStyle = "rgba(232, 209, 157, 0.22)";
			for (let x = platform.x + 14; x < platform.x + platform.width - 8; x += 32) ctx.fillRect(x, platform.y + 8, 2, 2);
		}
		for (const reading of level.readings) {
			if (reading.collected) continue;
			const bob = Math.sin(motionTime * 2.4 + reading.x) * 5;
			ctx.save(); ctx.translate(reading.x, reading.y + bob); ctx.rotate(Math.PI / 4);
			ctx.shadowColor = "#f0d091"; ctx.shadowBlur = 20; ctx.fillStyle = "#f0d091"; ctx.fillRect(-8, -8, 16, 16); ctx.restore();
		}
		this.drawExit(ctx, level.exit, level.collectedCount === level.readingTotal, motionTime);
		this.drawPlayer(ctx, player);
		ctx.strokeStyle = "rgba(211, 168, 92, 0.16)"; ctx.lineWidth = 1;
		for (let x = 20; x < WORLD.width; x += 80) { ctx.beginPath(); ctx.moveTo(x, 660); ctx.lineTo(x + 24, 660); ctx.stroke(); }
	}
	drawExit(ctx, exit, open, time) {
		ctx.save(); ctx.translate(exit.x + exit.width / 2, exit.y + exit.height / 2);
		ctx.strokeStyle = open ? "#80c4b5" : "rgba(211, 168, 92, 0.6)"; ctx.lineWidth = 4;
		ctx.beginPath(); ctx.ellipse(0, 0, 24 + Math.sin(time * 2) * 2, 35, 0, 0, Math.PI * 2); ctx.stroke();
		ctx.strokeStyle = open ? "rgba(128, 196, 181, 0.45)" : "rgba(211, 168, 92, 0.25)"; ctx.lineWidth = 1;
		ctx.beginPath(); ctx.ellipse(0, 0, 31, 42, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
	}
	drawPlayer(ctx, player) {
		ctx.save(); ctx.translate(player.x + player.width / 2, player.y + player.height / 2); ctx.scale(player.facing, 1);
		ctx.shadowColor = "rgba(128, 196, 181, 0.38)"; ctx.shadowBlur = 16; ctx.fillStyle = "#80c4b5";
		ctx.beginPath(); ctx.roundRect(-13, -17, 26, 34, 8); ctx.fill(); ctx.shadowBlur = 0;
		ctx.fillStyle = "#f0d091"; ctx.fillRect(-9, 14, 7, 11); ctx.fillRect(3, 14, 7, 11);
		ctx.fillStyle = "#172b32"; ctx.fillRect(5, -8, 4, 4); ctx.restore();
	}
}

class UISystem {
	constructor(game, elements) {
		this.game = game; this.elements = elements;
		elements.primary.addEventListener("click", () => this.game.startOrAdvance());
		elements.pause.addEventListener("click", () => this.game.togglePause());
		elements.restart.addEventListener("click", () => this.game.restartLevel());
		elements.secondary.addEventListener("click", () => this.game.returnToTitle());
		elements.menu.querySelectorAll("[data-menu-action]").forEach((button) => {
			button.addEventListener("click", () => this.handleMenuAction(button.dataset.menuAction));
		});
		elements.menu.querySelectorAll("[data-level-select]").forEach((button) => {
			button.addEventListener("click", () => this.game.startLevel(Number(button.dataset.levelSelect)));
		});
		elements.reduceMotion.addEventListener("change", () => this.applySettings());
		elements.highContrast.addEventListener("change", () => this.applySettings());
	}
	handleMenuAction(action) {
		const destinations = {
			howTo: STATES.howTo,
			levels: STATES.levelSelect,
			settings: STATES.settings,
			credits: STATES.credits,
			back: STATES.menu,
		};
		if (action === "play") this.game.startLevel(this.game.level.index);
		else if (destinations[action]) {
			this.game.state.set(destinations[action]);
			this.render();
		}
	}
	applySettings() {
		const reduceMotion = this.elements.reduceMotion.checked;
		this.game.background.motionEnabled = !reduceMotion;
		document.body.classList.toggle("reduced-motion", reduceMotion);
		document.body.classList.toggle("high-contrast", this.elements.highContrast.checked);
	}
	render() {
		const state = this.game.state.current;
		const { level } = this.game;
		const menuViews = [STATES.menu, STATES.howTo, STATES.levelSelect, STATES.settings, STATES.credits];
		const menuVisible = menuViews.includes(state);
		const activeMenuView = ({
			[STATES.menu]: "main",
			[STATES.howTo]: "howTo",
			[STATES.levelSelect]: "levels",
			[STATES.settings]: "settings",
			[STATES.credits]: "credits",
		})[state];
		this.elements.menu.hidden = !menuVisible;
		this.elements.menu.setAttribute("aria-hidden", String(!menuVisible));
		this.elements.menu.dataset.screen = state;
		this.elements.menu.querySelectorAll("[data-menu-view]").forEach((view) => {
			view.hidden = view.dataset.menuView !== activeMenuView;
			view.classList.remove("screen-enter");
			if (!view.hidden) {
				void view.offsetWidth;
				view.classList.add("screen-enter");
			}
		});
		const content = {
			[STATES.paused]: ["FIELD NOTES · PAUSED", "A moment to take bearings.", "Your expedition is paused. The stars will hold their course.", "Resume expedition"],
			[STATES.complete]: level.index === LEVELS.length - 1
				? ["OBSERVATORY LOG · COMPLETE", "Both lenses are aligned.", "Two studies complete. The orrery turns true once more.", "Play again"]
				: ["OBSERVATORY LOG · COMPLETE", "The meridian is aligned.", "First reading secured. Continue to the polar chamber.", "Enter study two"],
		}[state];
		this.elements.panel.hidden = state !== STATES.paused && state !== STATES.complete;
		if (content) {
			this.elements.kicker.textContent = content[0];
			this.elements.title.textContent = content[1];
			this.elements.copy.textContent = content[2];
			this.elements.primary.firstChild.textContent = `${content[3]} `;
		}
		this.elements.secondary.hidden = state !== STATES.paused && state !== STATES.complete;
		this.elements.pause.disabled = state !== STATES.playing && state !== STATES.paused;
		this.elements.pause.setAttribute("aria-label", state === STATES.paused ? "Resume game" : "Pause game");
		this.elements.pause.title = state === STATES.paused ? "Resume game (P)" : "Pause game (P)";
		this.elements.status.textContent = ({
			[STATES.menu]: "Expedition ready",
			[STATES.howTo]: "Field manual",
			[STATES.levelSelect]: "Select an observatory study",
			[STATES.settings]: "Instrument configuration",
			[STATES.credits]: "Polariscope Institute",
			[STATES.playing]: `${level.name.toLowerCase()} · find the north lens`,
			[STATES.paused]: "Expedition paused",
			[STATES.complete]: level.index === LEVELS.length - 1 ? "Two studies complete" : "Study complete · one remains",
		})[state];
		this.elements.count.textContent = `${level.collectedCount} / ${level.readingTotal}`;
		this.elements.chapter.textContent = `POLARISCOPE · STUDY 0${level.index + 1}`;
		this.elements.canvasLevel.textContent = `0${level.index + 1}`;
	}
}

class Game {
	constructor() {
		const canvas = document.querySelector("#game-canvas");
		const context = canvas.getContext("2d", { alpha: false });
		if (!context) throw new Error("This browser does not support a 2D canvas context.");
		this.state = new GameStateManager();
		this.input = new InputSystem();
		this.level = new LevelSystem();
		this.playerSystem = new PlayerSystem(this.level);
		this.physics = new PhysicsSystem();
		this.collisions = new CollisionSystem();
		this.background = new BackgroundSystem();
		this.renderer = new Renderer(context, this.background);
		this.viewport = new CanvasViewport(canvas, context);
		this.previousTime = 0; this.elapsed = 0;
		this.ui = new UISystem(this, {
			panel: document.querySelector("#state-panel"), kicker: document.querySelector("#panel-kicker"),
			title: document.querySelector("#panel-title"), copy: document.querySelector("#panel-copy"),
			primary: document.querySelector("#primary-action"), pause: document.querySelector("#pause-button"),
			restart: document.querySelector("#restart-button"), secondary: document.querySelector("#panel-secondary"),
			menu: document.querySelector("#main-menu"), reduceMotion: document.querySelector("#reduce-motion"),
			highContrast: document.querySelector("#high-contrast"), status: document.querySelector("#status-line"),
			count: document.querySelector("#shard-count"), chapter: document.querySelector("#chapter-label"),
			canvasLevel: document.querySelector("#canvas-level"),
		});
		this.bindShortcuts(); this.ui.render();
		requestAnimationFrame((time) => this.frame(time));
	}
	startLevel(index) {
		this.level.load(index);
		this.playerSystem.reset();
		this.state.set(STATES.playing);
		this.ui.render();
	}
	startOrAdvance() {
		if (this.state.current === STATES.complete) {
			if (this.level.index === LEVELS.length - 1) this.level.load(0);
			else this.level.load(this.level.index + 1);
			this.playerSystem.reset();
		}
		this.state.set(STATES.playing); this.ui.render();
	}
	returnToTitle() {
		this.state.set(STATES.menu);
		this.ui.render();
	}
	togglePause() {
		if (this.state.current === STATES.playing) this.state.set(STATES.paused);
		else if (this.state.current === STATES.paused) this.state.set(STATES.playing);
		this.ui.render();
	}
	restartLevel() {
		this.level.load(this.level.index); this.playerSystem.reset(); this.state.set(STATES.playing); this.ui.render();
	}
	bindShortcuts() {
		window.addEventListener("keydown", (event) => {
			if (event.code === "KeyP" && !event.repeat) this.togglePause();
			if ((event.code === "Enter" || event.code === "Space") && this.state.current !== STATES.playing && !event.repeat && !(event.target instanceof HTMLButtonElement)) this.startOrAdvance();
		});
	}
	frame(timestamp) {
		try {
			const dt = Math.min((timestamp - (this.previousTime || timestamp)) / 1000, 1 / 30);
			this.previousTime = timestamp; this.elapsed += dt;
			if (this.state.current === STATES.playing) this.update(dt);
			this.renderer.draw(this.elapsed, this.playerSystem.player, this.level);
			this.input.endFrame();
			requestAnimationFrame((time) => this.frame(time));
		} catch (error) { showFatalError(error); }
	}
	update(dt) {
		const player = this.playerSystem.player;
		this.playerSystem.update(this.input);
		const previousY = this.physics.integrate(player, dt);
		this.collisions.resolvePlatforms(player, previousY, this.level.platforms);
		for (const reading of this.level.readings) {
			if (!reading.collected && this.collisions.touchesCircle(player, reading.x, reading.y, 13)) reading.collected = true;
		}
		if (player.y > WORLD.height + 100) this.playerSystem.reset();
		if (this.level.collectedCount === this.level.readingTotal && this.collisions.touches(player, this.level.exit)) this.state.set(STATES.complete);
		this.ui.render();
	}
}

function showFatalError(error) {
	const panel = document.querySelector("#fatal-error");
	const message = document.querySelector("#fatal-error-message");
	if (panel && message) {
		message.textContent = error instanceof Error ? error.message : "An unexpected error occurred. Reload the page to try again.";
		panel.hidden = false;
	}
	console.error("G1101 failed to run:", error);
}

window.addEventListener("error", (event) => showFatalError(event.error || new Error(event.message)), { once: true });
window.addEventListener("unhandledrejection", (event) => showFatalError(event.reason), { once: true });
window.addEventListener("DOMContentLoaded", () => {
	try { new Game(); } catch (error) { showFatalError(error); }
}, { once: true });
