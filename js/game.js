(function () {
  const O = Orientle;
  const $ = id => document.getElementById(id);
  const MIN_KM = 10;
  const KM_PER_MI = 1.609344;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  let data, byId, game, viewer, mapMode = 'globe', token = 0, shownInfo = null, counting = 0;
  let brg = 0, km = 1000;
  let route = store.get('orientle-route-choice') === 'great' ? 'great' : 'rhumb';
  const ROUTE_NOTES = {
    great: "The shortest way over the globe. Your compass heading changes as you go.",
    rhumb: "One compass heading all the way, so due east stays due east.",
  };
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

  // Shuffle in which heavier items tend to come first (weighted sampling without replacement).
  const weightedShuffle = (a, weight, r) => a.map(v => [r() ** (1 / weight(v)), v]).sort((x, y) => y[0] - x[0]).map(x => x[1]);

  // Choose the start photos and destinations for a game.
  function plan(seed) {
    const r = rng(seed), s = data.settings;
    const active = data.locations.filter(l => l.enabled !== false);
    // Photospheres get a modest head start over still pictures.
    const boost = s.photosphereWeight > 0 ? s.photosphereWeight : 1.5;
    const starts = weightedShuffle(active.filter(O.hasPicture), l => O.isPano(l) ? boost : 1, r);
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
  // Full marks within 100 km, then a gentle fall: about 4,200 at 1,000 km and 1,900 at 5,000 km.
  const score = errKm => errKm <= 100 ? 5000 : Math.round(5000 * Math.exp(-(errKm - 100) / 5000));
  const squares = pts => { const g = Math.round(pts / 1000); return '🟩'.repeat(g) + '⬜'.repeat(5 - g); };
  const total = () => game.results.reduce((a, r) => a + r.score, 0);
  const hintsUsed = () => game.results.filter(r => r.hint).length;
  const points = n => `${n.toLocaleString('en-GB')} ${n === 1 ? 'point' : 'points'}`;
  // Reveal animation timings in seconds: [guess start, guess end, actual start, actual end].
  const TIMES = [0.3, 0.6, 0.9, 1.2];
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function show(id) {
    if (id !== 'play') setFullscreen(false);
    ['intro', 'play', 'result', 'final'].forEach(s => $(s).hidden = s !== id);
    if (id !== 'result') { counting++; ResultMap.stop(); window.Globe3D?.stop(); }
  }

  function setRoute(r) {
    route = r;
    document.querySelectorAll('[data-route]').forEach(b => b.setAttribute('aria-pressed', b.dataset.route === r));
    $('routeNote').textContent = ROUTE_NOTES[r];
  }

  /* ---------- full screen photo ---------- */
  // The class fills the window by itself, which covers browsers (such as iPhone Safari) that can't
  // put part of a page into real full screen.
  function setFullscreen(on) {
    const wrap = $('panoWrap');
    if (on === wrap.classList.contains('full')) return;
    wrap.classList.toggle('full', on);
    $('fullscreen').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    $('fullscreen').title = $('fullscreen').getAttribute('aria-label');
    if (on) wrap.requestFullscreen?.().catch(() => { /* the class still fills the window */ });
    else if (document.fullscreenElement === wrap) document.exitFullscreen();
  }

  /* ---------- inputs ---------- */
  // Tells the stylesheet how far along to paint the blue.
  const fillSlider = s => s.parentElement.style.setProperty('--p', s.value / s.max);
  function setBearing(v, from) {
    brg = ((Math.round(v) % 360) + 360) % 360;
    $('needle').setAttribute('transform', `rotate(${brg} 100 100)`);
    $('dial').setAttribute('aria-valuenow', brg);
    $('dial').setAttribute('aria-valuetext', `${brg} degrees, ${O.cardinal(brg)}`);
    $('cardinal').textContent = O.cardinal(brg);
    if (from !== 'number') $('bearing').value = brg;
    if (from !== 'slider') $('bearingSlider').value = brg;
    fillSlider($('bearingSlider'));
  }
  // A rhumb line can be a little longer than half way round the world, so it gets a higher limit.
  const maxGuess = () => game?.route === 'rhumb' ? 21000 : Math.round(O.MAX_KM);
  // The distance slider is logarithmic, so short hops are as easy to set as long ones.
  const toSlider = v => Math.round(1000 * Math.log(v / MIN_KM) / Math.log(maxGuess() / MIN_KM));
  const fromSlider = p => { const v = MIN_KM * (maxGuess() / MIN_KM) ** (p / 1000); const step = v < 200 ? 5 : v < 2000 ? 25 : 100; return Math.min(maxGuess(), Math.round(v / step) * step); };
  function setDistance(v, from) {
    km = Math.max(MIN_KM, Math.min(maxGuess(), v));
    if (from !== 'number') $('distance').value = Math.round(unit === 'mi' ? km / KM_PER_MI : km);
    if (from !== 'slider') $('distanceSlider').value = toSlider(km);
    fillSlider($('distanceSlider'));
  }
  function setUnit(u) {
    unit = u; store.set('orientle-unit', u);
    document.querySelectorAll('[data-unit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === u));
    setDistance(km);
    if (!$('result').hidden) fillText();
    if (!$('final').hidden) showFinal();
  }

  function buildDial() {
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
  // Each route type has its own saved daily game.
  const dayKey = (date, r) => 'orientle-day-' + date + (r === 'rhumb' ? '-rhumb' : '');
  function save() { if (game.daily) store.set(dayKey(game.date, game.route), game); }

  async function startGame(daily) {
    const date = today();
    const saved = daily && store.get(dayKey(date, route));
    const valid = saved && saved.rounds.every(r => byId.has(r.start) && byId.has(r.target));
    game = valid ? saved : Object.assign(plan(daily ? 'orientle-' + date : String(Math.random())),
      { daily, date, route, number: dayNumber(date, data.settings.launchDate), results: [] });
    game.route = game.route || 'great';
    // Worked out afresh, so a game saved earlier picks up a changed launch date.
    game.number = dayNumber(game.date, data.settings.launchDate);
    if (!game.rounds.length) { $('introError').textContent = 'No locations with pictures are enabled.'; return; }
    save();
    const done = game.results.length;
    if (done >= game.rounds.length) showFinal(); else showRound();
  }

  async function showRound() {
    const mine = ++token;
    const i = game.results.length, round = game.rounds[i];
    const start = byId.get(round.start), target = byId.get(round.target);
    show('play');
    $('progress').textContent = `Round ${i + 1} of ${game.rounds.length} · ${points(total())} · ${O.nav(game.route).name}`;
    shownInfo = null;
    $('startName').classList.remove('fresh');
    showHint(!!round.hint, start);
    $('targetName').textContent = `${target.name}, ${target.country}`;
    $('credit').textContent = '';
    $('showCredits').hidden = true;
    $('submit').disabled = true;
    setBearing(0); setDistance(1000);
    if (viewer) { viewer.destroy(); viewer = null; }
    const el = document.createElement('div');
    el.className = 'viewer';
    el.textContent = O.isPano(start) ? 'Loading photosphere…' : 'Loading photo…';
    $('pano').replaceChildren(el);
    window.scrollTo(0, 0);
    try {
      const shown = await O.showPicture(el, start);
      if (mine !== token) { shown.viewer.destroy(); return; }
      viewer = shown.viewer;
      shownInfo = shown.info;
      credit(!!round.hint);
      $('submit').disabled = false;
    } catch (err) {
      if (mine !== token) return;
      console.warn(start.name, err);
      // A place with no usable picture is swapped out without bothering the player.
      if (err.unusable && useSpare(round)) { showRound(); return; }
      el.textContent = `This photo could not be loaded (${err.message}). `;
      const retry = button('Try again', showRound);
      el.append(retry);
      // Swap in a spare start so one broken file doesn't end the game.
      if (game.spares.length) el.append(button('Use a different place', () => {
        if (useSpare(round)) showRound();
      }));
    }
  }
  // Replace a round's start with a spare that isn't on top of the destination.
  function useSpare(round) {
    const target = byId.get(round.target);
    const i = game.spares.findIndex(id => id !== round.target && byId.has(id) &&
      O.distance(byId.get(id), target) >= (data.settings.minDistanceKm || 0));
    if (i < 0) return false;
    round.start = game.spares.splice(i, 1)[0];
    delete round.hint;
    save();
    return true;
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
  // Credits can name or suggest the place, so during a round they cost the hint.
  function credit(revealed) {
    $('showCredits').hidden = revealed || !shownInfo;
    writeCredit($('credit'), revealed ? shownInfo : null, 'Photo');
  }
  function writeCredit(el, info, label) {
    el.textContent = '';
    if (!info) return;
    const link = (text, href) => {
      if (!/^https?:\/\//.test(href || '')) return text;
      const a = document.createElement('a');
      a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text;
      return a;
    };
    el.append(`${label}: ${info.credit}`);
    if (info.license) el.append(' · ', link(info.license, info.licenseUrl));
    if (info.page) el.append(' · ', link('source', info.page));
  }

  function submit() {
    const round = game.rounds[game.results.length];
    const start = byId.get(round.start), target = byId.get(round.target);
    const err = O.distance(O.nav(game.route).destination(start, brg, km), target);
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
    const nav = O.nav(game.route);
    const tb = nav.bearing(start, target), td = nav.distance(start, target);
    const off = Math.abs(((r.brg - tb + 540) % 360) - 180);
    $('resultSub').textContent = `You landed ${fmtKm(r.err)} from ${target.name}.`;
    $('rStart').textContent = start.name;
    writeCredit($('resultCredit'), shownInfo, 'Start photo');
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
    const args = { start, target, brg: r.brg, km: r.km, route: game.route, times: TIMES, animate };
    document.querySelectorAll('[data-map]').forEach(b => b.setAttribute('aria-pressed', b.dataset.map === mapMode));
    $('globe').hidden = mapMode !== 'globe';
    $('map').toggleAttribute('hidden', mapMode !== 'compass');
    $('mapNote').textContent = mapMode === 'compass'
      ? (game.route === 'rhumb'
        ? 'North is up. On this map a steady compass heading shows as a curve.'
        : 'North is up. Directions and distances from the start are true on this map.')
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
    const head = (game.daily ? `Orientle Day ${game.number}` : 'Orientle (practice)');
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
      const start = byId.get(game.rounds[i].start), target = byId.get(game.rounds[i].target);
      const li = document.createElement('li');
      const row = document.createElement('div'), thumb = document.createElement('img'), text = document.createElement('div');
      const name = document.createElement('span'), pts = document.createElement('b'), by = document.createElement('small');
      row.className = 'round-row';
      thumb.className = 'thumb';
      thumb.alt = `Photo of ${start.name}`;
      name.textContent = `${start.name} → ${target.name} (${fmtKm(r.err)} off)${r.hint ? ' 💡' : ''}`;
      by.className = 'muted';
      pts.textContent = r.score.toLocaleString('en-GB');
      text.append(name, by);
      row.append(thumb, text, pts);
      li.append(row);
      showThumbnail(start, thumb, by);
      return li;
    }));
    $('shareText').hidden = true;
    $('shareStatus').textContent = '';
    $('again').textContent = game.daily ? 'Play a practice game' : 'Play another practice game';
  }
  async function showThumbnail(loc, img, by) {
    try {
      const info = await O.resolvePhoto(loc, true);
      img.src = info.url;
      writeCredit(by, info, 'Photo');
    } catch (err) {
      console.warn(loc.name, err);
      by.textContent = 'Photo unavailable.';
    }
  }
  async function share() {
    const text = shareText();
    // Native share sheet on touch devices; clipboard elsewhere.
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ text }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); $('shareStatus').textContent = 'Copied to clipboard.'; }
    catch (e) {
      // Copying was refused: show the text so it can be copied by hand.
      const box = $('shareText');
      box.value = text;
      box.rows = game.results.length + 5;
      box.hidden = false;
      box.select();
      $('shareStatus').textContent = 'Press Ctrl+C (or ⌘C) to copy.';
    }
  }

  // Space locks in the guess, or moves on from a result.
  function onSpace(e) {
    if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    // Someone tabbing through with the keyboard expects space to press the focused control.
    if (e.target.closest?.('button, a, textarea') && e.target.matches(':focus-visible')) return;
    const target = !$('play').hidden ? $('submit') : !$('result').hidden ? $('next') : null;
    if (!target || document.querySelector('.pano-wrap.full')) return;
    e.preventDefault(); // no page scroll, and no second press of a clicked button
    if (target.disabled) return;
    document.activeElement?.blur();
    target.click();
  }

  async function init() {
    document.addEventListener('keydown', onSpace);
    buildDial();
    // The photo's box changes height with the window and the text around it.
    new ResizeObserver(() => viewer?.resize()).observe($('pano'));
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
    $('showCredits').onclick = useHint;
    $('fullscreen').onclick = () => setFullscreen(!$('panoWrap').classList.contains('full'));
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFullscreen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setFullscreen(false); });
    $('submit').onclick = submit;
    $('next').onclick = () => game.results.length < game.rounds.length ? showRound() : showFinal();
    $('share').onclick = share;
    $('again').onclick = () => startGame(false);
    $('daily').onclick = () => startGame(true);
    $('practice').onclick = () => startGame(false);
    document.querySelectorAll('[data-route]').forEach(b => b.onclick = () => { store.set('orientle-route-choice', b.dataset.route); setRoute(b.dataset.route); });
    setRoute(route);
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