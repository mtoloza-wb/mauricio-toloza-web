const scenePreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const sceneCompact = window.matchMedia("(max-width: 760px)");
let flowPhase = 0;
const scenes = [...document.querySelectorAll("[data-scene]")].map(element => {
  const canvas = element.querySelector("canvas");
  return {
    element,
    canvas,
    context: canvas ? canvas.getContext("2d") : null,
    kind: element.dataset.scene,
    width: 640,
    height: 360,
    progress: -1,
  };
}).filter(scene => scene.context);
const activeScenes = new Set();
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);
const mix = (from, to, progress) => from + (to - from) * progress;
const lime = "#c6e53b";

function trace(context, points, color, progress = 1, width = 1.5) {
  if (progress <= 0) return;
  const end = (points.length - 1) * progress;
  context.beginPath();
  context.moveTo(...points[0]);
  for (let index = 0; index < end; index++) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[index + 1];
    const part = Math.min(1, end - index);
    context.lineTo(mix(x1, x2, part), mix(y1, y2, part));
  }
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function grid(context) {
  context.clearRect(0, 0, 640, 360);
  context.fillStyle = "#0b3540";
  context.fillRect(0, 0, 640, 360);
  for (let x = 20; x < 640; x += 24) trace(context, [[x, 0], [x, 360]], "#174550", 1, 1);
  for (let y = 12; y < 360; y += 24) trace(context, [[0, y], [640, y]], "#174550", 1, 1);
}

/* ---------------------------------------------------------------------------
   "Del ruido al trazado": three clouds of loose pieces (procesos, equipos,
   datos) organise into three tracks that converge like a railway turnout into
   a single alignment towards the pilot project.
   Geometry lives in normalised coordinates: u (0 -> 1, along the flow) and
   v (-0.5 -> 0.5, across it), mapped to a horizontal 1600×560 space on desktop
   and a vertical 720×960 space on mobile. Everything random is generated once
   from a fixed seed, so every repaint shows the same constellation.
--------------------------------------------------------------------------- */

const systemFamilies = [
  { label: "PROCESOS", u: .14, v: -.28, color: "#9acfd5", shape: "square" },
  { label: "EQUIPOS", u: .22, v: .02, color: "#eff5eb", shape: "dot" },
  { label: "DATOS", u: .12, v: .30, color: "#709b99", shape: "cross" },
];
const junction = { u: .64, v: 0 };
const destination = { u: .93, v: 0 };
const systemLayouts = {};

function seeded(seed) {
  return function next() {
    seed = seed + 0x6D2B79F5 | 0;
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed);
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value;
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function bezier(p0, p1, p2, p3, t) {
  const s = 1 - t;
  return {
    u: s * s * s * p0.u + 3 * s * s * t * p1.u + 3 * s * t * t * p2.u + t * t * t * p3.u,
    v: s * s * s * p0.v + 3 * s * s * t * p1.v + 3 * s * t * t * p2.v + t * t * t * p3.v,
  };
}

function polyline(points) {
  const lengths = [0];
  for (let index = 1; index < points.length; index++) {
    const [x1, y1] = points[index - 1];
    const [x2, y2] = points[index];
    lengths.push(lengths[index - 1] + Math.hypot(x2 - x1, y2 - y1));
  }
  return { points, lengths, length: lengths[lengths.length - 1] };
}

function pointAt(path, distance) {
  const { points, lengths } = path;
  const d = Math.max(0, Math.min(path.length, distance));
  let index = 1;
  while (index < lengths.length - 1 && lengths[index] < d) index++;
  const span = lengths[index] - lengths[index - 1] || 1;
  const part = (d - lengths[index - 1]) / span;
  const [x1, y1] = points[index - 1];
  const [x2, y2] = points[index];
  return [mix(x1, x2, part), mix(y1, y2, part)];
}

function systemsLayout(compact) {
  const key = compact ? "compact" : "wide";
  if (systemLayouts[key]) return systemLayouts[key];

  const width = compact ? 720 : 1600;
  const height = compact ? 960 : 560;
  // on mobile the 720-unit space is drawn ~390px wide: scale marks and type up to stay legible
  const k = compact ? 1.7 : 1;
  const flowStart = compact ? 46 : 48;
  const flowEnd = compact ? height - 130 : width - 72;
  const across = compact ? width * .9 : height * .9;
  const toXY = ({ u, v }) => compact
    ? [width / 2 + v * across, flowStart + u * (flowEnd - flowStart)]
    : [flowStart + u * (flowEnd - flowStart), height / 2 + v * across];

  const random = seeded(19650);
  const total = compact ? 36 : 72;
  const perFamily = total / 3;
  const nodes = [];
  const tracks = [];

  systemFamilies.forEach((family, familyIndex) => {
    const start = { u: family.u, v: family.v };
    const controlA = { u: family.u + .18, v: family.v };
    const controlB = { u: .52, v: family.v * .25 };
    const samples = [];
    for (let step = 0; step <= 48; step++) samples.push(toXY(bezier(start, controlA, controlB, junction, step / 48)));
    const path = polyline(samples.concat([toXY(destination)]));
    tracks.push({ samples, path, toJunction: polyline(samples).length });

    const members = [];
    for (let index = 0; index < perFamily; index++) {
      let u, v;
      if (random() < .1) {
        u = .03 + random() * .42;
        v = (random() - .5) * .84;
      } else {
        u = family.u + (random() + random() - 1) * .07;
        v = family.v + (random() + random() - 1) * .11;
      }
      members.push({
        family: familyIndex,
        noise: toXY({ u, v }),
        flow: u,
        phase: random() * Math.PI * 2,
        speed: .5 + random() * .5,
        swing: (random() < .5 ? -1 : 1) * (8 + random() * 10) * k,
      });
    }
    // order along the track follows the order along the flow, so paths barely cross
    members.sort((a, b) => a.flow - b.flow).forEach((node, order) => {
      node.target = toXY(bezier(start, controlA, controlB, junction, .08 + .84 * order / (perFamily - 1)));
      nodes.push(node);
    });
  });

  const distance = (a, b) => Math.hypot(a.noise[0] - b.noise[0], a.noise[1] - b.noise[1]);
  const seen = new Set();
  const constellation = [];
  const crossings = [];
  nodes.forEach((node, index) => {
    const same = nodes.map((other, otherIndex) => ({ other: otherIndex, d: other.family === node.family && otherIndex !== index ? distance(node, other) : Infinity }))
      .sort((a, b) => a.d - b.d).slice(0, 2);
    for (const { other } of same) {
      const id = Math.min(index, other) + ":" + Math.max(index, other);
      if (seen.has(id)) continue;
      seen.add(id);
      constellation.push({ a: index, b: other, delay: random() });
    }
    let nearest = -1, best = Infinity;
    nodes.forEach((other, otherIndex) => {
      if (other.family === node.family) return;
      const d = distance(node, other);
      if (d < best) { best = d; nearest = otherIndex; }
    });
    const id = "x" + Math.min(index, nearest) + ":" + Math.max(index, nearest);
    if (!seen.has(id)) {
      seen.add(id);
      crossings.push({ a: index, b: nearest, delay: random() });
    }
  });

  // nodes closest to the junction leave first
  const junctionXY = toXY(junction);
  [...nodes].sort((a, b) => Math.hypot(a.noise[0] - junctionXY[0], a.noise[1] - junctionXY[1]) - Math.hypot(b.noise[0] - junctionXY[0], b.noise[1] - junctionXY[1]))
    .forEach((node, rank) => { node.start = .46 + .16 * rank / (nodes.length - 1); });

  // labels sit just before each cloud, where its track starts, so they keep naming the track once aligned
  const labels = systemFamilies.map(family => compact
    ? { text: family.label, at: toXY({ u: family.u - .1, v: family.v }), align: "center" }
    : { text: family.label, at: toXY({ u: family.u - .09, v: family.v }), align: "right" });

  systemLayouts[key] = {
    width, height, k, compact, nodes, tracks, constellation, crossings, labels,
    junction: junctionXY,
    destination: toXY(destination),
    flowLength: flowEnd - flowStart,
  };
  return systemLayouts[key];
}

function chainageLabel(metres) {
  return "0+" + String(Math.round(metres)).padStart(3, "0");
}

function drawSystems(context, progress, layout, moving) {
  const { width, height, k, nodes, tracks, constellation, crossings, compact } = layout;
  const time = moving ? performance.now() / 1000 : 0;
  context.clearRect(0, 0, width, height);

  // background dot grid, fading towards the destination
  context.fillStyle = "#174550";
  const dot = compact ? 2 : 1.2;
  for (let x = 16; x < width; x += 32) {
    for (let y = 16; y < height; y += 32) {
      const along = compact ? y / height : x / width;
      context.globalAlpha = .95 - .8 * along;
      context.fillRect(x - dot / 2, y - dot / 2, dot, dot);
    }
  }
  context.globalAlpha = 1;

  // node positions for this frame
  const drift = 6 * k * (1 - smooth(clamp((progress - .46) / .38)));
  const positions = nodes.map(node => {
    const amount = smooth(clamp((progress - node.start) / .22));
    const [nx, ny] = node.noise;
    const [tx, ty] = node.target;
    const dx = tx - nx, dy = ty - ny;
    const length = Math.hypot(dx, dy) || 1;
    const arc = Math.sin(Math.PI * amount) * node.swing;
    const wobble = drift * (1 - amount);
    return {
      x: mix(nx, tx, amount) - dy / length * arc + Math.sin(time * node.speed + node.phase) * wobble,
      y: mix(ny, ty, amount) + dx / length * arc + Math.cos(time * node.speed * .8 + node.phase) * wobble,
      amount,
    };
  });

  // tracks (the three converging lines)
  const trackProgress = smooth(clamp((progress - .46) / .30));
  for (const track of tracks) trace(context, track.samples, "#709b99", trackProgress, 1.5 * k);

  // constellations: two nearest neighbours of the same family
  context.lineWidth = 1 * k;
  for (const edge of constellation) {
    const grow = smooth(clamp((progress - .15 - edge.delay * .1) / .15));
    const a = positions[edge.a], b = positions[edge.b];
    const alpha = .35 * grow * (1 - Math.max(a.amount, b.amount));
    if (alpha <= .005) continue;
    context.globalAlpha = alpha;
    context.strokeStyle = "#709b99";
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(mix(a.x, b.x, grow), mix(a.y, b.y, grow));
    context.stroke();
  }
  // crossings: nearest neighbour from another family
  for (const edge of crossings) {
    const grow = smooth(clamp((progress - .35 - edge.delay * .08) / .17));
    const a = positions[edge.a], b = positions[edge.b];
    const alpha = .22 * grow * (1 - Math.max(a.amount, b.amount));
    if (alpha <= .005) continue;
    context.globalAlpha = alpha;
    context.strokeStyle = lime;
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(mix(a.x, b.x, grow), mix(a.y, b.y, grow));
    context.stroke();
  }
  context.globalAlpha = 1;

  // family labels
  const labelAlpha = smooth(clamp((progress - .15) / .2));
  if (labelAlpha > 0) {
    context.font = "700 " + 13 * k + "px Manrope, sans-serif";
    if ("letterSpacing" in context) context.letterSpacing = (13 * k * .08).toFixed(2) + "px";
    context.textBaseline = "middle";
    context.fillStyle = "#b9d6cf";
    context.globalAlpha = labelAlpha;
    for (const label of layout.labels) {
      context.textAlign = label.align;
      context.fillText(label.text, ...label.at);
    }
    context.globalAlpha = 1;
  }

  // the single alignment from the junction to the pilot project, with chainage marks
  const [jx, jy] = layout.junction;
  const [dx, dy] = layout.destination;
  const alignment = smooth(clamp((progress - .80) / .14));
  if (alignment > 0) {
    trace(context, [[jx, jy], [dx, dy]], lime, alignment, 2.5 * k);
    const run = Math.hypot(dx - jx, dy - jy);
    const spacing = 80;
    context.font = "800 " + 11 * k + "px Manrope, sans-serif";
    if ("letterSpacing" in context) context.letterSpacing = (11 * k * .15).toFixed(2) + "px";
    context.fillStyle = lime;
    context.strokeStyle = lime;
    context.lineWidth = 1.5 * k;
    for (let mark = 0; mark * spacing < run - 40 * k; mark++) {
      const along = mark * spacing / run;
      if (along > alignment) break;
      const x = mix(jx, dx, along), y = mix(jy, dy, along);
      context.beginPath();
      if (compact) { context.moveTo(x - 6 * k, y); context.lineTo(x + 6 * k, y); }
      else { context.moveTo(x, y - 6 * k); context.lineTo(x, y + 6 * k); }
      context.stroke();
      context.textAlign = "left";
      context.textBaseline = compact ? "middle" : "alphabetic";
      if (compact) context.fillText(chainageLabel(mark * spacing), x + 12 * k, y);
      else context.fillText(chainageLabel(mark * spacing), x + 4, y - 12);
    }
  }

  // destination: concentric rings + plain text
  const arrival = smooth(clamp((progress - .88) / .12));
  if (arrival > 0) {
    [[10, 1], [22, .55], [36, .28]].forEach(([radius, alpha], index) => {
      const grow = smooth(clamp(arrival * 1.6 - index * .3));
      context.globalAlpha = alpha * grow;
      context.beginPath();
      context.arc(dx, dy, radius * k * mix(.6, 1, grow), 0, Math.PI * 2);
      context.strokeStyle = lime;
      context.lineWidth = 1.5 * k;
      context.stroke();
    });
    context.globalAlpha = arrival;
    context.beginPath();
    context.arc(dx, dy, 4 * k, 0, Math.PI * 2);
    context.fillStyle = lime;
    context.fill();
    if ("letterSpacing" in context) context.letterSpacing = "0px";
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.font = "800 " + 20 * k + "px Manrope, sans-serif";
    context.fillStyle = "#efefef";
    const textY = dy + 36 * k + 30 * k;
    context.fillText("Proyecto piloto", dx, textY);
    context.font = "600 " + 12 * k + "px Manrope, sans-serif";
    context.fillStyle = "#b9d6cf";
    context.fillText("primer flujo en marcha", dx, textY + 20 * k);
    context.globalAlpha = 1;
  }

  // nodes
  nodes.forEach((node, index) => {
    const { x, y, amount } = positions[index];
    const family = systemFamilies[node.family];
    const settle = clamp((amount - .85) / .15);
    context.globalAlpha = .55 + .45 * amount;
    if (family.shape === "square") {
      const side = 6 * k;
      context.strokeStyle = family.color;
      context.lineWidth = 1.2 * k;
      context.strokeRect(x - side / 2, y - side / 2, side, side);
    } else if (family.shape === "dot") {
      context.beginPath();
      context.arc(x, y, 3 * k, 0, Math.PI * 2);
      context.fillStyle = family.color;
      context.fill();
    } else {
      const arm = 3.5 * k;
      context.beginPath();
      context.moveTo(x - arm, y); context.lineTo(x + arm, y);
      context.moveTo(x, y - arm); context.lineTo(x, y + arm);
      context.strokeStyle = family.color;
      context.lineWidth = 1.4 * k;
      context.stroke();
    }
    if (settle > 0) {
      context.globalAlpha = settle;
      context.strokeStyle = lime;
      context.lineWidth = 1.2 * k;
      context.beginPath();
      if (family.shape === "square") context.rect(x - 5 * k, y - 5 * k, 10 * k, 10 * k);
      else context.arc(x, y, 5.5 * k, 0, Math.PI * 2);
      context.stroke();
    }
  });
  context.globalAlpha = 1;

  // circulation: pulses run each track into the destination; each arrival emits a ring
  if (progress > .92 && moving) {
    const fade = clamp((progress - .92) / .06);
    const speed = 3.6 * k;
    const gap = 240 * k;
    const trail = 24 * k;
    tracks.forEach((track, trackIndex) => {
      const { path } = track;
      const cycle = path.length + gap;
      for (let pulse = 0; pulse < 2; pulse++) {
        const s = (flowPhase * speed + cycle * (trackIndex / 3 + pulse / 2)) % cycle;
        if (s <= path.length) {
          const head = pointAt(path, s);
          const tail = pointAt(path, s - trail);
          const gradient = context.createLinearGradient(tail[0], tail[1], head[0], head[1]);
          gradient.addColorStop(0, "rgba(198, 229, 59, 0)");
          gradient.addColorStop(1, "rgba(198, 229, 59, 0.9)");
          context.globalAlpha = fade;
          context.strokeStyle = gradient;
          context.lineWidth = 2 * k;
          context.beginPath();
          // follow the path for the trail so it bends with the curve
          const steps = 6;
          for (let step = 0; step <= steps; step++) {
            const [px, py] = pointAt(path, s - trail + trail * step / steps);
            if (step) context.lineTo(px, py); else context.moveTo(px, py);
          }
          context.stroke();
          context.beginPath();
          context.arc(head[0], head[1], 2.5 * k, 0, Math.PI * 2);
          context.fillStyle = lime;
          context.fill();
        } else {
          const age = (s - path.length) / gap;
          context.globalAlpha = fade * (1 - age) * .8;
          context.beginPath();
          context.arc(dx, dy, (10 + age * 42) * k, 0, Math.PI * 2);
          context.strokeStyle = lime;
          context.lineWidth = 1.5 * k;
          context.stroke();
        }
      }
    });
    context.globalAlpha = 1;
  }
}

/* --------------------------------- 4D model -------------------------------- */

function project(x, y, z = 0) {
  return [316 + (x - y) * 39, 242 + (x + y) * 16 - z];
}

function shape(context, points, fill, edge) {
  context.beginPath();
  context.moveTo(...points[0]);
  points.slice(1).forEach(point => context.lineTo(...point));
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = edge;
  context.lineWidth = 1.2;
  context.stroke();
}

function deck(context, z, fill, edge) {
  shape(context, [project(-2.9, -2.1, z), project(2.9, -2.1, z), project(2.9, 2.1, z), project(-2.9, 2.1, z)], fill, edge);
}

const corners = [[-2.65, -1.85], [2.65, -1.85], [2.65, 1.85], [-2.65, 1.85]];
function drawModel(context, progress) {
  for (let guide = -3; guide <= 3; guide++) {
    trace(context, [project(-3.7, guide), project(3.7, guide)], "#35636a");
    trace(context, [project(guide, -3), project(guide, 3)], "#35636a");
  }

  for (let floor = 0; floor <= 4; floor++) {
    const build = smooth(clamp(progress * 1.52 - floor * .16));
    if (!build) continue;
    const z = floor * 34;
    const lift = (1 - build) * 32;
    context.globalAlpha = build;
    if (floor > 0) {
      for (const [x, y] of corners) trace(context, [project(x, y, z - 34), project(x, y, z + lift)], "#a3b9b4", 1, 3);
    }
    deck(context, z + lift, floor === 0 ? "#28525b" : "#457079", "#9cb5b1");
    trace(context, [project(-2.5, -.65, z + lift), project(2.5, -.65, z + lift), project(2.5, 1.6, z + lift)], "#9acfd5", 1, 1.7);
    trace(context, [project(-2.25, 1.5, z + lift), project(-2.25, .65, z + lift), project(1.7, .65, z + lift)], lime, 1, 2.2);
  }

  const facade = smooth(clamp((progress - .59) / .35));
  for (const x of [-2.5, -1.5, -.5, .5, 1.5, 2.5]) {
    context.globalAlpha = .75 * facade;
    trace(context, [project(x, 2.1, 0), project(x, 2.1, 136)], "#9acfd5", 1, 1);
  }
  context.globalAlpha = 1;

  const phaseIndex = Math.min(4, Math.floor(progress * 1.52 * 5));
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.font = "800 13px Manrope, sans-serif";
  if ("letterSpacing" in context) context.letterSpacing = "0px";
  context.fillStyle = lime;
  context.fillText("FASE 4D · " + String(phaseIndex + 1).padStart(2, "0") + " / 05", 18, 24);

  const barY = 342, barX = 18, barW = 604;
  context.strokeStyle = "#35636a";
  context.lineWidth = 1;
  context.strokeRect(barX, barY, barW, 6);
  context.fillStyle = lime;
  context.fillRect(barX, barY, barW * clamp(progress * 1.08), 6);
}

/* ---------------------------------- engine --------------------------------- */

function draw(scene, progress, moving = false) {
  if (!moving && Math.abs(scene.progress - progress) < .003) return;
  scene.progress = progress;
  const { context, element, canvas } = scene;
  context.setTransform(canvas.width / scene.width, 0, 0, canvas.height / scene.height, 0, 0);
  context.lineCap = "round";
  context.lineJoin = "round";
  if (scene.kind === "sistemas") {
    drawSystems(context, progress, scene.layout, moving);
    return;
  }
  if ("sceneClear" in element.dataset) context.clearRect(0, 0, 640, 360);
  else grid(context);
  drawModel(context, progress);
}

function sceneProgress(scene, viewport) {
  const rect = scene.canvas.getBoundingClientRect();
  if (scene.kind === "sistemas") {
    // 0 when the canvas top is at 90% of the viewport, 1 when its centre reaches 50%
    return clamp((viewport * .9 - rect.top) / (viewport * .4 + rect.height / 2));
  }
  return .19 + .81 * clamp((viewport * .92 - rect.top) / (viewport * .75));
}

let sceneFrame = 0;
function scheduleScenes() {
  if (!sceneFrame && activeScenes.size) sceneFrame = requestAnimationFrame(renderScenes);
}

const sceneStart = performance.now();
function renderScenes() {
  sceneFrame = 0;
  const resting = scenePreference.matches;
  const viewport = window.innerHeight;
  let keepRunning = false;
  for (const scene of activeScenes) {
    let progress = resting ? 1 : sceneProgress(scene, viewport);
    // intro scenes (hero ghost model) build over time on load, then follow scroll
    if (!resting && "sceneIntro" in scene.element.dataset) {
      const intro = smooth(clamp((performance.now() - sceneStart - 500) / 2600));
      progress = Math.min(progress, intro);
      if (intro < 1) keepRunning = true;
    }
    // the systems scene drifts (noise) and circulates (pulses): it animates while visible
    const moving = scene.kind === "sistemas" && !resting;
    if (moving) keepRunning = true;
    scene.progress = -1;
    draw(scene, progress, moving);
  }
  if (keepRunning && !resting) {
    flowPhase = (flowPhase + 1) % 1e6;
    sceneFrame = requestAnimationFrame(renderScenes);
  }
}

function resizeScenes() {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  for (const scene of scenes) {
    const { canvas } = scene;
    if (scene.kind === "sistemas") {
      scene.layout = systemsLayout(sceneCompact.matches);
      scene.width = scene.layout.width;
      scene.height = scene.layout.height;
      const cssWidth = canvas.getBoundingClientRect().width || scene.width;
      canvas.width = Math.round(cssWidth * scale);
      canvas.height = Math.round(cssWidth * scale * scene.height / scene.width);
    } else {
      canvas.width = Math.round(640 * scale);
      canvas.height = Math.round(360 * scale);
    }
    scene.progress = -1;
    const resting = scenePreference.matches;
    const initial = resting ? 1 : "sceneIntro" in scene.element.dataset ? 0 : sceneProgress(scene, window.innerHeight);
    draw(scene, initial, false);
  }
  scheduleScenes();
}

if ("IntersectionObserver" in window) {
  const sceneObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const scene = scenes.find(item => item.canvas === entry.target);
      if (entry.isIntersecting) activeScenes.add(scene);
      else activeScenes.delete(scene);
    }
    scheduleScenes();
  });
  for (const scene of scenes) sceneObserver.observe(scene.canvas);
} else {
  scenes.forEach(scene => activeScenes.add(scene));
}

resizeScenes();
window.addEventListener("scroll", scheduleScenes, { passive: true });
window.addEventListener("resize", resizeScenes);
scenePreference.addEventListener("change", resizeScenes);
if (document.fonts) document.fonts.ready.then(resizeScenes);
