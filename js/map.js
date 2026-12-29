/* Results map. "compass": centred on the start, north up, so directions and distances from the
   centre are true. "globe": draggable 3D-style globe. */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const S = 600;

  function make(parent, tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    parent.appendChild(n);
    return n;
  }
  const route = (a, brg, km) => ({
    type: 'LineString',
    coordinates: Array.from({ length: 121 }, (_, i) => {
      const p = Orientle.destination(a, brg, km * i / 120);
      return [p.lon, p.lat];
    }),
  });

  async function draw(svg, { start, target, brg, km, mode }) {
    const world = await Orientle.world();
    const guess = Orientle.destination(start, brg, km);
    const trueBrg = Orientle.bearing(start, target), trueKm = Orientle.distance(start, target);
    let projection, rotate, placed;

    if (mode === 'globe') {
      // Face the middle of all three points so that both arrows are in view where possible.
      const [lon, lat] = d3.geoCentroid({ type: 'MultiPoint', coordinates: [start, target, guess].map(p => [p.lon, p.lat]) });
      rotate = [-lon, -lat];
      projection = d3.geoOrthographic().clipAngle(90);
    } else {
      rotate = [-start.lon, -start.lat];
      // Zoom to fit the longer of the two arrows.
      const reach = Math.min(179.5, Math.max(8, Math.max(km, trueKm) / Orientle.R * 180 / Math.PI * 1.18));
      projection = d3.geoAzimuthalEquidistant().clipAngle(reach);
    }

    function render() {
      projection.rotate(rotate).fitExtent([[8, 8], [S - 8, S - 8]], { type: 'Sphere' });
      const path = d3.geoPath(projection);
      svg.replaceChildren();
      svg.setAttribute('viewBox', `0 0 ${S} ${S}`);
      make(svg, 'path', { d: path({ type: 'Sphere' }), class: 'sea' });
      make(svg, 'path', { d: path(d3.geoGraticule10()) || '', class: 'grid' });
      make(svg, 'path', { d: path(world.land) || '', class: 'land' });
      make(svg, 'path', { d: path(world.borders) || '', class: 'borders' });

      const arrow = (line, cls) => {
        make(svg, 'path', { d: path(line) || '', class: 'route ' + cls });
        const c = line.coordinates, tip = c[c.length - 1], before = c[c.length - 4];
        if (!visible(tip)) return;
        const p = projection(tip), q = projection(before);
        const ang = Math.atan2(p[1] - q[1], p[0] - q[0]) * 180 / Math.PI;
        make(svg, 'path', { d: 'M0 0L-18 -9L-13 0L-18 9Z', class: 'head ' + cls,
          transform: `translate(${p}) rotate(${ang})` });
      };
      arrow(route(start, trueBrg, trueKm), 'actual');
      arrow(route(start, brg, km), 'guess');

      placed = [];
      marker(start, 'start', start.name);
      marker(target, 'actual', target.name);
      marker(guess, 'guess', 'Your guess');
    }
    function visible(lonlat) {
      return d3.geoPath(projection)({ type: 'Point', coordinates: lonlat }) != null;
    }
    function marker(pt, cls, label) {
      const ll = [pt.lon, pt.lat];
      if (!visible(ll)) return;
      const [x, y] = projection(ll);
      make(svg, 'circle', { cx: x, cy: y, r: 6, class: 'dot ' + cls });
      const left = x > S * 0.62;
      // Move a label below its dot if it would sit on top of an earlier one.
      const clash = placed.some(([px, py]) => Math.abs(px - x) < 130 && Math.abs(py - (y - 9)) < 18);
      const ty = clash ? y + 20 : y - 9;
      placed.push([x, ty]);
      make(svg, 'text', { x: x + (left ? -10 : 10), y: ty, 'text-anchor': left ? 'end' : 'start',
        class: 'label ' + cls }, label);
    }

    render();
    svg.classList.toggle('draggable', mode === 'globe');
    let last = null;
    svg.onpointerdown = mode === 'globe' ? e => { last = [e.clientX, e.clientY]; svg.setPointerCapture(e.pointerId); } : null;
    svg.onpointerup = svg.onpointercancel = () => { last = null; };
    svg.onpointermove = e => {
      if (!last || mode !== 'globe') return;
      rotate = [rotate[0] + (e.clientX - last[0]) * 0.35,
                Math.max(-90, Math.min(90, rotate[1] - (e.clientY - last[1]) * 0.35))];
      last = [e.clientX, e.clientY];
      render();
    };
  }
  window.ResultMap = { draw };
})();
