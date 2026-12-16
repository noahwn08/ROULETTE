(() => {
  'use strict';

  // ---------- Konstanter ----------
  const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const SEG = (Math.PI * 2) / 37;
  const CHIPS = [1, 5, 25, 100, 500, 1000];
  const CHIP_COLOR = { 1: '#ececec', 5: '#c62828', 25: '#2e7d32', 100: '#1d1d1d', 500: '#6a1b9a', 1000: '#d9a400' };
  const ALL = Array.from({ length: 37 }, (_, i) => i);

  const OUTSIDE = {
    red:    { label: '', test: n => RED.has(n) },
    black:  { label: '', test: n => n > 0 && !RED.has(n) },
    even:   { label: 'Lige', test: n => n > 0 && n % 2 === 0 },
    odd:    { label: 'Ulige', test: n => n % 2 === 1 },
    low:    { label: '1 – 18', test: n => n >= 1 && n <= 18 },
    high:   { label: '19 – 36', test: n => n >= 19 },
    dozen1: { label: '1. dusin', test: n => n >= 1 && n <= 12 },
    dozen2: { label: '2. dusin', test: n => n >= 13 && n <= 24 },
    dozen3: { label: '3. dusin', test: n => n >= 25 },
    col1:   { label: '2 : 1', test: n => n > 0 && n % 3 === 1 },
    col2:   { label: '2 : 1', test: n => n > 0 && n % 3 === 2 },
    col3:   { label: '2 : 1', test: n => n > 0 && n % 3 === 0 }
  };

  const colorOf = n => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
  const colorName = n => (n === 0 ? 'Grøn' : RED.has(n) ? 'Rød' : 'Sort');
  const fmt = n => Number(n).toLocaleString('da-DK');
  const short = n => (n >= 1000 ? (Math.round(n / 100) / 10).toString().replace('.', ',') + 'k' : String(n));
  const numbersOf = key => (OUTSIDE[key] ? ALL.filter(OUTSIDE[key].test) : key.split('-').map(Number));
  const $ = s => document.querySelector(s);
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
  const load = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  // ---------- Lyd (syntetiseret, ingen filer) ----------
  const sound = (() => {
    let ac = null, muted = false;
    const get = () => {
      if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
      return ac;
    };
    function noise(dur, decayPow) {
      const a = get();
      const len = Math.max(1, Math.floor(a.sampleRate * dur));
      const buf = a.createBuffer(1, len, a.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (decayPow ? Math.pow(1 - i / len, decayPow) : 1);
      const src = a.createBufferSource();
      src.buffer = buf;
      return src;
    }
    function burst(dur, freq, vol) {
      const a = get(); if (!a || muted) return;
      const src = noise(dur, 3);
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 3;
      const g = a.createGain(); g.gain.value = vol;
      src.connect(f).connect(g).connect(a.destination);
      src.start();
    }
    return {
      unlock() { const a = get(); if (a && a.state === 'suspended') a.resume(); },
      chip() { burst(0.05, 3400, 0.7); setTimeout(() => burst(0.04, 2600, 0.4), 45); },
      clack(v) { burst(0.045, 1800 + Math.random() * 900, v); },
      roll(dur) {
        const a = get(); if (!a || muted) return;
        const t = a.currentTime;
        const src = noise(dur + 0.2, 0);
        const f = a.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.8;
        f.frequency.setValueAtTime(1500, t);
        f.frequency.linearRampToValueAtTime(500, t + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.25);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f).connect(g).connect(a.destination);
        src.start(t); src.stop(t + dur + 0.2);
      },
      toggle() { muted = !muted; return muted; }
    };
  })();

  // ---------- Netværk / state ----------
  const socket = io();
  let myId = null, joined = false, state = null, clockOffset = 0, selectedChip = 5, firstState = true;

  function join() {
    const name = $('#nameInput').value.trim() || 'Spiller';
    store('rr_name', name);
    joined = true;
    socket.emit('join', { name, token: load('rr_token') });
    $('#joinModal').classList.add('hidden');
    sound.unlock();
  }
  $('#nameInput').value = load('rr_name') || '';
  $('#joinBtn').addEventListener('click', join);
  $('#nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });

  socket.on('connect', () => {
    $('#conn').classList.add('on');
    if (joined) socket.emit('join', { name: load('rr_name') || 'Spiller', token: load('rr_token') });
  });
  socket.on('disconnect', () => $('#conn').classList.remove('on'));
  socket.on('welcome', d => { myId = d.id; store('rr_token', d.token); renderState(state ? state.phase : null); });
  socket.on('state', s => {
    clockOffset = s.serverNow - Date.now();
    const prev = state ? state.phase : null;
    state = s;
    renderState(prev);
  });
  socket.on('spin', d => startSpin(d.result));
  socket.on('result', onResult);
  socket.on('chat', addChat);
  socket.on('errorMsg', toast);

  // ---------- Spillebord ----------
  const table = $('#table');
  const cellEls = {};
  const outsideEls = {};
  let numsEl, chipLayer, ghost;

  function buildTable() {
    const zero = el('div', 'cell zero', '0');
    zero.style.gridArea = '1 / 1 / 4 / 2';
    zero.dataset.key = '0';
    cellEls[0] = zero;
    table.append(zero);

    numsEl = el('div', 'nums');
    numsEl.style.gridArea = '1 / 2 / 4 / 14';
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 12; k++) {
        const n = 3 * (k + 1) - j;
        const c = el('div', 'cell num ' + colorOf(n));
        c.append(el('span', null, String(n)));
        c.style.gridRow = j + 1; c.style.gridColumn = k + 1;
        cellEls[n] = c;
        numsEl.append(c);
      }
    }
    table.append(numsEl);

    const addOut = (key, area, content) => {
      const c = el('div', 'cell out');
      c.style.gridArea = area;
      c.dataset.key = key;
      if (content) c.append(content); else c.textContent = OUTSIDE[key].label;
      outsideEls[key] = c;
      table.append(c);
    };
    ['col3', 'col2', 'col1'].forEach((k, j) => addOut(k, `${j + 1} / 14 / ${j + 2} / 15`));
    ['dozen1', 'dozen2', 'dozen3'].forEach((k, i) => addOut(k, `4 / ${2 + 4 * i} / 5 / ${6 + 4 * i}`));
    addOut('low', '5 / 2 / 6 / 4');
    addOut('even', '5 / 4 / 6 / 6');
    addOut('red', '5 / 6 / 6 / 8', el('div', 'diamond red'));
    addOut('black', '5 / 8 / 6 / 10', el('div', 'diamond black'));
    addOut('odd', '5 / 10 / 6 / 12');
    addOut('high', '5 / 12 / 6 / 14');

    chipLayer = el('div', 'chip-layer');
    table.append(chipLayer);
    ghost = el('div', 'chip ghost hidden');
    ghost.append(el('span'));
    table.append(ghost);

    // Klik & hover
    numsEl.addEventListener('click', e => placeBet(keyOf(insideFromEvent(e))));
    numsEl.addEventListener('mousemove', e => hover(keyOf(insideFromEvent(e))));
    numsEl.addEventListener('mouseleave', () => hover(null));
    for (const c of [zero, ...Object.values(outsideEls)]) {
      c.addEventListener('click', () => placeBet(c.dataset.key));
      c.addEventListener('mouseenter', () => hover(c.dataset.key));
      c.addEventListener('mouseleave', () => hover(null));
    }
  }

  const keyOf = nums => [...nums].sort((a, b) => a - b).join('-');

  // Finder ud af om man klikker midt i et felt, på en streg (split) eller i et hjørne (carré)
  function insideFromEvent(e) {
    const r = numsEl.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * 12;
    const fy = ((e.clientY - r.top) / r.height) * 3;
    const k = Math.min(11, Math.max(0, Math.floor(fx)));
    const j = Math.min(2, Math.max(0, Math.floor(fy)));
    const dx = fx - k, dy = fy - j, E = 0.22;
    const L = dx < E, R = dx > 1 - E, T = dy < E, B = dy > 1 - E;
    const num = (kk, jj) => 3 * (kk + 1) - jj;
    let hk = null, vj = null;
    if (R && k < 11) hk = k + 1; else if (L && k > 0) hk = k - 1;
    if (T && j > 0) vj = j - 1; else if (B && j < 2) vj = j + 1;
    const streetEdge = B && j === 2;

    if (L && k === 0) {
      if (streetEdge) return [0, 1, 2, 3];
      if (vj !== null) return [0, num(0, j), num(0, vj)];
      return [0, num(0, j)];
    }
    if (streetEdge) {
      const s = [num(k, 0), num(k, 1), num(k, 2)];
      return hk !== null ? s.concat([num(hk, 0), num(hk, 1), num(hk, 2)]) : s;
    }
    if (hk !== null && vj !== null) return [num(k, j), num(hk, j), num(k, vj), num(hk, vj)];
    if (hk !== null) return [num(k, j), num(hk, j)];
    if (vj !== null) return [num(k, j), num(k, vj)];
    return [num(k, j)];
  }

  // Hvor skal chippen ligge for en given indsats?
  function spotPos(key) {
    const tr = table.getBoundingClientRect();
    const center = elx => {
      const r = elx.getBoundingClientRect();
      return { x: r.left + r.width / 2 - tr.left, y: r.top + r.height / 2 - tr.top };
    };
    if (outsideEls[key]) return center(outsideEls[key]);
    if (key === '0') return center(cellEls[0]);
    const ns = key.split('-').map(Number);
    const nr = numsEl.getBoundingClientRect();
    const cw = nr.width / 12, ch = nr.height / 3;
    const pts = ns.filter(n => n > 0).map(n => ({ k: Math.ceil(n / 3) - 1, j: 3 - (((n - 1) % 3) + 1) }));
    let x = pts.reduce((a, p) => a + (p.k + 0.5) * cw, 0) / pts.length;
    let y = pts.reduce((a, p) => a + (p.j + 0.5) * ch, 0) / pts.length;
    if (ns.includes(0)) x = 0;
    const street = (ns.length === 3 && !ns.includes(0)) || ns.length === 6;
    if (street || key === '0-1-2-3') y = 3 * ch;
    return { x: nr.left - tr.left + x, y: nr.top - tr.top + y };
  }

  function hover(key) {
    const nums = key ? numbersOf(key) : [];
    for (const n of ALL) cellEls[n].classList.toggle('hl', nums.includes(n));
    if (key && state && state.phase === 'betting' && !outsideEls[key]) {
      const p = spotPos(key);
      setChipLook(ghost, selectedChip);
      ghost.style.left = p.x + 'px'; ghost.style.top = p.y + 'px';
      ghost.classList.remove('hidden');
    } else {
      ghost.classList.add('hidden');
    }
  }

  function placeBet(key) {
    if (!key) return;
    if (!joined) { $('#joinModal').classList.remove('hidden'); return; }
    if (!state || state.phase !== 'betting') { toast('Indsatserne er lukket – vent til næste runde'); return; }
    lastPlaced = key;
    socket.emit('bet', { key, amount: selectedChip });
    sound.chip();
  }
  let lastPlaced = null;

  function setChipLook(d, amount) {
    const v = [...CHIPS].reverse().find(c => c <= amount) || 1;
    d.style.setProperty('--c', CHIP_COLOR[v]);
    d.classList.toggle('light', v === 1);
    d.querySelector('span').textContent = short(amount);
  }

  function renderChips() {
    chipLayer.innerHTML = '';
    if (!state) return;
    const others = {};
    for (const [pid, bets] of Object.entries(state.tableBets)) {
      if (pid === myId) continue;
      const pl = state.players.find(p => p.id === pid);
      for (const [k, a] of Object.entries(bets)) (others[k] = others[k] || []).push({ color: pl ? pl.color : '#fff', name: pl ? pl.name : '?', amount: a });
    }
    for (const [k, list] of Object.entries(others)) {
      const p = spotPos(k);
      list.slice(0, 6).forEach((o, i) => {
        const m = el('div', 'marker');
        m.style.background = o.color;
        m.style.left = (p.x + 15 + (i % 3) * 9) + 'px';
        m.style.top = (p.y - 15 + Math.floor(i / 3) * 9) + 'px';
        m.title = `${o.name}: ${fmt(o.amount)}`;
        chipLayer.append(m);
      });
    }
    const mine = (myId && state.tableBets[myId]) || {};
    for (const [k, a] of Object.entries(mine)) {
      const p = spotPos(k);
      const d = el('div', 'chip');
      d.append(el('span'));
      setChipLook(d, a);
      if (a > ([...CHIPS].reverse().find(c => c <= a) || 1)) d.classList.add('stack');
      if (k === lastPlaced) d.classList.add('drop');
      d.style.left = p.x + 'px'; d.style.top = p.y + 'px';
      chipLayer.append(d);
    }
    lastPlaced = null;
  }

  // ---------- Chip-vælger og knapper ----------
  function buildControls() {
    const box = $('#chipSelect');
    for (const v of CHIPS) {
      const b = el('button', 'chip-btn');
      b.append(el('span', null, short(v)));
      b.style.setProperty('--c', CHIP_COLOR[v]);
      if (v === 1) b.classList.add('light');
      if (v === selectedChip) b.classList.add('sel');
      b.addEventListener('click', () => {
        selectedChip = v;
        box.querySelectorAll('.chip-btn').forEach(x => x.classList.toggle('sel', x === b));
        sound.chip();
      });
      box.append(b);
    }
    const act = (id, ev) => $(id).addEventListener('click', () => {
      if (!joined) { $('#joinModal').classList.remove('hidden'); return; }
      socket.emit(ev); sound.chip();
    });
    act('#undoBtn', 'undo'); act('#clearBtn', 'clear'); act('#rebetBtn', 'rebet');
    act('#doubleBtn', 'double'); act('#refillBtn', 'refill');
    $('#muteBtn').addEventListener('click', () => { $('#muteBtn').textContent = sound.toggle() ? '🔇' : '🔊'; });
    $('#chatForm').addEventListener('submit', e => {
      e.preventDefault();
      const v = $('#chatInput').value.trim();
      if (!v) return;
      if (!joined) { $('#joinModal').classList.remove('hidden'); return; }
      socket.emit('chat', v);
      $('#chatInput').value = '';
    });
  }

  // ---------- UI-opdatering ----------
  function renderState(prev) {
    if (!state) return;
    const mine = myId ? state.players.find(p => p.id === myId) : null;
    $('#balance').textContent = mine ? fmt(mine.balance) : '—';
    $('#totalBet').textContent = mine ? fmt(mine.bet) : '0';
    $('#refillBtn').classList.toggle('hidden', !(mine && mine.balance < 1 && mine.bet === 0));
    document.body.dataset.phase = state.phase;

    if (state.phase === 'betting' && prev && prev !== 'betting') { clearWin(); hideBanner(); }

    if (firstState) {
      firstState = false;
      if (state.phase !== 'spinning' && state.history.length) restBall(state.history[0]);
    }
    // Kom man ind midt i et spin, viser vi resultatet direkte
    if (state.phase === 'result' && state.result != null && (!spin || spin.result !== state.result) && !ball.visible) {
      restBall(state.result); highlightWin(state.result); showBanner(state.result);
    }
    renderHistory(); renderPlayers(); renderChips();
  }

  function renderHistory() {
    const h = $('#history');
    h.innerHTML = '';
    state.history.slice(0, 14).forEach(n => h.append(el('div', 'hball ' + colorOf(n), String(n))));
    const tot = state.history.length || 1;
    const r = state.history.filter(n => RED.has(n)).length;
    const z = state.history.filter(n => n === 0).length;
    const b = state.history.length - r - z;
    const bar = $('#statBar');
    bar.querySelector('.r').style.width = (r / tot * 100) + '%';
    bar.querySelector('.z').style.width = (z / tot * 100) + '%';
    bar.querySelector('.b').style.width = (b / tot * 100) + '%';
    $('#statLegend').textContent = state.history.length
      ? `Sidste ${state.history.length}: rød ${Math.round(r / tot * 100)}% · sort ${Math.round(b / tot * 100)}% · nul ${Math.round(z / tot * 100)}%`
      : 'Ingen spil endnu';
  }

  function renderPlayers() {
    const ul = $('#players');
    ul.innerHTML = '';
    if (!state.players.length) { ul.append(el('li', 'muted', 'Ingen ved bordet endnu')); return; }
    for (const p of state.players) {
      const li = el('li', (p.id === myId ? 'me ' : '') + (p.connected ? '' : 'off'));
      const dot = el('span', 'dot'); dot.style.background = p.color;
      li.append(dot, el('span', 'name', p.name + (p.id === myId ? ' (dig)' : '')));
      if (p.bet) li.append(el('span', 'muted', `indsats ${fmt(p.bet)}`));
      if (p.lastWin != null && state.phase !== 'spinning') {
        li.append(el('span', 'win ' + (p.lastWin >= 0 ? 'pos' : 'neg'), (p.lastWin >= 0 ? '+' : '') + fmt(p.lastWin)));
      }
      li.append(el('span', 'bal', fmt(p.balance)));
      ul.append(li);
    }
  }

  let lastStatus = '';
  function updateStatus() {
    if (!state) return;
    const left = Math.max(0, state.phaseEndsAt - (Date.now() + clockOffset));
    const dur = state.durations[state.phase] || 1;
    let text = '', timer = '';
    if (state.phase === 'betting') {
      const s = Math.ceil(left / 1000);
      text = s <= 5 ? 'Sidste indsatser…' : 'Placer jeres indsatser';
      timer = s + 's';
      $('#timer').classList.toggle('urgent', s <= 5);
    } else if (state.phase === 'spinning') {
      text = 'Rien ne va plus'; timer = '';
      $('#timer').classList.remove('urgent');
    } else {
      text = state.result != null ? `Vinder: ${state.result} ${colorName(state.result)}` : 'Resultat';
      timer = '';
      $('#timer').classList.remove('urgent');
    }
    const key = text + timer;
    if (key !== lastStatus) {
      lastStatus = key;
      $('#statusText').textContent = text;
      $('#timer').textContent = timer;
    }
    $('#progress').style.width = (left / dur * 100) + '%';
  }

  function highlightWin(n) { clearWin(); cellEls[n].classList.add('win'); }
  function clearWin() { for (const n of ALL) cellEls[n].classList.remove('win'); }

  function showBanner(n) {
    const b = $('#banner');
    const num = $('#bannerNum');
    num.textContent = n;
    num.className = 'bnum ' + colorOf(n);
    const parts = [colorName(n)];
    if (n > 0) parts.push(n % 2 ? 'Ulige' : 'Lige', n <= 18 ? '1–18' : '19–36');
    $('#bannerText').textContent = parts.join(' · ');
    $('#bannerWin').textContent = '';
    b.classList.remove('hidden');
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  }
  function hideBanner() { $('#banner').classList.add('hidden'); }

  function onResult(d) {
    if (!spin || !spin.landed) { restBall(d.result); highlightWin(d.result); showBanner(d.result); }
    const w = myId && d.wins[myId];
    const bw = $('#bannerWin');
    if (w) {
      if (w.won > 0) { bw.textContent = `Du vandt ${fmt(w.won)} chips!`; bw.className = 'bwin pos'; }
      else { bw.textContent = `Ingen gevinst (−${fmt(w.bet)})`; bw.className = 'bwin neg'; }
    }
  }

  function addChat(m) {
    const ul = $('#chatLog');
    const li = el('li');
    const b = el('b', null, m.name + ':'); b.style.color = m.color;
    li.append(b, document.createTextNode(m.text));
    ul.append(li);
    while (ul.children.length > 80) ul.firstChild.remove();
    ul.scrollTop = ul.scrollHeight;
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- Roulettehjulet (canvas) ----------
  const canvas = $('#wheel');
  const ctx = canvas.getContext('2d');
  const K = 0.97; // hjulets radius i forhold til canvas
  const R_TRACK = 0.872, R_POCKET = 0.585, BALL_R = 0.03;
  const DROP = 0.6, IDLE = 0.22, SPIN_T = 7500;
  let S = 0, layers = null;
  let wheelAngle = Math.random() * Math.PI * 2, wheelVel = IDLE;
  const ball = { visible: false, rel: 0, r: R_POCKET };
  let spin = null;

  const mk = s => { const c = document.createElement('canvas'); c.width = c.height = s; return c; };
  const circle = (g, r) => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); };
  function gold(g, u) {
    const l = g.createLinearGradient(-u, -u, u, u);
    l.addColorStop(0, '#fff1b8'); l.addColorStop(0.25, '#d4af37'); l.addColorStop(0.5, '#8a6d1d');
    l.addColorStop(0.75, '#f5d76e'); l.addColorStop(1, '#9c7a22');
    return l;
  }
  function chrome(g, x, y, r) {
    const c = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    c.addColorStop(0, '#ffffff'); c.addColorStop(0.4, '#cfd4db'); c.addColorStop(0.8, '#7b828c'); c.addColorStop(1, '#3d424a');
    return c;
  }
  function grain(g, u, r0, r1, n) {
    for (let i = 0; i < n; i++) {
      const r = u * (r0 + Math.random() * (r1 - r0));
      const a = Math.random() * Math.PI * 2;
      g.beginPath(); g.arc(0, 0, r, a, a + 0.3 + Math.random() * 1.6);
      g.strokeStyle = Math.random() < 0.6 ? `rgba(0,0,0,${0.05 + Math.random() * 0.08})` : `rgba(255,210,160,${0.03 + Math.random() * 0.05})`;
      g.lineWidth = u * (0.001 + Math.random() * 0.002);
      g.stroke();
    }
  }

  // Den faste del: træramme, kuglebane og diamanter
  function renderStatic(s) {
    const c = mk(s), g = c.getContext('2d'), u = (s / 2) * K;
    g.translate(s / 2, s / 2);
    g.save();
    g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = u * 0.07; g.shadowOffsetY = u * 0.025;
    circle(g, u); g.fillStyle = '#2a1307'; g.fill();
    g.restore();

    let gr = g.createRadialGradient(0, 0, u * 0.93, 0, 0, u);
    gr.addColorStop(0, '#3a1a08'); gr.addColorStop(0.35, '#8b4a1f'); gr.addColorStop(0.7, '#5e2c0e'); gr.addColorStop(1, '#241004');
    circle(g, u); g.fillStyle = gr; g.fill();
    grain(g, u, 0.95, 0.995, 160);
    circle(g, u * 0.948); g.lineWidth = u * 0.012; g.strokeStyle = gold(g, u); g.stroke();

    gr = g.createRadialGradient(0, 0, u * 0.79, 0, 0, u * 0.945);
    gr.addColorStop(0, '#1c0d04'); gr.addColorStop(0.35, '#4a2410'); gr.addColorStop(0.7, '#9c5f33');
    gr.addColorStop(0.88, '#c88a55'); gr.addColorStop(1, '#3b1b08');
    circle(g, u * 0.942); g.fillStyle = gr; g.fill();
    grain(g, u, 0.81, 0.94, 220);

    gr = g.createRadialGradient(0, 0, u * 0.735, 0, 0, u * 0.80);
    gr.addColorStop(0, '#0b0502'); gr.addColorStop(1, '#3a1c0a');
    circle(g, u * 0.80); g.fillStyle = gr; g.fill();

    for (let k = 0; k < 8; k++) {
      g.save();
      g.rotate(k * Math.PI / 4 + Math.PI / 8);
      g.translate(u * 0.835, 0);
      const vertical = k % 2 === 0;
      const w = u * (vertical ? 0.022 : 0.04), h = u * (vertical ? 0.05 : 0.022);
      g.beginPath(); g.moveTo(0, -h); g.lineTo(w, 0); g.lineTo(0, h); g.lineTo(-w, 0); g.closePath();
      g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = u * 0.01; g.shadowOffsetY = u * 0.004;
      g.fillStyle = gold(g, u * 0.06); g.fill();
      g.shadowColor = 'transparent';
      g.lineWidth = u * 0.003; g.strokeStyle = '#5a4210'; g.stroke();
      g.restore();
    }
    return c;
  }

  // Den roterende del: tal, lommer, kegle og drejekors
  function renderHead(s) {
    const c = mk(s), g = c.getContext('2d'), u = (s / 2) * K;
    g.translate(s / 2, s / 2);
    const R1 = 0.738, R2 = 0.64, R3 = 0.53;
    const fill = n => (n === 0 ? '#0a7d3e' : RED.has(n) ? '#b5121b' : '#131313');

    ORDER.forEach((n, i) => {
      const a0 = i * SEG - Math.PI / 2 - SEG / 2, a1 = a0 + SEG;
      g.beginPath(); g.arc(0, 0, R1 * u, a0, a1); g.arc(0, 0, R3 * u, a1, a0, true); g.closePath();
      g.fillStyle = fill(n); g.fill();
    });
    // dybde i lommerne
    let gr = g.createRadialGradient(0, 0, R3 * u, 0, 0, R2 * u);
    gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(0.5, 'rgba(0,0,0,.15)'); gr.addColorStop(1, 'rgba(0,0,0,.5)');
    g.beginPath(); g.arc(0, 0, R2 * u, 0, Math.PI * 2); g.arc(0, 0, R3 * u, 0, Math.PI * 2, true); g.fillStyle = gr; g.fill();
    // glans på talringen
    gr = g.createRadialGradient(0, 0, R2 * u, 0, 0, R1 * u);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.3)');
    g.beginPath(); g.arc(0, 0, R1 * u, 0, Math.PI * 2); g.arc(0, 0, R2 * u, 0, Math.PI * 2, true); g.fillStyle = gr; g.fill();

    g.fillStyle = '#f7f3e8';
    g.font = `700 ${Math.round(u * 0.058)}px "Playfair Display", Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    ORDER.forEach((n, i) => {
      g.save();
      g.rotate(i * SEG - Math.PI / 2);
      g.translate(u * (R1 + R2) / 2, 0);
      g.rotate(Math.PI / 2);
      g.fillText(String(n), 0, u * 0.004);
      g.restore();
    });

    // metalskillevægge mellem lommerne
    for (let i = 0; i < 37; i++) {
      g.save();
      g.rotate(i * SEG - Math.PI / 2 - SEG / 2);
      g.beginPath(); g.moveTo(R3 * u, 0); g.lineTo(R1 * u, 0);
      g.strokeStyle = '#cdb46a'; g.lineWidth = u * 0.008; g.stroke();
      g.beginPath(); g.moveTo(R3 * u, -u * 0.002); g.lineTo(R2 * u, -u * 0.002);
      g.strokeStyle = 'rgba(255,248,215,.8)'; g.lineWidth = u * 0.0025; g.stroke();
      g.restore();
    }
    circle(g, R1 * u); g.lineWidth = u * 0.014; g.strokeStyle = gold(g, u); g.stroke();
    circle(g, R2 * u); g.lineWidth = u * 0.006; g.strokeStyle = gold(g, u); g.stroke();
    circle(g, R3 * u); g.lineWidth = u * 0.014; g.strokeStyle = gold(g, u); g.stroke();

    // kegle i træ
    gr = g.createRadialGradient(-u * 0.08, -u * 0.12, u * 0.05, 0, 0, R3 * u);
    gr.addColorStop(0, '#d39a62'); gr.addColorStop(0.55, '#8a4a1e'); gr.addColorStop(1, '#4b2209');
    circle(g, (R3 - 0.007) * u); g.fillStyle = gr; g.fill();
    for (let k = 0; k < 8; k++) {
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, (R3 - 0.008) * u, k * Math.PI / 4, (k + 1) * Math.PI / 4); g.closePath();
      g.fillStyle = k % 2 ? 'rgba(0,0,0,.14)' : 'rgba(255,220,180,.05)'; g.fill();
    }
    grain(g, u, 0.2, 0.52, 120);
    circle(g, u * 0.2); g.lineWidth = u * 0.008; g.strokeStyle = gold(g, u); g.stroke();

    // drejekors i krom
    circle(g, u * 0.17); g.fillStyle = chrome(g, 0, 0, u * 0.17); g.fill();
    for (let k = 0; k < 4; k++) {
      g.save();
      g.rotate(k * Math.PI / 2 + Math.PI / 4);
      g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = u * 0.015; g.shadowOffsetY = u * 0.006;
      const l = g.createLinearGradient(0, -u * 0.02, 0, u * 0.02);
      l.addColorStop(0, '#f4f6f8'); l.addColorStop(0.5, '#9aa1aa'); l.addColorStop(1, '#565c64');
      g.beginPath(); g.moveTo(0, -u * 0.018); g.lineTo(u * 0.34, -u * 0.011); g.lineTo(u * 0.34, u * 0.011); g.lineTo(0, u * 0.018); g.closePath();
      g.fillStyle = l; g.fill();
      circle(g, 0); g.beginPath(); g.arc(u * 0.36, 0, u * 0.03, 0, Math.PI * 2);
      g.fillStyle = chrome(g, u * 0.36, 0, u * 0.03); g.fill();
      g.restore();
    }
    g.save();
    g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = u * 0.02;
    circle(g, u * 0.07); g.fillStyle = chrome(g, 0, 0, u * 0.07); g.fill();
    g.restore();
    return c;
  }

  // Lys og refleks lagt ovenpå
  function renderLight(s) {
    const c = mk(s), g = c.getContext('2d'), u = (s / 2) * K;
    g.translate(s / 2, s / 2);
    circle(g, u); g.clip();
    const gr = g.createRadialGradient(-u * 0.45, -u * 0.55, 0, -u * 0.45, -u * 0.55, u * 1.35);
    gr.addColorStop(0, 'rgba(255,245,220,.22)'); gr.addColorStop(0.45, 'rgba(255,245,220,.04)'); gr.addColorStop(1, 'rgba(0,0,0,.3)');
    g.fillStyle = gr; g.fillRect(-u, -u, 2 * u, 2 * u);
    g.beginPath(); g.arc(0, 0, u * 0.972, Math.PI * 1.05, Math.PI * 1.45);
    g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = u * 0.012; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.arc(0, 0, u * 0.9, Math.PI * 1.1, Math.PI * 1.4);
    g.strokeStyle = 'rgba(255,240,210,.12)'; g.lineWidth = u * 0.03; g.stroke();
    return c;
  }

  function setupCanvas() {
    const css = canvas.getBoundingClientRect().width;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const s = Math.max(240, Math.round(css * dpr));
    if (s === S) return;
    S = s;
    canvas.width = canvas.height = S;
    layers = { stat: renderStatic(S), head: renderHead(S), light: renderLight(S) };
  }

  function startSpin(result) {
    const idx = ORDER.indexOf(result);
    spin = {
      start: performance.now(), T: SPIN_T, result,
      target: idx * SEG - Math.PI / 2,
      R: Math.PI * 2 * (5.5 + Math.random() * 1.5),
      landed: false, bounce: -1
    };
    wheelVel = 1.6; // dealeren giver hjulet et skub
    ball.visible = true;
    clearWin(); hideBanner();
    sound.roll((SPIN_T * DROP) / 1000 + 0.4);
  }

  function restBall(n) {
    ball.visible = true;
    ball.rel = ORDER.indexOf(n) * SEG - Math.PI / 2;
    ball.r = R_POCKET;
    spin = null;
  }

  function update(now, dt) {
    wheelVel += (IDLE - wheelVel) * Math.min(1, dt / 5);
    wheelAngle += wheelVel * dt;
    if (!spin) return;
    const t = (now - spin.start) / spin.T;
    if (t < 1) {
      // kuglen kører modsat hjulet og bremser op (relativt til hjulet)
      const e = 1 - Math.pow(1 - t, 3);
      let rel = spin.target + spin.R * (1 - e);
      let r = R_TRACK;
      if (t > DROP) {
        // kuglen falder ned over diamanterne og hopper mellem lommerne
        const q = (t - DROP) / (1 - DROP);
        r = R_POCKET + (R_TRACK - R_POCKET) * Math.pow(1 - q, 2) + 0.05 * Math.pow(1 - q, 1.5) * Math.abs(Math.sin(q * Math.PI * 5));
        rel += 0.14 * Math.pow(1 - q, 2) * Math.sin(q * Math.PI * 7);
        const b = Math.floor(q * 5);
        if (b !== spin.bounce) { spin.bounce = b; sound.clack(0.15 + 0.6 * (1 - q)); }
      } else {
        r += 0.004 * Math.sin(now / 60);
      }
      ball.rel = rel; ball.r = r;
    } else {
      ball.rel = spin.target; ball.r = R_POCKET;
      if (!spin.landed) {
        spin.landed = true;
        sound.clack(0.5);
        highlightWin(spin.result);
        showBanner(spin.result);
      }
    }
  }

  function draw() {
    if (!layers) return;
    const c = S / 2, u = c * K;
    ctx.clearRect(0, 0, S, S);
    ctx.drawImage(layers.stat, 0, 0);
    ctx.save(); ctx.translate(c, c); ctx.rotate(wheelAngle); ctx.drawImage(layers.head, -c, -c); ctx.restore();
    if (ball.visible) {
      const a = wheelAngle + ball.rel;
      const x = c + Math.cos(a) * ball.r * u, y = c + Math.sin(a) * ball.r * u, br = BALL_R * u;
      ctx.beginPath(); ctx.ellipse(x + br * 0.35, y + br * 0.5, br * 1.05, br * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fill();
      const g = ctx.createRadialGradient(x - br * 0.35, y - br * 0.4, br * 0.1, x, y, br);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#e9e9e9'); g.addColorStop(1, '#8c8c8c');
      ctx.beginPath(); ctx.arc(x, y, br, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    }
    ctx.drawImage(layers.light, 0, 0);
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(now, dt);
    draw();
    updateStatus();
    requestAnimationFrame(loop);
  }

  // ---------- Start ----------
  buildTable();
  buildControls();
  setupCanvas();
  window.addEventListener('resize', () => { setupCanvas(); renderChips(); });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { S = 0; setupCanvas(); });
  }
  requestAnimationFrame(loop);
})();
