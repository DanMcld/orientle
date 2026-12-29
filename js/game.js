(function () {
  const O = Orientle;
  const $ = id => document.getElementById(id);
  const MIN_KM = 10, MAX_GUESS = Math.round(O.MAX_KM);
  const KM_PER_MI = 1.609344;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  let data, byId, game, viewer, mapMode = 'globe', token = 0, shownInfo = null, counting = 0;
  let brg = 0, km = 1000;
  let unit = store.get('orientle-unit') || 'km';

  const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
  const dayNumber = (date, launch) => Math.round((Date.parse(date) - Date.parse(launch)) / 864e5) + 1;

  function rng(seedText) {
    let h = 1779033703;
    for (const c of seedText) h = Math.imul(h ^ c.charCodeAt(0), 3432918353);
    return () => {
      h = (h + 0x6D2B79F5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Choose the start photos and destinations for a game.
  function plan(seed) {
    const r = rng(seed), s = data.settings;
    const active = data.locations.filter(l => l.enabled !== false);
    const starts = shuffle(active.filter(l => l.photo || l.photoUrl), r);
    const n = Math.min(s.rounds || 5, starts.length);
    const used = new Set(starts.slice(0, n).map(l => l.id));
    const pool = shuffle(active, r);
    const rounds = starts.slice(0, n).map(start => {
      const far = l => l.id !== start.id && O.distance(start, l) >= (s.minDistanceKm || 0);
      const target = pool.find(l => far(l) && !used.has(l.id)) || pool.find(far);
      used.add(target.id);
      return { start: start.id, target: target.id };
    });
    return { rounds, spares: starts.slice(n).map(l => l.id) };
  }

  const fmtKm = v => unit === 'mi' ? Math.round(v / KM_PER_MI).toLocaleString('en-GB') + ' mi' : Math.round(v).toLocaleString('en-GB') + ' km';
  const score = errKm => errKm <= 25 ? 5000 : Math.round(5000 * Math.exp(-(errKm - 25) / 2000));
  const squares = pts => { const g = Math.round(pts / 1000); return '🟩'.repeat(g) + '⬜'.repeat(5 - g); };
  const total = () => game.results.reduce((a, r) => a + r.score, 0);
  const hintsUsed = () => game.results.filter(r => r.hint).length;
  const points = n => `${n.toLocaleString('en-GB')} ${n === 1 ? 'point' : 'points'}`;
  // Reveal animation timings in seconds: [guess start, guess end, actual start, actual end].
  const TIMES = [0.3, 0.6, 0.9, 1.2];
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function show(id) {
    ['intro', 'play', 'result', 'final'].forEach(s => $(s).hidden = s !== id);
    if (id !== 'result') { counting++; ResultMap.stop(); window.Globe3D?.stop(); }
  }

  /* ---------- inputs ---------- */
  function setBearing(v, from) {
    brg = ((Math.round(v) % 360) + 360) % 360;
    $('needle').setAttribute('transform', `rotate(${brg} 100 100)`);
    $('dial').setAttribute('aria-valuenow', brg);
    $('dial').setAttribute('aria-valuetext', `${brg} degrees, ${O.cardinal(brg)}`);
    $('cardinal').textContent = O.cardinal(brg);
    if (from !== 'number') $('bearing').value = brg;
    if (from !== 'slider') $('bearingSlider').value = brg;
  }
  // The distance slider is logarithmic, so short hops are as easy to set as long ones.
  const toSlider = v => Math.round(1000 * Math.log(v / MIN_KM) / Math.log(MAX_GUESS / MIN_KM));
  const fromSlider = p => { const v = MIN_KM * (MAX_GUESS / MIN_KM) ** (p / 1000); const step = v < 200 ? 5 : v < 2000 ? 25 : 100; return Math.min(MAX_GUESS, Math.round(v / step) * step); };
  function setDistance(v, from) {
    km = Math.max(MIN_KM, Math.min(MAX_GUESS, v));
    if (from !== 'number') $('distance').value = Math.round(unit === 'mi' ? km / KM_PER_MI : km);
    if (from !== 'slider') $('distanceSlider').value = toSlider(km);
  }
  function setUnit(u) {
    unit = u; store.set('orientle-unit', u);
    document.querySelectorAll('[data-unit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === u));
    setDistance(km);
    if (!$('result').hidden) fillText();
    if (!$('final').hidden) showFinal();
  }

  function buildDial() {
    const ticks = $('ticks');
    for (let a = 0; a < 360; a += 15) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const long = a % 45 === 0;
      Object.entries({ x1: 100, y1: 8, x2: 100, y2: long ? 18 : 13, transform: `rotate(${a} 100 100)` }).forEach(([k, v]) => l.setAttribute(k, v));
      ticks.appendChild(l);
    }
    const dial = $('dial');
    const point = e => {
      const r = dial.getBoundingClientRect();
      setBearing(Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) * 180 / Math.PI);
    };
    dial.addEventListener('pointerdown', e => { dial.setPointerCapture(e.pointerId); point(e); });
    dial.addEventListener('pointermove', e => { if (dial.hasPointerCapture(e.pointerId)) point(e); });
    dial.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 15, PageDown: -15 }[e.key];
      if (step) { e.preventDefault(); setBearing(brg + step); }
    });
  }

  /* ---------- flow ---------- */
  function save() { if (game.daily) store.set('orientle-day-' + game.date, game); }

  async function startGame(daily) {
    const date = today();
    const saved = daily && store.get('orientle-day-' + date);
    const valid = saved && saved.rounds.every(r => byId.has(r.start) && byId.has(r.target));
    game = valid ? saved : Object.assign(plan(daily ? 'orientle-' + date : String(Math.random())),
      { daily, date, number: dayNumber(date, data.settings.launchDate), results: [] });
    if (!game.rounds.length) { $('introError').textContent = 'No locations with photos are enabled.'; return; }
    save();
    const done = game.results.length;
    if (done >= game.rounds.length) showFinal(); else showRound();
  }

  async function showRound() {
    const mine = ++token;
    const i = game.results.length, round = game.rounds[i];
    const start = byId.get(round.start), target = byId.get(round.target);
    show('play');
    $('progress').textContent = `Round ${i + 1} of ${game.rounds.length} · ${points(total())}`;
    shownInfo = null;
    $('startName').classList.remove('fresh');
    showHint(!!round.hint, start);
    $('targetName').textContent = `${target.name}, ${target.country}`;
    $('credit').textContent = '';
    $('submit').disabled = true;
    setBearing(0); setDistance(1000);
    if (viewer) { viewer.destroy(); viewer = null; }
    const el = document.createElement('div');
    el.className = 'viewer';
    el.textContent = 'Loading photosphere…';
    $('pano').replaceChildren(el);
    window.scrollTo(0, 0);
    try {
      const shown = await O.showPano(el, start);
      if (mine !== token) { shown.viewer.destroy(); return; }
      viewer = shown.viewer;
      shownInfo = shown.info;
      credit(!!round.hint);
      $('submit').disabled = false;
    } catch (err) {
      if (mine !== token) return;
      console.warn(start.name, err);
      el.textContent = `This photo could not be loaded (${err.message}). `;
      const retry = button('Try again', showRound);
      el.append(retry);
      // Swap in a spare start so one broken file doesn't end the game.
      if (game.spares.length) el.append(button('Use a different place', () => {
        round.start = game.spares.shift(); save(); showRound();
      }));
    }
  }
  function button(text, fn) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; return b; }
  // The starting place stays secret unless the player asks for it.
  function showHint(used, start) {
    $('startName').textContent = used ? [start.name, start.country].filter(Boolean).join(', ') : 'a mystery location';
    $('hint').hidden = used;
    credit(used);
  }
  function useHint() {
    const round = game.rounds[game.results.length];
    round.hint = true;
    save();
    showHint(true, byId.get(round.start));
    $('startName').classList.add('fresh');
  }
  function credit(revealed) {
    const c = $('credit');
    c.textContent = '';
    if (!shownInfo) return;
    c.textContent = `Photo: ${shownInfo.credit}${shownInfo.license ? ' · ' + shownInfo.license : ''}`;
    // The source link names the place, so it only appears once the hint is used.
    if (shownInfo.page && revealed) {
      const a = document.createElement('a');
      a.href = shownInfo.page; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'source';
      c.append(' · ', a);
    }
  }

  function submit() {
    const round = game.rounds[game.results.length];
    const start = byId.get(round.start), target = byId.get(round.target);
    const err = O.distance(O.destination(start, brg, km), target);
    game.results.push({ brg, km, err, score: score(err), hint: !!round.hint });
    save();
    mapMode = window.Globe3D ? 'globe' : 'compass';
    show('result');
    fillText();
    reveal(true);
    window.scrollTo(0, 0);
  }

  function current() {
    const i = game.results.length - 1;
    return { r: game.results[i], start: byId.get(game.rounds[i].start), target: byId.get(game.rounds[i].target) };
  }
  function fillText() {
    const { r, start, target } = current();
    const tb = O.bearing(start, target), td = O.distance(start, target);
    const off = Math.abs(((r.brg - tb + 540) % 360) - 180);
    $('resultSub').textContent = `You landed ${fmtKm(r.err)} from ${target.name}.`;
    $('rStart').textContent = start.name;
    $('rTarget').textContent = target.name;
    $('gDir').textContent = `${r.brg}° ${O.cardinal(r.brg)}`;
    $('aDir').textContent = `${Math.round(tb) % 360}° ${O.cardinal(tb)}`;
    $('gDist').textContent = fmtKm(r.km);
    $('aDist').textContent = fmtKm(td);
    $('diffDir').textContent = `${Math.round(off)}° out`;
    $('diffDist').textContent = `${fmtKm(Math.abs(r.km - td))} ${r.km > td ? 'too far' : 'short'}`;
    $('next').textContent = game.results.length < game.rounds.length ? 'Next round' : 'See final score';
  }
  // Play (or redraw) the reveal: map, score count-up, then the answers.
  function reveal(animate) {
    animate = animate && !reducedMotion();
    const { r } = current();
    const section = $('result');
    section.classList.remove('animate');
    void section.offsetWidth; // restart CSS animations
    section.classList.toggle('animate', animate);
    drawMap(animate);
    const mine = ++counting, began = performance.now();
    (function count() {
      if (mine !== counting) return;
      const t = animate ? Math.max(0, Math.min(1, ((performance.now() - began) / 1000 - TIMES[3]) / 0.3)) : 1;
      $('resultTitle').textContent = points(Math.round(r.score * (1 - (1 - t) ** 3)));
      $('meterFill').style.width = `${r.score / 50 * (1 - (1 - t) ** 3)}%`;
      if (t < 1) requestAnimationFrame(count);
    })();
  }
  async function drawMap(animate) {
    const { r, start, target } = current();
    const args = { start, target, brg: r.brg, km: r.km, times: TIMES, animate };
    document.querySelectorAll('[data-map]').forEach(b => b.setAttribute('aria-pressed', b.dataset.map === mapMode));
    $('globe').hidden = mapMode !== 'globe';
    $('map').toggleAttribute('hidden', mapMode !== 'compass');
    $('mapNote').textContent = mapMode === 'compass'
      ? 'North is up. Directions and distances from the start are true on this map.'
      : matchMedia('(pointer: coarse)').matches
        ? 'Drag to spin. Use two fingers to zoom or move.'
        : 'Drag to spin, scroll to zoom, right-drag to move.';
    if (mapMode === 'compass') { window.Globe3D?.stop(); ResultMap.draw($('map'), args); return; }
    ResultMap.stop();
    try { await window.Globe3D.show($('globe'), args); }
    catch (e) {
      // No 3D graphics available: use the flat map.
      console.warn(e);
      mapMode = 'compass';
      drawMap(animate);
    }
  }

  function shareText() {
    const lines = game.results.map((r, i) => `${i + 1}. ${squares(r.score)} ${r.score.toLocaleString('en-GB')}${r.hint ? ' 💡' : ''}`);
    const head = game.daily ? `Orientle #${game.number} 🧭` : 'Orientle (practice) 🧭';
    return [head, ...lines,
      `Total: ${total().toLocaleString('en-GB')}/${(game.rounds.length * 5000).toLocaleString('en-GB')}`,
      `💡 Hints used: ${hintsUsed()}/${game.rounds.length}`,
      location.origin + location.pathname.replace(/index\.html$/, '')].join('\n');
  }
  function showFinal() {
    show('final');
    $('finalScore').textContent = `${total().toLocaleString('en-GB')} / ${(game.rounds.length * 5000).toLocaleString('en-GB')}`;
    $('hintTotal').textContent = `Hints used: ${hintsUsed()} of ${game.rounds.length}`;
    $('breakdown').replaceChildren(...game.results.map((r, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span'), pts = document.createElement('b');
      name.textContent = `${byId.get(game.rounds[i].start).name} → ${byId.get(game.rounds[i].target).name} (${fmtKm(r.err)} off)${r.hint ? ' 💡' : ''}`;
      pts.textContent = r.score.toLocaleString('en-GB');
      li.append(name, pts);
      return li;
    }));
    $('shareText').value = shareText();
    $('shareText').rows = game.results.length + 5;
    $('shareStatus').textContent = '';
    $('again').textContent = game.daily ? 'Play a practice game' : 'Play another practice game';
  }
  async function share() {
    const text = shareText();
    // Native share sheet on touch devices; clipboard elsewhere.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ text }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); $('shareStatus').textContent = 'Copied to clipboard.'; }
    catch (e) { $('shareText').select(); $('shareStatus').textContent = 'Press Ctrl+C (or ⌘C) to copy.'; }
  }

  async function init() {
    buildDial();
    $('bearing').oninput = e => e.target.value !== '' && setBearing(+e.target.value, 'number');
    $('bearingSlider').oninput = e => setBearing(+e.target.value, 'slider');
    $('distance').oninput = e => +e.target.value > 0 && setDistance(+e.target.value * (unit === 'mi' ? KM_PER_MI : 1), 'number');
    $('distanceSlider').oninput = e => setDistance(fromSlider(+e.target.value), 'slider');
    $('bearing').onchange = () => setBearing(brg);
    $('distance').onchange = () => setDistance(km);
    document.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => setUnit(b.dataset.unit));
    document.querySelectorAll('[data-map]').forEach(b => b.onclick = () => { mapMode = b.dataset.map; drawMap(false); });
    $('replay').onclick = () => reveal(true);
    $('hint').onclick = useHint;
    $('submit').onclick = submit;
    $('next').onclick = () => game.results.length < game.rounds.length ? showRound() : showFinal();
    $('share').onclick = share;
    $('again').onclick = () => startGame(false);
    $('daily').onclick = () => startGame(true);
    $('practice').onclick = () => startGame(false);
    setUnit(unit);
    try {
      const res = await fetch('data/locations.json', { cache: 'no-cache' });
      data = await res.json();
      byId = new Map(data.locations.map(l => [l.id, l]));
      $('daily').disabled = $('practice').disabled = false;
    } catch (e) {
      $('introError').textContent = 'Could not load data/locations.json. If you opened the file directly, serve the folder over HTTP instead (see README).';
    }
  }
  init();
})();
