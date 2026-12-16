'use strict';
/*
 * Roulette Royale – multiplayer europæisk roulette
 * Serveren bestemmer ALT (resultat, saldo, udbetalinger), så ingen kan snyde fra browseren.
 */
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const BETTING_MS = Number(process.env.BETTING_MS) || 25000; // tid til at placere indsatser
const SPIN_MS = Number(process.env.SPIN_MS) || 10000;       // hjulet snurrer
const RESULT_MS = Number(process.env.RESULT_MS) || 6000;    // vis resultat
const START_BALANCE = 1000;
const MAX_PER_SPOT = 5000;
const CHIP_VALUES = [1, 5, 25, 100, 500, 1000];
const HISTORY_SIZE = 100;
const COLORS = ['#ff6b6b', '#4dabf7', '#ffd43b', '#69db7c', '#da77f2', '#ffa94d', '#38d9a9', '#f783ac', '#a9e34b', '#748ffc'];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// ---------- Alle gyldige indsatser ----------
const BETS = buildBets();
function buildBets() {
  const bets = Object.create(null);
  const add = (nums, label) => {
    const s = [...nums].sort((a, b) => a - b);
    bets[s.join('-')] = { numbers: s, payout: 36 / s.length - 1, label };
  };
  for (let n = 0; n <= 36; n++) add([n], `Plein ${n}`);
  for (let n = 1; n <= 36; n++) {
    if (n % 3 !== 0) add([n, n + 1], `Split ${n}/${n + 1}`);
    if (n <= 33) add([n, n + 3], `Split ${n}/${n + 3}`);
  }
  add([0, 1], 'Split 0/1'); add([0, 2], 'Split 0/2'); add([0, 3], 'Split 0/3');
  for (let r = 1; r <= 12; r++) add([3 * r - 2, 3 * r - 1, 3 * r], `Street ${3 * r - 2}-${3 * r}`);
  add([0, 1, 2], 'Trio 0/1/2'); add([0, 2, 3], 'Trio 0/2/3');
  for (let n = 1; n <= 32; n++) if (n % 3 !== 0) add([n, n + 1, n + 3, n + 4], `Carré ${n}-${n + 4}`);
  add([0, 1, 2, 3], 'Første fire');
  for (let r = 1; r <= 11; r++) {
    const a = 3 * r - 2;
    add([a, a + 1, a + 2, a + 3, a + 4, a + 5], `Sixline ${a}-${a + 5}`);
  }
  const outside = (key, label, test) => {
    const nums = [];
    for (let n = 1; n <= 36; n++) if (test(n)) nums.push(n);
    bets[key] = { numbers: nums, payout: 36 / nums.length - 1, label };
  };
  outside('red', 'Rød', n => RED.has(n));
  outside('black', 'Sort', n => !RED.has(n));
  outside('even', 'Lige', n => n % 2 === 0);
  outside('odd', 'Ulige', n => n % 2 === 1);
  outside('low', '1-18', n => n <= 18);
  outside('high', '19-36', n => n >= 19);
  outside('dozen1', '1. dusin', n => n <= 12);
  outside('dozen2', '2. dusin', n => n >= 13 && n <= 24);
  outside('dozen3', '3. dusin', n => n >= 25);
  outside('col1', '1. kolonne', n => n % 3 === 1);
  outside('col2', '2. kolonne', n => n % 3 === 2);
  outside('col3', '3. kolonne', n => n % 3 === 0);
  return bets;
}
const isBet = k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(BETS, k);

// ---------- Server ----------
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));
const server = http.createServer(app);
const io = new Server(server);

const players = new Map();  // token -> spiller
const bySocket = new Map(); // socket.id -> token
let colorIdx = 0;

const game = {
  phase: 'betting',
  phaseEndsAt: Date.now() + BETTING_MS,
  round: 1,
  result: null,
  history: []
};

const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

function publicState() {
  const list = [];
  const tableBets = {};
  for (const p of players.values()) {
    const bet = sum(p.bets);
    if (!p.connected && bet === 0) continue;
    list.push({ id: p.id, name: p.name, balance: p.balance, bet, color: p.color, connected: p.connected, lastWin: p.lastWin });
    if (bet > 0) tableBets[p.id] = p.bets;
  }
  list.sort((a, b) => (b.balance + b.bet) - (a.balance + a.bet));
  return {
    phase: game.phase,
    phaseEndsAt: game.phaseEndsAt,
    serverNow: Date.now(),
    durations: { betting: BETTING_MS, spinning: SPIN_MS, result: RESULT_MS },
    round: game.round,
    result: game.phase === 'spinning' ? null : game.result,
    history: game.history,
    players: list,
    tableBets
  };
}

let pending = false;
function broadcast() {
  if (pending) return;
  pending = true;
  setImmediate(() => { pending = false; io.emit('state', publicState()); });
}

function schedule() {
  setTimeout(nextPhase, Math.max(0, game.phaseEndsAt - Date.now()));
}

function nextPhase() {
  if (game.phase === 'betting') {
    game.phase = 'spinning';
    game.result = crypto.randomInt(0, 37); // kryptografisk tilfældigt tal 0-36
    game.phaseEndsAt = Date.now() + SPIN_MS;
    io.emit('spin', { result: game.result, round: game.round });
  } else if (game.phase === 'spinning') {
    settle();
    game.phase = 'result';
    game.phaseEndsAt = Date.now() + RESULT_MS;
  } else {
    game.phase = 'betting';
    game.round++;
    game.phaseEndsAt = Date.now() + BETTING_MS;
  }
  broadcast();
  schedule();
}

function settle() {
  const n = game.result;
  const wins = {};
  for (const p of players.values()) {
    const total = sum(p.bets);
    if (!total) { p.lastWin = null; continue; }
    let won = 0;
    for (const [key, amt] of Object.entries(p.bets)) {
      const b = BETS[key];
      if (b && b.numbers.includes(n)) won += amt * (b.payout + 1);
    }
    p.balance += won;
    p.lastWin = won - total;
    p.lastBets = p.bets;
    p.bets = {};
    p.log = [];
    wins[p.id] = { bet: total, won };
  }
  game.history.unshift(n);
  if (game.history.length > HISTORY_SIZE) game.history.pop();
  io.emit('result', { result: n, round: game.round, wins });
}

io.on('connection', socket => {
  socket.emit('state', publicState());

  const me = () => {
    const t = bySocket.get(socket.id);
    return t ? players.get(t) : null;
  };
  const fail = msg => { socket.emit('errorMsg', msg); return false; };

  function applyBets(p, map) {
    if (game.phase !== 'betting') return fail('Indsatserne er lukket – vent til næste runde');
    let cost = 0;
    for (const [k, a] of Object.entries(map)) {
      if (!isBet(k) || !Number.isInteger(a) || a <= 0) return fail('Ugyldig indsats');
      if ((p.bets[k] || 0) + a > MAX_PER_SPOT) return fail(`Maks ${MAX_PER_SPOT} pr. felt`);
      cost += a;
    }
    if (cost === 0) return false;
    if (cost > p.balance) return fail('Du har ikke chips nok');
    for (const [k, a] of Object.entries(map)) p.bets[k] = (p.bets[k] || 0) + a;
    p.balance -= cost;
    p.log.push(map);
    broadcast();
    return true;
  }

  socket.on('join', (data = {}) => {
    const name = String(data.name || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Spiller';
    const token = (typeof data.token === 'string' && /^[a-f0-9]{32}$/.test(data.token))
      ? data.token : crypto.randomBytes(16).toString('hex');
    let p = players.get(token);
    if (!p) {
      p = {
        token, id: crypto.randomBytes(4).toString('hex'), name, balance: START_BALANCE,
        bets: {}, log: [], lastBets: {}, color: COLORS[colorIdx++ % COLORS.length],
        connected: true, lastWin: null, lastChat: 0, socketId: null, lastSeen: Date.now()
      };
      players.set(token, p);
    }
    p.name = name;
    p.connected = true;
    p.socketId = socket.id;
    p.lastSeen = Date.now();
    bySocket.set(socket.id, token);
    socket.emit('welcome', { id: p.id, token, maxPerSpot: MAX_PER_SPOT });
    broadcast();
  });

  socket.on('bet', (d = {}) => {
    const p = me(); if (!p) return;
    if (!CHIP_VALUES.includes(d.amount)) return fail('Ugyldig chip');
    applyBets(p, { [d.key]: d.amount });
  });

  socket.on('undo', () => {
    const p = me(); if (!p || game.phase !== 'betting') return;
    const last = p.log.pop(); if (!last) return;
    for (const [k, a] of Object.entries(last)) {
      p.bets[k] -= a;
      if (p.bets[k] <= 0) delete p.bets[k];
      p.balance += a;
    }
    broadcast();
  });

  socket.on('clear', () => {
    const p = me(); if (!p || game.phase !== 'betting') return;
    p.balance += sum(p.bets);
    p.bets = {}; p.log = [];
    broadcast();
  });

  socket.on('rebet', () => {
    const p = me(); if (!p) return;
    if (!sum(p.lastBets)) return fail('Ingen indsatser fra sidste runde');
    applyBets(p, { ...p.lastBets });
  });

  socket.on('double', () => {
    const p = me(); if (!p) return;
    if (!sum(p.bets)) return fail('Placer en indsats først');
    applyBets(p, { ...p.bets });
  });

  socket.on('refill', () => {
    const p = me(); if (!p) return;
    if (p.balance < 1 && sum(p.bets) === 0) { p.balance = START_BALANCE; broadcast(); }
  });

  socket.on('chat', text => {
    const p = me(); if (!p) return;
    const msg = String(text || '').trim().slice(0, 200);
    if (!msg || Date.now() - p.lastChat < 800) return;
    p.lastChat = Date.now();
    io.emit('chat', { id: p.id, name: p.name, color: p.color, text: msg });
  });

  socket.on('disconnect', () => {
    const p = me();
    bySocket.delete(socket.id);
    if (p && p.socketId === socket.id) {
      p.connected = false;
      p.lastSeen = Date.now();
      broadcast();
    }
  });
});

// Ryd op i spillere, der har været væk i over 30 minutter
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [t, p] of players) {
    if (!p.connected && p.lastSeen < cutoff && sum(p.bets) === 0) players.delete(t);
  }
}, 60 * 1000);

server.listen(PORT, () => console.log(`Roulette Royale kører på http://localhost:${PORT}`));
schedule();
