/* Shared by the game and the admin page. */
(function () {
  const R = 6371.0088;
  const MAX_KM = Math.PI * R;
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

  // Great-circle distance in km.
  function distance(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat);
    const h = Math.sin((p2 - p1) / 2) ** 2 +
      Math.cos(p1) * Math.cos(p2) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // Initial compass bearing (0 = north, 90 = east) of the shortest route from a to b.
  function bearing(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  // Point reached by setting off from a on a bearing and travelling km along a great circle.
  function destination(a, brg, km) {
    const d = km / R, t = rad(brg), p1 = rad(a.lat), l1 = rad(a.lon);
    const s = Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t);
    const p2 = Math.asin(Math.max(-1, Math.min(1, s)));
    const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * s);
    return { lat: deg(p2), lon: ((deg(l2) + 540) % 360) - 180 };
  }
  /* Rhumb line: one compass heading held all the way, rather than the shortest route. */
  // Latitude stretched as on a Mercator map, where rhumb lines are straight.
  const stretch = p => Math.log(Math.tan(Math.PI / 4 + p / 2));
  const NEAR_POLE = Math.PI / 2 - 1e-6;
  function rhumbLeg(a, b) {
    const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, ds = stretch(p2) - stretch(p1);
    let dl = rad(b.lon - a.lon);
    if (Math.abs(dl) > Math.PI) dl -= Math.sign(dl) * 2 * Math.PI; // the short way round
    const q = Math.abs(ds) > 1e-12 ? dp / ds : Math.cos(p1);
    return { km: R * Math.hypot(dp, q * dl), brg: (deg(Math.atan2(dl, ds)) + 360) % 360 };
  }
  // A heading with any north or south in it ends at a pole, so the arrow stops there.
  function rhumbLimit(a, brg, km) {
    const north = Math.cos(rad(brg));
    if (Math.abs(north) < 1e-12) return km;
    return Math.min(km, R * (Math.sign(north) * NEAR_POLE - rad(a.lat)) / north);
  }
  function rhumbDestination(a, brg, km) {
    const d = rhumbLimit(a, brg, km) / R, t = rad(brg), p1 = rad(a.lat);
    const p2 = p1 + d * Math.cos(t), ds = stretch(p2) - stretch(p1);
    const q = Math.abs(ds) > 1e-12 ? (p2 - p1) / ds : Math.cos(p1);
    const l2 = rad(a.lon) + d * Math.sin(t) / q;
    return { lat: deg(p2), lon: ((deg(l2) % 360) + 540) % 360 - 180 };
  }
  const routes = {
    great: { name: 'Great circle', distance, bearing, destination, limit: (a, brg, km) => km },
    rhumb: { name: 'Rhumb line', distance: (a, b) => rhumbLeg(a, b).km, bearing: (a, b) => rhumbLeg(a, b).brg,
      destination: rhumbDestination, limit: rhumbLimit },
  };
  const nav = route => routes[route] || routes.great;

  const CARDINALS = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  const cardinal = b => CARDINALS[Math.round(b / 22.5) % 16];

  const plain = html => new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent.trim();

  // "https://commons.wikimedia.org/wiki/File:X.jpg", "File:X.jpg" or "X.jpg" -> "X.jpg"
  function commonsName(input) {
    let s = String(input || '').trim();
    const m = s.match(/(?:File|Datei|Fichier):([^?#]+)/i);
    if (m) s = m[1];
    else if (/upload\.wikimedia\.org/.test(s)) {
      const parts = s.split(/[?#]/)[0].split('/');
      s = parts.includes('thumb') ? parts[parts.length - 2] : parts[parts.length - 1];
    }
    try { s = decodeURIComponent(s); } catch (e) { /* keep as typed */ }
    return s.replace(/_/g, ' ').trim();
  }

  // What a location can show: a 360 photosphere (preferred), a still picture, or nothing.
  const isPano = l => !!(l.photo || l.photoUrl);
  const hasPicture = l => isPano(l) || !!(l.image || l.imageUrl || l.wiki);

  // An error that trying again won't fix.
  const unusable = message => Object.assign(new Error(message), { unusable: true });

  async function query(host, params) {
    const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', redirects: '1', ...params });
    const res = await fetch(`https://${host}/w/api.php?${q}`);
    if (!res.ok) throw new Error(`${host} returned ${res.status}`);
    return Object.values((await res.json()).query.pages)[0];
  }

  // The main picture of a Wikipedia article. Maps, diagrams and collages are refused.
  async function leadImage(title) {
    const page = await query('en.wikipedia.org', { titles: title, prop: 'pageimages', piprop: 'name', pilicense: 'free' });
    const name = (page.pageimage || '').replace(/_/g, ' ');
    if (!/\.jpe?g$/i.test(name) || /\b(map|locator|location|montage|collage|flag|logo|plan)\b/i.test(name))
      throw unusable(`No suitable picture on the "${title}" article`);
    return name;
  }

  // Some Commons "Artist" fields are whole paragraphs of reuse notes: keep just the name.
  function shortAuthor(text) {
    if (text.length <= 60) return text;
    const named = text.match(/(?:taken|photographed) by ([^.,;(|]{2,60})/i);
    return named ? named[1].trim() : text.slice(0, 57).trim() + '…';
  }

  // Resolve a location's picture to an image URL plus attribution.
  const cache = new Map();
  async function resolvePhoto(loc, thumbnail) {
    const pano = isPano(loc);
    const url = pano ? loc.photoUrl : loc.imageUrl;
    if (url) return { url, credit: loc.credit || '', license: '', page: '' };
    let name = commonsName(pano ? loc.photo : loc.image);
    if (!name) {
      if (!loc.wiki) throw unusable('No picture set');
      name = await leadImage(loc.wiki);
    }
    const width = thumbnail ? '330' : pano ? '3840' : '1920';
    const key = width + ':' + name;
    if (cache.has(key)) return cache.get(key);
    const page = await query('commons.wikimedia.org', {
      titles: 'File:' + name, prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: width,
    });
    const info = page.imageinfo && page.imageinfo[0];
    if (!info) throw unusable('File not found on Commons: ' + name);
    const meta = info.extmetadata || {};
    const val = k => plain(meta[k] && meta[k].value);
    const out = {
      url: info.thumburl || info.url, width: info.width, height: info.height,
      page: info.descriptionurl, credit: loc.credit || shortAuthor(val('Artist')) || 'Unknown author',
      license: val('LicenseShortName'), licenseUrl: val('LicenseUrl'),
      lat: parseFloat(val('GPSLatitude')), lon: parseFloat(val('GPSLongitude')),
    };
    cache.set(key, out);
    return out;
  }

  const imageSize = url => new Promise((ok, fail) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => fail(new Error('Image would not load'));
    img.src = url;
  });

  // Show a still picture in `el`, whole and fixed in place: no panning or zooming.
  async function showStill(el, loc) {
    const info = await resolvePhoto(loc);
    const img = new Image();
    img.className = 'still-image';
    img.alt = 'Photo of the mystery location';
    img.draggable = false;
    await new Promise((ok, fail) => {
      img.onload = ok;
      img.onerror = () => fail(new Error('Image would not load'));
      img.src = info.url;
    });
    el.classList.add('still');
    el.replaceChildren(img);
    // Same shape as the panorama viewer, so callers can treat both alike.
    return { viewer: { destroy() { img.remove(); }, resize() {} }, info };
  }

  // Show a location's picture in `el`, as a photosphere if it has one.
  const showPicture = (el, loc) => isPano(loc) ? showPano(el, loc) : showStill(el, loc);

  // Show a 360 photo in `el`. 2:1 images are full spheres; wider ones are 360 degree strips.
  async function showPano(el, loc) {
    const info = await resolvePhoto(loc);
    const size = info.width ? info : await imageSize(info.url);
    const vaov = Math.min(180, 360 * size.height / size.width);
    const config = {
      type: 'equirectangular', panorama: info.url, autoLoad: true, crossOrigin: 'anonymous',
      showFullscreenCtrl: true, compass: false, hfov: 100, haov: 360, vaov,
      backgroundColor: [0.05, 0.08, 0.12],
    };
    if (vaov < 170) Object.assign(config, { minPitch: -vaov / 2, maxPitch: vaov / 2 });
    el.innerHTML = '';
    const viewer = pannellum.viewer(el, config);
    await new Promise((ok, fail) => {
      viewer.on('load', ok);
      viewer.on('error', m => fail(new Error(plain(m))));
    });
    return { viewer, info };
  }

  let worldPromise;
  const world = () => worldPromise || (worldPromise = fetch('vendor/countries-50m.json')
    .then(r => r.json())
    .then(t => ({
      land: topojson.feature(t, t.objects.land),
      // Places mostly under ice, painted white.
      ice: { type: 'FeatureCollection', features: topojson.feature(t, t.objects.countries).features
        .filter(f => ['Antarctica', 'Greenland'].includes(f.properties.name)) },
      borders: topojson.mesh(t, t.objects.countries, (a, b) => a !== b),
    })));

  window.Orientle = { R, MAX_KM, nav, distance, bearing, destination, cardinal, commonsName, resolvePhoto, showPicture, isPano, hasPicture, world, plain };
})();