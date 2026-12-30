(function () {
  const O = Orientle;
  const $ = id => document.getElementById(id);
  const KEY = 'orientle-admin-draft';
  const form = $('form');
  const f = n => form.elements[n];
  let data, current = null, viewer = null, gps = null;

  const status = t => { $('status').textContent = t; };
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); status('Unpublished edits saved in this browser.'); }
    catch (e) { status('Could not save a draft; download before closing this tab.'); }
  }
  const json = () => '{\n  "settings": ' + JSON.stringify(data.settings) + ',\n  "locations": [\n' +
    data.locations.map(l => '    ' + JSON.stringify(l)).join(',\n') + '\n  ]\n}\n';

  function uniqueId(name) {
    const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';
    let id = base, n = 2;
    while (data.locations.some(l => l !== current && l.id === id)) id = `${base}-${n++}`;
    return id;
  }

  function renderList() {
    const q = $('search').value.toLowerCase();
    const sorted = data.locations.slice().sort((a, b) => a.name.localeCompare(b.name));
    $('list').replaceChildren(...sorted.filter(l => `${l.name} ${l.country}`.toLowerCase().includes(q)).map(l => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${O.isPano(l) ? '🌐 ' : O.hasPicture(l) ? '📷 ' : ''}${l.name || '(unnamed)'}${l.enabled === false ? ' (off)' : ''}`;
      b.setAttribute('aria-current', l === current);
      b.onclick = () => select(l);
      li.append(b);
      return li;
    }));
    $('count').textContent = `${data.locations.length} places, ${data.locations.filter(O.isPano).length} photospheres, ${data.locations.filter(l => !O.isPano(l) && O.hasPicture(l)).length} still pictures`;
  }

  function select(l) {
    current = l; gps = null;
    form.hidden = !l;
    form.classList.remove('fresh'); void form.offsetWidth; form.classList.add('fresh');
    if (viewer) { viewer.destroy(); viewer = null; }
    $('preview').hidden = true; $('previewInfo').textContent = ''; $('useGps').hidden = true;
    if (l) {
      for (const n of ['name', 'country', 'lat', 'lon', 'photo', 'photoUrl', 'image', 'imageUrl', 'wiki', 'credit']) f(n).value = l[n] ?? '';
      f('enabled').checked = l.enabled !== false;
      drawPicker();
    }
    renderList();
  }

  function update() {
    if (!current) return;
    current.name = f('name').value.trim();
    current.country = f('country').value.trim();
    for (const n of ['lat', 'lon']) {
      const v = parseFloat(f(n).value), lim = n === 'lat' ? 90 : 180;
      if (Number.isFinite(v) && Math.abs(v) <= lim) current[n] = v;
    }
    for (const n of ['photo', 'photoUrl', 'image', 'imageUrl', 'wiki', 'credit']) {
      const v = n === 'photo' || n === 'image' ? O.commonsName(f(n).value) : f(n).value.trim();
      if (v) current[n] = v; else delete current[n];
    }
    if (f('enabled').checked) delete current.enabled; else current.enabled = false;
    persist(); renderList(); drawPicker();
  }

  /* ---------- click-to-set map ---------- */
  const projection = d3.geoEquirectangular().scale(360 / (2 * Math.PI)).translate([180, 90]);
  async function drawPicker() {
    const world = await O.world();
    const svg = $('picker'), path = d3.geoPath(projection);
    svg.setAttribute('viewBox', '0 0 360 180');
    const p = current && projection([current.lon, current.lat]);
    svg.innerHTML = `<rect width="360" height="180" class="sea"/><path class="land" d="${path(world.land)}"/>` +
      (p ? `<circle class="dot guess" cx="${+p[0]}" cy="${+p[1]}" r="2.5" style="stroke-width:1"/>` : '');
  }
  $('picker').addEventListener('click', e => {
    const svg = $('picker'), pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const [lon, lat] = projection.invert([pt.x, pt.y]);
    f('lat').value = lat.toFixed(4); f('lon').value = lon.toFixed(4);
    update();
  });

  async function preview() {
    update();
    const loc = current;
    if (!O.hasPicture(loc)) { $('previewInfo').textContent = 'No picture set.'; return; }
    if (viewer) { viewer.destroy(); viewer = null; }
    $('preview').hidden = false;
    const el = document.createElement('div'); el.className = 'viewer'; el.textContent = 'Loading…';
    $('preview').replaceChildren(el);
    try {
      const { viewer: v, info } = await O.showPicture(el, loc);
      if (loc !== current) { v.destroy(); return; }
      viewer = v;
      $('previewInfo').textContent = `${info.credit} · ${info.license || 'licence not listed'}` + (info.width ? ` · ${info.width}×${info.height}` : '');
      if (Number.isFinite(info.lat) && Number.isFinite(info.lon)) { gps = info; $('useGps').hidden = false; }
    } catch (e) { el.textContent = 'Could not load: ' + e.message; }
  }

  async function checkAll() {
    const list = data.locations.filter(O.hasPicture);
    const out = [];
    $('checkAll').disabled = true;
    for (const [i, l] of list.entries()) {
      status(`Checking ${i + 1} of ${list.length}…`);
      try {
        const info = await O.resolvePhoto(l);
        await new Promise((ok, fail) => { const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = ok; img.onerror = () => fail(new Error('image would not load')); img.src = info.url; });
        const shape = !O.isPano(l) ? 'still picture' : !info.width ? '' : info.width / info.height < 1.9 ? '⚠ narrower than 2:1, may not be a 360° photo' : info.width / info.height > 2.1 ? '360° strip (no sky/ground)' : 'full sphere';
        out.push(`✅ ${l.name}: ${info.license || 'licence not listed'}; ${shape}`);
      } catch (e) { out.push(`❌ ${l.name}: ${e.message}`); }
      $('report').textContent = out.join('\n');
    }
    status('Check finished. Preview each photo to make sure it looks right.');
    $('checkAll').disabled = false;
  }

  function fillSettings() {
    $('sRounds').value = data.settings.rounds;
    $('sMin').value = data.settings.minDistanceKm;
  }
  const published = () => fetch('data/locations.json', { cache: 'no-cache' }).then(r => r.json());

  async function init() {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
    data = draft || await published();
    if (draft) status('Showing your unpublished edits.');
    // On username.github.io/repo, link straight to GitHub's upload screen for the data folder.
    const user = location.hostname.match(/^(.+)\.github\.io$/);
    if (user) {
      const repo = location.pathname.split('/').length > 2 ? location.pathname.split('/')[1] : location.hostname;
      $('ghLink').href = `https://github.com/${user[1]}/${repo}/upload/main/data`;
      $('ghLink').hidden = false;
    }
    fillSettings(); renderList();

    form.addEventListener('input', update);
    form.addEventListener('submit', e => e.preventDefault());
    $('search').oninput = renderList;
    $('add').onclick = () => {
      const l = { id: '', name: 'New place', country: '', lat: 0, lon: 0 };
      current = l; l.id = uniqueId(l.name);
      data.locations.push(l); $('search').value = ''; select(l); persist(); f('name').select();
    };
    // Give newly added places a readable id once they have a name.
    f('name').addEventListener('change', () => { if (/^new-place/.test(current.id)) { current.id = uniqueId(current.name); persist(); } });
    $('remove').onclick = () => {
      if (!confirm(`Delete ${current.name}?`)) return;
      data.locations.splice(data.locations.indexOf(current), 1);
      select(null); persist();
    };
    $('previewBtn').onclick = preview;
    $('useGps').onclick = () => { f('lat').value = gps.lat.toFixed(5); f('lon').value = gps.lon.toFixed(5); update(); };
    $('checkAll').onclick = checkAll;
    const settings = () => {
      data.settings.rounds = Math.max(1, parseInt($('sRounds').value, 10) || 5);
      data.settings.minDistanceKm = Math.max(0, Math.min(5000, +$('sMin').value || 0));
      delete data.settings.showStartName;
      persist();
    };
    $('sRounds').onchange = $('sMin').onchange = settings;
    $('download').onclick = () => {
      const unset = data.locations.filter(l => l.enabled !== false && l.lat === 0 && l.lon === 0);
      if (unset.length && !confirm(`${unset.map(l => l.name).join(', ')} still at latitude 0, longitude 0. Download anyway?`)) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
      a.download = 'locations.json'; a.click(); URL.revokeObjectURL(a.href);
    };
    $('copy').onclick = () => navigator.clipboard.writeText(json()).then(() => status('Copied.'), () => status('Copy failed; use Download.'));
    $('import').onchange = async e => {
      try {
        const d = JSON.parse(await e.target.files[0].text());
        if (!d.settings || !Array.isArray(d.locations)) throw new Error('not an Orientle file');
        data = d; select(null); fillSettings(); persist();
      } catch (err) { status('Import failed: ' + err.message); }
      e.target.value = '';
    };
    $('reset').onclick = async () => {
      if (!confirm('Discard unpublished edits and reload the published list?')) return;
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      data = await published(); select(null); fillSettings(); status('Reloaded the published list.');
    };
  }
  init();
})();
