// faq plan 01 v2 (ctxeng2): 2-D architecture explainer.  WebGL (three.js OrthographicCamera) draws the plane -- boxes,
// arrows, packets; a canvas2D overlay draws labels and the MESSAGE CARDS: the real payload on an arrow, typeset with
// LaTeX at build time (arch/cards.mjs: MathJax -> SVG glyph paths) and written on manim-style (stroke the outline by
// dash length, then fill, glyph by glyph with a lag ratio).  Audio is the clock (as v1): one clip per sentence; caption,
// focus, camera and the card write-on are functions of (sentence, audio.currentTime).  Free pan / zoom on the plane
// (drag, wheel, pinch); the camera eases to each sentence's focus again on the next sentence, or on "Fit".
import * as THREE from './three.module.min.js';

const $ = s => document.querySelector(s);
const TEST = new URLSearchParams(location.search).has('test');
const [scene, script, cardsDoc] = await Promise.all(['scene.json', 'script.json', 'cards/cards.json'].map(f => fetch(f).then(r => r.json())));
const LANGS = ['en', 'zh'];
// owner 12-14T05:35Z (Feishu, translated): "the voice must be unified; English cannot use several TTS" -> ONE voice per language,
// no voice choice: en = Edge en-US-AriaNeural (native English), zh = Aliyun longanhuan (native Mandarin).
const VOICE_OF = { en: 'aliyun', zh: 'aliyun' };   // owner 12-14T05:35Z: one TTS engine for both languages (Aliyun longanhuan_v3.6)
// owner 12-14T04:51Z: two languages -- zh clips live in audio/<voice>-zh/, en in audio/<voice>/ (unchanged)
const AK = (v, l) => l === 'zh' ? `${v}-zh` : v;
const timing = Object.fromEntries(await Promise.all(LANGS.map(l => AK(VOICE_OF[l], l)).map(async k => [k, await fetch(`audio/${k}/timing.json`).then(r => r.json())])));
const S = script.chapters.flatMap(c => c.sentences.map(s => ({ ...s, chapter: c.id, ctitle: c.title, ctitle_zh: c.title_zh || c.title })));
const idx = Object.fromEntries(S.map((s, i) => [s.id, i]));

// ---- timeline (pure) -------------------------------------------------------------------------------------------
const durs = v => S.map(s => timing[AK(v, lang)].clips[s.id].dur);
const starts = v => durs(v).reduce((a, d, i) => (a.push(i ? a[i - 1] + durs(v)[i - 1] : 0), a), []);
const total = v => durs(v).reduce((a, b) => a + b, 0);
function at(v, t) { const st = starts(v); let i = st.length - 1; while (i > 0 && st[i] > t) i--; return { i, off: Math.max(0, t - st[i]) }; }

// ---- renderer + 2-D scene --------------------------------------------------------------------------------------
const canvas = $('#gl'), ov = $('#ov'), g2 = ov.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const DPR = Math.min(devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
const world = new THREE.Scene(); world.background = new THREE.Color(0x0b0f14);
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
const col = c => new THREE.Color(c);
const gcolor = Object.fromEntries(scene.groups.map(g => [g.id, g.color]));
function rrect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
// faint grid: manim's NumberPlane, so pan + zoom read as motion over a plane
{ const pts = []; for (let k = -60; k <= 60; k += 2) { pts.push(k, -60, -1, k, 60, -1, -60, k, -1, 60, k, -1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  world.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1b2633 }))); }
const nodes = {};
for (const n of scene.nodes) {
  const [w, h] = n.size, c = col(gcolor[n.group]);
  const fill = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16 });
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(rrect(w, h, 0.3), 8), fill);
  mesh.position.set(n.pos[0], n.pos[1], 0); mesh.userData.id = n.id; world.add(mesh);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(rrect(w, h, 0.3).getPoints(8).map(p => new THREE.Vector3(p.x, p.y, 0.01))),
    new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
  mesh.add(line);
  nodes[n.id] = { n, mesh, fill, line, x: n.pos[0], y: n.pos[1], w, h, color: gcolor[n.group], hl: 0, dim: 1 };
}
// region plates (the two flowcharts of the source md)
for (const r of scene.regions) {
  const xs = r.nodes.flatMap(i => [nodes[i].x - nodes[i].w / 2, nodes[i].x + nodes[i].w / 2]), ys = r.nodes.flatMap(i => [nodes[i].y - nodes[i].h / 2, nodes[i].y + nodes[i].h / 2]);
  const x0 = Math.min(...xs) - 2.2, x1 = Math.max(...xs) + 2.2, y0 = Math.min(...ys) - 2.2, y1 = Math.max(...ys) + 2.6;
  const m = new THREE.Mesh(new THREE.ShapeGeometry(rrect(x1 - x0, y1 - y0, 0.8), 8), new THREE.MeshBasicMaterial({ color: 0x161d27, transparent: true, opacity: 0.7 }));
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -0.5); world.add(m); r.box = [x0, y0, x1, y1];
}
// arrows: a thin quad from border to border + a triangle head
function clip(a, b) {     // point where segment centre(a)->centre(b) leaves box a
  const dx = b.x - a.x, dy = b.y - a.y, tx = dx ? (a.w / 2 + 0.12) / Math.abs(dx) : 1e9, ty = dy ? (a.h / 2 + 0.12) / Math.abs(dy) : 1e9, t = Math.min(tx, ty);
  return new THREE.Vector2(a.x + dx * t, a.y + dy * t);
}
const edges = {};
for (const e of scene.edges) {
  const A = nodes[e.from], B = nodes[e.to], p = clip(A, B), q = clip(B, A), d = q.clone().sub(p), L = d.length(), u = d.clone().normalize();
  const mat = new THREE.MeshBasicMaterial({ color: 0x8b949e, transparent: true, opacity: 0.8 });
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(0.01, L - 0.45), 0.07), mat);
  bar.position.set(p.x + u.x * (L - 0.45) / 2, p.y + u.y * (L - 0.45) / 2, 0.02); bar.rotation.z = Math.atan2(u.y, u.x); world.add(bar);
  const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(-0.5, 0.22); tri.lineTo(-0.5, -0.22); tri.lineTo(0, 0);
  const head = new THREE.Mesh(new THREE.ShapeGeometry(tri), mat); head.position.set(q.x, q.y, 0.02); head.rotation.z = Math.atan2(u.y, u.x); world.add(head);
  edges[e.id] = { e, p, q, mat, hl: 0, dim: 1 };
}
const packetGeo = new THREE.CircleGeometry(0.22, 20);
const packets = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(packetGeo, new THREE.MeshBasicMaterial({ color: 0xffd33d })); m.position.z = 0.05; m.visible = false; world.add(m); return m; });
const FLOW_ALL = scene.flow_all || [];

// ---- LaTeX cards (build-time MathJax glyph paths) --------------------------------------------------------------
const EM = 0.3 / 1000;                    // world units per TeX unit (1 em = 1000 units = 0.3 world)
const PAD = 0.38, TITLE = 0.62;
const cards = {};
for (const c of cardsDoc.cards) {
  const [vx, vy, vw, vh] = c.vb, w = vw * EM + 2 * PAD, h = vh * EM + 2 * PAD + TITLE;
  const items = c.items.map(it => ({ ...it, path: new Path2D(it.d) }));
  const E = edges[c.edge], mid = E ? E.p.clone().lerp(E.q, 0.5) : null;
  cards[c.id] = { ...c, items, w, h, x: c.at[0], y: c.at[1], mid, vx, vy, t: 0, shown: 0, drawn: 0 };
}
const cardOf = s => s.card && cards[s.card];

// ---- view: camera centre + world units per CSS px; user pan / zoom ---------------------------------------------
let W = innerWidth, H = innerHeight;
const view = { cx: 0, cy: 0, upp: 0.05 };
let camFrom = null, camTo = null, camT0 = 0, camMs = 900, userMoved = false;
const smooth = t => t * t * t * (t * (6 * t - 15) + 10);          // manim's smooth (smootherstep)
function usable() {                       // screen rect between the top bar and the caption bar
  const t = $('#top').getBoundingClientRect().bottom, b = $('#bar').getBoundingClientRect().top;
  return { x0: 8, x1: W - 8, y0: t + 4, y1: Math.max(t + 60, b - 4) };
}
function frameBox(x0, y0, x1, y1) {
  const u = usable(), uw = u.x1 - u.x0, uh = u.y1 - u.y0;
  const upp = Math.max((x1 - x0) / uw, (y1 - y0) / uh, 0.012);
  // put the box centre at the usable rect's centre
  const sx = (u.x0 + u.x1) / 2, sy = (u.y0 + u.y1) / 2;
  return { cx: (x0 + x1) / 2 - (sx - W / 2) * upp, cy: (y0 + y1) / 2 + (sy - H / 2) * upp, upp };
}
function focusFrame(s) {
  const ids = (s.focus && s.focus.length) ? s.focus : Object.keys(nodes);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const add = (a, b, c, d) => { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); };
  ids.forEach(i => { const n = nodes[i]; add(n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2); });
  const c = cardOf(s); if (c) add(c.x - c.w / 2, c.y - c.h / 2, c.x + c.w / 2, c.y + c.h / 2);
  if (!s.focus || !s.focus.length) scene.regions.forEach(r => add(...r.box));
  const m = 1.2; return frameBox(x0 - m, y0 - m, x1 + m, y1 + m);
}
function goTo(f, ms = 900) { camFrom = { ...view }; camTo = f; camT0 = performance.now(); camMs = ms; }
const toScreen = (x, y) => [(x - view.cx) / view.upp + W / 2, H / 2 - (y - view.cy) / view.upp];
const toWorld = (sx, sy) => [view.cx + (sx - W / 2) * view.upp, view.cy - (sy - H / 2) * view.upp];
function zoomAt(sx, sy, k) {              // zoom by k about a screen point (that world point stays put)
  const [wx, wy] = toWorld(sx, sy);
  view.upp = Math.min(0.5, Math.max(0.004, view.upp / k));
  view.cx = wx - (sx - W / 2) * view.upp; view.cy = wy + (sy - H / 2) * view.upp;
}
function userTouch() { userMoved = true; camTo = null; $('#fit').hidden = false; }
const ptrs = new Map(); let pinch = null;
ov.addEventListener('pointerdown', e => { ov.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; } });
ov.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 1) { view.cx -= (e.clientX - prev[0]) * view.upp; view.cy += (e.clientY - prev[1]) * view.upp; userTouch(); }
  else if (ptrs.size === 2 && pinch) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    view.cx -= (m[0] - pinch.m[0]) * view.upp; view.cy += (m[1] - pinch.m[1]) * view.upp;
    zoomAt(m[0], m[1], d / Math.max(1, pinch.d)); pinch = { d, m }; userTouch();
  }
});
const up = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; };
ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
ov.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); userTouch(); }, { passive: false });
['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault()));   // iOS Safari page zoom

// ---- focus engine ----------------------------------------------------------------------------------------------
let focusIds = [], flowIds = [], activeCard = null, sentenceT0 = 0;
function applyFocus(s) {
  focusIds = s.focus || [];
  const set = new Set(focusIds);
  for (const [id, n] of Object.entries(nodes)) { n.hT = set.has(id) ? 1 : 0; n.dimT = !set.size || set.has(id) ? 1 : 0.3; }
  flowIds = s.cue === 'flow_all' ? FLOW_ALL : s.cue && s.cue.startsWith('flow:') ? [s.cue.slice(5)] : [];
  for (const [id, e] of Object.entries(edges)) {
    e.hT = flowIds.includes(id) || (set.has(e.e.from) && set.has(e.e.to)) ? 1 : 0; e.dimT = !set.size || set.has(e.e.from) || set.has(e.e.to) ? 1 : 0.3;
  }
  activeCard = cardOf(s) || null;
  if (activeCard) activeCard.shown = 1;
  userMoved = false; $('#fit').hidden = true;
  goTo(focusFrame(s));
}

// ---- audio (the clock) -----------------------------------------------------------------------------------------
const audio = new Audio(); audio.preload = 'auto';
let speed = 1, i = 0, playing = false;
let lang = new URLSearchParams(location.search).get('lang') || localStorage.getItem('arch.lang') || (/^zh/i.test(navigator.language || '') ? 'zh' : 'en');
if (!LANGS.includes(lang)) lang = 'en';
let voice = VOICE_OF[lang];
let capsOn = localStorage.getItem('arch.caps') !== '0';
const TXT = s => lang === 'zh' ? (s.zh || s.text) : s.text, CT = s => lang === 'zh' ? s.ctitle_zh : s.ctitle;
const UI = { en: { title: 'Context engine architecture', chapters: 'Chapters', sent: 'sentences', speed: 'Speed', lang: 'Language', caps: 'Captions', on: 'On', off: 'Off', voice: 'Voice', start: 'Start', hint: 'drag . wheel / pinch', fit: 'Fit' },
             zh: { title: '上下文引擎架构', chapters: '章节', sent: '句', speed: '语速', lang: '语言', caps: '字幕', on: '开', off: '关', voice: '声音', start: '开始', hint: '拖动 . 滚轮 / 双指缩放', fit: '复位' } };
let captionAt = 0, playingAt = 0;
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function caption(k) {
  const s = S[k];
  $('#cap').textContent = TXT(s); $('#chap').textContent = CT(s);
  document.querySelectorAll('#chapters li').forEach(li => li.classList.toggle('on', li.dataset.c === s.chapter));
  captionAt = performance.now();
}
function load(k, off = 0, autoplay = playing) {
  i = Math.max(0, Math.min(S.length - 1, k));
  const clip = timing[AK(voice, lang)].clips[S[i].id];
  audio.src = `audio/${AK(voice, lang)}/${clip.file}`;
  audio.playbackRate = speed; audio.defaultPlaybackRate = speed;
  if (off) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = off; } catch {} }, { once: true });
  pendingShow = autoplay ? i : -1;
  if (!autoplay) show(i);
  if (autoplay) audio.play().catch(() => show(i));
}
let pendingShow = -1, showN = 0;
function show(k) { showN++; caption(k); applyFocus(S[k]); }
audio.addEventListener('playing', () => { playingAt = performance.now(); if (pendingShow >= 0) { show(pendingShow); pendingShow = -1; } });
audio.addEventListener('ended', () => { if (i < S.length - 1) load(i + 1, 0, true); else { playing = false; $('#play').innerHTML = '&#9654;'; } });
const gtime = () => starts(voice)[i] + (audio.currentTime || 0);

// ---- controls --------------------------------------------------------------------------------------------------
const ol = $('#chapters');
function buildChapters() {
  ol.textContent = '';
  for (const c of script.chapters) {
    const li = document.createElement('li'); li.dataset.c = c.id;
    li.innerHTML = `${lang === 'zh' ? (c.title_zh || c.title) : c.title}<small>${c.sentences.length} ${UI[lang].sent} . ${fmt(starts(voice)[idx[c.sentences[0].id]])}</small>`;
    li.onclick = () => { jump(c.id); $('#drawer').classList.remove('open'); };
    ol.append(li);
  }
  document.querySelectorAll('#chapters li').forEach(li => li.classList.toggle('on', li.dataset.c === S[i].chapter));
}
function applyUI() {
  const u = UI[lang]; document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = u.title; $('#top h1').textContent = u.title; $('#drawer h2').textContent = u.chapters; $('#hint').textContent = u.hint;
  $('#fit').textContent = u.fit; if ($('#go')) $('#go').innerHTML = `&#9654; ${u.start}`;   // #go is gone after Start
  for (const [k, id] of [['speed', 'lSpeed'], ['lang', 'lLang'], ['caps', 'lCaps']]) $('#' + id).textContent = u[k];
  $('#caps').textContent = capsOn ? u.on : u.off; $('#caps').setAttribute('aria-pressed', String(capsOn));
  $('#cap').hidden = !capsOn; $('#lang').value = lang; buildChapters();
}
buildChapters();
function jump(cid) { const c = script.chapters.find(x => x.id === cid); load(idx[c.sentences[0].id], 0, playing); return S[i].id; }
function setPlaying(p) { playing = p; $('#play').innerHTML = p ? '&#10074;&#10074;' : '&#9654;'; if (p) audio.play().catch(() => {}); else audio.pause(); }
$('#play').onclick = () => setPlaying(!playing);
$('#prev').onclick = () => load(audio.currentTime > 1.5 ? i : i - 1, 0, playing);
$('#next').onclick = () => load(i + 1, 0, playing);
$('#menu').onclick = () => $('#drawer').classList.toggle('open');
$('#fit').onclick = () => { userMoved = false; $('#fit').hidden = true; goTo(focusFrame(S[i]), 600); };
$('#speed').onchange = e => { speed = +e.target.value; audio.playbackRate = speed; audio.defaultPlaybackRate = speed; };
// language switch keeps the sentence (like the voice switch): audio, caption, chapter titles and UI strings all follow
function switchLang(l) { const keep = S[i].id; lang = l; voice = VOICE_OF[l]; localStorage.setItem('arch.lang', l); applyUI(); load(idx[keep], 0, playing); return S[i].id; }
$('#lang').onchange = e => switchLang(e.target.value);
$('#caps').onclick = () => { capsOn = !capsOn; localStorage.setItem('arch.caps', capsOn ? '1' : '0'); applyUI(); };
$('#gear').onclick = e => { e.stopPropagation(); const m = $('#gearmenu'); m.hidden = !m.hidden; $('#gear').setAttribute('aria-expanded', String(!m.hidden)); };
addEventListener('pointerdown', e => { if (!e.target.closest('#gearmenu,#gear')) { $('#gearmenu').hidden = true; $('#gear').setAttribute('aria-expanded', 'false'); } });
applyUI();
$('#prog').onclick = e => { const r = e.currentTarget.getBoundingClientRect(), p = at(voice, (e.clientX - r.left) / r.width * total(voice)); load(p.i, p.off, playing); };
$('#go').onclick = () => { $('#start').remove(); load(0, 0, true); setPlaying(true); };
if (TEST) $('#start').remove();
addEventListener('keydown', e => {
  if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
  if (e.key === 'ArrowRight') $('#next').click(); if (e.key === 'ArrowLeft') $('#prev').click();
  if (e.key === '+' || e.key === '=') { zoomAt(W / 2, H / 2, 1.25); userTouch(); } if (e.key === '-') { zoomAt(W / 2, H / 2, 0.8); userTouch(); }
});

// ---- overlay drawing: labels + cards ---------------------------------------------------------------------------
function drawCard(c, now) {
  const [sx, sy] = toScreen(c.x - c.w / 2, c.y + c.h / 2), pw = c.w / view.upp, ph = c.h / view.upp;
  if (sx > W || sy > H || sx + pw < 0 || sy + ph < 0) { c.drawn = 0; return; }
  const active = c === activeCard;
  // write-on progress: manim Write over ~2.2 s of sentence audio time (pauses with the audio), lag ratio over glyphs
  const p = active ? Math.min(1, c.t / 2.2) : c.shown ? 1 : 1;
  const alpha = active ? 1 : (c.shown ? 0.62 : 0.32);
  g2.save(); g2.globalAlpha = alpha;
  // connector from the arrow's midpoint to the card (dashed, manim DashedLine)
  if (c.mid) {
    const [mx, my] = toScreen(c.mid.x, c.mid.y), [cx, cy] = toScreen(Math.max(c.x - c.w / 2, Math.min(c.mid.x, c.x + c.w / 2)), Math.max(c.y - c.h / 2, Math.min(c.mid.y, c.y + c.h / 2)));
    g2.setLineDash([6, 5]); g2.strokeStyle = active ? '#ffd33d' : '#6e7681'; g2.lineWidth = 1.5;
    g2.beginPath(); g2.moveTo(mx, my); g2.lineTo(cx, cy); g2.stroke(); g2.setLineDash([]);
    g2.fillStyle = active ? '#ffd33d' : '#6e7681'; g2.beginPath(); g2.arc(mx, my, 3.5, 0, 7); g2.fill();
  }
  const bp = active ? smooth(Math.min(1, p * 3)) : 1;          // the frame draws first (Create), then the glyphs (Write)
  g2.fillStyle = 'rgba(13,17,23,0.92)'; g2.strokeStyle = active ? '#ffd33d' : '#30363d'; g2.lineWidth = active ? 2 : 1;
  g2.beginPath(); g2.roundRect(sx, sy, pw * bp, ph, 8); g2.fill(); g2.stroke();
  const fs = TITLE * 0.52 / view.upp;
  if (fs > 4) { g2.fillStyle = active ? '#ffd33d' : '#8b949e'; g2.font = `600 ${fs}px -apple-system,Segoe UI,Roboto,Arial,sans-serif`;
    g2.textBaseline = 'middle'; g2.fillText(c.title, sx + PAD / view.upp, sy + (PAD * 0.6 + TITLE / 2) / view.upp, pw - 2 * PAD / view.upp); }
  // glyphs: TeX units -> world -> screen.  TeX y is already flipped by MathJax's scale(1,-1) inside item.m
  const k = EM / view.upp, ox = sx + PAD / view.upp - c.vx * k, oy = sy + (PAD + TITLE) / view.upp - c.vy * k;
  if (!active || p >= 1) {                     // finished card: a cached bitmap, re-rendered only when zoom crosses 2^n
    const bm = cardBitmap(c, c.vb[2] * k * DPR);                  // (MEASURED: drawing ~1,700 glyph paths per frame cost 160-1240 ms frames on swiftshader)
    g2.drawImage(bm.cv, ox + c.vx * k, oy + c.vy * k, c.vb[2] * k, c.vb[3] * k);
    g2.restore(); c.drawn = c.items.length; return;
  }
  // manim Write, cheap: a pen sweeps the typeset bitmap left to right (smooth rate); only GLYPH pixels near the pen glow
  // yellow (source-atop on a scratch canvas), then settle to their colour.  MEASURED on swiftshader: per-glyph dashed
  // strokes cost 168-320 ms per frame and per-glyph fills 93-347 ms (a 2.3-2.75 s focus stall); this is 3 draw calls.
  const bm = cardBitmap(c, c.vb[2] * k * DPR), e = smooth(p), bw = bm.cv.width, bh = bm.cv.height, pen = e * 1.15 * bw;
  const g = scratch.getContext('2d');
  if (scratch.width < bw || scratch.height < bh) { scratch.width = Math.max(scratch.width, bw); scratch.height = Math.max(scratch.height, bh); }
  g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, scratch.width, scratch.height);
  if (pen > 0) g.drawImage(bm.cv, 0, 0, Math.min(bw, pen), bh, 0, 0, Math.min(bw, pen), bh);
  const band = 0.12 * bw, grd = g.createLinearGradient(pen - band, 0, pen, 0);
  grd.addColorStop(0, 'rgba(255,211,61,0)'); grd.addColorStop(1, 'rgba(255,240,170,1)');
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = grd; g.fillRect(Math.max(0, pen - band), 0, band, bh);
  g2.drawImage(scratch, 0, 0, bw, bh, ox + c.vx * k, oy + c.vy * k, c.vb[2] * k, c.vb[3] * k);
  const drawn = Math.round(c.items.length * Math.min(1, pen / bw));
  g2.setTransform(DPR, 0, 0, DPR, 0, 0);
  g2.restore(); c.drawn = drawn;
}
const scratch = document.createElement('canvas');
function cardBitmap(c, px) {                  // two FIXED levels per card, built at startup (rebuilding on zoom MEASURED
  if (!c.bm) c.bm = [1, 0.22].map(f => {       // 150-1800 ms focus stalls on swiftshader); the small one serves zoomed-out views
    const s = Math.min(2200 / c.vb[2], 760 / c.vb[3]) * f, cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(c.vb[2] * s)); cv.height = Math.max(1, Math.ceil(c.vb[3] * s));
    const g = cv.getContext('2d');
    for (const it of c.items) { const m = it.m; g.setTransform(s * m[0], s * m[1], s * m[2], s * m[3], s * (m[4] - c.vx), s * (m[5] - c.vy));
      g.fillStyle = it.fill || '#e6edf3'; g.fill(it.path); }
    return { s, cv };
  });
  return px != null && px <= c.bm[1].cv.width * 1.3 ? c.bm[1] : c.bm[0];
}
function drawOverlay(now) {
  g2.setTransform(DPR, 0, 0, DPR, 0, 0); g2.clearRect(0, 0, W, H);
  // region titles
  for (const r of scene.regions) { const [x, y] = toScreen(r.box[0] + 0.6, r.box[3] - 0.5), fs = 0.9 / view.upp;
    if (fs > 5) { g2.fillStyle = '#8b949e'; g2.font = `600 ${Math.min(fs, 30)}px -apple-system,Segoe UI,Roboto,Arial,sans-serif`; g2.textBaseline = 'top'; g2.fillText(r.label, x, y); } }
  // node labels (screen-space text, scaled with zoom, clamped)
  g2.textAlign = 'center'; g2.textBaseline = 'middle';
  for (const n of Object.values(nodes)) {
    const [x, y] = toScreen(n.x, n.y), fs = Math.min(22, 0.5 / view.upp) * (1 + n.hl * 0.08);
    if (fs < 4 || x < -200 || x > W + 200 || y < -50 || y > H + 50) continue;
    g2.globalAlpha = 0.4 + 0.6 * n.dim;
    g2.fillStyle = '#e6edf3'; g2.font = `600 ${fs}px -apple-system,Segoe UI,Roboto,Arial,sans-serif`;
    g2.fillText(n.n.label, x, y - fs * 0.45, n.w / view.upp - 6);
    g2.fillStyle = '#9aa4ae'; g2.font = `${fs * 0.78}px -apple-system,Segoe UI,Roboto,Arial,sans-serif`;
    g2.fillText(n.n.sub, x, y + fs * 0.6, n.w / view.upp - 6);
  }
  g2.globalAlpha = 1; g2.textAlign = 'left';
  // edge labels
  for (const e of Object.values(edges)) if (e.e.label) {
    const [x, y] = toScreen((e.p.x + e.q.x) / 2, (e.p.y + e.q.y) / 2), fs = Math.min(16, 0.36 / view.upp);
    if (fs < 5) continue;
    g2.font = `italic ${fs}px Georgia,serif`; g2.textAlign = 'center'; g2.fillStyle = e.hl > 0.5 ? '#ffd33d' : '#8b949e';
    g2.globalAlpha = 0.4 + 0.6 * e.dim; g2.fillText(e.e.label, x, y - fs * 0.8); g2.globalAlpha = 1; g2.textAlign = 'left';
  }
  for (const c of Object.values(cards)) if (c !== activeCard) drawCard(c, now);
  if (activeCard) drawCard(activeCard, now);              // the active card on top
}

// ---- render loop -----------------------------------------------------------------------------------------------
function resize() {
  W = innerWidth; H = innerHeight; renderer.setSize(W, H, false);
  ov.width = Math.round(W * DPR); ov.height = Math.round(H * DPR); ov.style.width = W + 'px'; ov.style.height = H + 'px';
  if (!userMoved && S[i]) { const f = focusFrame(S[i]); Object.assign(view, f); camTo = null; }
}
addEventListener('resize', resize);
let focusFrameAt = 0, lastFocusKey = '';
function tick(now) {
  if (camTo) { const k = Math.min(1, (now - camT0) / camMs), e = smooth(k);
    view.cx = camFrom.cx + (camTo.cx - camFrom.cx) * e; view.cy = camFrom.cy + (camTo.cy - camFrom.cy) * e;
    view.upp = Math.exp(Math.log(camFrom.upp) + (Math.log(camTo.upp) - Math.log(camFrom.upp)) * e); if (k === 1) camTo = null; }
  cam.left = -W / 2 * view.upp; cam.right = W / 2 * view.upp; cam.top = H / 2 * view.upp; cam.bottom = -H / 2 * view.upp;
  cam.position.set(view.cx, view.cy, 5); cam.updateProjectionMatrix();
  const key = focusIds.join(',') + '|' + i + '|' + showN;
  if (key !== lastFocusKey) { lastFocusKey = key; focusFrameAt = now; }
  for (const n of Object.values(nodes)) {
    n.hl += ((n.hT ?? 0) - n.hl) * 0.2; n.dim += ((n.dimT ?? 1) - n.dim) * 0.2;
    n.fill.opacity = (0.12 + 0.3 * n.hl) * n.dim + 0.04; n.line.material.opacity = 0.25 + 0.75 * n.dim;
    n.mesh.scale.setScalar(1 + n.hl * 0.05);
  }
  for (const e of Object.values(edges)) {
    e.hl += ((e.hT ?? 0) - e.hl) * 0.2; e.dim += ((e.dimT ?? 1) - e.dim) * 0.2;
    e.mat.opacity = 0.3 + 0.5 * e.dim; e.mat.color.set(e.hl > 0.5 ? 0xffd33d : 0x8b949e);
  }
  const t = audio.currentTime || 0;
  if (activeCard) activeCard.t = (S[i] && cardOf(S[i]) === activeCard) ? (playing ? t : (TEST ? 9 : Math.max(t, 9))) : 9;
  packets.forEach((p, k) => {
    const id = flowIds[k % Math.max(1, flowIds.length)];
    p.visible = !!flowIds.length && k < Math.max(3, flowIds.length * 2);
    if (p.visible) { const E = edges[id], u = (t * 0.5 + k * 0.37) % 1; p.position.set(E.p.x + (E.q.x - E.p.x) * u, E.p.y + (E.q.y - E.p.y) * u, 0.05); }
  });
  const g = gtime(), T = total(voice);
  $('#prog i').style.width = `${(g / T * 100).toFixed(2)}%`; $('#time').textContent = `${fmt(g)} / ${fmt(T)}`;
  renderer.render(world, cam); drawOverlay(now);
  frames.push(now); requestAnimationFrame(tick);
}
const frames = [];
// build both bitmap levels of every card and draw each once (1x1, then cleared): the first drawImage of a canvas uploads
// it as a texture -- MEASURED 0.3-2.5 s focus stall on the first card of a run on swiftshader without this warm-up
// WebGL warm-up: render one frame with every packet visible, so first-use shader/program setup happens at load, not
// on the first flow cue (MEASURED: a 2.4-2.6 s frame stall at c2s1 on swiftshader, gone with the GL pass disabled)
packets.forEach(p => { p.visible = true; p.position.set(0, 0, 0.05); }); renderer.compile(world, cam); renderer.render(world, cam);
packets.forEach(p => { p.visible = false; });
Object.values(cards).forEach(c => { cardBitmap(c); c.bm.forEach(b => g2.drawImage(b.cv, 0, 0, 1, 1)); }); g2.clearRect(0, 0, ov.width, ov.height);
resize(); show(0); Object.assign(view, focusFrame(S[0])); camTo = null;
requestAnimationFrame(tick);

// ---- test hooks (arch/check.cjs) -------------------------------------------------------------------------------
const nextFrame = () => new Promise(r => requestAnimationFrame(r));
window.__arch = {
  ready: false,                            // set once frames settle (below)
  stats() {
    const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { webgl: !!gl, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
             meshes: Object.keys(nodes).filter(id => nodes[id].mesh.parent === world), ortho: cam.isOrthographicCamera === true };
  },
  view: () => ({ ...view }),
  async measureFps(ms) {
    frames.length = 0; await new Promise(r => setTimeout(r, ms));
    const dt = frames.slice(1).map((t, k) => t - frames[k]).sort((a, b) => a - b);
    return dt.length ? 1000 / dt[Math.floor(dt.length / 2)] : 0;
  },
  // LaTeX cards: show the sentence that owns card `id` (paused), let the write-on finish, then count the glyph paths
  // drawn and the lit overlay pixels inside the card's screen rect
  async cardProbe(id) {
    const k = S.findIndex(s => s.card === id); if (k < 0) return { id, ok: false, why: 'no sentence' };
    setPlaying(false); load(k, 0, false); for (let f = 0; f < 70; f++) await nextFrame();
    const c = cards[id], [sx, sy] = toScreen(c.x - c.w / 2, c.y + c.h / 2), pw = c.w / view.upp, ph = c.h / view.upp;
    const x0 = Math.max(0, Math.round(sx * DPR)), y0 = Math.max(0, Math.round(sy * DPR)), w = Math.min(ov.width - x0, Math.round(pw * DPR)), h = Math.min(ov.height - y0, Math.round(ph * DPR));
    let lit = 0; if (w > 0 && h > 0) { const d = g2.getImageData(x0, y0, w, h).data; for (let p = 0; p < d.length; p += 4) if (d[p] + d[p + 1] + d[p + 2] > 380 && d[p + 3] > 200) lit++; }
    const vis = sx >= -1 && sy >= -1 && sx + pw <= W + 1 && sy + ph <= H + 1;
    return { id, paths: c.items.length, drawn: c.drawn, lit, inView: vis, tex: c.tex.length, engine: cardsDoc.engine };
  },
  cardIds: () => Object.keys(cards),
  async probeSync(id, sp) {
    speed = sp; $('#speed').value = String(sp);
    playing = true; playingAt = 0;
    const t0 = performance.now(); load(idx[id], 0, true);
    while (!playingAt && performance.now() - t0 < 4000) await nextFrame();
    await nextFrame(); await nextFrame();
    const out = { id, speed: sp, rate: audio.playbackRate, played: !!playingAt,
                  caption_ms: playingAt ? Math.abs(captionAt - playingAt) : 9999, focus_ms: playingAt ? Math.abs(focusFrameAt - playingAt) : 9999,
                  caption_ok: $('#cap').textContent === TXT(S[idx[id]]), focus_ok: focusIds.join() === (S[idx[id]].focus || []).join() };
    if (!out.caption_ok || !out.focus_ok || out.rate !== sp) out.caption_ms = 9999;
    setPlaying(false); return out;
  },
  jumpChapter: jump,
  // owner 12-14T04:51Z: language switch keeps the sentence and swaps audio + caption + chapter title + chapter list
  langSwitchKeeps() {
    const before = S[Math.min(5, S.length - 1)].id; load(idx[before], 0, false); const l0 = lang, other = l0 === 'en' ? 'zh' : 'en';
    const after = switchLang(other), s = S[idx[after]];
    const mid = { audio: audio.src.includes(`/audio/${AK(voice, other)}/`), cap: $('#cap').textContent === (other === 'zh' ? s.zh : s.text),
                  chap: $('#chap').textContent === (other === 'zh' ? s.ctitle_zh : s.ctitle), list: $('#chapters li').textContent.startsWith(other === 'zh' ? script.chapters[0].title_zh : script.chapters[0].title),
                  h1: $('#top h1').textContent === UI[other].title };
    const back = switchLang(l0);
    return { ok: after === before && back === before && Object.values(mid).every(Boolean) && lang === l0, before, after, back, ...mid };
  },
  captionToggle() { const a = $('#cap').hidden; $('#caps').click(); const b = $('#cap').hidden; $('#caps').click(); const c = $('#cap').hidden;
    const cs = getComputedStyle($('#cap')); return { ok: a === false && b === true && c === false && +cs.opacity === 1 && /rgba\(0, 0, 0, 0\.5\)/.test(cs.backgroundColor), bg: cs.backgroundColor }; },
  gearHas: () => ['#speed', '#lang', '#caps'].every(q => $('#gearmenu').contains($(q))) && !$('#voice'),
  oneVoice: () => ({ ok: LANGS.every(l => Object.keys(timing).filter(k => k === l || k.endsWith('-' + l) || (l === 'en' && !k.includes('-'))).length === 1), keys: Object.keys(timing), voice_of: VOICE_OF }),
};

// ready = the renderer has settled: 1.2 s of frames with no gap > 100 ms (cap 8 s).  MEASURED c16 swiftshader: ONE
// 2.3-2.6 s frame stall ~0.9 s after load even on an idle page (gone with the GL pass off) -- a one-time GL settle that a
// person sits through on the Start screen; the sync gate measures the steady state after it (as v1's warm-up probe).
{ const t0 = performance.now(); let last = t0, calm = t0;
  const f = t => { if (t - last > 100) calm = t; last = t;
    if (t - calm > 1200 || t - t0 > 8000) window.__arch.ready = true; else requestAnimationFrame(f); };
  requestAnimationFrame(f); }
