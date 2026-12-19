const scenePreference = window.matchMedia("(prefers-reduced-motion: reduce)");
let flowPhase = 0;
const scenes = [...document.querySelectorAll("[data-scene]")].map(element => ({
  element,
  context: element.querySelector("canvas").getContext("2d"),
  progress: -1,
})).filter(scene => scene.context);
const activeScenes = new Set();
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);
const mix = (from, to, progress) => from + (to - from) * progress;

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

const systemNodes = [
  { x: 123, y: 148, label: "Procesos", points: [[123, 172], [123, 199], [320, 199]] },
  { x: 320, y: 102, label: "Equipos", points: [[320, 126], [320, 199]] },
  { x: 517, y: 148, label: "Datos", points: [[517, 172], [517, 199], [320, 199]] },
];

function drawSystems(context, progress) {
  const lime = "#c6e53b";
  context.textAlign = "center";
  context.textBaseline = "middle";

  for (const [index, node] of systemNodes.entries()) {
    const amount = smooth(clamp((progress - index * .10) / .42));
    trace(context, node.points, "#709b99", amount, 2);
    if (amount > .2 && amount < 1) {
      context.beginPath();
      const offset = amount * (node.points.length - 1);
      const index = Math.floor(offset);
      const [x1, y1] = node.points[index];
      const [x2, y2] = node.points[index + 1];
      context.arc(mix(x1, x2, offset - index), mix(y1, y2, offset - index), 3, 0, 2 * Math.PI);
      context.fillStyle = lime;
      context.fill();
    }
    context.globalAlpha = clamp(.35 + amount);
    context.fillStyle = "#164e59";
    context.fillRect(node.x - 65, node.y - 24, 130, 48);
    context.strokeStyle = amount > .55 ? lime : "#617f81";
    context.lineWidth = 1.4;
    context.strokeRect(node.x - 65, node.y - 24, 130, 48);
    context.font = "700 21px Manrope, sans-serif";
    context.fillStyle = "#eff5eb";
    context.fillText(node.label, node.x, node.y);
    context.globalAlpha = 1;
  }

  const connected = smooth(clamp((progress - .35) / .52));
  trace(context, [[320, 199], [320, 250]], lime, connected, 2);
  context.globalAlpha = .32 + connected * .68;
  context.fillStyle = lime;
  context.fillRect(210, 251, 220, 55);
  context.font = "800 23px Manrope, sans-serif";
  context.fillStyle = "#103841";
  context.fillText("Proyecto piloto", 320, 279);
  context.globalAlpha = 1;

  if (progress > .92 && !scenePreference.matches) {
    const allPoints = systemNodes.flatMap(node => node.points).concat([[320, 199], [320, 250]]);
    for (let index = 0; index < allPoints.length - 1; index++) {
      const [x1, y1] = allPoints[index];
      const [x2, y2] = allPoints[index + 1];
      const segmentLength = Math.hypot(x2 - x1, y2 - y1);
      for (let step = 0; step < segmentLength; step += 26) {
        const localPhase = ((step + flowPhase) % 26) / 26;
        if (localPhase > .4) continue;
        const px = mix(x1, x2, step / segmentLength);
        const py = mix(y1, y2, step / segmentLength);
        context.beginPath();
        context.arc(px, py, 2, 0, 2 * Math.PI);
        context.fillStyle = lime;
        context.globalAlpha = 1 - localPhase * 2;
        context.fill();
      }
    }
    context.globalAlpha = 1;
  }
}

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
    trace(context, [project(-2.25, 1.5, z + lift), project(-2.25, .65, z + lift), project(1.7, .65, z + lift)], "#c6e53b", 1, 2.2);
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
  context.fillStyle = "#c6e53b";
  context.fillText("FASE 4D · " + String(phaseIndex + 1).padStart(2, "0") + " / 05", 18, 24);

  const barY = 342, barX = 18, barW = 604;
  context.strokeStyle = "#35636a";
  context.lineWidth = 1;
  context.strokeRect(barX, barY, barW, 6);
  context.fillStyle = "#c6e53b";
  context.fillRect(barX, barY, barW * clamp(progress * 1.08), 6);
}

function draw(scene, progress) {
  if (Math.abs(scene.progress - progress) < .003) return;
  scene.progress = progress;
  const { context, element } = scene;
  context.setTransform(context.canvas.width / 640, 0, 0, context.canvas.height / 360, 0, 0);
  context.lineCap = "round";
  context.lineJoin = "round";
  grid(context);
  if (element.dataset.scene === "sistemas") drawSystems(context, progress);
  else drawModel(context, progress);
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
  let hasFlowingScene = false;
  for (const scene of activeScenes) {
    const top = scene.context.canvas.getBoundingClientRect().top;
    let progress = resting ? 1 : .19 + .81 * clamp((viewport * .92 - top) / (viewport * .75));
    // intro scenes (hero ghost model) build over time on load, then follow scroll
    if (!resting && "sceneIntro" in scene.element.dataset) {
      const intro = smooth(clamp((performance.now() - sceneStart - 500) / 2600));
      progress = Math.min(progress, intro);
      if (intro < 1) hasFlowingScene = true;
    }
    if (scene.element.dataset.scene === "sistemas" && progress > .92) hasFlowingScene = true;
    scene.progress = -1;
    draw(scene, progress);
  }
  if (hasFlowingScene && !resting) {
    flowPhase = (flowPhase + 1) % 26;
    sceneFrame = requestAnimationFrame(renderScenes);
  }
}

function resizeScenes() {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  for (const scene of scenes) {
    const { canvas } = scene.context;
    canvas.width = Math.round(640 * scale);
    canvas.height = Math.round(360 * scale);
    scene.progress = -1;
    draw(scene, scenePreference.matches ? 1 : ("sceneIntro" in scene.element.dataset ? 0 : .19));
  }
  scheduleScenes();
}

if ("IntersectionObserver" in window) {
  const sceneObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const scene = scenes.find(item => item.context.canvas === entry.target);
      if (entry.isIntersecting) activeScenes.add(scene);
      else activeScenes.delete(scene);
    }
    scheduleScenes();
  });
  for (const scene of scenes) sceneObserver.observe(scene.context.canvas);
} else {
  scenes.forEach(scene => activeScenes.add(scene));
}

resizeScenes();
window.addEventListener("scroll", scheduleScenes, { passive: true });
window.addEventListener("resize", resizeScenes);
scenePreference.addEventListener("change", resizeScenes);
if (document.fonts) document.fonts.ready.then(resizeScenes);
