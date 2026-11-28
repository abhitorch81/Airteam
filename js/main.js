import { createScene } from './scene.js';
import * as D from './data.js';
import * as E from './engine.js';
import * as V from './voice.js';

const $ = (s) => document.querySelector(s);
const gsap = window.gsap; const ST = window.ScrollTrigger; gsap.registerPlugin(ST);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }, del: (k) => { try { localStorage.removeItem(k); } catch { /* noop */ } } };

let scene = null;
try { scene = createScene($('#gl')); } catch (e) { console.warn('WebGL unavailable', e); document.body.classList.add('no-webgl'); }

const S = { loc: store.get('aerly.loc', D.DEMO_CITIES[0]), data: null, plan: null, P: { ...E.defaultProfile, ...store.get('aerly.profile', {}) }, CH: { ...E.PRESETS.easy }, chat: [], mounted: false };
const numAnim = { aqi: 0 };

/* ---------- Profile form ---------- */
const OPTS = {
  commute: Object.entries(E.MODES).map(([k, v]) => [k, v.label]),
  heating: [['wood', 'Wood / dung cake'], ['coal', 'Coal / charcoal'], ['gas', 'Gas heater / boiler'], ['electric', 'Electric / heat pump'], ['none', 'No heating']],
  cooking: [['biomass', 'Wood / biomass stove'], ['gas', 'LPG / gas stove'], ['induction', 'Induction'], ['electric', 'Electric coil']],
};
function renderProfile() {
  const P = S.P; const sel = (k) => `<select data-k="${k}">${OPTS[k].map(([v, l]) => `<option value="${v}" ${P[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  $('#profileForm').innerHTML = `
    <div class="field"><span class="lab">Who's at home?</span><div class="pills">${E.PEOPLE.map(([k, l]) => `<button type="button" class="pill ${P.people.includes(k) ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div></div>
    <div class="field"><label>Daily commute</label>${sel('commute')}<br><br><label>One-way distance · <b id="kmv">${P.km}</b> km</label><input type="range" min="1" max="40" value="${P.km}" id="km"></div>
    <div class="field"><label>Home heating</label>${sel('heating')}<br><br><label>Cooking fuel</label>${sel('cooking')}</div>
    <div class="field"><span class="lab">At home</span>
      <label class="check"><input type="checkbox" id="pur" ${P.purifier ? 'checked' : ''}>I own an air purifier</label>
      <label class="check"><input type="checkbox" id="hood" ${P.hood ? 'checked' : ''}>Kitchen hood / exhaust fan</label></div>`;
  const pf = $('#profileForm');
  pf.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.p; S.P.people = S.P.people.includes(k) ? S.P.people.filter((x) => x !== k) : [...S.P.people, k]; b.classList.toggle('on'); profileChanged();
  }));
  pf.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => { S.P[s.dataset.k] = s.value; profileChanged(); }));
  $('#km').addEventListener('input', (e) => { S.P.km = +e.target.value; $('#kmv').textContent = S.P.km; profileChanged(); });
  $('#pur').addEventListener('change', (e) => { S.P.purifier = e.target.checked; profileChanged(); });
  $('#hood').addEventListener('change', (e) => { S.P.hood = e.target.checked; profileChanged(); });
}
let pcTimer; function profileChanged() { store.set('aerly.profile', S.P); clearTimeout(pcTimer); pcTimer = setTimeout(() => render(true), 120); }

/* ---------- Rendering ---------- */
const fh = E.fmtHour;
const colorOf = (aqi) => E.catFor(aqi).color;

function renderHero() {
  const d = S.data; const n = d.now; const cat = E.catFor(n.aqi); const root = document.documentElement.style;
  root.setProperty('--aqi', cat.color);
  $('#locName').textContent = `${S.loc.name}${S.loc.country ? ', ' + S.loc.country : ''}`;
  $('#srcBadge').textContent = d.source === 'live' ? '● live data' : 'demo data (offline)';
  $('#aqiCat').textContent = cat.name;
  gsap.to(numAnim, { aqi: n.aqi, duration: 1.6, ease: 'power3.out', onUpdate: () => { $('#aqiNum').textContent = Math.round(numAnim.aqi); } });
  $('#aqiSummary').textContent = S.plan.headline;
  const chips = [`<span class="chip"><b>PM2.5</b> ${Math.round(n.pm25)} µg/m³</span>`, `<span class="chip"><b>PM10</b> ${Math.round(n.pm10 ?? 0)}</span>`, `<span class="chip"><b>NO₂</b> ${Math.round(n.no2 ?? 0)}</span>`, `<span class="chip"><b>O₃</b> ${Math.round(n.o3 ?? 0)}</span>`];
  if (n.temp != null) chips.push(`<span class="chip">🌡 ${Math.round(n.temp)}°C</span>`, `<span class="chip">💨 ${Math.round(n.wind)} km/h</span>`);
  if (n.wind != null && n.wind < 8 && n.temp < 12 && n.aqi > 100) chips.push('<span class="chip warn">⚠ Cold + calm air = smog trapped near the ground</span>');
  $('#pollutants').innerHTML = chips.join('');
  $('#demoChips').innerHTML = D.DEMO_CITIES.map((c, i) => `<button data-i="${i}">${c.name}</button>`).join('');
  $('#demoChips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => loadLocation(D.DEMO_CITIES[+b.dataset.i])));
}

function renderChart() {
  const s = E.series(S.data); const best = S.plan.best; const max = Math.max(60, ...s.map((x) => x.pm25));
  $('#chart').innerHTML = s.map((x, i) => `<div class="bar ${i === best.i || i === best.i + 1 ? 'best' : ''} ${i === 0 ? 'now' : ''}" style="--h:${(x.pm25 / max) * 100}%;--c:${colorOf(x.aqi)}" title="${fh(x.hod)} · PM2.5 ${x.pm25.toFixed(0)} µg/m³ · AQI ${x.aqi}"><i></i><span>${i % 3 === 0 ? fh(x.hod) : ''}</span></div>`).join('');
  $('#chartMeta').textContent = `Cleanest: ${S.plan.bestTxt} · worst: ${fh(S.plan.worst.from)}–${fh(S.plan.worst.to)}`;
  gsap.from('#chart .bar i', { scaleY: 0, duration: 0.9, stagger: 0.025, ease: 'power3.out' });
}

function renderPlan(animate) {
  const pl = S.plan;
  $('#planLede').textContent = pl.headline;
  $('#timeline').innerHTML = pl.slots.map((x) => `
    <article class="slot" style="--c:${x.cat.color}">
      <div class="slot-top"><div><h3>${x.label}</h3><span class="rng">${x.range}</span></div><span class="icon">${x.icon}</span></div>
      <div class="lvl"><i></i>AQI ~${x.aqi} · ${x.cat.name}</div>
      <ul>${x.actions.map((a) => `<li>${a}</li>`).join('')}</ul>
      <div class="gain">Full plan cuts exposure in this block by ~${Math.round(x.gain * 100)}%</div>
    </article>`).join('');
  if (animate) gsap.from('.slot', { y: 24, opacity: 0, stagger: 0.08, duration: 0.6, ease: 'power2.out' });
}

function renderHacks(animate) {
  $('#hackGrid').innerHTML = E.hacks(S.P).map((h) => `
    <article class="card"><div class="ic">${h.icon}</div><h3>${h.title}</h3><p>${h.desc}</p>
      <div class="gainl">${h.gain}</div>
      <div class="meta"><span class="tag">${h.tag}</span><span class="tag">Effort: ${h.effort}</span><span class="tag">Cost: ${h.cost}</span>
      <span class="dots" title="Impact">${[1, 2, 3].map((n) => `<i class="${n <= h.impact ? 'f' : ''}"></i>`).join('')}</span></div></article>`).join('');
  $('#swapGrid').innerHTML = E.swaps(S.P).map((h) => `
    <article class="card"><div class="ic">${h.icon}</div><h3>${h.title}</h3><p>${h.desc}</p>
      ${h.co2 ? `<div class="co2b">−${h.co2} kg CO₂/yr</div>` : ''}<div class="gainl">${h.pm}</div><p class="muted">${h.how}</p></article>`).join('');
  if (animate) gsap.from('.card', { y: 20, opacity: 0, stagger: 0.04, duration: 0.5, ease: 'power2.out' });
}

const TOGGLES = [
  { k: 'windows', e: '🪟', t: 'Seal up, air out once', d: 'Windows shut except the cleanest hour' },
  { k: 'purifier', e: '🌀', t: 'Run a HEPA / DIY filter', d: 'Purifier or Corsi-Rosenthal box' },
  { k: 'mask', e: '😷', t: 'N95 outdoors & commute', d: 'Well-fitted respirator' },
  { k: 'shift', e: '⏱️', t: 'Move outdoor time to the dip', d: 'Exercise / play in the cleanest hour' },
  { k: 'swap', e: '🚇', t: 'Take the metro', d: 'Replace your commute mode' },
  { k: 'cook', e: '🍳', t: 'Cook cleaner', d: 'Lid + hood, induction/LPG' },
  { k: 'noburn', e: '🔥', t: 'No indoor burning', d: 'Skip wood, coal, incense' },
];
function renderToggles() {
  const na = (k) => (k === 'swap' && ['metro', 'wfh'].includes(S.P.commute)) || (k === 'noburn' && !['wood', 'coal'].includes(S.P.heating));
  $('#presets').innerHTML = [['none', 'Do nothing'], ['easy', 'Easy wins'], ['full', 'Full plan']].map(([k, l]) => `<button class="pill" data-pre="${k}">${l}</button>`).join('');
  $('#toggles').innerHTML = TOGGLES.map((t) => `<button type="button" class="tg ${S.CH[t.k] ? 'on' : ''} ${na(t.k) ? 'na' : ''}" data-k="${t.k}"><span class="e">${t.e}</span><span><b>${t.t}</b><small>${na(t.k) ? 'Not applicable to your setup' : t.d}</small></span><span class="sw"></span></button>`).join('');
  $('#toggles').querySelectorAll('.tg').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.k; S.CH[k] = S.CH[k] ? 0 : 1; b.classList.toggle('on'); renderImpact(); }));
  $('#presets').querySelectorAll('.pill').forEach((b) => b.addEventListener('click', () => { S.CH = { ...E.PRESETS[b.dataset.pre] }; renderToggles(); renderImpact(); }));
}

const tweenNum = (el, v, dec = 0, suffix = '') => { const o = { v: parseFloat(el.dataset.v || 0) }; gsap.to(o, { v, duration: 0.9, ease: 'power2.out', onUpdate: () => { el.textContent = o.v.toFixed(dec) + suffix; el.dataset.v = o.v; } }); };
function renderImpact() {
  const base = E.simulate(S.data, S.P, {}); const cur = E.simulate(S.data, S.P, S.CH);
  const red = Math.max(0, 1 - cur.avg / base.avg);
  tweenNum($('#mBase'), base.avg); tweenNum($('#mNow'), cur.avg); tweenNum($('#mRed'), red * 100, 0, '%');
  const bc = colorOf(E.aqiFromPm25(base.avg)); const nc = colorOf(E.aqiFromPm25(cur.avg));
  $('#barBase').style.setProperty('--c', bc); $('#barNow').style.setProperty('--c', nc);
  gsap.to('#barBase', { scaleX: 1, duration: 0.8 }); gsap.to('#barNow', { scaleX: Math.max(0.03, cur.avg / base.avg), duration: 0.9, ease: 'power3.out' });
  const tot = cur.avg || 1;
  $('#stack').innerHTML = ['home', 'commute', 'outdoor'].map((k, i) => `<i class="c${i + 1}" style="width:${(cur.parts[k] / tot) * 100}%" title="${k}: ${cur.parts[k].toFixed(0)} µg/m³"></i>`).join('');
  const c = E.cigs(cur.avg); const cb = E.cigs(base.avg);
  const n = Math.min(14, Math.ceil(c));
  $('#cigRow').innerHTML = Array.from({ length: n }, (_, i) => `<div class="cg" style="width:${i === n - 1 && c % 1 ? Math.max(8, (c % 1) * 34) : 34}px"></div>`).join('');
  gsap.from('#cigRow .cg', { scaleX: 0, transformOrigin: 'left', stagger: 0.04, duration: 0.35 });
  $('#cigTxt').innerHTML = `≈ <b>${c.toFixed(1)}</b> cigarettes/day of particle load <span class="muted">(vs ${cb.toFixed(1)} on a typical day)</span>`;
  const co2 = Math.round(E.co2Saved(S.P));
  $('#co2Txt').textContent = S.CH.swap && co2 ? `🌍 Your commute swap also saves ≈ ${co2} kg CO₂ per year.` : co2 ? `🌍 Switching your commute would also save ≈ ${co2} kg CO₂/yr.` : '';
  scene?.setProtection(red * 1.1, cur.avg / base.avg);
}

function render(animate) {
  S.plan = E.buildPlan(S.data, S.P);
  renderHero(); renderChart(); renderPlan(animate); renderHacks(animate); renderToggles(); renderImpact();
  scene?.setAQI(S.data.now.aqi, !S.mounted);
  S.mounted = true; ST.refresh();
}

/* ---------- Location ---------- */
async function loadLocation(loc) {
  S.loc = loc; store.set('aerly.loc', loc);
  gsap.to('#aqiNum', { opacity: 0.35, duration: 0.2 });
  S.data = await D.fetchAir(loc);
  gsap.to('#aqiNum', { opacity: 1, duration: 0.4 });
  render(true);
  greetChat();
}
let tmr;
$('#locInput').addEventListener('input', (e) => {
  clearTimeout(tmr); const q = e.target.value.trim(); const ul = $('#locResults');
  if (q.length < 2) { ul.hidden = true; return; }
  tmr = setTimeout(async () => {
    try {
      const r = await D.geocode(q); ul.innerHTML = r.map((x, i) => `<li data-i="${i}">${x.name} <small>${[x.admin, x.country].filter(Boolean).join(', ')}</small></li>`).join('') || '<li>No match</li>'; ul.hidden = false;
      ul.querySelectorAll('li[data-i]').forEach((li) => li.addEventListener('click', () => { ul.hidden = true; $('#locInput').value = ''; loadLocation(r[+li.dataset.i]); }));
    } catch { ul.innerHTML = '<li>Search needs an internet connection</li>'; ul.hidden = false; }
  }, 300);
});
$('#locForm').addEventListener('submit', (e) => { e.preventDefault(); $('#locResults li[data-i]')?.click(); });
document.addEventListener('click', (e) => { if (!e.target.closest('.loc')) $('#locResults').hidden = true; });
$('#locateBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((p) => loadLocation({ name: 'Your location', country: '', lat: p.coords.latitude, lon: p.coords.longitude }), () => alert('Location permission denied — search for your city instead.'), { timeout: 8000 });
});

/* ---------- Chat ---------- */
const chatEl = $('#chat'); let chatOpen = false;
function toggleChat(open) {
  chatOpen = open ?? !chatOpen; chatEl.setAttribute('aria-hidden', String(!chatOpen));
  gsap.to(chatEl, { xPercent: chatOpen ? -105 : 0, duration: 0.55, ease: 'power3.out' });
  gsap.to('#fab', { scale: chatOpen ? 0 : 1, duration: 0.3 });
  if (chatOpen) setTimeout(() => $('#chatInput').focus(), 400);
}
gsap.set(chatEl, { xPercent: 0 });
$('#fab').addEventListener('click', () => toggleChat(true)); $('#openChat').addEventListener('click', () => toggleChat(true)); $('#closeChat').addEventListener('click', () => toggleChat(false));
function say(role, html) {
  const m = document.createElement('div'); m.className = `msg ${role}`; m.innerHTML = html; $('#chatLog').appendChild(m);
  gsap.from(m, { y: 12, opacity: 0, duration: 0.35 }); $('#chatLog').scrollTop = 1e6; return m;
}
function greetChat() {
  if (!S.data) return; $('#chatLog').innerHTML = '';
  say('bot', `Hi! It’s <b>AQI ${S.data.now.aqi}</b> in ${S.loc.name}. ${S.plan.headline}<br>Ask me anything or tap a question.`);
  $('#chatChips').innerHTML = ['What should I do today?', 'Do masks really help?', 'Best time to ventilate?', 'Is it safe for my kids to play outside?', 'How much does this reduce my exposure?'].map((q) => `<button>${q}</button>`).join('');
  $('#chatChips').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => ask(b.textContent)));
}
const ctx = () => ({ data: S.data, profile: S.P, plan: S.plan, loc: S.loc });
async function ask(q) {
  if (!q.trim() || !S.data) return;
  const me = say('me', ''); me.textContent = q; $('#chatInput').value = '';
  const key = store.get('aerly.key', ''); const typing = say('bot typing', 'Thinking…');
  let html;
  if (key) {
    try { html = E.mdToHtml(await E.askClaude(q, ctx(), S.chat.slice(-8), key)); S.chat.push({ role: 'user', content: q }, { role: 'assistant', content: html.replace(/<[^>]+>/g, ' ') }); }
    catch (e) { html = `<i>Claude request failed (${e.message}) — falling back to the local engine.</i><br>` + E.answer(q, ctx()); }
  } else { await new Promise((r) => setTimeout(r, 450)); html = E.answer(q, ctx()); }
  typing.remove(); say('bot', html);
  if (speakOn) V.speak(html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/µg\/m³/g, 'micrograms per cubic metre'));
}
let speakOn = store.get('aerly.speak', false);
function speakUI() { const b = $('#speakBtn'); b.textContent = speakOn ? '🔊' : '🔇'; b.setAttribute('aria-pressed', String(speakOn)); }
speakUI();
$('#speakBtn').addEventListener('click', () => { speakOn = !speakOn; store.set('aerly.speak', speakOn); if (!speakOn) V.stop(); else V.speak('Voice replies are on.'); speakUI(); });
let rec = null;
$('#micBtn').addEventListener('click', () => {
  if (rec) { rec.stop(); return; }
  speakOn = true; speakUI();
  rec = V.listen((t) => ask(t), () => { rec = null; $('#micBtn').classList.remove('on'); });
  if (rec) $('#micBtn').classList.add('on'); else say('bot', 'Voice input isn’t supported in this browser — try Chrome or Edge.');
});

/* ---------- 3D Home Air Lab ---------- */
let lab = null; let labOpen = false; let LS = null;
const LAB_TOGGLES = [
  { k: 'sealed', e: '🪟', t: 'Seal up windows', d: 'Shut at peak hours, seal gaps' },
  { k: 'purifier', e: '🌀', t: 'Bedroom HEPA / DIY filter', d: 'Door closed, run 30 min before bed' },
  { k: 'clean', e: '🍳', t: 'Cook cleaner', d: 'Lid + hood, induction / clean LPG' },
  { k: 'noburn', e: '🔥', t: 'No indoor burning', d: 'Electric heater instead of wood/coal' },
];
const labState = () => ({ out: LS.out, sealed: LS.sealed, purifier: LS.purifier, clean: LS.clean, noburn: LS.noburn, cookType: ['biomass', 'gas'].includes(S.P.cooking) ? S.P.cooking : 'none', burnPossible: ['wood', 'coal'].includes(S.P.heating) });
function labRender() {
  const st = labState(); const r = lab.apply(st);
  const mk = (l, v) => { const c = E.catFor(E.aqiFromPm25(v)); return `<div class="read"><small>${l}</small><b style="color:${c.color}">${Math.round(v)}</b><span>AQI ~${E.aqiFromPm25(v)}</span></div>`; };
  $('#labReads').innerHTML = mk('Outside', r.out) + mk('Living', r.living) + mk('Bedroom', r.bed);
  $('#outV').textContent = Math.round(LS.out);
  $('#labToggles').innerHTML = LAB_TOGGLES.map((t) => { const na = (t.k === 'noburn' && !st.burnPossible) || (t.k === 'clean' && st.cookType === 'none'); return `<button type="button" class="tg ${LS[t.k] ? 'on' : ''} ${na ? 'na' : ''}" data-k="${t.k}"><span class="e">${t.e}</span><span><b>${t.t}</b><small>${na ? 'Not applicable to your setup' : t.d}</small></span><span class="sw"></span></button>`; }).join('');
  $('#labToggles').querySelectorAll('.tg').forEach((b) => b.addEventListener('click', () => { LS[b.dataset.k] = !LS[b.dataset.k]; labRender(); }));
}
function labHot(key) {
  const h = lab.HOT[key]; const on = LS[h.toggle];
  $('#hotCard').innerHTML = `<h3>${h.title}</h3><p>${h.body}</p><button class="btn sm ${on ? 'ghost' : 'primary'}" id="hotBtn">${on ? '✓ Applied — undo' : h.cta}</button>`;
  $('#hotBtn').addEventListener('click', () => { LS[h.toggle] = !LS[h.toggle]; labRender(); labHot(key); });
}
async function openLab() {
  if (labOpen) return; labOpen = true; toggleChat(false);
  $('#lab').hidden = false; document.body.classList.add('lab-open'); scene?.setPaused(true);
  if (!lab) {
    const m = await import('./lab.js'); lab = m.createLab($('#labGL'), $('#labTags'), { onSelect: labHot }); lab.HOT = m.HOT;
    LS = { out: S.data.now.pm25, sealed: !!S.CH.windows, purifier: !!S.CH.purifier, clean: !!S.CH.cook, noburn: !!S.CH.noburn };
  } else LS.out = S.data.now.pm25;
  $('#outR').value = LS.out; labRender(); labHot('window');
  gsap.from('.lab-panel', { x: 60, opacity: 0, duration: 0.7, ease: 'power3.out' });
  lab.open();
}
function closeLab() {
  if (!labOpen) return; labOpen = false; lab?.close(); $('#lab').hidden = true; document.body.classList.remove('lab-open'); scene?.setPaused(false);
}
$('#labTab').addEventListener('click', () => (labOpen ? closeLab() : openLab())); $('#labBtn').addEventListener('click', openLab); $('#labClose').addEventListener('click', closeLab);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLab(); });
$('#outR').addEventListener('input', (e) => { LS.out = +e.target.value; labRender(); });
$('#outLive').addEventListener('click', () => { LS.out = S.data.now.pm25; $('#outR').value = LS.out; labRender(); });
document.querySelector('.brand').addEventListener('click', closeLab);

/* ---------- Narrated tour ---------- */
let touring = false; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function endTour() { touring = false; V.stop(); $('#tourBar').hidden = true; }
const goTo = (sel) => (sel ? $(sel).scrollIntoView({ behavior: 'smooth', block: 'start' }) : window.scrollTo({ top: 0, behavior: 'smooth' }));
async function runTour() {
  if (touring) return endTour();
  if (!V.supported) return alert('Speech isn’t supported in this browser.');
  toggleChat(false); touring = true; $('#tourBar').hidden = false;
  const n = S.data.now; const p = S.plan; const cat = E.catFor(n.aqi).name.toLowerCase();
  const full = E.simulate(S.data, S.P, E.PRESETS.full); const base = p.base;
  const pct = Math.round((1 - full.avg / base.avg) * 100);
  const steps = [
    { sel: null, text: `Welcome to Aerly, your assistant for breathing smarter through smog season. Right now in ${S.loc.name}, the air quality index is ${n.aqi}, which is ${cat}. ${p.headline}` },
    { sel: '#hero .chart-card', text: `This chart shows the next twenty-four hours of fine particle pollution. The outlined bars are the cleanest two hours, ${p.bestTxt}. That is your window to open the windows, run errands and let the kids play.` },
    { sel: '#profile', text: 'Tell Aerly who is at home, how you commute, and how you heat and cook. The whole plan reshapes itself around your family, instantly.' },
    { sel: '#plan', text: `Here is your day, broken into morning, midday, evening and night. Each block says what to do and how much exposure the full plan removes. The evening is usually the worst, when traffic, cooking and heating pile up.` },
    { sel: '#hacks', text: 'Indoor air hacks, ranked for your home. From sealing leaks to building a DIY filter box for about sixty dollars, each one shows its effort, cost and impact.' },
    { sel: '#swaps', text: 'Sustainable swaps cut smog and carbon together, like taking the metro, replacing wood or coal heating, and switching to cleaner cooking.' },
    { sel: '#impact', pre: () => { S.CH = { ...E.PRESETS.full }; renderToggles(); renderImpact(); }, text: `And here is the direct impact. Flip on every protection and watch the dome clear. For this household, daily exposure drops from ${Math.round(base.avg)} to ${Math.round(full.avg)} micrograms per cubic metre. That is ${pct} percent lower. It is an estimate, not medical advice.` },
    { sel: '#impact', pre: () => toggleChat(true), text: 'Finally, ask the assistant anything, by typing or by voice. Aerly will answer using your live air data. Breathe easier.' },
  ];
  for (const st of steps) {
    if (!touring) break;
    goTo(st.sel); st.pre?.(); $('#tourCap').textContent = st.text;
    await sleep(900); if (!touring) break;
    await V.speak(st.text); if (!touring) break;
    await sleep(700);
  }
  endTour();
}
$('#tourBtn').addEventListener('click', runTour); $('#tourStop').addEventListener('click', endTour);
$('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); ask($('#chatInput').value); });
function badge() { $('#engineBadge').textContent = store.get('aerly.key', '') ? 'Powered by Claude (your key)' : 'Local reasoning engine'; }
$('#keyBtn').addEventListener('click', () => { const b = $('#keyBox'); b.hidden = !b.hidden; });
$('#keySave').addEventListener('click', () => { const v = $('#keyInput').value.trim(); if (v) { store.set('aerly.key', v); $('#keyInput').value = ''; $('#keyBox').hidden = true; badge(); } });
$('#keyClear').addEventListener('click', () => { store.del('aerly.key'); $('#keyBox').hidden = true; badge(); });
badge();

/* ---------- Brief ---------- */
$('#briefBtn').addEventListener('click', async () => {
  const p = S.plan; const n = S.data.now;
  const txt = `🌫️ Neighbourhood air brief — ${S.loc.name}\nAQI ${n.aqi} (${E.catFor(n.aqi).name}), PM2.5 ${Math.round(n.pm25)} µg/m³\nCleanest window: ${p.bestTxt} · Worst: ${fh(p.worst.from)}–${fh(p.worst.to)}\n\nToday:\n• Kids/elders: indoors at peak hours, outdoor play in the clean window only\n• Windows shut except the clean hour; run a filter\n• No burning of wood, coal, waste or incense\n• Engines off at school gates\n• Check on neighbours who are elderly or have lung conditions\n\nExpected effect of the full plan: ~${Math.round((1 - p.full.avg / p.base.avg) * 100)}% lower personal exposure (estimate).`;
  try { await navigator.clipboard.writeText(txt); } catch { prompt('Copy your brief:', txt); }
  const b = $('#briefBtn'); const o = b.textContent; b.textContent = '✓ Copied — paste in your group chat'; setTimeout(() => { b.textContent = o; }, 2200);
});

/* ---------- Motion ---------- */
function intro() {
  const tl = gsap.timeline();
  tl.to('#loader', { opacity: 0, duration: 0.7, onComplete: () => $('#loader').remove() })
    .from('.top', { y: -40, opacity: 0, duration: 0.7 }, '-=.3')
    .from('.hero-main > *', { y: 36, opacity: 0, stagger: 0.09, duration: 0.8, ease: 'power3.out' }, '-=.3')
    .from('.chart-card', { y: 50, opacity: 0, duration: 0.9, ease: 'power3.out' }, '-=.5')
    .from('#fab', { scale: 0, duration: 0.5, ease: 'back.out(2)' }, '-=.3');
}
function scrollMotion() {
  if (scene) {
    const c = scene.cam;
    gsap.timeline({ scrollTrigger: { trigger: 'main', start: 'top top', end: 'bottom bottom', scrub: 1.2 } })
      .to(c, { px: -16, py: 11, pz: 40, tx: -4, ty: 15, tz: -70, ease: 'none', duration: 1 })
      .to(c, { px: 4, py: 9, pz: 36, tx: 4, ty: 8, tz: -20, ease: 'none', duration: 1 })
      .to(c, { px: 12, py: 6.5, pz: 38, tx: 5, ty: 4, tz: 18, ease: 'none', duration: 1.3 });
  }
  ST.batch('.reveal', { start: 'top 88%', once: true, onEnter: (els) => gsap.from(els, { y: 50, opacity: 0, duration: 0.9, stagger: 0.12, ease: 'power3.out', clearProps: 'all' }) });
  gsap.utils.toArray('.sec-head').forEach((h) => gsap.from(h.children, { scrollTrigger: { trigger: h, start: 'top 85%', once: true }, y: 30, opacity: 0, stagger: 0.1, duration: 0.8 }));
  ST.batch('.slot,.card', { start: 'top 92%', once: true, onEnter: (els) => gsap.from(els, { y: 40, opacity: 0, stagger: 0.07, duration: 0.7, ease: 'power2.out', clearProps: 'all' }) });
}

/* ---------- Boot ---------- */
renderProfile();
loadLocation(S.loc).then(() => { intro(); scrollMotion(); });
