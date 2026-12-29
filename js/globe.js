/* 3D results globe (three.js). Drag to spin, scroll or pinch to zoom, right-drag or two fingers to move. */
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const O = window.Orientle;
let renderer, scene, camera, controls, holder, labelBox, routes, frame = 0, job = 0;
let update = null, labels = [];

// Matches the UV layout of THREE.SphereGeometry with an equirectangular texture.
function vec(p, r = 1) {
  const phi = (p.lon + 180) * Math.PI / 180, lat = p.lat * Math.PI / 180;
  return new THREE.Vector3(-r * Math.cos(phi) * Math.cos(lat), r * Math.sin(lat), r * Math.sin(phi) * Math.cos(lat));
}

const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let earth, land;

function earthTexture(world) {
  const w = Math.min(4096, renderer.capabilities.maxTextureSize), h = w / 2;
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d');
  const path = d3.geoPath(d3.geoEquirectangular().scale(w / (2 * Math.PI)).translate([w / 2, h / 2]).precision(0.1), g);
  const draw = (geo, fill, stroke, width) => {
    g.beginPath(); path(geo);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
  };
  g.fillStyle = css('--sea'); g.fillRect(0, 0, w, h);
  draw(d3.geoGraticule10(), null, css('--grid'), 1.5);
  draw(world.land, css('--land'), css('--border'), 2);
  draw(world.ice, css('--ice'), css('--border'), 2);
  draw(world.borders, null, css('--border'), 1.5);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}

async function setup(el) {
  if (renderer) return;
  const world = await O.world();
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  holder = el;
  labelBox = Object.assign(document.createElement('div'), { className: 'globe-labels' });
  el.replaceChildren(renderer.domElement, labelBox);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  camera.position.set(0, 0, 3.4);
  // Lights ride with the camera so the side you're looking at is never in shadow.
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-1, 1, 1);
  camera.add(sun);
  scene.add(camera, new THREE.AmbientLight(0xffffff, 1.7));
  land = world;
  earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshLambertMaterial({ map: earthTexture(world) }));
  scene.add(earth);
  // Atmosphere glow.
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 n; void main(){ n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 n; void main(){ float a = pow(clamp(-n.z * 2.1, 0.0, 1.0), 2.0); gl_FragColor = vec4(0.6, 0.6, 0.6, a * 0.55); }',
  })));
  controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 1.25, maxDistance: 6, screenSpacePanning: true });
  // Keep the surface moving with the pointer: the closer the zoom, the slower the spin and pan.
  const matchSpeed = () => {
    const d = camera.position.distanceTo(controls.target);
    const height = Math.max(0.1, d - 1); // camera to surface
    controls.rotateSpeed = height * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / (2 * Math.PI);
    controls.panSpeed = height / d;
  };
  controls.addEventListener('change', matchSpeed);
  matchSpeed();
  // Taking hold of the globe stops the automatic camera.
  controls.addEventListener('start', () => { if (update) update.userMoved = true; });
  new ResizeObserver(resize).observe(el);
  resize();
}

function resize() {
  const w = holder.clientWidth, h = holder.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// An arc from `start`, lifted off the surface, with an arrowhead that travels as it draws.
function makeArrow(nav, start, brg, length, colour, dashed, spread) {
  const km = nav.limit(start, brg, length);
  const angle = km / O.R, lift = 0.02 + 0.13 * Math.min(1, angle / 2.5);
  const at = t => vec(nav.destination(start, brg, km * t), 1.006 + lift * Math.sin(Math.PI * t));
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 101 }, (_, i) => at(i / 100)));
  // Sized to how far the camera will sit back, so short hops don't get giant arrows.
  const thick = Math.max(0.0012, Math.min(0.0065, spread * 0.012, angle * 0.04));
  const geometry = new THREE.TubeGeometry(curve, 200, thick, 8);
  const material = new THREE.MeshBasicMaterial({ color: css(colour) });
  material.userData.colour = colour;
  if (dashed) {
    const map = new THREE.DataTexture(new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255]), 3, 1);
    map.wrapS = THREE.RepeatWrapping;
    map.repeat.x = Math.max(3, Math.round(angle * 22));
    map.needsUpdate = true;
    Object.assign(material, { alphaMap: map, alphaTest: 0.5 });
  }
  const tube = new THREE.Mesh(geometry, material);
  const head = new THREE.Mesh(new THREE.ConeGeometry(thick * 3.2, thick * 10, 16), new THREE.MeshBasicMaterial({ color: css(colour) }));
  head.material.userData.colour = colour;
  head.geometry.translate(0, -thick * 5, 0); // tip at the origin
  routes.add(tube, head);
  return t => {
    tube.visible = head.visible = t > 0;
    geometry.setDrawRange(0, Math.floor(200 * t) * 8 * 6);
    head.position.copy(curve.getPointAt(Math.max(0.001, t)));
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangentAt(Math.max(0.001, t)).normalize());
  };
}

function makeMarker(pt, cls, text, size) {
  const dot = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12),
    new THREE.MeshBasicMaterial({ color: css('--' + cls) }));
  dot.material.userData.colour = '--' + cls;
  dot.position.copy(vec(pt, 1.006));
  const label = Object.assign(document.createElement('span'), { className: 'globe-label ' + cls, textContent: text });
  labelBox.append(label);
  routes.add(dot);
  const marker = { dot, label, at: vec(pt, 1.006), shown: 0 };
  labels.push(marker);
  return t => { marker.shown = t; dot.visible = t > 0; dot.scale.setScalar(t < 1 ? t * (1 + 1.2 * Math.sin(Math.PI * t)) : 1); };
}

function placeLabels() {
  const placed = [], v = new THREE.Vector3();
  for (const m of labels) {
    // Hidden when the point is beyond the horizon.
    const visible = m.shown > 0.5 && m.at.dot(camera.position) > 1.01;
    m.label.hidden = !visible;
    if (!visible) continue;
    v.copy(m.at).project(camera);
    const x = (v.x + 1) / 2 * holder.clientWidth;
    let y = (1 - v.y) / 2 * holder.clientHeight - 30;
    if (placed.some(([px, py]) => Math.abs(px - x) < 120 && Math.abs(py - y) < 24)) y += 38;
    placed.push([x, y]);
    // Keep the whole label inside the frame.
    const half = m.label.offsetWidth / 2;
    const left = Math.max(half + 2, Math.min(holder.clientWidth - half - 2, x));
    m.label.style.transform = `translate(${left}px, ${y}px) translateX(-50%)`;
  }
}

function clear() {
  cancelAnimationFrame(frame);
  update = null; labels = [];
  if (labelBox) labelBox.replaceChildren();
  if (routes) {
    routes.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.alphaMap?.dispose(); o.material.dispose(); } });
    scene.remove(routes);
  }
}

const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const span = (now, from, to) => Math.max(0, Math.min(1, (now - from) / (to - from)));
function slerp(a, b, t) {
  const q = new THREE.Quaternion().setFromUnitVectors(a, b);
  return a.clone().applyQuaternion(new THREE.Quaternion().slerp(q, t));
}

/* times: seconds for [guess start, guess end, actual start, actual end] */
async function show(el, { start, target, brg, km, route, times, animate }) {
  const nav = O.nav(route);
  const mine = ++job;
  await setup(el);
  if (mine !== job) return;
  clear();
  resize();
  routes = new THREE.Group();
  scene.add(routes);
  const guess = nav.destination(start, brg, km);
  const trueKm = nav.distance(start, target);

  const points = [start, guess, target].map(p => vec(p));
  const centre = points.reduce((a, p) => a.add(p), new THREE.Vector3());
  // Fall back to the middle of the real route if the three points cancel each other out.
  if (centre.length() < 0.35) centre.copy(vec(nav.destination(start, nav.bearing(start, target), trueKm / 2)));
  centre.normalize();
  // Nudge towards whichever point is furthest out, so that none is left at the edge.
  const furthest = () => points.reduce((a, p) => p.angleTo(centre) > a.angleTo(centre) ? p : a);
  for (let i = 0; i < 60; i++) centre.copy(slerp(centre, furthest(), 1 / (i + 3))).normalize();
  const spread = furthest().angleTo(centre);
  // Far enough back for that point to sit comfortably inside the 40 degree field of view.
  const finalDistance = Math.max(1.45, Math.min(3.9, Math.cos(spread) + Math.sin(spread) / 0.25));

  const size = Math.max(0.004, Math.min(0.016, spread * 0.024));
  const startMark = makeMarker(start, 'start', start.name, size);
  const guessMark = makeMarker(guess, 'guess', 'Your guess', size);
  const targetMark = makeMarker(target, 'actual', target.name, size);
  const guessArrow = makeArrow(nav, start, brg, km, '--guess', true, spread);
  const trueArrow = makeArrow(nav, start, nav.bearing(start, target), trueKm, '--actual', false, spread);

  const [g0, g1, a0, a1] = times;
  const from = points[0], mid = vec(nav.destination(start, brg, nav.limit(start, brg, km) / 2)).normalize();
  const nearDistance = Math.min(finalDistance, 2.3);
  controls.target.set(0, 0, 0);
  const began = performance.now() - (animate ? 0 : (a1 + 2) * 1000);

  update = now => {
    const s = (now - began) / 1000;
    startMark(span(s, 0, 0.4));
    guessArrow(ease(span(s, g0, g1)));
    guessMark(span(s, g1, g1 + 0.4));
    trueArrow(ease(span(s, a0, a1)));
    targetMark(span(s, a1, a1 + 0.5));
    if (update.userMoved || update.settled) return;
    // Swoop in on the start, follow your arrow, then pull back to take everything in.
    let dir, dist;
    if (s < g0) { dir = from; dist = 4.5 - (4.5 - nearDistance) * ease(span(s, 0, g0)); }
    else if (s < a0) { dir = slerp(from, mid, ease(span(s, g0, g1))); dist = nearDistance; }
    else {
      const t = ease(span(s, a0, a1));
      dir = slerp(mid, centre, t); dist = nearDistance + (finalDistance - nearDistance) * t;
    }
    camera.position.copy(dir).multiplyScalar(dist);
    if (s > a1) update.settled = true;
  };

  const loop = now => {
    frame = requestAnimationFrame(loop);
    if (!holder.offsetParent) return; // hidden: don't render
    update(now);
    controls.update();
    renderer.render(scene, camera);
    placeLabels();
  };
  // Draw the first frame straight away so an old round never flashes up.
  update(performance.now());
  controls.update();
  renderer.render(scene, camera);
  placeLabels();
  frame = requestAnimationFrame(loop);
}

// Repaint in place when the theme changes, keeping the current view.
document.addEventListener('themechange', () => {
  if (!earth) return;
  earth.material.map.dispose();
  earth.material.map = earthTexture(land);
  routes?.traverse(o => { if (o.material?.userData.colour) o.material.color.set(css(o.material.userData.colour)); });
});

window.Globe3D = { show, stop: () => { job++; clear(); } };
