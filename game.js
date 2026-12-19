"use strict";

const WORLD = Object.freeze({ width: 1280, height: 720 });
const STATES = Object.freeze({ menu: "menu", howTo: "howTo", levelSelect: "levelSelect", settings: "settings", credits: "credits", tutorial: "tutorial", playing: "playing", paused: "paused", complete: "complete", failed: "failed" });

const LEVELS = Object.freeze([
	{
		name: "CONTROLLED TUTORIAL ROOM",
		start: { x: 70, y: 565 },
		platforms: [
			{ x: 0, y: 650, width: 1280, height: 70, ground: true },
			{ x: 190, y: 555, width: 175, height: 18 },
			{ x: 430, y: 475, width: 175, height: 18 },
			{ x: 685, y: 405, width: 185, height: 18, moving: { axis: "vertical", distance: 34, speed: 0.75, phase: 0.5 } },
			{ x: 930, y: 500, width: 180, height: 18 },
		],
		readings: [{ x: 270, y: 516 }, { x: 500, y: 436 }, { x: 755, y: 366 }],
		bridges: [{ x: 365, y: 528, width: 64, requiredAngle: 0, pattern: 0 }, { x: 870, y: 462, width: 58, requiredAngle: 45, pattern: 1 }],
		stress: [{ x: 430, y: 475, width: 175 }, { x: 930, y: 500, width: 180 }],
		crumbleTiles: [{ x: 610, y: 625, width: 42, pattern: 0 }, { x: 652, y: 625, width: 42, pattern: 1 }],
		retrogradeArms: [{ x: 1010, y: 328, radius: 86, speed: -0.42, phase: 0.4, thickness: 12, enabledAfter: 5 }],
		checkpoints: [{ x: 78, y: 602, label: "ENTRY" }, { x: 720, y: 357, label: "MERIDIAN" }],
		exit: { x: 1135, y: 575, width: 48, height: 75 },
	},
	{
		name: "HIGH-PRESSURE FINALE",
		start: { x: 70, y: 565 },
		platforms: [
			{ x: 0, y: 650, width: 1280, height: 70, ground: true },
			{ x: 155, y: 535, width: 160, height: 18 },
			{ x: 365, y: 440, width: 155, height: 18 },
			{ x: 565, y: 525, width: 160, height: 18, moving: { axis: "horizontal", distance: 58, speed: 0.62, phase: 1.3 } },
			{ x: 775, y: 420, width: 160, height: 18 },
			{ x: 990, y: 510, width: 155, height: 18 },
		],
		readings: [{ x: 220, y: 496 }, { x: 440, y: 401 }, { x: 850, y: 381 }],
		bridges: [{ x: 315, y: 518, width: 50, requiredAngle: -30, pattern: 2 }, { x: 725, y: 472, width: 50, requiredAngle: 60, pattern: 1 }, { x: 935, y: 462, width: 55, requiredAngle: 120, pattern: 0 }],
		stress: [{ x: 155, y: 535, width: 160 }, { x: 775, y: 420, width: 160 }],
		crumbleTiles: [{ x: 520, y: 625, width: 44, pattern: 1 }, { x: 564, y: 625, width: 44, pattern: 2 }, { x: 930, y: 625, width: 44, pattern: 0 }],
		retrogradeArms: [{ x: 270, y: 290, radius: 72, speed: 0.52, phase: 1.8, thickness: 13, enabledAfter: 0 }, { x: 1080, y: 270, radius: 92, speed: -0.36, phase: -0.8, thickness: 14, enabledAfter: 0 }],
		checkpoints: [{ x: 70, y: 602, label: "ENTRY" }, { x: 580, y: 477, label: "PRESSURE" }, { x: 1010, y: 462, label: "NORTH" }],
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
		this.motionTime = 0;
		this.platforms = source.platforms.map((platform, id) => ({
			...platform, id, baseX: platform.x, baseY: platform.y,
			previousX: platform.x, previousY: platform.y,
			moving: platform.moving ? { ...platform.moving } : null,
		}));
		this.readings = source.readings.map((reading) => ({ ...reading, collected: false }));
		this.bridges = source.bridges.map((bridge, id) => ({ ...bridge, id: `bridge-${id}`, active: false, aligned: false, height: 12, previousX: bridge.x, previousY: bridge.y }));
		this.stress = source.stress.map((span) => ({ ...span }));
		this.crumbleTiles = source.crumbleTiles.map((tile, id) => ({ ...tile, id: `tile-${id}`, height: 23, active: true, state: "ready", startedAt: null, progress: 0, particles: [], lastParticleAt: 0 }));
		this.retrogradeArms = source.retrogradeArms.map((arm, id) => ({ ...arm, id: `arm-${id}`, angle: arm.phase || 0, active: false, warning: false }));
		this.checkpoints = source.checkpoints.map((checkpoint, id) => ({ ...checkpoint, id, active: id === 0 }));
		this.exit = { ...source.exit };
	}
	update(dt) {
		this.motionTime += dt;
		for (const platform of this.platforms) {
			platform.previousX = platform.x;
			platform.previousY = platform.y;
			if (!platform.moving) continue;
			const move = Math.sin(this.motionTime * platform.moving.speed + platform.moving.phase) * platform.moving.distance;
			platform.x = platform.baseX + (platform.moving.axis === "horizontal" ? move : 0);
			platform.y = platform.baseY + (platform.moving.axis === "vertical" ? move : 0);
		}
	}
	resetDynamicObjects() {
		for (const tile of this.crumbleTiles) Object.assign(tile, { active: true, state: "ready", startedAt: null, progress: 0, particles: [], lastParticleAt: 0 });
		for (const arm of this.retrogradeArms) Object.assign(arm, { angle: arm.phase || 0, active: false, warning: false });
	}
	get collectedCount() { return this.readings.filter((reading) => reading.collected).length; }
	get readingTotal() { return this.readings.length; }
}

class StorageSystem {
	constructor() {
		this.key = "g1101-orrery-progress-v2";
		this.available = false;
		this.data = { unlocked: 0, completed: [], settings: {} };
		try {
			const probe = "__g1101_probe";
			window.localStorage.setItem(probe, "1"); window.localStorage.removeItem(probe);
			this.available = true;
			const saved = JSON.parse(window.localStorage.getItem(this.key) || "null");
			if (saved && typeof saved === "object") this.data = { ...this.data, ...saved };
		} catch (error) { this.available = false; }
		this.data.unlocked = Math.max(0, Math.min(LEVELS.length - 1, Number(this.data.unlocked) || 0));
		this.data.completed = Array.isArray(this.data.completed) ? this.data.completed.filter(Number.isInteger) : [];
	}
	save() {
		if (!this.available) return;
		try { window.localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (error) { this.available = false; }
	}
	complete(index) {
		if (!this.data.completed.includes(index)) this.data.completed.push(index);
		this.data.unlocked = Math.max(this.data.unlocked, Math.min(LEVELS.length - 1, index + 1));
		this.save();
	}
	setSetting(key, value) { this.data.settings[key] = value; this.save(); }
	getSetting(key, fallback) { return this.data.settings[key] ?? fallback; }
}

class AudioSystem {
	constructor(storage) {
		this.storage = storage; this.context = null; this.master = Number(storage.getSetting("masterVolume", 0.55));
		this.musicVolume = Number(storage.getSetting("musicVolume", 0.18)); this.musicOn = storage.getSetting("musicOn", true); this.sfxOn = storage.getSetting("sfxOn", true); this.musicOscillator = null; this.musicGain = null;
		this.unlock = this.unlock.bind(this); window.addEventListener("pointerdown", this.unlock); window.addEventListener("keydown", this.unlock, { once: true });
	}
	unlock() { if (!this.context) { const Context = window.AudioContext || window.webkitAudioContext; if (!Context) return; try { this.context = new Context(); } catch (error) { return; } } if (this.context.state === "suspended") this.context.resume().catch(() => {}); }
	setSettings(settings) { Object.assign(this, settings); this.storage.setSetting("masterVolume", this.master); this.storage.setSetting("musicVolume", this.musicVolume); this.storage.setSetting("musicOn", this.musicOn); this.storage.setSetting("sfxOn", this.sfxOn); if (this.musicOn) this.startMusic(settings.levelIndex ?? 0); else this.stopMusic(); }
	startMusic(levelIndex = 0) {
		if (!this.musicOn) return; this.unlock(); if (!this.context || this.musicOscillator) return;
		try { const osc = this.context.createOscillator(); const gain = this.context.createGain(); osc.type = "sine"; osc.frequency.value = levelIndex ? 73.42 : 55; gain.gain.value = this.musicVolume * this.master; osc.connect(gain).connect(this.context.destination); osc.start(); this.musicOscillator = osc; this.musicGain = gain; } catch (error) { this.musicOscillator = null; }
	}
	stopMusic() { if (!this.musicOscillator) return; try { this.musicOscillator.stop(); this.musicOscillator.disconnect(); this.musicGain?.disconnect(); } catch (error) {} this.musicOscillator = null; this.musicGain = null; }
	sfx(name) {
		if (!this.sfxOn) return; this.unlock(); if (!this.context) return;
		const pitches = { jump: 420, land: 120, rotate: 180, bridge: 660, crack: 95, collapse: 55, arm: 70, checkpoint: 520, complete: 760, failure: 90 };
		try { const now = this.context.currentTime; const osc = this.context.createOscillator(); const gain = this.context.createGain(); osc.type = name === "rotate" ? "triangle" : "sine"; osc.frequency.setValueAtTime(pitches[name] || 220, now); osc.frequency.exponentialRampToValueAtTime(Math.max(35, (pitches[name] || 220) * 0.65), now + 0.16); gain.gain.setValueAtTime(0.0001, now); gain.gain.exponentialRampToValueAtTime(Math.max(0.001, this.master * 0.18), now + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18); osc.connect(gain).connect(this.context.destination); osc.start(now); osc.stop(now + 0.2); } catch (error) {}
	}
}

class TileSystem {
	constructor(audio) { this.audio = audio; this.warning = ""; }
	reset(level) { level.crumbleTiles.forEach((tile) => Object.assign(tile, { active: true, state: "ready", startedAt: null, progress: 0, particles: [], lastParticleAt: 0 })); this.warning = ""; }
	update(level, player, clock) {
		let warning = "";
		for (const tile of level.crumbleTiles) {
			if (tile.state === "ready" && player.standingPlatform === tile.id) { tile.state = "crumbling"; tile.startedAt = clock; tile.lastParticleAt = clock; this.audio.sfx("crack"); }
			if (tile.state === "crumbling") {
				tile.progress = Math.min(1, (clock - tile.startedAt) / 2000);
				if (clock - tile.lastParticleAt > 110) { tile.particles.push({ x: tile.x + tile.width * (0.2 + Math.random() * 0.6), y: tile.y + 4, life: 1, vx: (Math.random() - 0.5) * 35, vy: -20 - Math.random() * 25 }); tile.lastParticleAt = clock; }
				if (player.standingPlatform === tile.id) warning = `FLOOR TILE COLLAPSES IN ${Math.max(0, (2 - tile.progress * 2)).toFixed(1)}s`;
				if (clock - tile.startedAt >= 2000) { tile.state = "collapsed"; tile.active = false; tile.progress = 1; this.audio.sfx("collapse"); if (player.standingPlatform === tile.id) { player.grounded = false; player.standingPlatform = null; player.vy = Math.max(player.vy, 80); } }
			}
			for (const particle of tile.particles) { particle.life -= 0.035; particle.x += particle.vx * 0.016; particle.y += particle.vy * 0.016; particle.vy += 1.5; }
			tile.particles = tile.particles.filter((particle) => particle.life > 0);
		}
		this.warning = warning;
	}
}

class ArmSystem {
	constructor(audio) { this.audio = audio; this.cooldown = 0; this.warning = false; }
	reset(level) { level.retrogradeArms.forEach((arm) => { arm.angle = arm.phase || 0; arm.active = false; arm.warning = false; }); this.cooldown = 0; this.warning = false; }
	update(level, dt, player, clock) {
		this.warning = false; this.cooldown = Math.max(0, this.cooldown - dt);
		for (const arm of level.retrogradeArms) {
			arm.active = clock / 1000 >= (arm.enabledAfter || 0);
			if (arm.active) arm.angle += arm.speed * dt;
			arm.warning = this.distanceToArm(player, arm) < 52;
			this.warning ||= arm.warning;
		}
	}
	distanceToArm(player, arm) {
		const px = player.x + player.width / 2; const py = player.y + player.height / 2;
		const ex = arm.x + Math.cos(arm.angle) * arm.radius; const ey = arm.y + Math.sin(arm.angle) * arm.radius;
		const dx = ex - arm.x; const dy = ey - arm.y; const t = Math.max(0, Math.min(1, ((px - arm.x) * dx + (py - arm.y) * dy) / (dx * dx + dy * dy)));
		return Math.hypot(px - (arm.x + dx * t), py - (arm.y + dy * t));
	}
	hits(player, level) { return this.cooldown <= 0 && level.retrogradeArms.some((arm) => arm.active && this.distanceToArm(player, arm) < arm.thickness + 18); }
	registerHit() { this.cooldown = 0.9; this.audio.sfx("arm"); }
}

class CheckpointSystem {
	constructor(storage) { this.storage = storage; this.index = 0; }
	start(level) { this.index = 0; level.checkpoints.forEach((checkpoint, id) => checkpoint.active = id === 0); }
	update(level, player, collision, audio) {
		for (let i = this.index + 1; i < level.checkpoints.length; i += 1) { const checkpoint = level.checkpoints[i]; if (collision.touches(player, { x: checkpoint.x - 18, y: checkpoint.y - 56, width: 36, height: 56 })) { this.index = i; checkpoint.active = true; audio.sfx("checkpoint"); } }
	}
	respawn(level, player) { const checkpoint = level.checkpoints[this.index] || level.checkpoints[0]; player.x = checkpoint.x; player.y = checkpoint.y - player.height; player.vx = 0; player.vy = 0; player.grounded = false; player.standingPlatform = null; }
}

class PlayerSystem {
	constructor(level) { this.level = level; this.reset(); }
	reset() {
		const start = LEVELS[this.level.index].start;
		this.player = { x: start.x, y: start.y, width: 34, height: 48, vx: 0, vy: 0, grounded: false, standingPlatform: null, facing: 1, state: "idle", animTime: 0, justLanded: false, justJumped: false };
	}
	update(input, dt) {
		this.player.justJumped = false;
		const left = input.down("ArrowLeft", "KeyA");
		const right = input.down("ArrowRight", "KeyD");
		const target = (Number(right) - Number(left)) * 320;
		const acceleration = target ? 2200 : 2600;
		const difference = target - this.player.vx;
		this.player.vx += Math.sign(difference) * Math.min(Math.abs(difference), acceleration * dt);
		if (Math.abs(this.player.vx) < 2 && !target) this.player.vx = 0;
		if (this.player.vx) this.player.facing = Math.sign(this.player.vx);
		if (this.player.grounded && input.tapped("ArrowUp", "KeyW", "Space")) {
			this.player.vy = -610;
			this.player.grounded = false;
			this.player.standingPlatform = null;
			this.player.justJumped = true;
		}
		this.player.animTime += dt;
	}
	updateAnimation() {
		const player = this.player;
		if (player.justLanded) player.state = "landing";
		else if (!player.grounded) player.state = player.vy < 0 ? "jumping" : "falling";
		else if (Math.abs(player.vx) > 220) player.state = "running";
		else if (Math.abs(player.vx) > 20) player.state = "walking";
		else player.state = "idle";
	}
}

class PhysicsSystem {
	constructor() { this.gravity = 1600; }
	integrate(player, dt) {
		const previous = { x: player.x, y: player.y };
		player.x += player.vx * dt;
		player.vy += this.gravity * dt;
		player.y += player.vy * dt;
		return previous;
	}
}

class CollisionSystem {
	carryMovingPlatform(player, platforms) {
		if (!player.grounded || player.standingPlatform === null) return;
		const platform = platforms.find((candidate) => candidate.id === player.standingPlatform);
		if (!platform) return;
		player.x += platform.x - platform.previousX;
		player.y += platform.y - platform.previousY;
	}
	resolvePlatforms(player, previous, platforms, voidZones = []) {
		const wasGrounded = player.grounded;
		player.grounded = false;
		player.standingPlatform = null;
		player.justLanded = false;
		player.x = Math.max(0, Math.min(WORLD.width - player.width, player.x));
		const previousRight = previous.x + player.width;
		const currentRight = player.x + player.width;
		for (const platform of platforms) {
			if (platform.ground && voidZones.some((tile) => !tile.active && player.x + player.width > tile.x && player.x < tile.x + tile.width)) continue;
			const overlapsY = player.y + player.height > platform.y + 1 && player.y < platform.y + platform.height - 1;
			if (!overlapsY) continue;
			if (previousRight <= platform.x && currentRight > platform.x) player.x = platform.x - player.width;
			else if (previous.x >= platform.x + platform.width && player.x < platform.x + platform.width) player.x = platform.x + platform.width;
		}
		const previousBottom = previous.y + player.height;
		const currentBottom = player.y + player.height;
		let landing = null;
		if (player.vy >= 0) {
			for (const platform of platforms) {
				if (platform.ground && voidZones.some((tile) => !tile.active && player.x + player.width > tile.x && player.x < tile.x + tile.width)) continue;
				const overlapsX = player.x + player.width > platform.x && player.x < platform.x + platform.width;
				const crossedTop = previousBottom <= platform.y + 1 && currentBottom >= platform.y;
				if (overlapsX && crossedTop && (!landing || platform.y < landing.y)) landing = platform;
			}
		} else {
			for (const platform of platforms) {
				const overlapsX = player.x + player.width > platform.x && player.x < platform.x + platform.width;
				const crossedBottom = previous.y >= platform.y + platform.height && player.y <= platform.y + platform.height;
				if (overlapsX && crossedBottom) { player.y = platform.y + platform.height; player.vy = 0; break; }
			}
		}
		if (landing) {
			player.y = landing.y - player.height;
			player.vy = 0;
			player.grounded = true;
			player.standingPlatform = landing.id;
			player.justLanded = !wasGrounded;
		}
		if (player.grounded && player.y + player.height > WORLD.height + 2) player.grounded = false;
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

class PolariscopeSystem {
	constructor() { this.reset(); }
	reset(level = null) {
		this.angle = 0;
		this.feedback = "Q / E to rotate the instrument";
		this.status = "STANDBY";
		this.alignedCount = 0;
		this.nearestIndex = 0;
		if (level?.bridges) level.bridges.forEach((bridge) => { bridge.active = false; bridge.aligned = false; });
	}
	static normalize(angle) {
		return ((angle + 180) % 360 + 360) % 360 - 180;
	}
	static distance(a, b) {
		return Math.abs(PolariscopeSystem.normalize(a - b));
	}
	update(input, dt, bridges, player) {
		const direction = Number(input.down("KeyE")) - Number(input.down("KeyQ"));
		if (direction) this.angle = PolariscopeSystem.normalize(this.angle + direction * 150 * dt);
		if (bridges.length) {
			const playerCenter = player.x + player.width / 2;
			this.nearestIndex = bridges.reduce((best, bridge, index) => {
				const bestDistance = Math.abs(bridges[best].x + bridges[best].width / 2 - playerCenter);
				const distance = Math.abs(bridge.x + bridge.width / 2 - playerCenter);
				return distance < bestDistance ? index : best;
			}, 0);
		}
		this.alignedCount = 0;
		bridges.forEach((bridge) => {
			bridge.aligned = PolariscopeSystem.distance(this.angle, bridge.requiredAngle) <= 6;
			bridge.active = bridge.aligned;
			if (bridge.aligned) this.alignedCount += 1;
		});
		const nearest = bridges[this.nearestIndex];
		if (nearest && nearest.aligned) {
			this.status = `ALIGNED · ${this.alignedCount}/${bridges.length} ACTIVE`;
			this.feedback = `Bridge ${this.nearestIndex + 1} is solid · stress lines stabilized`;
		} else if (nearest) {
			const delta = PolariscopeSystem.normalize(nearest.requiredAngle - this.angle);
			this.status = "MISALIGNED";
			this.feedback = `Bridge ${this.nearestIndex + 1} needs ${delta >= 0 ? "+" : ""}${Math.round(delta)}° · Q / E to rotate`;
		} else {
			this.status = "STANDBY";
		}
	}
	get angleLabel() {
		const rounded = Math.round(this.angle);
		return `${rounded >= 0 ? "+" : ""}${String(rounded).padStart(3, "0")}°`;
	}
}

class BackgroundSystem {
	constructor() {
		this.motionEnabled = true;
		let seed = 1101;
		const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
		this.stars = Array.from({ length: 150 }, () => ({ x: random() * WORLD.width, y: random() * 520, r: 0.45 + random() * 1.55, phase: random() * Math.PI * 2, warm: random() > 0.82 }));
		this.dust = Array.from({ length: 38 }, () => ({ x: random() * WORLD.width, y: 120 + random() * 500, r: 1 + random() * 2.5, phase: random() * Math.PI * 2 }));
	}
	draw(ctx, time, levelIndex = 0) {
		const motionTime = this.motionEnabled ? time : 0;
		if (levelIndex === 0) this.drawMeridian(ctx, motionTime);
		else this.drawPolar(ctx, motionTime);
		this.drawAtmosphere(ctx, motionTime, levelIndex);
	}
	drawMeridian(ctx, time) {
		const sky = ctx.createLinearGradient(0, 0, 0, WORLD.height);
		sky.addColorStop(0, "#11232c"); sky.addColorStop(0.55, "#1b3434"); sky.addColorStop(1, "#171e1a");
		ctx.fillStyle = sky; ctx.fillRect(0, 0, WORLD.width, WORLD.height);
		this.drawStars(ctx, time, "warm");
		this.drawPlanet(ctx, 150, 175, 82, "#8a9b85", "#d0a96b", time * 0.018);
		this.drawDistantMoon(ctx, 210, 216, 16);
		this.drawOrrery(ctx, 930, 278, time, 1, false);
		this.drawMeridianStructures(ctx, time);
		this.drawDistantSilhouette(ctx, time, "#101918", 0);
	}
	drawPolar(ctx, time) {
		const sky = ctx.createLinearGradient(0, 0, 0, WORLD.height);
		sky.addColorStop(0, "#0c1a25"); sky.addColorStop(0.5, "#17343b"); sky.addColorStop(1, "#182421");
		ctx.fillStyle = sky; ctx.fillRect(0, 0, WORLD.width, WORLD.height);
		this.drawStars(ctx, time, "cold");
		this.drawPlanet(ctx, 1050, 145, 118, "#788f91", "#b8d3c9", time * 0.012);
		this.drawDistantMoon(ctx, 990, 108, 24);
		this.drawOrrery(ctx, 610, 240, time, 0.72, true);
		this.drawPolarStructures(ctx, time);
		this.drawDistantSilhouette(ctx, time, "#0c1718", 1);
	}
	drawStars(ctx, time, tone) {
		for (const star of this.stars) {
			const pulse = 0.35 + (Math.sin(time * (tone === "warm" ? 1.3 : 1.8) + star.phase) + 1) * 0.28;
			ctx.globalAlpha = pulse;
			ctx.fillStyle = star.warm ? (tone === "cold" ? "#cde2d9" : "#f2d69a") : "#dce8df";
			ctx.beginPath(); ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2); ctx.fill();
			if (star.r > 1.5 && star.phase % 1.7 < 0.3) {
				ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6;
				ctx.beginPath(); ctx.moveTo(star.x - 4, star.y); ctx.lineTo(star.x + 4, star.y); ctx.moveTo(star.x, star.y - 4); ctx.lineTo(star.x, star.y + 4); ctx.stroke();
			}
		}
		ctx.globalAlpha = 1;
	}
	drawPlanet(ctx, x, y, radius, base, rim, rotation) {
		ctx.save(); ctx.translate(x, y); ctx.rotate(rotation);
		ctx.shadowColor = "rgba(211, 168, 92, 0.24)"; ctx.shadowBlur = 30;
		const planet = ctx.createRadialGradient(-radius * 0.35, -radius * 0.38, radius * 0.1, 0, 0, radius);
		planet.addColorStop(0, rim); planet.addColorStop(0.38, base); planet.addColorStop(1, "#263d3e");
		ctx.fillStyle = planet; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
		ctx.shadowBlur = 0; ctx.clip(); ctx.globalAlpha = 0.26; ctx.strokeStyle = rim; ctx.lineWidth = 5;
		for (let band = -radius; band < radius; band += 27) { ctx.beginPath(); ctx.ellipse(-8, band, radius * 1.15, 8, -0.12, 0, Math.PI * 2); ctx.stroke(); }
		ctx.restore();
		ctx.save(); ctx.translate(x, y); ctx.strokeStyle = "rgba(240, 208, 145, 0.48)"; ctx.lineWidth = 2;
		ctx.beginPath(); ctx.ellipse(0, 0, radius * 1.55, radius * 0.34, -0.18, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
	}
	drawDistantMoon(ctx, x, y, radius) {
		ctx.fillStyle = "rgba(214, 220, 194, 0.68)"; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
		ctx.fillStyle = "rgba(43, 67, 68, 0.36)"; ctx.beginPath(); ctx.arc(x - radius * 0.32, y - radius * 0.12, radius * 0.21, 0, Math.PI * 2); ctx.fill();
	}
	drawOrrery(ctx, x, y, time, scale, polar) {
		ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.rotate(polar ? 0.08 : -0.15);
		ctx.strokeStyle = polar ? "rgba(174, 211, 203, 0.38)" : "rgba(211, 168, 92, 0.48)"; ctx.lineWidth = 2;
		for (const [rx, ry, angle, speed] of [[255,88,0,0.07],[205,143,0.7,0.11],[145,190,-0.5,-0.09]]) {
			ctx.save(); ctx.rotate(angle + Math.sin(time * speed) * 0.05); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
		}
		ctx.strokeStyle = "rgba(240, 208, 145, 0.72)"; ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
		ctx.fillStyle = polar ? "#a6c7bd" : "#d7b56e"; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
		const px = Math.cos(time * 0.28) * 205, py = Math.sin(time * 0.28) * 143;
		ctx.fillStyle = polar ? "#80b3b1" : "#80c4b5"; ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2); ctx.fill();
		ctx.restore();
	}
	drawMeridianStructures(ctx, time) {
		ctx.save(); ctx.translate(0, 0); ctx.strokeStyle = "rgba(196, 158, 89, 0.24)"; ctx.lineWidth = 5;
		for (const [x, h] of [[85, 210],[1185, 260],[1050, 150]]) { ctx.beginPath(); ctx.moveTo(x, 650); ctx.lineTo(x, h); ctx.stroke(); ctx.beginPath(); ctx.arc(x, h, 18, 0, Math.PI * 2); ctx.stroke(); }
		ctx.translate(85, 210); ctx.rotate(time * 0.06); this.drawGear(ctx, 34, 9, "rgba(211,168,92,0.55)"); ctx.restore();
		ctx.save(); ctx.translate(1185, 260); ctx.rotate(-time * 0.08); this.drawGear(ctx, 44, 11, "rgba(211,168,92,0.42)"); ctx.restore();
	}
	drawPolarStructures(ctx, time) {
		ctx.save(); ctx.strokeStyle = "rgba(145, 183, 181, 0.22)"; ctx.fillStyle = "rgba(103, 145, 145, 0.12)"; ctx.lineWidth = 3;
		for (const [x, y, w, h] of [[45,260,180,390],[1120,190,120,460]]) {
			ctx.beginPath(); ctx.moveTo(x,650); ctx.lineTo(x+w*0.2,y+h*0.45); ctx.lineTo(x+w*0.72,y); ctx.lineTo(x+w,650); ctx.closePath(); ctx.fill(); ctx.stroke();
		}
		ctx.translate(150, 250); ctx.rotate(time * 0.09); this.drawGear(ctx, 38, 10, "rgba(164,203,194,0.42)"); ctx.restore();
	}
	drawGear(ctx, radius, teeth, color) {
		ctx.strokeStyle = color; ctx.lineWidth = 4;
		ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
		ctx.beginPath(); ctx.arc(0, 0, radius * 0.48, 0, Math.PI * 2); ctx.stroke();
		for (let i = 0; i < teeth; i++) { const angle = i / teeth * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(angle)*radius*0.48,Math.sin(angle)*radius*0.48); ctx.lineTo(Math.cos(angle)*radius*1.12,Math.sin(angle)*radius*1.12); ctx.stroke(); }
	}
	drawDistantSilhouette(ctx, time, color, levelIndex) {
		ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 610);
		if (levelIndex === 0) {
			ctx.lineTo(0,560); ctx.lineTo(95,520); ctx.lineTo(180,575); ctx.lineTo(260,530); ctx.lineTo(390,575); ctx.lineTo(520,535); ctx.lineTo(650,575); ctx.lineTo(790,525); ctx.lineTo(910,578); ctx.lineTo(1040,530); ctx.lineTo(1180,570); ctx.lineTo(1280,525); ctx.lineTo(1280,650); ctx.lineTo(0,650);
		} else {
			ctx.lineTo(0,590); ctx.lineTo(70,520); ctx.lineTo(150,575); ctx.lineTo(230,495); ctx.lineTo(340,580); ctx.lineTo(470,520); ctx.lineTo(610,575); ctx.lineTo(740,480); ctx.lineTo(860,575); ctx.lineTo(980,505); ctx.lineTo(1120,580); ctx.lineTo(1280,530); ctx.lineTo(1280,650); ctx.lineTo(0,650);
		}
		ctx.closePath(); ctx.fill();
	}
	drawAtmosphere(ctx, time, levelIndex) {
		for (const particle of this.dust) {
			const drift = this.motionEnabled ? Math.sin(time * 0.35 + particle.phase) * 14 : 0;
			ctx.globalAlpha = 0.16 + (Math.sin(time * 0.8 + particle.phase) + 1) * 0.08;
			ctx.fillStyle = levelIndex === 0 ? "#f0d091" : "#b9ddd4";
			ctx.beginPath(); ctx.arc(particle.x + drift, particle.y + Math.cos(time * 0.25 + particle.phase) * 8, particle.r, 0, Math.PI * 2); ctx.fill();
		}
		ctx.globalAlpha = 1;
		const glow = ctx.createRadialGradient(640, 360, 30, 640, 360, 560);
		glow.addColorStop(0, levelIndex === 0 ? "rgba(240,208,145,0.09)" : "rgba(128,196,181,0.09)"); glow.addColorStop(1, "rgba(5,12,14,0.5)");
		ctx.fillStyle = glow; ctx.fillRect(0, 0, WORLD.width, WORLD.height);
	}
}

class Renderer {
	constructor(context, background) { this.context = context; this.background = background; }
	draw(time, player, level, polariscope) {
		const ctx = this.context;
		const motionTime = this.background.motionEnabled ? time : 0;
		ctx.clearRect(0, 0, WORLD.width, WORLD.height);
		this.background.draw(ctx, time, level.index);
		this.drawPolariscope(ctx, time, polariscope, level.index);
		for (const platform of level.platforms) {
			this.drawPlatform(ctx, platform, level.index, motionTime);
		}
		for (const bridge of level.bridges) this.drawGlassBridge(ctx, bridge, motionTime, level.index);
		for (const span of level.stress) this.drawStressLines(ctx, span, motionTime, level.index);
		for (const tile of level.crumbleTiles) this.drawCrumbleTile(ctx, tile, motionTime, level.index);
		for (const arm of level.retrogradeArms) this.drawRetrogradeArm(ctx, arm, motionTime, level.index);
		for (const checkpoint of level.checkpoints) this.drawCheckpoint(ctx, checkpoint, motionTime, level.index);
		for (const reading of level.readings) {
			if (reading.collected) continue;
			const bob = Math.sin(motionTime * 2.4 + reading.x) * 5;
			ctx.save(); ctx.translate(reading.x, reading.y + bob); ctx.rotate(Math.PI / 4);
			ctx.shadowColor = "#f0d091"; ctx.shadowBlur = 20; ctx.fillStyle = "#f0d091"; ctx.fillRect(-8, -8, 16, 16); ctx.restore();
		}
		this.drawExit(ctx, level.exit, level.collectedCount === level.readingTotal, motionTime);
		this.drawPlayer(ctx, player, motionTime);
		ctx.strokeStyle = "rgba(211, 168, 92, 0.16)"; ctx.lineWidth = 1;
		for (let x = 20; x < WORLD.width; x += 80) { ctx.beginPath(); ctx.moveTo(x, 660); ctx.lineTo(x + 24, 660); ctx.stroke(); }
	}
	drawPolariscope(ctx, time, polariscope, levelIndex) {
		if (!polariscope) return;
		ctx.save(); ctx.translate(116, 150);
		const brass = levelIndex === 1 ? "#a6d5cb" : "#e1b968";
		const glow = polariscope.alignedCount ? "rgba(128, 196, 181, 0.65)" : "rgba(211, 168, 92, 0.3)";
		ctx.strokeStyle = "rgba(240, 208, 145, 0.22)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
		ctx.shadowColor = glow; ctx.shadowBlur = 14;
		ctx.save(); ctx.rotate(polariscope.angle * Math.PI / 180);
		ctx.strokeStyle = brass; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(72, 0); ctx.stroke();
		ctx.fillStyle = brass; ctx.beginPath(); ctx.arc(72, 0, 7, 0, Math.PI * 2); ctx.fill();
		ctx.translate(72, 0); ctx.rotate(-polariscope.angle * 2.1 * Math.PI / 180 + Math.sin(time) * 0.08);
		ctx.strokeStyle = levelIndex === 1 ? "#80c4b5" : "#f0d091"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(48, 0); ctx.stroke();
		ctx.fillStyle = "#80c4b5"; ctx.beginPath(); ctx.arc(48, 0, 6, 0, Math.PI * 2); ctx.fill();
		ctx.restore();
		ctx.shadowBlur = 0; ctx.fillStyle = "#b17d3d"; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill();
		ctx.strokeStyle = brass; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.stroke();
		ctx.fillStyle = "#172a2d"; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
		ctx.fillStyle = "rgba(240, 234, 219, 0.62)"; ctx.font = "700 8px Aptos, sans-serif"; ctx.fillText("POLARISCOPE", -42, 96);
		ctx.restore();
	}
	drawGlassBridge(ctx, bridge, time, levelIndex) {
		const cool = levelIndex === 1;
		ctx.save();
		const active = bridge.active;
		ctx.globalAlpha = active ? 0.82 + Math.sin(time * 3 + bridge.x) * 0.12 : 0.27;
		ctx.strokeStyle = active ? (cool ? "#9ce4d0" : "#f0d091") : "rgba(211, 168, 92, 0.52)";
		ctx.fillStyle = active ? (cool ? "rgba(128, 196, 181, 0.24)" : "rgba(211, 168, 92, 0.2)") : "rgba(35, 53, 53, 0.18)";
		ctx.lineWidth = 1.5;
		if (active) { ctx.shadowColor = cool ? "#80c4b5" : "#d3a85c"; ctx.shadowBlur = 18; }
		ctx.fillRect(bridge.x, bridge.y, bridge.width, bridge.height);
		ctx.strokeRect(bridge.x, bridge.y, bridge.width, bridge.height);
		ctx.shadowBlur = 0;
		for (let x = bridge.x + 9; x < bridge.x + bridge.width; x += 14) {
			ctx.beginPath(); ctx.moveTo(x, bridge.y); ctx.lineTo(x - 5, bridge.y + bridge.height); ctx.stroke();
		}
		ctx.strokeStyle = active ? (cool ? "rgba(174, 224, 212, 0.9)" : "rgba(255, 220, 148, 0.9)") : "rgba(226, 161, 88, 0.62)";
		ctx.setLineDash(active ? [] : [4, 4]);
		for (let line = 0; line < 3; line++) {
			ctx.beginPath();
			const start = bridge.x + 8 + line * 11;
			if (bridge.pattern === 0) { ctx.moveTo(start, bridge.y + 2); ctx.lineTo(start + bridge.width * 0.28, bridge.y + 10); ctx.lineTo(start + bridge.width * 0.58, bridge.y + 3); ctx.lineTo(start + bridge.width - 10, bridge.y + 9); }
			else if (bridge.pattern === 1) { ctx.moveTo(start, bridge.y + 9); ctx.lineTo(start + bridge.width * 0.34, bridge.y + 2); ctx.lineTo(start + bridge.width * 0.7, bridge.y + 10); ctx.lineTo(start + bridge.width - 8, bridge.y + 3); }
			else { ctx.moveTo(start, bridge.y + 6); ctx.lineTo(start + bridge.width * 0.24, bridge.y + 6); ctx.moveTo(start + bridge.width * 0.44, bridge.y + 2); ctx.lineTo(start + bridge.width * 0.44, bridge.y + 10); ctx.lineTo(start + bridge.width - 8, bridge.y + 6); }
			ctx.stroke();
		}
		ctx.setLineDash([]);
		ctx.restore();
	}
	drawStressLines(ctx, span, time, levelIndex) {
		ctx.save();
		ctx.globalAlpha = 0.32 + (Math.sin(time * 3 + span.x) + 1) * 0.16;
		ctx.strokeStyle = levelIndex === 1 ? "#a6ded2" : "#f0b866";
		ctx.lineWidth = 1.2;
		for (let x = span.x + 16; x < span.x + span.width - 8; x += 25) {
			ctx.beginPath(); ctx.moveTo(x, span.y + 2); ctx.lineTo(x + 8, span.y + 11); ctx.lineTo(x + 3, span.y + 16); ctx.stroke();
		}
		ctx.restore();
	}
	drawCrumbleTile(ctx, tile, time, levelIndex) {
		ctx.save();
		const pulse = tile.state === "crumbling" ? Math.sin(time * 38) * (1 + tile.progress * 3) : (Math.sin(time * 2 + tile.x) + 1) * 0.5;
		if (tile.state === "collapsed") { for (const particle of tile.particles) { ctx.globalAlpha = particle.life; ctx.fillStyle = levelIndex === 1 ? "#a6ded2" : "#f0b866"; ctx.fillRect(particle.x, particle.y, 3, 3); } ctx.restore(); return; }
		ctx.translate(pulse * (tile.state === "crumbling" ? 0.45 : 0), 0);
		ctx.fillStyle = levelIndex === 1 ? `rgba(93, 151, 144, ${0.35 + pulse * 0.15})` : `rgba(156, 116, 55, ${0.4 + pulse * 0.16})`;
		ctx.strokeStyle = levelIndex === 1 ? "rgba(174, 224, 212, 0.7)" : "rgba(241, 192, 105, 0.72)";
		ctx.fillRect(tile.x, tile.y, tile.width, 23); ctx.strokeRect(tile.x, tile.y, tile.width, 23);
		ctx.strokeStyle = tile.state === "crumbling" ? "#f3a45d" : "rgba(248, 225, 169, 0.5)"; ctx.lineWidth = tile.state === "crumbling" ? 1.6 : 1; ctx.beginPath();
		const crack = 7 + (tile.progress || 0) * tile.width * 0.45;
		ctx.moveTo(tile.x + crack, tile.y + 3); ctx.lineTo(tile.x + tile.width * 0.48, tile.y + 12); ctx.lineTo(tile.x + tile.width - crack * 0.3, tile.y + 5); ctx.moveTo(tile.x + tile.width * 0.28, tile.y + 4); ctx.lineTo(tile.x + tile.width * 0.64, tile.y + 19); ctx.stroke();
		for (const particle of tile.particles) { ctx.globalAlpha = particle.life; ctx.fillStyle = levelIndex === 1 ? "#a6ded2" : "#f0b866"; ctx.fillRect(particle.x, particle.y, 3, 3); }
		ctx.restore();
	}
	drawRetrogradeArm(ctx, arm, time, levelIndex) {
		ctx.save(); ctx.translate(arm.x, arm.y);
		const angle = arm.angle;
		ctx.rotate(angle);
		ctx.globalAlpha = arm.active ? 1 : 0.24;
		ctx.strokeStyle = arm.warning ? "#f08c63" : (levelIndex === 1 ? "rgba(168, 217, 207, 0.62)" : "rgba(235, 190, 101, 0.64)");
		ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(arm.radius, 0); ctx.stroke();
		ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, arm.radius + 7, 0, Math.PI * 2); ctx.stroke();
		ctx.fillStyle = arm.warning ? "#f08c63" : (levelIndex === 1 ? "#91d4c5" : "#f0d091"); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(arm.radius, 0, 9, 0, Math.PI * 2); ctx.fill();
		ctx.restore();
	}
	drawCheckpoint(ctx, checkpoint, time, levelIndex) {
		ctx.save(); ctx.translate(checkpoint.x, checkpoint.y - 28);
		const active = checkpoint.active; ctx.globalAlpha = active ? 0.88 : 0.42; ctx.strokeStyle = active ? "#80c4b5" : (levelIndex ? "#9fbab1" : "#d3a85c"); ctx.lineWidth = 2;
		ctx.beginPath(); ctx.moveTo(0, 27); ctx.lineTo(0, -18); ctx.stroke(); ctx.beginPath(); ctx.arc(0, -18, 8 + Math.sin(time * 2) * 1.5, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = active ? "#80c4b5" : "rgba(211,168,92,0.32)"; ctx.fill(); ctx.restore();
	}
	drawPlatform(ctx, platform, levelIndex, time) {
		ctx.save();
		const polar = levelIndex === 1;
		const stone = polar ? "#2b4140" : "#304238";
		const stoneDark = polar ? "#182927" : "#1d2b27";
		const brass = polar ? "#9fbab1" : "#d3a85c";
		const blockHeight = platform.height;
		ctx.fillStyle = stoneDark;
		ctx.fillRect(platform.x, platform.y + 5, platform.width, blockHeight);
		ctx.fillStyle = stone;
		ctx.beginPath();
		ctx.moveTo(platform.x, platform.y); ctx.lineTo(platform.x + platform.width, platform.y);
		ctx.lineTo(platform.x + platform.width - 8, platform.y + blockHeight);
		ctx.lineTo(platform.x + 8, platform.y + blockHeight); ctx.closePath(); ctx.fill();
		ctx.fillStyle = brass;
		ctx.fillRect(platform.x, platform.y, platform.width, 3);
		ctx.fillStyle = "rgba(235, 221, 179, 0.28)";
		ctx.fillRect(platform.x + 9, platform.y + 7, platform.width - 18, 1);
		ctx.strokeStyle = polar ? "rgba(153, 188, 180, 0.38)" : "rgba(211,168,92,0.32)";
		ctx.lineWidth = 1;
		for (let x = platform.x + 24; x < platform.x + platform.width - 12; x += 38) {
			ctx.beginPath(); ctx.moveTo(x, platform.y + 10); ctx.lineTo(x + 12, platform.y + blockHeight - 5); ctx.stroke();
		}
		if (platform.ground) {
			ctx.strokeStyle = "rgba(232,209,157,0.12)";
			for (let x = platform.x + 38; x < platform.x + platform.width; x += 96) {
				ctx.beginPath(); ctx.moveTo(x, platform.y + 16); ctx.lineTo(x + 28, platform.y + 16); ctx.moveTo(x + 14, platform.y + 16); ctx.lineTo(x + 14, platform.y + 38); ctx.stroke();
			}
			ctx.fillStyle = polar ? "rgba(143,187,181,0.16)" : "rgba(211,168,92,0.12)";
			for (let x = 18; x < WORLD.width; x += 72) ctx.fillRect(x, platform.y + 54 + Math.sin(x + time) * 4, 26, 2);
		} else {
			for (let x = platform.x + 18; x < platform.x + platform.width - 10; x += 46) {
				ctx.save(); ctx.translate(x, platform.y + blockHeight + 12); ctx.rotate(time * (polar ? 0.12 : -0.12) + x * 0.02);
				this.drawSmallGear(ctx, 8, brass); ctx.restore();
			}
		}
		ctx.restore();
	}
	drawSmallGear(ctx, radius, color) {
		ctx.strokeStyle = color; ctx.lineWidth = 1.5;
		ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
		ctx.beginPath(); ctx.arc(0, 0, radius * 0.38, 0, Math.PI * 2); ctx.stroke();
		for (let i = 0; i < 8; i++) { const angle = i * Math.PI / 4; ctx.beginPath(); ctx.moveTo(Math.cos(angle)*radius*0.38,Math.sin(angle)*radius*0.38); ctx.lineTo(Math.cos(angle)*radius*1.15,Math.sin(angle)*radius*1.15); ctx.stroke(); }
	}
	drawExit(ctx, exit, open, time) {
		ctx.save(); ctx.translate(exit.x + exit.width / 2, exit.y + exit.height / 2);
		ctx.strokeStyle = open ? "#80c4b5" : "rgba(211, 168, 92, 0.6)"; ctx.lineWidth = 4;
		ctx.beginPath(); ctx.ellipse(0, 0, 24 + Math.sin(time * 2) * 2, 35, 0, 0, Math.PI * 2); ctx.stroke();
		ctx.strokeStyle = open ? "rgba(128, 196, 181, 0.45)" : "rgba(211, 168, 92, 0.25)"; ctx.lineWidth = 1;
		ctx.beginPath(); ctx.ellipse(0, 0, 31, 42, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
	}
	drawPlayer(ctx, player, time) {
		const walking = player.state === "walking" || player.state === "running";
		const stride = walking ? Math.sin(time * (player.state === "running" ? 15 : 9)) * (player.state === "running" ? 8 : 5) : 0;
		const bob = player.state === "idle" ? Math.sin(time * 2.2) * 1.2 : 0;
		const landingSquash = player.state === "landing" ? 1.08 : 1;
		ctx.save();
		ctx.translate(player.x + player.width / 2, player.y + player.height / 2 + bob);
		ctx.scale(player.facing, 1);
		ctx.scale(1 / landingSquash, landingSquash);
		const brass = "#e7bd70";
		const teal = "#83c9ba";
		const dark = "#162a30";
		ctx.shadowColor = "rgba(128, 196, 181, 0.5)"; ctx.shadowBlur = 17;
		ctx.fillStyle = teal; ctx.beginPath(); ctx.roundRect(-12, -13, 24, 28, 7); ctx.fill(); ctx.shadowBlur = 0;
		ctx.fillStyle = "rgba(12, 26, 30, 0.72)"; ctx.fillRect(-9, -8, 18, 9);
		ctx.strokeStyle = brass; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -10, 10, Math.PI, Math.PI * 2); ctx.stroke();
		ctx.fillStyle = dark; ctx.fillRect(4, -5, 4, 3);
		ctx.fillStyle = brass; ctx.fillRect(-17, -7, 5, 16); ctx.fillRect(12, -4, 5, 11);
		ctx.fillStyle = "#b98743"; ctx.fillRect(-9 + stride * 0.35, 14, 6, 12); ctx.fillRect(3 - stride * 0.35, 14, 6, 12);
		ctx.fillStyle = brass; ctx.fillRect(-10 + stride * 0.35, 25, 8, 3); ctx.fillRect(2 - stride * 0.35, 25, 8, 3);
		ctx.strokeStyle = teal; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-15, 7, 5, 0, Math.PI * 2); ctx.stroke();
		ctx.restore();
	}
}

class TutorialSystem {
	constructor(game, elements) {
		this.game = game;
		this.elements = elements;
		this.index = 0;
		this.angle = 0;
		this.actorOffset = 18;
		this.crumbleTimer = 0;
		elements.previous.addEventListener("click", () => this.goTo(this.index - 1));
		elements.next.addEventListener("click", () => this.next());
		elements.skip.addEventListener("click", () => this.game.startPendingLevel());
		elements.controls.addEventListener("click", (event) => {
			const control = event.target.closest("[data-demo-action]");
			if (control) this.perform(control.dataset.demoAction);
		});
	}
	static get steps() {
		return [
			{ topic: "THE INSTRUMENT", title: "The celestial orrery", description: "This is the Polariscope: a brass model of the heavens, built around an epicycle arm and a northern lens.", hint: "Watch the planetary arm trace its orbit.", demo: "orrery", caption: "A working model of the moving heavens", prompt: "The mechanism is already in motion" },
			{ topic: "YOUR OBJECTIVE", title: "Restore the readings", description: "Each study holds three lost star readings. Gather all three, then reach the glowing north lens to align the instrument.", hint: "The lens opens only after every reading is found.", demo: "objective", caption: "Three readings lead to the north lens", prompt: "Collect all three stars before the lens" },
			{ topic: "MOVEMENT", title: "Find your footing", description: "Move across the observatory with A and Left Arrow, or D and Right Arrow. The demonstration character responds to the same keys.", hint: "Hold a direction to move; release to stop.", demo: "move", caption: "A / ← moves left · D / → moves right", prompt: "Try A, D, ← or →" },
			{ topic: "MOVEMENT", title: "Jump between platforms", description: "Press Space to jump across gaps and reach raised platforms. Time each jump so you land on the next brass-edged surface.", hint: "Press Space, or use the jump control below.", demo: "jump", caption: "Space launches the surveyor upward", prompt: "Press Space to try a jump" },
			{ topic: "THE POLARISCOPE", title: "An epicycle arm", description: "The small arm mounted on the orrery is the epicycle-arm polariscope. It carries the sighting instrument around the central planet.", hint: "The bright pointer is the sighting arm.", demo: "epicycle", caption: "The arm circles the central star", prompt: "The sighting arm traces a smaller orbit" },
			{ topic: "ALIGNMENT", title: "Rotate into alignment", description: "Use Q and E to rotate the polariscope left or right. Bring its sightline onto Polaris; the mouse controls below demonstrate the same adjustment.", hint: "Q = rotate left · E = rotate right.", demo: "align", caption: "Align the sightline with the north star", prompt: "Press Q / E or click rotate" },
			{ topic: "HIDDEN ROUTES", title: "Transparent bridges", description: "Some bridges are nearly invisible until the polariscope is aligned. Their faint outline marks a safe route between platforms.", hint: "Interact with supported controls using the mouse.", demo: "bridge", caption: "An aligned sight reveals the crossing", prompt: "Click Show bridge to reveal it" },
			{ topic: "READ THE STONE", title: "Stress-line highlighting", description: "Cracks and bright stress lines show where a surface is under strain. Use them to read the structure and plan your route.", hint: "Highlighted lines mark stressed sections.", demo: "stress", caption: "Stress marks reveal a fragile span", prompt: "Click Stress lines to highlight the cracks" },
			{ topic: "WATCH YOUR STEP", title: "Two-second floor tiles", description: "Crumbled tiles give way two seconds after you step on them. Keep moving and jump clear before the timer runs out.", hint: "The tile demonstration runs for two seconds.", demo: "crumble", caption: "Step, cross, and leave before the tile falls", prompt: "Click Step on tile to start the timer" },
			{ topic: "MOVING HAZARDS", title: "Retrograde planetary arms", description: "Some planetary arms travel backward along their orbit. Observe their direction, then cross when the arm moves away from your path.", hint: "Q / E control the polariscope; watch the arm itself.", demo: "retrograde", caption: "The arm moves against the orbital course", prompt: "The arm reverses along its orbit" },
			{ topic: "THE EXPEDITION", title: "Align the north lens", description: "Recover every reading, navigate the mechanisms, and touch the north lens. Complete both studies to finish the expedition.", hint: "ESC pauses the expedition. You are ready to enter the observatory.", demo: "win", caption: "Three readings recovered · the lens is aligned", prompt: "The north lens is open" },
		];
	}
	start() { this.goTo(0); }
	next() {
		if (this.index === TutorialSystem.steps.length - 1) this.game.startPendingLevel();
		else this.goTo(this.index + 1);
	}
	goTo(index) {
		this.index = Math.max(0, Math.min(TutorialSystem.steps.length - 1, index));
		if (this.crumbleTimer) window.clearTimeout(this.crumbleTimer);
		this.crumbleTimer = 0;
		this.angle = 0;
		this.actorOffset = 18;
		const step = TutorialSystem.steps[this.index];
		const { screen, scene } = this.elements;
		screen.hidden = false;
		scene.dataset.demo = step.demo;
		scene.classList.remove("bridge-active", "stress-active", "tile-crumbling", "tile-collapsed", "arm-reversed", "demo-jumping");
		scene.style.setProperty("--polariscope-angle", "0deg");
		this.elements.avatar.style.left = `${this.actorOffset}%`;
		this.elements.kicker.textContent = step.topic;
		this.elements.title.textContent = step.title;
		this.elements.description.textContent = step.description;
		this.elements.hint.textContent = step.hint;
		this.elements.caption.textContent = step.caption;
		this.elements.feedback.textContent = step.prompt;
		this.elements.stepLabel.textContent = `STUDY 0${this.game.pendingLevelIndex + 1} · ${String(this.index + 1).padStart(2, "0")} / ${TutorialSystem.steps.length}`;
		this.elements.progressCount.textContent = `${String(this.index + 1).padStart(2, "0")} / ${String(TutorialSystem.steps.length).padStart(2, "0")}`;
		this.elements.progressFill.style.width = `${((this.index + 1) / TutorialSystem.steps.length) * 100}%`;
		this.elements.previous.disabled = this.index === 0;
		this.elements.next.innerHTML = this.index === TutorialSystem.steps.length - 1
			? 'Start Game <span aria-hidden="true">↗</span>'
			: 'Next <span aria-hidden="true">→</span>';
	}
	handleKeydown(event) {
		if (event.repeat) return;
		if (this.index === 2 && ["KeyA", "ArrowLeft", "KeyD", "ArrowRight"].includes(event.code)) {
			const direction = ["KeyA", "ArrowLeft"].includes(event.code) ? -1 : 1;
			this.actorOffset = Math.max(8, Math.min(82, this.actorOffset + direction * 8));
			this.elements.avatar.style.left = `${this.actorOffset}%`;
			this.elements.feedback.textContent = direction < 0 ? "Moving left across the span" : "Moving right across the span";
		}
		if (this.index === 3 && event.code === "Space") this.jump();
		if ((this.index === 4 || this.index === 5) && ["KeyQ", "KeyE"].includes(event.code)) this.rotate(event.code === "KeyQ" ? -1 : 1);
	}
	jump() {
		const avatar = this.elements.scene;
		avatar.classList.remove("demo-jumping");
		void avatar.offsetWidth;
		avatar.classList.add("demo-jumping");
		this.elements.feedback.textContent = "Jump! Clear the gap and land safely.";
	}
	rotate(direction) {
		this.angle += direction * 15;
		this.elements.scene.style.setProperty("--polariscope-angle", `${this.angle}deg`);
		this.elements.feedback.textContent = `Sightline rotated ${this.angle}° · align with Polaris`;
	}
	perform(action) {
		const scene = this.elements.scene;
		if (action === "rotate-left") this.rotate(-1);
		else if (action === "rotate-right") this.rotate(1);
		else if (action === "bridge") {
			scene.classList.toggle("bridge-active");
			this.elements.feedback.textContent = scene.classList.contains("bridge-active") ? "Bridge revealed: safe passage ahead" : "Bridge hidden from view";
		} else if (action === "stress") {
			scene.classList.toggle("stress-active");
			this.elements.feedback.textContent = scene.classList.contains("stress-active") ? "Stress lines highlight the fragile tile" : "Stress highlighting cleared";
		} else if (action === "crumble") {
			if (this.crumbleTimer) window.clearTimeout(this.crumbleTimer);
			scene.classList.remove("tile-collapsed", "tile-crumbling");
			void scene.offsetWidth;
			scene.classList.add("tile-crumbling");
			this.elements.feedback.textContent = "Tile crumbling… get off before 2 seconds.";
			this.crumbleTimer = window.setTimeout(() => {
				scene.classList.remove("tile-crumbling");
				scene.classList.add("tile-collapsed");
				this.elements.feedback.textContent = "Tile fell away after two seconds.";
				this.crumbleTimer = 0;
			}, 2000);
		} else if (action === "retrograde") {
			scene.classList.toggle("arm-reversed");
			this.elements.feedback.textContent = scene.classList.contains("arm-reversed") ? "Arm direction reversed" : "Arm follows its usual orbit";
		}
	}
}

class UISystem {
	constructor(game, elements) {
		this.game = game; this.elements = elements;
		elements.primary.addEventListener("click", () => this.game.startOrAdvance());
		elements.pause.addEventListener("click", () => this.game.togglePause());
		elements.restart.addEventListener("click", () => this.game.restartLevel());
		elements.secondary.addEventListener("click", () => this.game.returnToTitle());
		elements.panelHowto.addEventListener("click", () => this.game.beginTutorial(this.game.level.index, true));
		elements.panelSettings.addEventListener("click", () => { this.game.state.set(STATES.settings); this.render(); });
		elements.menu.querySelectorAll("[data-menu-action]").forEach((button) => {
			button.addEventListener("click", () => this.handleMenuAction(button.dataset.menuAction));
		});
		elements.menu.querySelectorAll("[data-level-select]").forEach((button) => {
			button.addEventListener("click", () => this.game.startLevel(Number(button.dataset.levelSelect)));
		});
		elements.reduceMotion.addEventListener("change", () => this.applySettings());
		elements.highContrast.addEventListener("change", () => this.applySettings());
		elements.musicOn.addEventListener("change", () => this.applyAudioSettings());
		elements.sfxOn.addEventListener("change", () => this.applyAudioSettings());
		elements.masterVolume.addEventListener("input", () => this.applyAudioSettings());
		elements.musicVolume.addEventListener("input", () => this.applyAudioSettings());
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
		else if (action === "howTo" || action === "replayTutorial") this.game.beginTutorial(this.game.level.index);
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
		this.game.storage.setSetting("reduceMotion", reduceMotion);
		this.game.storage.setSetting("highContrast", this.elements.highContrast.checked);
	}
	loadSettings() {
		this.elements.reduceMotion.checked = this.game.storage.getSetting("reduceMotion", false);
		this.elements.highContrast.checked = this.game.storage.getSetting("highContrast", false);
		this.elements.musicOn.checked = this.game.storage.getSetting("musicOn", true);
		this.elements.sfxOn.checked = this.game.storage.getSetting("sfxOn", true);
		this.elements.masterVolume.value = this.game.storage.getSetting("masterVolume", 0.55);
		this.elements.musicVolume.value = this.game.storage.getSetting("musicVolume", 0.18);
		this.applySettings();
		this.applyAudioSettings();
	}
	applyAudioSettings() {
		this.game.audio.setSettings({ musicOn: this.elements.musicOn.checked, sfxOn: this.elements.sfxOn.checked, master: Number(this.elements.masterVolume.value), musicVolume: Number(this.elements.musicVolume.value), levelIndex: this.game.level.index });
	}
	render() {
		const state = this.game.state.current;
		const { level } = this.game;
		const polariscope = this.game.polariscope;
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
		this.elements.tutorialScreen.hidden = state !== STATES.tutorial;
		this.elements.tutorialScreen.setAttribute("aria-hidden", String(state !== STATES.tutorial));
		this.elements.polariscopeHud.hidden = ![STATES.playing, STATES.paused].includes(state);
		this.elements.gameHud.hidden = ![STATES.playing, STATES.paused].includes(state);
		this.elements.polariscopeAngle.textContent = polariscope.angleLabel;
		this.elements.polariscopeStatus.textContent = polariscope.status;
		this.elements.polariscopeFeedback.textContent = polariscope.feedback;
		this.elements.polariscopeHud.classList.toggle("is-aligned", polariscope.alignedCount > 0);
		this.elements.polariscopeHud.classList.toggle("is-misaligned", polariscope.status === "MISALIGNED");
		this.elements.hudLevel.textContent = `0${level.index + 1}`;
		this.elements.hudObjective.textContent = `Recover ${level.readingTotal} readings · align bridges`;
		this.elements.hudPlayer.textContent = this.game.playerSystem.player.state.toUpperCase();
		this.elements.hudCheckpoint.textContent = level.checkpoints[this.game.checkpoints.index]?.label || "ENTRY";
		this.elements.hudProgress.textContent = `${level.collectedCount} / ${level.readingTotal}`;
		this.elements.hudWarning.textContent = this.game.tileSystem.warning || (this.game.armSystem.warning ? "RETROGRADE ARM IN RANGE · TIME YOUR CROSSING" : "");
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
			[STATES.failed]: ["FIELD NOTES · FAILURE", "The mechanism caught you.", this.game.failureReason || "The observatory route is unsafe. Reset and try again.", "Retry level"],
			[STATES.paused]: ["FIELD NOTES · PAUSED", "A moment to take bearings.", "Your expedition is paused. The stars will hold their course.", "Resume expedition"],
			[STATES.complete]: level.index === LEVELS.length - 1
				? ["OBSERVATORY LOG · COMPLETE", "Both lenses are aligned.", "Two studies complete. The orrery turns true once more.", "Play again"]
				: ["OBSERVATORY LOG · COMPLETE", "The meridian is aligned.", "First reading secured. Continue to the polar chamber.", "Enter study two"],
		}[state];
		this.elements.panel.hidden = state !== STATES.paused && state !== STATES.complete && state !== STATES.failed;
		this.elements.panel.dataset.state = state;
		if (content) {
			this.elements.kicker.textContent = content[0];
			this.elements.title.textContent = content[1];
			this.elements.copy.textContent = content[2];
			this.elements.primary.firstChild.textContent = `${content[3]} `;
		}
		this.elements.secondary.hidden = state !== STATES.paused && state !== STATES.complete && state !== STATES.failed;
		this.elements.secondary.textContent = "Main menu";
		this.elements.panelHowto.hidden = state !== STATES.paused;
		this.elements.panelSettings.hidden = state !== STATES.paused;
		this.elements.pause.disabled = state !== STATES.playing && state !== STATES.paused;
		this.elements.restart.disabled = ![STATES.playing, STATES.paused, STATES.complete, STATES.failed].includes(state);
		this.elements.pause.setAttribute("aria-label", state === STATES.paused ? "Resume game" : "Pause game");
		this.elements.pause.title = state === STATES.paused ? "Resume game (Esc / P)" : "Pause game (Esc / P)";
		this.elements.status.textContent = ({
			[STATES.menu]: "Expedition ready",
			[STATES.howTo]: "Field manual",
			[STATES.levelSelect]: "Select an observatory study",
			[STATES.settings]: "Instrument configuration",
			[STATES.credits]: "Polariscope Institute",
			[STATES.tutorial]: "Field manual · interactive tutorial",
			[STATES.playing]: `${level.name.toLowerCase()} · find the north lens`,
			[STATES.paused]: "Expedition paused",
			[STATES.complete]: level.index === LEVELS.length - 1 ? "Two studies complete" : "Study complete · one remains",
			[STATES.failed]: "Expedition failed · retry available",
		})[state];
		this.elements.count.textContent = `${level.collectedCount} / ${level.readingTotal}`;
		this.elements.chapter.textContent = `POLARISCOPE · STUDY 0${level.index + 1}`;
		this.elements.canvasLevel.textContent = `0${level.index + 1}`;
		this.elements.menu.querySelectorAll("[data-level-select]").forEach((button) => {
			const index = Number(button.dataset.levelSelect); const locked = index > this.game.storage.data.unlocked;
			button.disabled = locked; button.classList.toggle("is-locked", locked); button.setAttribute("aria-disabled", String(locked));
			const launch = button.querySelector(".level-launch"); if (launch) launch.firstChild.textContent = locked ? "Locked · complete previous study " : "Begin study ";
		});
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
		this.polariscope = new PolariscopeSystem();
		this.storage = new StorageSystem();
		this.audio = new AudioSystem(this.storage);
		this.tileSystem = new TileSystem(this.audio);
		this.armSystem = new ArmSystem(this.audio);
		this.checkpoints = new CheckpointSystem(this.storage);
		this.background = new BackgroundSystem();
		this.renderer = new Renderer(context, this.background);
		this.viewport = new CanvasViewport(canvas, context);
		this.previousTime = 0; this.elapsed = 0; this.gameClock = 0; this.failureReason = "";
		this.pendingLevelIndex = this.level.index;
		this.tutorial = new TutorialSystem(this, {
			screen: document.querySelector("#tutorial-screen"),
			stepLabel: document.querySelector("#tutorial-step-label"),
			kicker: document.querySelector("#tutorial-kicker"),
			title: document.querySelector("#tutorial-title"),
			description: document.querySelector("#tutorial-description"),
			hint: document.querySelector("#tutorial-hint"),
			scene: document.querySelector("#tutorial-demonstration"),
			avatar: document.querySelector("#demo-avatar"),
			caption: document.querySelector("#demo-caption"),
			feedback: document.querySelector("#demo-feedback"),
			controls: document.querySelector("#demo-controls"),
			previous: document.querySelector("#tutorial-previous"),
			next: document.querySelector("#tutorial-next"),
			skip: document.querySelector("#tutorial-skip"),
			progressCount: document.querySelector("#tutorial-progress-count"),
			progressFill: document.querySelector("#tutorial-progress-fill"),
		});
		this.ui = new UISystem(this, {
			panel: document.querySelector("#state-panel"), kicker: document.querySelector("#panel-kicker"),
			title: document.querySelector("#panel-title"), copy: document.querySelector("#panel-copy"),
			primary: document.querySelector("#primary-action"), pause: document.querySelector("#pause-button"),
			restart: document.querySelector("#restart-button"), secondary: document.querySelector("#panel-secondary"), panelHowto: document.querySelector("#panel-howto"), panelSettings: document.querySelector("#panel-settings"),
			menu: document.querySelector("#main-menu"), reduceMotion: document.querySelector("#reduce-motion"),
			highContrast: document.querySelector("#high-contrast"), status: document.querySelector("#status-line"),
			musicOn: document.querySelector("#music-on"), sfxOn: document.querySelector("#sfx-on"), masterVolume: document.querySelector("#master-volume"), musicVolume: document.querySelector("#music-volume"),
			tutorialScreen: document.querySelector("#tutorial-screen"),
			count: document.querySelector("#shard-count"), chapter: document.querySelector("#chapter-label"),
			canvasLevel: document.querySelector("#canvas-level"),
			polariscopeHud: document.querySelector("#polariscope-hud"), polariscopeAngle: document.querySelector("#polariscope-angle"),
			polariscopeStatus: document.querySelector("#polariscope-status"), polariscopeFeedback: document.querySelector("#polariscope-feedback"),
			gameHud: document.querySelector("#game-hud"), hudLevel: document.querySelector("#hud-level"), hudObjective: document.querySelector("#hud-objective"), hudPlayer: document.querySelector("#hud-player"), hudCheckpoint: document.querySelector("#hud-checkpoint"), hudProgress: document.querySelector("#hud-progress"), hudWarning: document.querySelector("#hud-warning"),
		});
		this.loadSavedSettings();
		this.bindShortcuts(); this.ui.render();
		requestAnimationFrame((time) => this.frame(time));
	}
	startLevel(index) {
		if (index > this.storage.data.unlocked) { this.ui.render(); return; }
		this.beginTutorial(index);
	}
	beginTutorial(index, resumeAfter = false) {
		if (!Number.isInteger(index) || index < 0 || index >= LEVELS.length) throw new RangeError(`Unknown level: ${index}`);
		this.pendingLevelIndex = index;
		this.tutorialResumeAfter = resumeAfter;
		this.state.set(STATES.tutorial);
		this.tutorial.start();
		this.ui.render();
	}
	startPendingLevel() {
		if (this.state.current !== STATES.tutorial) return;
		if (this.tutorialResumeAfter) { this.tutorialResumeAfter = false; this.state.set(STATES.playing); this.ui.render(); return; }
		this.level.load(this.pendingLevelIndex);
		this.playerSystem.reset();
		this.polariscope.reset(this.level);
		this.gameClock = 0;
		this.tileSystem.reset(this.level); this.armSystem.reset(this.level); this.checkpoints.start(this.level);
		this.audio.startMusic(this.level.index);
		this.state.set(STATES.playing);
		this.ui.render();
	}
	startOrAdvance() {
		if (this.state.current === STATES.failed) { this.restartLevel(); return; }
		if (this.state.current === STATES.complete) {
			const next = this.level.index === LEVELS.length - 1 ? 0 : this.level.index + 1;
			this.beginTutorial(next); return;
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
		this.level.load(this.level.index); this.playerSystem.reset(); this.polariscope.reset(this.level); this.gameClock = 0; this.tileSystem.reset(this.level); this.armSystem.reset(this.level); this.checkpoints.start(this.level); this.audio.startMusic(this.level.index); this.state.set(STATES.playing); this.ui.render();
	}
	loadSavedSettings() {
		this.ui.loadSettings();
		this.elements = this.ui.elements;
	}
	bindShortcuts() {
		window.addEventListener("keydown", (event) => {
			if (this.state.current === STATES.tutorial) {
				this.tutorial.handleKeydown(event);
				return;
			}
			if ((event.code === "Escape" || event.code === "KeyP") && !event.repeat) this.togglePause();
		});
	}
	frame(timestamp) {
		try {
			const dt = Math.min((timestamp - (this.previousTime || timestamp)) / 1000, 1 / 30);
			this.previousTime = timestamp; this.elapsed += dt;
			if (this.state.current === STATES.playing) this.update(dt);
			this.renderer.draw(this.elapsed, this.playerSystem.player, this.level, this.polariscope);
			this.input.endFrame();
			requestAnimationFrame((time) => this.frame(time));
		} catch (error) { showFatalError(error); }
	}
	update(dt) {
		const player = this.playerSystem.player;
		this.gameClock += dt * 1000;
		this.level.update(dt);
		this.collisions.carryMovingPlatform(player, this.level.platforms);
		this.playerSystem.update(this.input, dt);
		if (player.justJumped) this.audio.sfx("jump");
		const previousAngle = this.polariscope.angle;
		const previousAligned = this.polariscope.alignedCount;
		this.polariscope.update(this.input, dt, this.level.bridges, player);
		if (previousAngle !== this.polariscope.angle && Math.floor(this.gameClock / 140) !== Math.floor((this.gameClock - dt * 1000) / 140)) this.audio.sfx("rotate");
		if (this.polariscope.alignedCount > previousAligned) this.audio.sfx("bridge");
		this.armSystem.update(this.level, dt, player, this.gameClock);
		const previous = this.physics.integrate(player, dt);
		const colliders = this.level.platforms.concat(this.level.bridges.filter((bridge) => bridge.active)).concat(this.level.crumbleTiles.filter((tile) => tile.active));
		this.collisions.resolvePlatforms(player, previous, colliders, this.level.crumbleTiles);
		this.playerSystem.updateAnimation();
		if (player.justLanded) this.audio.sfx("land");
		this.tileSystem.update(this.level, player, this.gameClock);
		this.checkpoints.update(this.level, player, this.collisions, this.audio);
		if (this.armSystem.hits(player, this.level)) { this.armSystem.registerHit(); this.fail("A retrograde planetary arm struck the surveyor."); return; }
		for (const reading of this.level.readings) {
			if (!reading.collected && this.collisions.touchesCircle(player, reading.x, reading.y, 13)) reading.collected = true;
		}
		if (player.y > WORLD.height + 100) { this.audio.sfx("failure"); this.respawn(); }
		if (this.level.collectedCount === this.level.readingTotal && this.collisions.touches(player, this.level.exit)) this.completeLevel();
		this.ui.render();
	}
	respawn() {
		this.level.resetDynamicObjects(); this.tileSystem.reset(this.level); this.armSystem.reset(this.level); this.polariscope.reset(this.level); this.checkpoints.respawn(this.level, this.playerSystem.player); this.playerSystem.updateAnimation(); this.ui.render();
	}
	fail(reason) { if (this.state.current !== STATES.playing) return; this.failureReason = reason; this.audio.sfx("failure"); this.state.set(STATES.failed); this.ui.render(); }
	completeLevel() {
		if (this.state.current !== STATES.playing) return; this.storage.complete(this.level.index); this.audio.sfx("complete"); this.state.set(STATES.complete); this.ui.render();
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
	try { window.__G1101 = new Game(); } catch (error) { showFatalError(error); }
}, { once: true });
