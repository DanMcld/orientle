/* Flat "compass map": centred on the start, north up, so directions and distances from the
   centre are true. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const S = 600;
  let job = 0;

  function make(parent, tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    parent.appendChild(n);
    return n;
  }
  const route = (nav, a, brg, km) => ({
    type: 'LineString',
    coordinates: Array.from({ length: 121 }, (_, i) => {
      const p = nav.destination(a, brg, km * i / 120);
      return [p.lon, p.lat];
    }),
  });
  const span = (now, from, to) => Math.max(0, Math.min(1, (now - from) / (to - from)));
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

  /* times: seconds for [guess start, guess end, actual start, actual end] */
  async function draw(svg, { start, target, brg, km, route: type, times, animate }) {
    const nav = Orientle.nav(type);
    const mine = ++job;
    const world = await Orientle.world();
    if (mine !== job) return;
    const guess = nav.destination(start, brg, km);
    const trueBrg = nav.bearing(start, target), trueKm = nav.distance(start, target);
    // Zoom to fit the longer of the two arrows.
    const reach = Math.min(179.5, Math.max(8, Math.max(km, trueKm) / Orientle.R * 180 / Math.PI * 1.18));
    const projection = d3.geoAzimuthalEquidistant().clipAngle(reach)
      .rotate([-start.lon, -start.lat]).fitExtent([[8, 8], [S - 8, S - 8]], { type: 'Sphere' });
    const path = d3.geoPath(projection);

    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${S} ${S}`);
    make(svg, 'path', { d: path({ type: 'Sphere' }), class: 'sea' });
    make(svg, 'path', { d: path(d3.geoGraticule10()) || '', class: 'grid' });
    make(svg, 'path', { d: path(world.land) || '', class: 'land' });
    make(svg, 'path', { d: path(world.ice) || '', class: 'ice' });
    make(svg, 'path', { d: path(world.borders) || '', class: 'borders' });
    const top = make(svg, 'g', {});

    const visible = ll => path({ type: 'Point', coordinates: ll }) != null;
    let placed;
    function arrow(bearing, length, cls, t) {
      if (t <= 0) return;
      const line = route(nav, start, bearing, nav.limit(start, bearing, length) * t);
      make(top, 'path', { d: path(line) || '', class: 'route ' + cls });
      const c = line.coordinates, tip = c[c.length - 1];
      if (!visible(tip)) return;
      const p = projection(tip), q = projection(c[c.length - 4]);
      const ang = Math.atan2(p[1] - q[1], p[0] - q[0]) * 180 / Math.PI;
      make(top, 'path', { d: 'M0 0L-18 -9L-13 0L-18 9Z', class: 'head ' + cls, transform: `translate(${p}) rotate(${ang})` });
    }
    function marker(pt, cls, label, t) {
      const ll = [pt.lon, pt.lat];
      if (t <= 0 || !visible(ll)) return;
      const [x, y] = projection(ll);
      make(top, 'circle', { cx: x, cy: y, r: 6 * (t + Math.sin(Math.PI * t)), class: 'dot ' + cls });
      const left = x > S * 0.62;
      // Move a label below its dot if it would sit on top of an earlier one.
      const clash = placed.some(([px, py]) => Math.abs(px - x) < 130 && Math.abs(py - (y - 9)) < 18);
      const ty = clash ? y + 20 : y - 9;
      placed.push([x, ty]);
      make(top, 'text', { x: x + (left ? -10 : 10), y: ty, 'text-anchor': left ? 'end' : 'start', class: 'label ' + cls }, label);
    }

    const [g0, g1, a0, a1] = times;
    const began = performance.now() - (animate ? 0 : (a1 + 2) * 1000);
    (function step() {
      if (mine !== job) return;
      const s = (performance.now() - began) / 1000;
      top.replaceChildren();
      placed = [];
      arrow(trueBrg, trueKm, 'actual', ease(span(s, a0, a1)));
      arrow(brg, km, 'guess', ease(span(s, g0, g1)));
      marker(start, 'start', start.name, span(s, 0, 0.4));
      marker(guess, 'guess', 'Your guess', span(s, g1, g1 + 0.4));
      marker(target, 'actual', target.name, span(s, a1, a1 + 0.5));
      if (s < a1 + 0.5) requestAnimationFrame(step);
    })();
  }
  window.ResultMap = { draw, stop: () => { job++; } };
})();
