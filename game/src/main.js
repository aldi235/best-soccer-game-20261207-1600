// Volt Striker: Midnight Cup — a floodlit 6-a-side arcade soccer game.
// Azure Volts (you, attacking right) vs Crimson Comets (AI). One canvas,
// no libraries, no network: every pixel and sound is generated here.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
// Pitch rectangle; goals sit in the middle of each short side.
const P = { x: 96, y: 168, w: 1088, h: 452 };
P.r = P.x + P.w; P.b = P.y + P.h; P.cx = P.x + P.w / 2; P.cy = P.y + P.h / 2;
const GOAL_HALF = 58;               // half the goal mouth height
const MATCH_SECONDS = 120;          // real seconds for a 90-minute clock
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');    // staged screenshot states: title|play|goal|end
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- teams
const TEAMS = [
  { key: 'AZU', name: 'AZURE VOLTS', short: 'AZU', main: '#1597e5', dark: '#0b4f8a', light: '#8fe3ff', trim: '#eaf7ff', shorts: '#0a2e57', gk: '#ffd23e' },
  { key: 'CRI', name: 'CRIMSON COMETS', short: 'CRI', main: '#e5313f', dark: '#8a1220', light: '#ffb3ab', trim: '#fff1e8', shorts: '#2b0d16', gk: '#37e08b' },
];
// Formation for the left-to-right team; the other side mirrors x.
const FORMATION = [
  { role: 'GK', x: 0.045, y: 0.50, num: 1 },
  { role: 'DF', x: 0.20, y: 0.26, num: 4 },
  { role: 'DF', x: 0.20, y: 0.74, num: 5 },
  { role: 'MF', x: 0.38, y: 0.34, num: 8 },
  { role: 'MF', x: 0.38, y: 0.66, num: 10 },
  { role: 'FW', x: 0.47, y: 0.50, num: 9 },
];
const NAMES = [
  ['MILO', 'BRAM', 'OTTO', 'RAKA', 'JULES', 'KAIRO'],
  ['VEX', 'DARIO', 'SILAS', 'MARCO', 'ONYX', 'RUEBEN'],
];
const SKIN = ['#f2c49b', '#c68642', '#8d5524', '#ffdbac', '#a0663a', '#e0ac69'];
const HAIR = ['#1c1410', '#3a2415', '#0d0d0d', '#6b4423', '#22262e', '#101820'];

function makePlayers() {
  const list = [];
  for (let t = 0; t < 2; t++) {
    FORMATION.forEach((f, i) => {
      const hx = t === 0 ? P.x + f.x * P.w : P.r - f.x * P.w;
      const hy = P.y + f.y * P.h;
      list.push({
        team: t, role: f.role, num: f.num, name: NAMES[t][i],
        x: hx, y: hy, hx, hy, vx: 0, vy: 0, dir: t === 0 ? 1 : -1,
        speed: f.role === 'GK' ? 235 : 252 + (i % 3) * 14,
        phase: rnd() * 6.28, moving: 0, kickCd: 0, stun: 0,
        skin: SKIN[(i + t * 3) % SKIN.length], hair: HAIR[(i * 2 + t) % HAIR.length],
        hairStyle: (i + t) % 3,
      });
    });
  }
  return list;
}

// ---------------------------------------------------------------- state
const G = {
  mode: 'title',           // title | play | goal | end
  paused: false, muted: false,
  players: makePlayers(),
  ball: { x: P.cx, y: P.cy, vx: 0, vy: 0, owner: null, spin: 0, lift: 0, lastTouch: 0 },
  controlled: null,
  score: [0, 0], clock: 0, banner: '', bannerT: 0,
  charge: 0, charging: false, stamina: 1, switchCd: 0, tackleCd: 0,
  goalTeam: 0, goalT: 0, scorer: '', confetti: [], trail: [],
  stats: { shots: [0, 0], passes: [0, 0], possession: [0, 0] },
  aiThink: 0, time: 0, message: '',
};
G.controlled = G.players[5];

function say(text) { if (statusEl) statusEl.textContent = text; }
function banner(text, seconds = 1.6) { G.banner = text; G.bannerT = seconds; }

function resetKickoff(kickTeam) {
  G.players = makePlayers();
  const fw = G.players[kickTeam * 6 + 5];
  fw.x = P.cx + (kickTeam === 0 ? -26 : 26); fw.y = P.cy;
  G.ball = { x: P.cx, y: P.cy, vx: 0, vy: 0, owner: fw, spin: 0, lift: 0, lastTouch: kickTeam };
  G.controlled = G.players[5];
  G.charge = 0; G.charging = false; G.trail.length = 0;
}

// ---------------------------------------------------------------- audio
let audio = null;
function ensureAudio() {
  if (G.muted) return;
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
function tone(freq, dur, type = 'sine', gain = 0.12, slide = 0) {
  if (!audio || G.muted) return;
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
}
function noiseBurst(dur, gain = 0.15, freq = 900) {
  if (!audio || G.muted) return;
  const n = Math.floor(audio.sampleRate * dur);
  const buf = audio.createBuffer(1, n, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = audio.createBufferSource(); src.buffer = buf;
  const f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = audio.createGain(); g.gain.value = gain;
  src.connect(f).connect(g).connect(audio.destination); src.start();
}
const sfx = {
  kick: () => { tone(120, 0.12, 'sine', 0.25, -70); noiseBurst(0.06, 0.08, 500); },
  pass: () => tone(180, 0.09, 'sine', 0.16, -80),
  whistle: (n = 1) => { for (let i = 0; i < n; i++) setTimeout(() => tone(2350, 0.22, 'square', 0.045), i * 300); },
  goal: () => { noiseBurst(1.4, 0.28, 1100); [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.14), i * 110)); },
  post: () => tone(880, 0.3, 'triangle', 0.12, -200),
  click: () => tone(660, 0.06, 'triangle', 0.08),
};

// ---------------------------------------------------------------- input
const keys = new Set();
const touch = { active: false, id: null, ox: 0, oy: 0, dx: 0, dy: 0, shoot: false, pass: false };
let view = { scale: 1, ox: 0, oy: 0 };
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  view.scale = Math.min(canvas.width / W, canvas.height / H);
  view.ox = (canvas.width - W * view.scale) / 2;
  view.oy = (canvas.height - H * view.scale) / 2;
}
addEventListener('resize', resize); resize();
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * (canvas.width / r.width);
  const py = (e.clientY - r.top) * (canvas.height / r.height);
  return { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale };
}
const BUTTONS = {
  play: { x: W / 2 - 170, y: 512, w: 340, h: 66 },
  again: { x: W / 2 - 170, y: 566, w: 340, h: 60 },
  shoot: { x: 1152, y: 556, r: 52 },
  pass: { x: 1046, y: 612, r: 42 },
};
const inRect = (p, b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  ensureAudio();
  if (e.repeat) return;
  keys.add(k);
  if (k === 'enter' && G.mode === 'title') startMatch();
  else if (k === 'enter' && G.mode === 'end') startMatch();
  else if (k === 'p' || k === 'escape') { if (G.mode === 'play') G.paused = !G.paused; }
  else if (k === 'm') { G.muted = !G.muted; banner(G.muted ? 'SOUND OFF' : 'SOUND ON', 0.9); }
  else if (k === 'r' && (G.mode === 'play' || G.mode === 'end')) startMatch();
  else if ((k === 'q' || k === 'l') && G.mode === 'play') switchPlayer();
  else if ((k === 'x' || k === 'k') && G.mode === 'play' && !G.paused) tryPass();
  else if (k === ' ' && G.mode === 'play' && !G.paused) pressAction();
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === ' ' && G.mode === 'play') releaseAction();
});
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  const p = toGame(e);
  if (G.mode === 'title' && inRect(p, BUTTONS.play)) { startMatch(); return; }
  if (G.mode === 'end' && inRect(p, BUTTONS.again)) { startMatch(); return; }
  if (G.mode !== 'play' || G.paused) return;
  if (Math.hypot(p.x - BUTTONS.shoot.x, p.y - BUTTONS.shoot.y) < BUTTONS.shoot.r + 8) { touch.shoot = true; pressAction(); return; }
  if (Math.hypot(p.x - BUTTONS.pass.x, p.y - BUTTONS.pass.y) < BUTTONS.pass.r + 8) { tryPass(); return; }
  touch.active = true; touch.id = e.pointerId; touch.ox = p.x; touch.oy = p.y; touch.dx = 0; touch.dy = 0;
});
canvas.addEventListener('pointermove', (e) => {
  if (!touch.active || e.pointerId !== touch.id) return;
  const p = toGame(e);
  let dx = p.x - touch.ox, dy = p.y - touch.oy;
  const m = Math.hypot(dx, dy);
  if (m > 56) { dx = dx / m * 56; dy = dy / m * 56; }
  touch.dx = dx / 56; touch.dy = dy / 56;
});
function endPointer(e) {
  if (touch.shoot) { touch.shoot = false; if (G.mode === 'play') releaseAction(); }
  if (e.pointerId === touch.id) { touch.active = false; touch.dx = 0; touch.dy = 0; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

function moveInput() {
  let x = 0, y = 0;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) y -= 1;
  if (keys.has('s') || keys.has('arrowdown')) y += 1;
  if (touch.active && (Math.abs(touch.dx) > 0.12 || Math.abs(touch.dy) > 0.12)) { x = touch.dx; y = touch.dy; }
  const m = Math.hypot(x, y);
  return m > 1 ? { x: x / m, y: y / m, mag: 1 } : { x, y, mag: m };
}

// ---------------------------------------------------------------- gameplay
function startMatch() {
  G.score = [0, 0]; G.clock = 0; G.stats = { shots: [0, 0], passes: [0, 0], possession: [0, 0] };
  G.stamina = 1; G.paused = false; G.mode = 'play';
  resetKickoff(0);
  banner('KICK OFF!', 1.4); sfx.whistle(1); sfx.click();
  say('Match started. Azure Volts kick off.');
}
function switchPlayer() {
  if (G.switchCd > 0) return;
  G.switchCd = 0.25;
  const mates = G.players.filter(p => p.team === 0 && p.role !== 'GK' && p !== G.controlled);
  mates.sort((a, b) => dist(a, G.ball) - dist(b, G.ball));
  if (mates[0]) { G.controlled = mates[0]; sfx.click(); }
}
function pressAction() {
  const me = G.controlled, b = G.ball;
  if (b.owner === me) { G.charging = true; G.charge = 0; return; }
  // Defending: lunge tackle. Win the ball cleanly if close, else slide and recover.
  if (G.tackleCd > 0) return;
  G.tackleCd = 0.55;
  const inp = moveInput();
  const dx = inp.mag > 0.1 ? inp.x : Math.sign(b.x - me.x) || 1;
  const dy = inp.mag > 0.1 ? inp.y : Math.sign(b.y - me.y);
  me.vx += dx * 340; me.vy += dy * 340;
  if (b.owner && b.owner.team === 1 && dist(me, b.owner) < 52) {
    b.owner.stun = 0.7; b.owner = me; b.lastTouch = 0;
    banner('WON IT BACK!', 0.9); sfx.pass();
    say('Tackle won. Azure Volts have the ball.');
  } else if (!b.owner && dist(me, b) < 46) {
    b.owner = me; b.vx = b.vy = 0; b.lastTouch = 0;
  } else {
    me.stun = Math.max(me.stun, 0.35);
  }
}
function releaseAction() {
  if (!G.charging) return;
  G.charging = false;
  const me = G.controlled, b = G.ball;
  if (b.owner !== me || G.mode !== 'play') { G.charge = 0; return; }
  const inp = moveInput();
  let dx, dy;
  if (inp.mag > 0.15) { dx = inp.x; dy = inp.y; }
  else { const gx = P.r, gy = P.cy + (me.y < P.cy ? 26 : -26); const m = Math.hypot(gx - b.x, gy - b.y); dx = (gx - b.x) / m; dy = (gy - b.y) / m; }
  const power = 430 + G.charge * 620;
  b.owner = null; b.vx = dx * power; b.vy = dy * power;
  b.lift = G.charge * 14; b.lastTouch = 0; me.kickCd = 0.4;
  G.stats.shots[0]++; G.charge = 0;
  sfx.kick();
}
function tryPass() {
  const me = G.controlled, b = G.ball;
  if (b.owner !== me) { switchPlayer(); return; }
  const inp = moveInput();
  const mates = G.players.filter(p => p.team === 0 && p !== me && p.role !== 'GK');
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    const dx = m.x - me.x, dy = m.y - me.y, d = Math.hypot(dx, dy) || 1;
    const aim = inp.mag > 0.15 ? (dx / d) * inp.x + (dy / d) * inp.y : dx / d;
    const score = aim * 320 - d * 0.35 + (m.x - me.x) * 0.25;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  if (!best) return;
  const lead = 0.32;
  const tx = best.x + best.vx * lead, ty = best.y + best.vy * lead;
  const d = Math.hypot(tx - b.x, ty - b.y);
  const speed = clamp(d * 2.6, 300, 640);
  b.owner = null; b.vx = (tx - b.x) / d * speed; b.vy = (ty - b.y) / d * speed;
  b.lift = 2; b.lastTouch = 0; me.kickCd = 0.35;
  G.stats.passes[0]++;
  G.controlled = best;              // you take over the receiver
  sfx.pass();
}
function aiKick(p, tx, ty, power, lift = 0) {
  const b = G.ball, d = Math.hypot(tx - b.x, ty - b.y) || 1;
  b.owner = null; b.vx = (tx - b.x) / d * power; b.vy = (ty - b.y) / d * power;
  b.lift = lift; b.lastTouch = p.team; p.kickCd = 0.5;
}
function scoreGoal(team) {
  G.score[team]++; G.goalTeam = team; G.mode = 'goal'; G.goalT = 3.0;
  const scorer = G.ball.owner || G.players[team * 6 + 5];
  G.scorer = scorer.name + ' #' + scorer.num;
  G.confetti = [];
  const cols = [TEAMS[team].main, TEAMS[team].light, '#ffd23e', '#ffffff', TEAMS[team].trim];
  for (let i = 0; i < 220; i++) {
    G.confetti.push({
      x: rnd() * W, y: -30 - rnd() * 260, vx: (rnd() - 0.5) * 90, vy: 90 + rnd() * 190,
      w: 5 + rnd() * 7, h: 3 + rnd() * 5, rot: rnd() * 6.28, vr: (rnd() - 0.5) * 9,
      c: cols[i % cols.length],
    });
  }
  sfx.whistle(1); sfx.goal();
  say('Goal for ' + TEAMS[team].name + '. Score ' + G.score[0] + ' to ' + G.score[1] + '.');
}
function endMatch() {
  G.mode = 'end'; G.charging = false;
  sfx.whistle(3);
  say('Full time. Azure Volts ' + G.score[0] + ', Crimson Comets ' + G.score[1] + '.');
}

function movePlayer(p, tx, ty, dt, speedScale = 1) {
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  const want = d > 6 ? Math.min(p.speed * speedScale, d * 4.2) : 0;
  const wx = d > 0.01 ? dx / d * want : 0, wy = d > 0.01 ? dy / d * want : 0;
  const blend = 1 - Math.exp(-dt * 7);
  p.vx = lerp(p.vx, wx, blend); p.vy = lerp(p.vy, wy, blend);
}
function updateAI(dt) {
  const b = G.ball;
  const ownerTeam = b.owner ? b.owner.team : -1;
  for (const team of [0, 1]) {
    const squad = G.players.filter(p => p.team === team);
    const outfield = squad.filter(p => p.role !== 'GK');
    // Nearest one or two outfielders press the ball when defending.
    const byBall = [...outfield].sort((a, c) => dist(a, b) - dist(c, b));
    const pressers = ownerTeam === team ? [] : byBall.slice(0, team === 1 ? 2 : 1);
    for (const p of squad) {
      if (p === G.controlled && team === 0) continue;
      if (p.stun > 0) { p.vx *= 0.86; p.vy *= 0.86; continue; }
      const attackDir = team === 0 ? 1 : -1;
      const shift = clamp((b.x - P.cx) * 0.34, -190, 190) * (team === 0 ? 1 : 1);
      if (p.role === 'GK') {
        const gx = team === 0 ? P.x + 34 : P.r - 34;
        const gy = clamp(P.cy + (b.y - P.cy) * 0.62, P.cy - GOAL_HALF - 6, P.cy + GOAL_HALF + 6);
        const rush = Math.abs(b.x - gx) < 120 && Math.abs(b.y - P.cy) < 120;
        movePlayer(p, rush ? b.x : gx, rush ? b.y : gy, dt, rush ? 1.25 : 1);
        if (b.owner === p) {
          if (p.kickCd <= 0) {
            const mate = outfield[3 + (Math.random() < 0.5 ? 0 : 1)];
            aiKick(p, mate.x, mate.y, 620, 10); sfx.pass();
          }
        }
        continue;
      }
      if (b.owner === p) {
        // AI carrier: dribble at goal, veer from the nearest defender, then shoot or pass.
        const goalX = team === 0 ? P.r : P.x;
        const foe = G.players.filter(q => q.team !== team).sort((a, c) => dist(a, p) - dist(c, p))[0];
        let tx = goalX, ty = P.cy + Math.sin(G.time * 1.7 + p.num) * 70;
        if (foe && dist(foe, p) < 92) ty += (p.y < foe.y ? -130 : 130);
        movePlayer(p, tx, ty, dt, 0.94);
        const toGoal = Math.abs(goalX - p.x);
        if (p.kickCd <= 0 && toGoal < 330 && Math.abs(p.y - P.cy) < 210) {
          aiKick(p, goalX, P.cy + (Math.random() < 0.5 ? -38 : 38), 760 + Math.random() * 160, 8);
          G.stats.shots[team]++; sfx.kick();
        } else if (p.kickCd <= 0 && foe && dist(foe, p) < 58 && Math.random() < dt * 2.2) {
          const mate = outfield.filter(m => m !== p).sort((a, c) => (c.x - a.x) * attackDir)[0];
          aiKick(p, mate.x + mate.vx * 0.3, mate.y + mate.vy * 0.3, 470, 2);
          G.stats.passes[team]++; sfx.pass();
        }
        continue;
      }
      if (pressers.includes(p)) {
        const lead = b.owner ? 0.16 : 0;
        movePlayer(p, b.x + b.vx * lead, b.y + b.vy * lead, dt, team === 1 ? 1.04 : 0.98);
        // AI tackle: poke it loose, never teleport possession.
        if (team === 1 && b.owner && b.owner.team === 0 && dist(p, b) < 30 && p.kickCd <= 0 && Math.random() < dt * 1.5) {
          b.owner = null;
          b.vx = -160 - Math.random() * 160; b.vy = (Math.random() - 0.5) * 320;
          b.lastTouch = 1; p.kickCd = 0.9;
          banner('POKED AWAY!', 0.8); sfx.pass();
        }
        continue;
      }
      // Off the ball: hold a shifted home spot; forwards stretch the line.
      let tx = p.hx + shift, ty = p.hy + (b.y - P.cy) * 0.16;
      if (ownerTeam === team && p.role === 'FW') tx += attackDir * 120;
      if (ownerTeam === team && p.role === 'MF') tx += attackDir * 55;
      if (ownerTeam !== team && ownerTeam !== -1) tx -= attackDir * 45;
      movePlayer(p, clamp(tx, P.x + 24, P.r - 24), clamp(ty, P.y + 24, P.b - 24), dt, 0.9);
    }
  }
}
function update(dt) {
  G.time += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  G.switchCd = Math.max(0, G.switchCd - dt);
  G.tackleCd = Math.max(0, G.tackleCd - dt);
  for (const p of G.players) { p.kickCd = Math.max(0, p.kickCd - dt); p.stun = Math.max(0, p.stun - dt); }

  if (G.mode === 'goal') {
    G.goalT -= dt;
    for (const c of G.confetti) { c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; }
    integratePlayers(dt, true);
    if (G.goalT <= 0) {
      if (G.clock >= MATCH_SECONDS) { endMatch(); return; }
      G.mode = 'play';
      resetKickoff(1 - G.goalTeam);
      banner('KICK OFF', 1.1); sfx.whistle(1);
    }
    return;
  }
  if (G.mode !== 'play' || G.paused) return;

  G.clock += dt;
  if (G.clock >= MATCH_SECONDS) { endMatch(); return; }
  const b = G.ball;
  if (b.owner) G.stats.possession[b.owner.team] += dt;

  // Controlled player.
  const me = G.controlled, inp = moveInput();
  const sprinting = (keys.has('shift')) && inp.mag > 0.1 && G.stamina > 0.02;
  G.stamina = clamp(G.stamina + (sprinting ? -dt * 0.32 : dt * 0.16), 0, 1);
  if (me.stun > 0) { me.vx *= 0.88; me.vy *= 0.88; }
  else {
    const sp = me.speed * (sprinting ? 1.38 : 1) * (b.owner === me ? 0.96 : 1);
    const blend = 1 - Math.exp(-dt * 9);
    me.vx = lerp(me.vx, inp.x * sp, blend);
    me.vy = lerp(me.vy, inp.y * sp, blend);
  }
  if (G.charging) G.charge = clamp(G.charge + dt * 1.15, 0, 1);

  updateAI(dt);
  integratePlayers(dt, false);

  // Ball.
  if (b.owner) {
    const o = b.owner;
    const ahead = 20;
    const fx = Math.abs(o.vx) + Math.abs(o.vy) > 12 ? o.vx : o.dir * 60;
    const fy = Math.abs(o.vx) + Math.abs(o.vy) > 12 ? o.vy : 0;
    const m = Math.hypot(fx, fy) || 1;
    b.x = lerp(b.x, o.x + fx / m * ahead, 1 - Math.exp(-dt * 14));
    b.y = lerp(b.y, o.y + fy / m * ahead + 8, 1 - Math.exp(-dt * 14));
    b.vx = o.vx; b.vy = o.vy; b.lift = Math.max(0, b.lift - dt * 30);
    b.spin += Math.hypot(o.vx, o.vy) * dt * 0.05;
  } else {
    b.x += b.vx * dt; b.y += b.vy * dt;
    const fr = Math.exp(-dt * 1.05);
    b.vx *= fr; b.vy *= fr;
    b.lift = Math.max(0, b.lift - dt * 26);
    b.spin += Math.hypot(b.vx, b.vy) * dt * 0.045;
    if (Math.hypot(b.vx, b.vy) > 420) {
      G.trail.push({ x: b.x, y: b.y, life: 0.22 });
      if (G.trail.length > 26) G.trail.shift();
    }
    // Rebound boards keep the ball live; the goal mouth is the only opening.
    if (b.y < P.y + 10) { b.y = P.y + 10; b.vy = Math.abs(b.vy) * 0.72; }
    if (b.y > P.b - 10) { b.y = P.b - 10; b.vy = -Math.abs(b.vy) * 0.72; }
    const inMouth = Math.abs(b.y - P.cy) < GOAL_HALF;
    if (b.x < P.x + 10 && !inMouth) { b.x = P.x + 10; b.vx = Math.abs(b.vx) * 0.72; sfx.post(); }
    if (b.x > P.r - 10 && !inMouth) { b.x = P.r - 10; b.vx = -Math.abs(b.vx) * 0.72; sfx.post(); }
    if (b.x < P.x - 26 && inMouth) { b.owner = G.players[5]; scoreGoal(1); return; }
    if (b.x > P.r + 26 && inMouth) { b.owner = G.controlled; scoreGoal(0); return; }
    // Posts.
    for (const px of [P.x, P.r]) for (const py of [P.cy - GOAL_HALF, P.cy + GOAL_HALF]) {
      const d = Math.hypot(b.x - px, b.y - py);
      if (d < 15 && d > 0.01) {
        const nx = (b.x - px) / d, ny = (b.y - py) / d;
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) { b.vx -= 1.8 * dot * nx; b.vy -= 1.8 * dot * ny; sfx.post(); }
        b.x = px + nx * 15; b.y = py + ny * 15;
      }
    }
    // Pickups and keeper saves: a fast ball is parried, a slow one is gathered.
    const ballSpeed = Math.hypot(b.vx, b.vy);
    for (const p of G.players) {
      if (p.kickCd > 0.18 || p.stun > 0) continue;
      const reach = p.role === 'GK' ? 34 : 24;
      if (dist(p, b) > reach) continue;
      if (p.role === 'GK' && ballSpeed > 430) {
        const away = p.team === 0 ? 1 : -1;
        b.vx = away * (260 + Math.random() * 180);
        b.vy = (b.y < P.cy ? -1 : 1) * (180 + Math.random() * 220);
        b.lastTouch = p.team; p.kickCd = 0.6;
        banner('SAVED!', 1.0); sfx.kick();
        say('Saved by the keeper.');
        break;
      }
      if (ballSpeed < 560 || p === G.controlled) {
        b.owner = p; b.vx = b.vy = 0; b.lift = 0; b.lastTouch = p.team;
        if (p.team === 0 && p.role !== 'GK') G.controlled = p;
        break;
      }
    }
  }
  for (const t of G.trail) t.life -= dt;
  G.trail = G.trail.filter(t => t.life > 0);
}
function integratePlayers(dt, celebrate) {
  for (const p of G.players) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.x = clamp(p.x, P.x + 16, P.r - 16);
    p.y = clamp(p.y, P.y + 18, P.b - 14);
    const sp = Math.hypot(p.vx, p.vy);
    p.moving = lerp(p.moving, clamp(sp / 260, 0, 1.4), 1 - Math.exp(-dt * 8));
    p.phase += dt * (4 + sp * 0.055) * (celebrate && p.team === G.goalTeam ? 1.6 : 1);
    if (Math.abs(p.vx) > 18) p.dir = Math.sign(p.vx);
    if (celebrate && p.team === G.goalTeam && p.role !== 'GK') {
      p.vx = lerp(p.vx, (P.cx - p.x) * 0.7, dt * 1.6);
      p.vy = lerp(p.vy, (P.cy - 40 - p.y) * 0.7, dt * 1.6);
    }
  }
  // Gentle separation so bodies never stack into one blob.
  for (let i = 0; i < G.players.length; i++) for (let j = i + 1; j < G.players.length; j++) {
    const a = G.players[i], c = G.players[j];
    const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 30) {
      const push = (30 - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; c.x += nx * push; c.y += ny * push;
    }
  }
}

// ---------------------------------------------------------------- scenery
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
const scenery = (() => {
  const c = makeCanvas(W, H), g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#05081a'); sky.addColorStop(0.24, '#0b1738'); sky.addColorStop(1, '#07130d');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // Stars.
  for (let i = 0; i < 130; i++) { g.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.7})`; g.fillRect(rnd() * W, rnd() * 74, 1.6, 1.6); }
  // Floodlight pylons.
  for (const fx of [86, 1194]) {
    g.strokeStyle = '#2b3852'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(fx, 150); g.lineTo(fx, 34); g.stroke();
    const glow = g.createRadialGradient(fx, 30, 2, fx, 30, 190);
    glow.addColorStop(0, 'rgba(255,246,200,0.85)'); glow.addColorStop(0.25, 'rgba(190,220,255,0.28)'); glow.addColorStop(1, 'rgba(190,220,255,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(fx, 30, 190, 0, 6.29); g.fill();
    g.fillStyle = '#16213c'; roundRect(g, fx - 42, 8, 84, 40, 7); g.fill();
    for (let r = 0; r < 3; r++) for (let col = 0; col < 5; col++) {
      g.fillStyle = '#fff6cf'; g.beginPath(); g.arc(fx - 30 + col * 15, 17 + r * 12, 4.6, 0, 6.29); g.fill();
    }
  }
  // Stands: three raked tiers of crowd dots split by walkways.
  const crowdCols = ['#d8e6f5', '#8fb8dd', '#e8b4a0', '#c94f5e', '#3f7fbf', '#f2d38a', '#7d9b76', '#e6e6e6', '#5b6ee1', '#b5654d'];
  for (let tier = 0; tier < 3; tier++) {
    const y0 = 52 + tier * 34;
    g.fillStyle = ['#101d3d', '#0d1834', '#0a142c'][tier];
    g.fillRect(0, y0, W, 32);
    for (let i = 0; i < 1500; i++) {
      const x = rnd() * W, y = y0 + 3 + rnd() * 26;
      g.fillStyle = crowdCols[(rnd() * crowdCols.length) | 0];
      g.globalAlpha = 0.55 + rnd() * 0.45;
      g.beginPath(); g.arc(x, y, 2.1 + rnd() * 1.3, 0, 6.29); g.fill();
      g.fillRect(x - 2.2, y + 2.4, 4.4, 4.2);
    }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y0 + 30, W, 3);
  }
  // Banners in the crowd.
  const banners = [['AZURE VOLTS', '#0b4f8a', 150], ['MIDNIGHT CUP', '#5b21b6', 500], ['CRIMSON COMETS', '#8a1220', 880]];
  for (const [text, bg, x] of banners) {
    g.fillStyle = bg; roundRect(g, x, 84, 250, 30, 5); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#ffffff'; g.font = '800 19px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x + 125, 100);
  }
  // Ad boards above and below the pitch.
  const ads = [['VOLT', '#0b4f8a'], ['MIDNIGHT CUP', '#111827'], ['STRIKER', '#8a1220'], ['NIGHT LEAGUE', '#14532d'], ['VOLT', '#0b4f8a'], ['MIDNIGHT CUP', '#111827']];
  ads.forEach(([text, bg], i) => {
    const x = 40 + i * 202;
    for (const y of [132, 640]) {
      g.fillStyle = bg; roundRect(g, x, y, 192, 30, 4); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.92)'; g.font = '800 17px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x + 96, y + 16);
    }
  });
  // Apron around the pitch.
  g.fillStyle = '#14532d'; g.fillRect(28, 162, W - 56, 476);
  // Pitch with mowing stripes.
  const stripes = 14, sw = P.w / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 ? '#1e8a46' : '#25a354';
    g.fillRect(P.x + i * sw, P.y, sw + 1, P.h);
  }
  // Grass speckle and worn patches.
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(0,60,20,0.16)' : 'rgba(190,255,190,0.10)';
    g.fillRect(P.x + rnd() * P.w, P.y + rnd() * P.h, 2.2, 1.4);
  }
  for (const [x, y, r] of [[P.cx, P.cy, 90], [P.x + 90, P.cy, 70], [P.r - 90, P.cy, 70]]) {
    const wear = g.createRadialGradient(x, y, 4, x, y, r);
    wear.addColorStop(0, 'rgba(214,196,130,0.20)'); wear.addColorStop(1, 'rgba(214,196,130,0)');
    g.fillStyle = wear; g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill();
  }
  // Light pools from the floodlights.
  for (const fx of [86, 1194]) {
    const pool = g.createRadialGradient(fx, 210, 10, fx, 330, 620);
    pool.addColorStop(0, 'rgba(255,250,210,0.20)'); pool.addColorStop(1, 'rgba(255,250,210,0)');
    g.fillStyle = pool; g.fillRect(P.x, P.y, P.w, P.h);
  }
  // Line markings.
  g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 3.5;
  g.strokeRect(P.x, P.y, P.w, P.h);
  g.beginPath(); g.moveTo(P.cx, P.y); g.lineTo(P.cx, P.b); g.stroke();
  g.beginPath(); g.arc(P.cx, P.cy, 78, 0, 6.29); g.stroke();
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(P.cx, P.cy, 4.5, 0, 6.29); g.fill();
  for (const side of [0, 1]) {
    const gx = side === 0 ? P.x : P.r, s = side === 0 ? 1 : -1;
    g.strokeRect(side === 0 ? gx : gx - 150, P.cy - 128, 150, 256);        // penalty box
    g.strokeRect(side === 0 ? gx : gx - 62, P.cy - 66, 62, 132);           // six-yard box
    g.beginPath(); g.arc(gx + s * 108, P.cy, 4, 0, 6.29); g.fill();        // penalty spot
    g.beginPath(); g.arc(gx + s * 108, P.cy, 62, s > 0 ? -0.93 : Math.PI - 0.93, s > 0 ? 0.93 : Math.PI + 0.93); g.stroke();
    // Corner arcs.
    for (const cy of [P.y, P.b]) {
      const a0 = (side === 0 ? 0 : Math.PI) + (cy === P.y ? 0 : (side === 0 ? -Math.PI / 2 : Math.PI / 2));
      g.beginPath(); g.arc(gx, cy, 14, a0, a0 + Math.PI / 2); g.stroke();
    }
  }
  // Goals with nets, drawn behind the line.
  for (const side of [0, 1]) {
    const gx = side === 0 ? P.x : P.r, s = side === 0 ? -1 : 1;
    const nx = side === 0 ? gx - 34 : gx, ny = P.cy - GOAL_HALF;
    g.fillStyle = 'rgba(240,248,255,0.20)'; g.fillRect(nx, ny, 34, GOAL_HALF * 2);
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(nx + i * 8.5, ny); g.lineTo(nx + i * 8.5, ny + GOAL_HALF * 2); g.stroke(); }
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(nx, ny + i * GOAL_HALF / 4); g.lineTo(nx + 34, ny + i * GOAL_HALF / 4); g.stroke(); }
    g.strokeStyle = '#ffffff'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(gx, ny); g.lineTo(gx + s * 34, ny); g.lineTo(gx + s * 34, ny + GOAL_HALF * 2); g.lineTo(gx, ny + GOAL_HALF * 2); g.stroke();
    g.fillStyle = '#ffffff';
    for (const py of [ny, ny + GOAL_HALF * 2]) { g.beginPath(); g.arc(gx, py, 5, 0, 6.29); g.fill(); }
  }
  // Vignette.
  const vg = g.createRadialGradient(W / 2, H / 2, 320, W / 2, H / 2, 820);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,10,0.42)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  return c;
})();

// ---------------------------------------------------------------- drawing
function drawPlayer(p) {
  const t = TEAMS[p.team];
  const jersey = p.role === 'GK' ? t.gk : t.main;
  const jerseyDark = p.role === 'GK' ? '#c79a12' : t.dark;
  const bob = Math.abs(Math.sin(p.phase)) * 3.2 * p.moving;
  const swing = Math.sin(p.phase) * 11 * p.moving;
  const x = p.x, y = p.y;
  // Shadow.
  ctx.fillStyle = 'rgba(0,30,10,0.38)';
  ctx.beginPath(); ctx.ellipse(x + 3, y + 17, 17, 6, 0, 0, 6.29); ctx.fill();
  // Controlled marker.
  if (p === G.controlled && G.mode === 'play') {
    const pulse = 1 + Math.sin(G.time * 6) * 0.07;
    ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(x, y + 16, 23 * pulse, 8.5 * pulse, 0, 0, 6.29); ctx.stroke();
    ctx.fillStyle = '#ffe14d';
    ctx.beginPath();
    ctx.moveTo(x - 8, y - 46 + Math.sin(G.time * 6) * 2.5);
    ctx.lineTo(x + 8, y - 46 + Math.sin(G.time * 6) * 2.5);
    ctx.lineTo(x, y - 35 + Math.sin(G.time * 6) * 2.5);
    ctx.closePath(); ctx.fill();
  }
  ctx.save();
  ctx.translate(x, y - bob);
  ctx.scale(p.dir, 1);
  // Legs and boots.
  for (const s of [-1, 1]) {
    const lx = s * 6 + (s < 0 ? swing : -swing) * 0.75;
    ctx.strokeStyle = p.skin; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s * 5.5, 6); ctx.lineTo(lx, 16); ctx.stroke();
    // Sock.
    ctx.strokeStyle = p.role === 'GK' ? '#22262e' : t.trim; ctx.lineWidth = 6.5;
    ctx.beginPath(); ctx.moveTo(lerp(s * 5.5, lx, 0.55), 11.5); ctx.lineTo(lx, 16); ctx.stroke();
    ctx.fillStyle = '#14181f';
    ctx.beginPath(); ctx.ellipse(lx + 3.5, 18, 6.5, 3.4, 0, 0, 6.29); ctx.fill();
  }
  // Shorts.
  ctx.fillStyle = p.role === 'GK' ? '#22262e' : t.shorts;
  roundRect(ctx, -11, -3, 22, 12, 4); ctx.fill();
  ctx.fillStyle = t.trim; ctx.fillRect(-11, 6.5, 22, 2.4);
  // Arms swinging opposite the legs.
  for (const s of [-1, 1]) {
    const ax = s * 13 + (s < 0 ? -swing : swing) * 0.55;
    ctx.strokeStyle = jerseyDark; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s * 10, -16); ctx.lineTo(ax, -4); ctx.stroke();
    ctx.strokeStyle = p.skin; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(ax, -4); ctx.lineTo(ax + (s < 0 ? -swing : swing) * 0.25, 3); ctx.stroke();
    if (p.role === 'GK') { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ax, 4, 4.4, 0, 6.29); ctx.fill(); }
  }
  // Jersey with chest stripe and number.
  const grad = ctx.createLinearGradient(0, -22, 0, 0);
  grad.addColorStop(0, jersey); grad.addColorStop(1, jerseyDark);
  ctx.fillStyle = grad;
  roundRect(ctx, -12.5, -23, 25, 22, 7); ctx.fill();
  ctx.fillStyle = t.trim;
  ctx.fillRect(-12.5, -15, 25, 5);
  ctx.fillStyle = p.role === 'GK' ? '#22262e' : '#ffffff';
  ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.save(); ctx.scale(p.dir, 1); ctx.fillText(String(p.num), 0, -6.5); ctx.restore();
  // Head and hair.
  ctx.fillStyle = p.skin;
  ctx.beginPath(); ctx.arc(1.5, -31, 8.6, 0, 6.29); ctx.fill();
  ctx.fillStyle = p.hair;
  if (p.hairStyle === 0) { ctx.beginPath(); ctx.arc(0.5, -34.5, 8.2, Math.PI * 0.95, Math.PI * 2.05); ctx.fill(); }
  else if (p.hairStyle === 1) { roundRect(ctx, -7.5, -41, 17, 7, 3.5); ctx.fill(); }
  else { ctx.beginPath(); ctx.arc(0, -38, 5.4, 0, 6.29); ctx.fill(); ctx.beginPath(); ctx.arc(0.5, -34, 8.2, Math.PI, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  if (p.stun > 0.25) {
    ctx.fillStyle = '#ffe14d'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('* *', x, y - 44);
  }
}
function drawBall() {
  const b = G.ball;
  for (const t of G.trail) {
    ctx.fillStyle = `rgba(255,255,255,${t.life * 1.5})`;
    ctx.beginPath(); ctx.arc(t.x, t.y - 6, 7 * t.life * 3, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,30,10,0.40)';
  ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + 8, 10 - b.lift * 0.25, 3.8, 0, 0, 6.29); ctx.fill();
  const by = b.y - b.lift;
  const grad = ctx.createRadialGradient(b.x - 3, by - 4, 1, b.x, by, 10.5);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#c9d4e2');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(b.x, by, 9.6, 0, 6.29); ctx.fill();
  ctx.strokeStyle = 'rgba(20,30,45,0.5)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#1b2432';
  for (let i = 0; i < 5; i++) {
    const a = b.spin + i * 1.2566;
    const px = b.x + Math.cos(a) * 6.2, py = by + Math.sin(a) * 6.2;
    ctx.beginPath(); ctx.arc(px, py, 2.5, 0, 6.29); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(b.x, by, 3.1, 0, 6.29); ctx.fill();
}
function text(str, x, y, size, color = '#fff', weight = 800, align = 'center') {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function panel(x, y, w, h, r = 14, fill = 'rgba(6,12,28,0.82)') {
  ctx.fillStyle = fill; roundRect(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function clockText() {
  const mins = G.clock / MATCH_SECONDS * 90;
  const m = Math.floor(mins), s = Math.floor((mins - m) * 60);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function drawHUD() {
  // Broadcast score bug.
  panel(28, 18, 348, 54, 12);
  ctx.fillStyle = TEAMS[0].main; roundRect(ctx, 40, 30, 14, 30, 3); ctx.fill();
  text('AZU', 92, 46, 24, '#fff', 900);
  text(String(G.score[0]), 146, 46, 30, '#8fe3ff', 900);
  text('–', 172, 46, 24, 'rgba(255,255,255,0.7)', 900);
  text(String(G.score[1]), 198, 46, 30, '#ffb3ab', 900);
  text('CRI', 250, 46, 24, '#fff', 900);
  ctx.fillStyle = TEAMS[1].main; roundRect(ctx, 284, 30, 14, 30, 3); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(310, 28, 1.6, 34);
  text(clockText(), 344, 46, 21, '#ffe14d', 900);
  // Match progress bar under the bug.
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(ctx, 28, 78, 348, 6, 3); ctx.fill();
  ctx.fillStyle = '#ffe14d'; roundRect(ctx, 28, 78, 348 * clamp(G.clock / MATCH_SECONDS, 0, 1), 6, 3); ctx.fill();
  // Top-right icons.
  panel(1146, 18, 106, 54, 12);
  text(G.paused ? '▶' : '❚❚', 1176, 46, 20, '#fff', 900);
  text(G.muted ? 'MUTE' : 'SOUND', 1222, 46, 13, 'rgba(255,255,255,0.85)', 800);
  // Controlled player card + stamina.
  const me = G.controlled;
  panel(28, 640, 252, 58, 12);
  ctx.fillStyle = TEAMS[0].main; ctx.beginPath(); ctx.arc(58, 669, 19, 0, 6.29); ctx.fill();
  text(String(me.num), 58, 670, 19, '#fff', 900);
  text(me.name + ' · ' + me.role, 88, 658, 16, '#fff', 800, 'left');
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; roundRect(ctx, 88, 676, 168, 8, 4); ctx.fill();
  ctx.fillStyle = G.stamina > 0.3 ? '#37e08b' : '#ffb020';
  roundRect(ctx, 88, 676, 168 * G.stamina, 8, 4); ctx.fill();
  // Controls hint.
  panel(438, 656, 404, 42, 21, 'rgba(6,12,28,0.66)');
  text('WASD move · X pass · hold SPACE shoot · SHIFT sprint · Q switch', W / 2, 678, 14.5, 'rgba(255,255,255,0.92)', 700);
  // Minimap.
  const mx = 1100, my = 88, mw = 144, mh = 54;
  panel(mx - 8, my - 8, mw + 16, mh + 16, 10, 'rgba(6,40,20,0.90)');
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.4;
  ctx.strokeRect(mx, my, mw, mh);
  ctx.beginPath(); ctx.moveTo(mx + mw / 2, my); ctx.lineTo(mx + mw / 2, my + mh); ctx.stroke();
  ctx.beginPath(); ctx.arc(mx + mw / 2, my + mh / 2, 11, 0, 6.29); ctx.stroke();
  for (const p of G.players) {
    ctx.fillStyle = p === G.controlled ? '#ffe14d' : TEAMS[p.team].main;
    ctx.beginPath();
    ctx.arc(mx + (p.x - P.x) / P.w * mw, my + (p.y - P.y) / P.h * mh, p === G.controlled ? 3.6 : 2.8, 0, 6.29);
    ctx.fill();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(mx + (G.ball.x - P.x) / P.w * mw, my + (G.ball.y - P.y) / P.h * mh, 2.4, 0, 6.29); ctx.fill();
  // Shot power.
  if (G.charging) {
    const me2 = G.controlled;
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(ctx, me2.x - 42, me2.y - 66, 84, 12, 6); ctx.fill();
    const grad = ctx.createLinearGradient(me2.x - 42, 0, me2.x + 42, 0);
    grad.addColorStop(0, '#37e08b'); grad.addColorStop(0.65, '#ffe14d'); grad.addColorStop(1, '#e5313f');
    ctx.fillStyle = grad; roundRect(ctx, me2.x - 40, me2.y - 64, 80 * G.charge, 8, 4); ctx.fill();
  }
  // Touch buttons (subtle until used).
  for (const [b, label] of (G.mode === 'play' ? [[BUTTONS.shoot, 'SHOOT'], [BUTTONS.pass, 'PASS']] : [])) {
    ctx.fillStyle = 'rgba(10,20,44,0.42)';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
    text(label, b.x, b.y, 15, 'rgba(255,255,255,0.9)', 900);
  }
  if (touch.active) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(touch.ox, touch.oy, 56, 0, 6.29); ctx.stroke();
    ctx.fillStyle = 'rgba(255,225,77,0.85)';
    ctx.beginPath(); ctx.arc(touch.ox + touch.dx * 56, touch.oy + touch.dy * 56, 22, 0, 6.29); ctx.fill();
  }
  if (G.bannerT > 0 && G.mode === 'play') {
    const a = clamp(G.bannerT / 0.5, 0, 1);
    ctx.globalAlpha = a;
    panel(W / 2 - 270, 96, 540, 52, 26, 'rgba(6,12,28,0.82)');
    text(G.banner, W / 2, 123, 26, '#ffe14d', 900);
    ctx.globalAlpha = 1;
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(3,6,16,0.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, H / 2 - 26, 56, '#fff', 900);
    text('P resume · R restart · M sound', W / 2, H / 2 + 24, 19, 'rgba(255,255,255,0.85)', 700);
  }
}

function drawScene() {
  ctx.drawImage(scenery, 0, 0);
  const sorted = [...G.players].sort((a, b) => a.y - b.y);
  let ballDrawn = false;
  for (const p of sorted) {
    if (!ballDrawn && G.ball.y < p.y) { drawBall(); ballDrawn = true; }
    drawPlayer(p);
  }
  if (!ballDrawn) drawBall();
}
function bolt(x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + 0.18 * s, y); ctx.lineTo(x - 0.32 * s, y + 0.58 * s); ctx.lineTo(x - 0.02 * s, y + 0.58 * s);
  ctx.lineTo(x - 0.18 * s, y + s); ctx.lineTo(x + 0.34 * s, y + 0.4 * s); ctx.lineTo(x + 0.02 * s, y + 0.4 * s);
  ctx.closePath(); ctx.fill();
}
function teamBadge(x, y, team, r = 44) {
  const t = TEAMS[team];
  ctx.fillStyle = t.dark;
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.82, y - r * 0.62); ctx.lineTo(x + r * 0.82, y + r * 0.28);
  ctx.quadraticCurveTo(x + r * 0.82, y + r * 0.82, x, y + r);
  ctx.quadraticCurveTo(x - r * 0.82, y + r * 0.82, x - r * 0.82, y + r * 0.28);
  ctx.lineTo(x - r * 0.82, y - r * 0.62); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
  ctx.save(); ctx.clip();
  ctx.fillStyle = t.main; ctx.fillRect(x - r, y - r, r * 2, r * 0.95);
  ctx.fillStyle = t.trim; ctx.fillRect(x - r, y - r * 0.08, r * 2, r * 0.2);
  ctx.restore();
  if (team === 0) bolt(x, y - r * 0.62, r * 0.95, '#ffe14d');
  else {
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.arc(x + r * 0.18, y - r * 0.34, r * 0.2, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#ffb3ab'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(x + r * 0.05, y - r * (0.42 - i * 0.14));
      ctx.lineTo(x - r * 0.52, y - r * (0.62 - i * 0.14));
      ctx.stroke();
    }
  }
  text(t.short, x, y + r * 0.52, r * 0.42, '#ffffff', 900);
}
function bigButton(b, label, sub) {
  const grad = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  grad.addColorStop(0, '#ffd23e'); grad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; roundRect(ctx, b.x, b.y + 6, b.w, b.h, 16); ctx.fill();
  ctx.fillStyle = grad; roundRect(ctx, b.x, b.y, b.w, b.h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
  text(label, b.x + b.w / 2, b.y + b.h / 2 - (sub ? 11 : 0), 27, '#231303', 900);
  if (sub) text(sub, b.x + b.w / 2, b.y + b.h / 2 + 17, 14, 'rgba(35,19,3,0.78)', 800);
}
function drawTitle() {
  drawScene();
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(3,7,22,0.62)'); shade.addColorStop(0.55, 'rgba(3,7,22,0.30)'); shade.addColorStop(1, 'rgba(3,7,22,0.72)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
  bolt(W / 2 - 8, 66, 74, '#ffe14d');
  ctx.save();
  ctx.shadowColor = 'rgba(21,151,229,0.9)'; ctx.shadowBlur = 34;
  text('VOLT STRIKER', W / 2, 196, 96, '#ffffff', 900);
  ctx.restore();
  text('M I D N I G H T   C U P', W / 2, 252, 34, '#8fe3ff', 900);
  panel(W / 2 - 392, 272, 784, 40, 20, 'rgba(6,12,28,0.72)');
  text('6-a-side floodlit soccer · 2-minute match · rebound boards keep the ball live', W / 2, 293, 18, 'rgba(255,255,255,0.94)', 700);
  teamBadge(W / 2 - 252, 392, 0, 54);
  text('AZURE VOLTS', W / 2 - 252, 472, 20, '#8fe3ff', 900);
  text('YOU', W / 2 - 252, 496, 14, '#ffe14d', 900);
  text('VS', W / 2, 392, 40, '#ffffff', 900);
  teamBadge(W / 2 + 252, 392, 1, 54);
  text('CRIMSON COMETS', W / 2 + 252, 472, 20, '#ffb3ab', 900);
  text('CPU', W / 2 + 252, 496, 14, 'rgba(255,255,255,0.75)', 900);
  bigButton(BUTTONS.play, '▶  PLAY MATCH', 'or press Enter');
  const cards = [
    ['MOVE', 'WASD / Arrows'], ['PASS', 'X'], ['SHOOT', 'Hold + release SPACE'],
    ['SPRINT', 'SHIFT'], ['SWITCH / TACKLE', 'Q / SPACE'], ['TOUCH', 'Drag + buttons'],
  ];
  cards.forEach(([k, v], i) => {
    const x = 118 + i * 178;
    panel(x, 604, 164, 62, 12, 'rgba(6,12,28,0.78)');
    text(k, x + 82, 624, 13, '#ffe14d', 900);
    text(v, x + 82, 648, 14.5, '#ffffff', 700);
  });
}
function drawGoal() {
  drawScene();
  drawHUD();
  for (const c of G.confetti) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.c; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
    ctx.restore();
  }
  const t = TEAMS[G.goalTeam];
  ctx.fillStyle = 'rgba(3,7,22,0.34)'; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.shadowColor = t.main; ctx.shadowBlur = 42;
  text('GOAL!', W / 2, 262, 132, '#ffffff', 900);
  ctx.restore();
  panel(W / 2 - 310, 336, 620, 112, 18, 'rgba(6,12,28,0.66)');
  teamBadge(W / 2 - 238, 392, G.goalTeam, 46);
  text(t.name, W / 2 + 30, 376, 42, G.goalTeam === 0 ? '#8fe3ff' : '#ffb3ab', 900);
  text(G.scorer + '  ·  ' + clockText(), W / 2 + 30, 420, 22, 'rgba(255,255,255,0.92)', 800);
  panel(W / 2 - 150, 470, 300, 74, 16);
  text('AZU  ' + G.score[0] + ' – ' + G.score[1] + '  CRI', W / 2, 508, 38, '#ffffff', 900);
}
function drawTrophy(x, y, s) {
  const gold = ctx.createLinearGradient(x - s, y - s, x + s, y + s);
  gold.addColorStop(0, '#ffe98a'); gold.addColorStop(0.55, '#f5b921'); gold.addColorStop(1, '#b97a08');
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.moveTo(x - 0.62 * s, y - 0.85 * s); ctx.lineTo(x + 0.62 * s, y - 0.85 * s);
  ctx.quadraticCurveTo(x + 0.58 * s, y - 0.05 * s, x, y + 0.08 * s);
  ctx.quadraticCurveTo(x - 0.58 * s, y - 0.05 * s, x - 0.62 * s, y - 0.85 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = gold; ctx.lineWidth = 0.13 * s;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(x + dir * 0.72 * s, y - 0.52 * s, 0.3 * s, dir < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, dir < 0 ? Math.PI * 1.5 : Math.PI * 0.5, dir > 0);
    ctx.stroke();
  }
  ctx.fillRect(x - 0.11 * s, y + 0.05 * s, 0.22 * s, 0.42 * s);
  roundRect(ctx, x - 0.42 * s, y + 0.46 * s, 0.84 * s, 0.2 * s, 0.06 * s); ctx.fill();
  bolt(x - 0.02 * s, y - 0.68 * s, 0.62 * s, 'rgba(120,70,0,0.75)');
}
function drawEnd() {
  drawScene();
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(3,7,22,0.66)'); shade.addColorStop(1, 'rgba(3,7,22,0.80)');
  ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
  text('FULL TIME', W / 2, 104, 54, '#ffffff', 900);
  const winner = G.score[0] === G.score[1] ? -1 : (G.score[0] > G.score[1] ? 0 : 1);
  if (winner >= 0) {
    drawTrophy(W / 2, 238, 92);
    text(TEAMS[winner].name + ' WIN THE MIDNIGHT CUP', W / 2, 372, 30, winner === 0 ? '#8fe3ff' : '#ffb3ab', 900);
  } else {
    text('HONOURS EVEN UNDER THE LIGHTS', W / 2, 300, 32, '#ffe14d', 900);
  }
  teamBadge(W / 2 - 300, 452, 0, 48);
  teamBadge(W / 2 + 300, 452, 1, 48);
  text('AZU', W / 2 - 168, 452, 34, '#ffffff', 900);
  text(G.score[0] + ' – ' + G.score[1], W / 2, 452, 72, '#ffffff', 900);
  text('CRI', W / 2 + 168, 452, 34, '#ffffff', 900);
  const poss = G.stats.possession[0] + G.stats.possession[1];
  const possPct = poss > 0 ? Math.round(G.stats.possession[0] / poss * 100) : 50;
  panel(W / 2 - 330, 500, 660, 50, 14);
  text(`Shots ${G.stats.shots[0]}–${G.stats.shots[1]}   ·   Passes ${G.stats.passes[0]}–${G.stats.passes[1]}   ·   Possession ${possPct}%–${100 - possPct}%`,
    W / 2, 526, 19, 'rgba(255,255,255,0.94)', 800);
  bigButton(BUTTONS.again, '↻  PLAY AGAIN', 'or press Enter');
}
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#060a18'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
  if (G.mode === 'title') drawTitle();
  else if (G.mode === 'goal') drawGoal();
  else if (G.mode === 'end') drawEnd();
  else { drawScene(); drawHUD(); }
}

// ------------------------------------------------- staged screenshot states
function stageShot(kind) {
  resetKickoff(0);
  G.time = 12.4;
  if (kind === 'title') { G.mode = 'title'; return; }
  G.mode = 'play';
  G.score = [2, 1]; G.clock = MATCH_SECONDS * 63 / 90;
  G.stats = { shots: [7, 5], passes: [18, 14], possession: [54, 46] };
  // A live attacking move: Kairo drives at the box, Jules overlaps, Comets press.
  const place = (idx, x, y, dir = 1, moving = 0.9) => {
    const p = G.players[idx]; p.x = x; p.y = y; p.dir = dir; p.moving = moving; p.phase = idx * 1.37;
    p.vx = dir * 150 * moving; p.vy = 0; return p;
  };
  place(0, P.x + 46, P.cy - 18);
  place(1, 330, 268); place(2, 356, 512);
  place(3, 618, 292); place(4, 806, 502);
  const star = place(5, 884, 384);
  place(6, P.r - 48, P.cy + 14, -1, 0.4);
  place(7, 948, 300, -1); place(8, 972, 478, -1);
  place(9, 928, 408, -1, 1.1); place(10, 742, 238, -1); place(11, 700, 438, -1, 1.0);
  G.controlled = star;
  G.ball = { x: star.x + 24, y: star.y + 10, vx: 0, vy: 0, owner: star, spin: 1.2, lift: 0, lastTouch: 0 };
  G.charging = true; G.charge = 0.68; G.stamina = 0.72;
  banner('KAIRO DRIVES INTO THE BOX!', 2);
  if (kind === 'goal') {
    G.mode = 'goal'; G.score = [3, 1]; G.goalTeam = 0; G.scorer = 'KAIRO #9';
    G.clock = MATCH_SECONDS * 71 / 90; G.charging = false;
    G.ball = { x: P.r + 18, y: P.cy - 22, vx: 0, vy: 0, owner: star, spin: 2, lift: 0, lastTouch: 0 };
    star.x = 1010; star.y = 356; star.moving = 1.2;
    const cols = [TEAMS[0].main, TEAMS[0].light, '#ffd23e', '#ffffff', TEAMS[0].trim];
    G.confetti = [];
    for (let i = 0; i < 240; i++) {
      G.confetti.push({
        x: rnd() * W, y: rnd() * 520, vx: 0, vy: 0,
        w: 5 + rnd() * 7, h: 3 + rnd() * 5, rot: rnd() * 6.28, vr: 0, c: cols[i % cols.length],
      });
    }
  }
  if (kind === 'end') {
    G.mode = 'end'; G.score = [3, 2]; G.clock = MATCH_SECONDS; G.charging = false;
    G.stats = { shots: [11, 8], passes: [26, 21], possession: [56, 44] };
  }
}
if (SHOT) stageShot(SHOT);

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (!SHOT) update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
say('Volt Striker Midnight Cup. Press Enter or tap Play Match to kick off.');
