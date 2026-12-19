/* Modelo BIM en secuencia constructiva, en loop y sin interacción.
   Necesita THREE (r128) y THREE.GLTFLoader (se cargan solos con el montaje automático).
   Uso: <div data-modelo3d="ruta.glb"> o ModeloConstruccion.mount(el, { url, onProgress, onPhase, onReady, onError })

   El .glb sale de Revit -> IFC -> glb: cada nodo se llama "S08_IfcWall_rrggbbaa"
   (nivel, clase IFC, color). Se ignoran los colores de Revit: se pinta con la paleta
   de marca según el sistema constructivo, y la obra se ordena por geometría
   (cota de cada pieza y losas detectadas como niveles), no por los niveles de Revit. */
(function () {
  "use strict";

  const PAL = {
    petroleo: 0x044450, petroleoClaro: 0x2f6f78, profundo: 0x062f37,
    lima: 0xc6e53b, muro: 0xe8efec, losa: 0xc9d6d2, vidrio: 0x9acfd5,
    equipo: 0x6f9a9a, grilla: 0x2a5a63
  };

  // Orden dentro de la estructura de cada nivel
  const SUB_ESTRUCTURA = { IfcFooting: 0, IfcPile: 0, IfcColumn: 1, IfcBeam: 2, IfcSlab: 3, IfcStair: 4, IfcStairFlight: 4, IfcRamp: 4 };
  const CERRAMIENTO = ["IfcWall", "IfcWallStandardCase", "IfcCurtainWall", "IfcMember", "IfcPlate", "IfcRoof"];
  const CARPINTERIA = ["IfcWindow", "IfcDoor"];
  const TERMINACION = ["IfcRailing", "IfcCovering"];

  // Obra lineal / emplazamiento (data-modo="lineal"): cada capa avanza a lo largo del eje largo de la obra
  // poche: color de la cara cortada (tierra apagada; obra de hormigón en lima)
  const TIERRA = 0x2c5a55;
  const LINEAL = {
    IfcGeoTerreno: { clave: "A", titulo: "Movimiento de suelos", color: 0x3f7468, poche: TIERRA },
    IfcGeoTalud: { clave: "B", titulo: "Taludes", color: 0x6b9c84, poche: TIERRA },
    IfcWall: { clave: "C", titulo: "Muros de contención", color: 0xf4f6f2 },
    IfcWallStandardCase: { clave: "C", titulo: "Muros de contención", color: 0xf4f6f2 },
    IfcWallRelleno: { clave: "D", titulo: "Rellenos", color: 0xa99a72, poche: 0x7c6f50 },
    IfcSlabRelleno: { clave: "D", titulo: "Rellenos", color: 0xa99a72, poche: 0x7c6f50 },
    IfcSlab: { clave: "E", titulo: "Losas y plateas", color: PAL.losa },
    IfcGeoPlatea: { clave: "E", titulo: "Losas y plateas", color: PAL.losa, poche: 0x9fb0ab },
    IfcGeoBalasto: { clave: "F", titulo: "Balasto y vía", color: 0x8c9894, poche: 0x5e6a67 },
    IfcSlabBalasto: { clave: "F", titulo: "Balasto y vía", color: 0x8c9894, poche: 0x5e6a67 },
    IfcGeoCalzada: { clave: "G", titulo: "Calzada", color: 0x34474b, poche: 0x1d2a2d },
    IfcSlabAsfalto: { clave: "G", titulo: "Calzada", color: 0x34474b, poche: 0x1d2a2d },
    IfcGeoVereda: { clave: "H", titulo: "Veredas y canteros", color: 0xdfe9e5, poche: 0xb7c4bf },
    IfcGeoCantero: { clave: "H", titulo: "Veredas y canteros", color: 0x5f8a4e, poche: TIERRA }
  };
  const LINEAL_OTRO = { clave: "P", titulo: "Equipamiento", color: PAL.equipo };

  const clamp = v => Math.max(0, Math.min(1, v));
  const ease = v => { v = clamp(v); return v * v * (3 - 2 * v); };
  const mix = (a, b, k) => a + (b - a) * k;

  function sistema(cls) {
    if (cls === "IfcGeographicElement") return "terreno";
    if (cls in SUB_ESTRUCTURA) return "estructura";
    if (CERRAMIENTO.includes(cls)) return "cerramiento";
    if (CARPINTERIA.includes(cls)) return "carpinteria";
    if (TERMINACION.includes(cls)) return "terminacion";
    return "equipamiento";
  }

  function relleno(cls, sis, original) {
    if (original.transparent && original.opacity < 0.95) return { color: PAL.vidrio, opacity: 0.42, vidrio: true };
    if (sis === "estructura") return { color: cls === "IfcSlab" || cls.indexOf("IfcStair") === 0 ? PAL.losa : PAL.petroleo };
    if (sis === "cerramiento") return { color: cls === "IfcWall" || cls === "IfcWallStandardCase" ? PAL.muro : PAL.petroleoClaro };
    if (sis === "carpinteria") return { color: PAL.petroleo };
    if (sis === "terminacion") return { color: cls === "IfcRailing" ? PAL.lima : PAL.losa };
    return { color: PAL.equipo };
  }

  // Posiciones en Float32 (el glb viene cuantizado: KHR_mesh_quantization)
  function posicionesFloat(geo) {
    const p = geo.attributes.position, a = p.array;
    let div = 1;
    if (p.normalized) div = a instanceof Int8Array ? 127 : a instanceof Uint8Array ? 255 : a instanceof Int16Array ? 32767 : a instanceof Uint16Array ? 65535 : 1;
    const out = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      out[i * 3] = Math.max(p.getX(i) / div, -1);
      out[i * 3 + 1] = Math.max(p.getY(i) / div, -1);
      out[i * 3 + 2] = Math.max(p.getZ(i) / div, -1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(out, 3));
    if (geo.index) g.setIndex(geo.index);
    return g;
  }

  function mount(host, opts) {
    opts = opts || {};
    const lineal = opts.modo === "lineal";
    const quieto = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const suelo = opts.suelo != null ? opts.suelo : 0.78;   // altura en pantalla de la línea de suelo (0 arriba, 1 abajo)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.localClippingEnabled = true;
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-hidden", "true");

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(20, 16 / 9, 1, 1000);   // óptica larga: casi isométrica, como los dibujos del portfolio
    scene.add(new THREE.HemisphereLight(0xf4f6f2, 0x062f37, 0.9));
    const sol = new THREE.DirectionalLight(0xffffff, 0.8);
    sol.position.set(30, 50, 20);
    scene.add(sol);
    const contra = new THREE.DirectionalLight(PAL.lima, 0.15);
    contra.position.set(-30, 12, -25);
    scene.add(contra);

    const rig = new THREE.Group();
    scene.add(rig);
    const corteLocal = new THREE.Plane(new THREE.Vector3(1, 0, 0), 999);
    const corte = new THREE.Plane(new THREE.Vector3(1, 0, 0), 999);
    const piezas = [], pasos = [];
    const centro = new THREE.Vector3();
    // la grilla de piso se recorta en la línea de suelo de la pieza: delante de esa línea no se dibuja
    const planoGrilla = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e4);
    const grillaMat = new THREE.LineBasicMaterial({ color: PAL.grilla, clippingPlanes: [planoGrilla] });
    let radio = 15, alto = 10, nivel0 = 0, listo = false;   // radio: alcance en planta de lo visible alrededor del eje de giro
    let eje = new THREE.Vector3(1, 0, 0), ejeMin = -10, ejeMax = 10, base0 = 0;   // corte longitudinal: normal y recorrido
    let tablaGiro = [0];   // giro acumulado dentro de un ciclo, muestreado
    let T = null;   // línea de tiempo, se arma al cargar
    let info = {};

    function encuadrar() {
      const w = host.clientWidth || 640, h = host.clientHeight || 360;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const vf = THREE.MathUtils.degToRad(camera.fov);
      const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
      const elev = THREE.MathUtils.degToRad(27);
      // La casa gira una vuelta entera: tiene que entrar en cualquier orientación. Se encuadra el cilindro
      // de radio `radio` y altura `alto`: arriba hasta el borde (con margen), abajo apenas pasada la línea de suelo.
      const arriba = alto * Math.cos(elev) + radio * Math.sin(elev), abajo = radio * Math.sin(elev);
      const margenArriba = 0.05, pasaSuelo = 0.05;
      const d = Math.max((arriba + abajo) / (2 * Math.tan(vf / 2) * (suelo + pasaSuelo - margenArriba)),
                         radio * 1.04 / Math.tan(hf / 2));
      const visibleH = 2 * d * Math.tan(vf / 2);
      const centroEnPantalla = suelo + pasaSuelo - abajo / visibleH;
      const mira = new THREE.Vector3(centro.x, nivel0, centro.z);
      camera.position.set(mira.x + d * Math.cos(elev) * 0.7071, mira.y + d * Math.sin(elev), mira.z + d * Math.cos(elev) * 0.7071);
      camera.lookAt(mira);
      // rango de la cámara según el tamaño de la obra (un emplazamiento de cientos de metros queda lejos)
      camera.near = Math.max(0.5, (d - radio * 1.2) * 0.5);
      camera.far = d + radio * 1.5 + alto + 50;
      // el suelo del modelo cae sobre la línea de suelo de la pieza
      // centro horizontal del modelo: --modelo-centro-x en CSS (0 izquierda, 1 derecha; 0.5 por defecto)
      const cx = parseFloat(getComputedStyle(host).getPropertyValue("--modelo-centro-x")) || 0.5;
      camera.setViewOffset(w, h, -(cx - 0.5) * w, -(centroEnPantalla - 0.5) * h, w, h);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      // plano que pasa por la cámara y por la recta del piso que cae justo en la línea de suelo
      {
        const yNdc = 1 - 2 * suelo, piso = new THREE.Plane(new THREE.Vector3(0, 1, 0), -nivel0);
        const ray = new THREE.Ray(), a = new THREE.Vector3(), b = new THREE.Vector3();
        const enPiso = (xNdc, out) => {
          ray.origin.copy(camera.position);
          ray.direction.set(xNdc, yNdc, 0.5).unproject(camera).sub(camera.position).normalize();
          return ray.intersectPlane(piso, out);
        };
        if (enPiso(-0.9, a) && enPiso(0.9, b)) {
          planoGrilla.setFromCoplanarPoints(camera.position, a, b);
          if (planoGrilla.distanceToPoint(new THREE.Vector3(mira.x, nivel0, mira.z).sub(camera.position).multiplyScalar(3).add(camera.position)) < 0) planoGrilla.negate();
        }
      }
      if (quieto || !visible) render();
    }

    // obra lineal: tránsito (autos y tren) desde un JSON aparte; si no está, el modelo se anima igual
    const traficoP = lineal && opts.trafico ? fetch(opts.trafico).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null);
    let trafico = null;

    new THREE.GLTFLoader().load(opts.url, gltf => {
      const modelo = gltf.scene;
      rig.add(modelo);
      modelo.updateMatrixWorld(true);
      const muros = new THREE.Box3();
      const mallas = [];
      modelo.traverse(o => { if (o.isMesh) mallas.push(o); });
      const crudo = mallas.map(m => {
        const nombre = (m.name && /_Ifc/.test(m.name) ? m.name : (m.parent && m.parent.name) || "");
        const cls = (/_(Ifc[A-Za-z]+)_/.exec(nombre) || [])[1] || "IfcBuildingElementProxy";
        return { m, cls, sis: sistema(cls), geoF: posicionesFloat(m.geometry), caja: null };
      });
      const esMuro = c => c.cls === "IfcWall" || c.cls === "IfcWallStandardCase";

      // Enderezar: orientación dominante de las caras de muro (módulo 90°), para que la casa quede alineada con los ejes
      {
        const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
        let cx = 0, sy = 0;
        for (const c of crudo.filter(esMuro)) {
          const pos = c.geoF.attributes.position, idx = c.geoF.index, cnt = idx ? idx.count : pos.count;
          for (let i = 0; i < cnt; i += 3) {
            a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(c.m.matrixWorld);
            b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(c.m.matrixWorld).sub(a);
            d.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(c.m.matrixWorld).sub(a);
            n.crossVectors(b, d);
            const l = n.length();
            if (!l || Math.abs(n.y) / l > 0.2) continue;
            const th = Math.atan2(n.x, n.z);
            cx += l * Math.cos(4 * th); sy += l * Math.sin(4 * th);
          }
        }
        const alfa = Math.atan2(sy, cx) / 4;
        modelo.rotation.y = -alfa;
        // obra lineal: cientos de metros de largo y pocos de alto; se exagera la vertical para que se lean taludes y muros
        if (lineal) modelo.scale.y = opts.exageracion || 2.5;
        modelo.updateMatrixWorld(true);
      }
      // cajas exactas en el modelo ya enderezado (vértice por vértice: la caja local rotada quedaría inflada)
      const v = new THREE.Vector3();
      for (const c of crudo) {
        const pos = c.geoF.attributes.position;
        c.caja = new THREE.Box3();
        for (let i = 0; i < pos.count; i++) c.caja.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(c.m.matrixWorld));
        if (esMuro(c)) muros.union(c.caja);
      }
      if (lineal) { muros.makeEmpty(); for (const c of crudo) muros.union(c.caja); }
      const huella = muros.clone().expandByVector(new THREE.Vector3(2.5, 0, 2.5));

      // Niveles = cotas donde se acumula más superficie de losa (caras superiores). Las mallas vienen
      // agrupadas por planta, así que la cota mínima de una malla no sirve (la pileta arrastra la planta baja).
      const bins = new Map();
      {
        const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), cr = new THREE.Vector3();
        for (const c of crudo.filter(c => c.cls === "IfcSlab")) {
          const pos = c.geoF.attributes.position, idx = c.geoF.index, n = idx ? idx.count : pos.count;
          for (let i = 0; i < n; i += 3) {
            a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(c.m.matrixWorld);
            b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(c.m.matrixWorld);
            d.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(c.m.matrixWorld);
            const cx = (a.x + b.x + d.x) / 3, cz = (a.z + b.z + d.z) / 3;
            if (cx < muros.min.x || cx > muros.max.x || cz < muros.min.z || cz > muros.max.z) continue;
            const y = (a.y + b.y + d.y) / 3;
            b.sub(a); d.sub(a); cr.crossVectors(b, d);
            const l = cr.length();
            if (!l || Math.abs(cr.y) / l < 0.95) continue;
            const k = Math.round(y * 10);
            bins.set(k, (bins.get(k) || 0) + l / 2);
          }
        }
      }
      // Picos de superficie de losa (ventana de ±30 cm). Se toman de mayor a menor, separados al menos
      // 2,2 m: así una rampa de cochera, que reparte losa entre el subsuelo y la planta baja, no los funde.
      const ventana = k => { let a = 0; for (let d = -3; d <= 3; d++) a += bins.get(k + d) || 0; return a; };
      const picoCerca = k => { let m = k; for (let d = -3; d <= 3; d++) if ((bins.get(k + d) || 0) > (bins.get(m) || 0)) m = k + d; return m / 10; };
      const candidatos = [...bins.keys()].map(k => ({ y: picoCerca(k), area: ventana(k), propia: bins.get(k) }))
        .sort((p, q) => q.area - p.area || q.propia - p.propia);
      const mayorG = Math.max(1, candidatos.length ? candidatos[0].area : 1);
      const elegidos = [];
      for (const c of candidatos) {
        if (c.area < mayorG * 0.15) break;
        if (elegidos.every(e => Math.abs(e.y - c.y) >= 2.2)) elegidos.push(c);
      }
      elegidos.sort((p, q) => p.y - q.y);
      const niveles = elegidos.map(g => g.y - 0.2);
      if (!niveles.length) niveles.push(muros.min.y);
      nivel0 = lineal ? muros.min.y : niveles[0];
      const nivelDe = y => { let k = 0; niveles.forEach((n, i) => { if (n <= y + 0.35) k = i; }); return k; };
      // planta baja = el nivel más cercano a la cota 0 del modelo; por debajo, subsuelos
      let kPB = 0;
      niveles.forEach((n, i) => { if (Math.abs(n) < Math.abs(niveles[kPB])) kPB = i; });
      const arriba = niveles.length - 1 - kPB;
      const nombreNivel = k => {
        if (k < kPB) return kPB - k > 1 ? `subsuelo ${kPB - k}` : "subsuelo";
        if (k === kPB) return "planta baja";
        if (k === niveles.length - 1 && arriba > 1) return "cubierta";
        return arriba <= 2 ? "planta alta" : `piso ${k - kPB}`;
      };

      const tamH = muros.getSize(new THREE.Vector3());
      const dirLargo = tamH.x >= tamH.z ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const sobreEje = (b, f) => f(dirLargo.x * b.min.x + dirLargo.z * b.min.z, dirLargo.x * b.max.x + dirLargo.z * b.max.z);
      for (const c of crudo) {
        const { m, cls, sis, geoF, caja } = c;
        // fuera: terreno y todo lo que queda lejos de la huella (vegetación, cercos)
        const lejos = caja.min.x > huella.max.x || caja.max.x < huella.min.x || caja.min.z > huella.max.z || caja.max.z < huella.min.z ||
          (sis === "equipamiento" && (caja.min.x < huella.min.x || caja.max.x > huella.max.x || caja.min.z < huella.min.z || caja.max.z > huella.max.z));
        if (!lineal && (sis === "terreno" || lejos)) { m.visible = false; geoF.dispose(); continue; }

        let clave, sub = 0;
        const L = lineal ? (LINEAL[cls] || LINEAL_OTRO) : null;
        if (L) clave = L.clave;
        else if (sis === "estructura") {
          sub = SUB_ESTRUCTURA[cls];
          clave = caja.max.y <= nivel0 + 0.15 ? "F" : "E" + String(nivelDe(caja.min.y)).padStart(2, "0");
        } else clave = { cerramiento: "M", carpinteria: "N", terminacion: "O", equipamiento: "P" }[sis];

        const planoRelleno = new THREE.Plane(new THREE.Vector3(0, -1, 0), -1e3);
        const planoBorde = new THREE.Plane(new THREE.Vector3(0, -1, 0), -1e3);
        const r = L ? { color: L.color } : relleno(cls, sis, m.material);
        const solido = L ? true : !r.vidrio && (sis === "estructura" || sis === "cerramiento");
        // obra lineal: las superficies drapeadas (terreno, calzadas, veredas) van con sombreado suave
        const suave = lineal && cls.indexOf("IfcGeo") === 0 && cls !== "IfcGeoBalasto";
        if (suave) m.geometry.computeVertexNormals();
        m.material = new THREE.MeshStandardMaterial({
          color: r.color, roughness: 0.82, metalness: 0, flatShading: !suave,
          side: solido ? THREE.FrontSide : THREE.DoubleSide,
          transparent: !!r.vidrio, opacity: r.opacity || 1, depthWrite: !r.vidrio,
          polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
          clippingPlanes: [planoRelleno, corte]
        });
        // poché: las caras interiores de los sólidos sólo se ven donde el corte los abre
        let poche = null;
        if (solido) {
          // el poché va más atrás que el relleno: a distancia, la cara inferior de una capa fina no le gana a la superior
          poche = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ color: (L && L.poche) || PAL.lima, side: THREE.BackSide,
            polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8, clippingPlanes: [planoRelleno, corte] }));
          poche.visible = false;
          m.add(poche);
        }
        const bordes = new THREE.LineSegments(new THREE.EdgesGeometry(geoF, 28),
          new THREE.LineBasicMaterial({ color: PAL.lima, transparent: true, opacity: 0, clippingPlanes: [planoBorde, corte] }));
        m.add(bordes);
        geoF.dispose();
        const pieza = { m, cls, sis, clave, sub, bordes, poche, planoRelleno, planoBorde, minY: caja.min.y - 0.02, maxY: caja.max.y + 0.02, inicio: 0, orden: 0 };
        if (lineal) {
          // avance a lo largo del eje: se conserva lo que queda detrás del frente de obra (u <= frente)
          pieza.local = new THREE.Plane(dirLargo.clone().negate(), 0);
          sobreEje(caja, (a, b) => { pieza.minY = Math.min(a, b) - 0.5; pieza.maxY = Math.max(a, b) + 0.5; });
          pieza.terreno = cls === "IfcGeoTerreno";
        }
        piezas.push(pieza);
      }

      // Secuencia constructiva: fundaciones, estructura nivel por nivel, muros, carpinterías, terminaciones, equipamiento
      const tituloLineal = {};
      if (lineal) { for (const v of Object.values(LINEAL)) tituloLineal[v.clave] = v.titulo; tituloLineal.P = LINEAL_OTRO.titulo; }
      const titulo = k => lineal ? tituloLineal[k] : k === "F" ? "Fundaciones" : k[0] === "E" ? "Estructura · " + nombreNivel(+k.slice(1)) :
        { M: "Muros y cerramientos", N: "Carpinterías", O: "Terminaciones", P: "Equipamiento" }[k];
      const rango = k => lineal ? k.charCodeAt(0) : k === "F" ? 0 : k[0] === "E" ? 1 + +k.slice(1) : { M: 100, N: 101, O: 102, P: 103 }[k];
      const claves = [...new Set(piezas.map(p => p.clave))].sort((a, b) => rango(a) - rango(b));
      let t = 0.3;
      const DUR_PIEZA = lineal ? 0.85 : 0.5;   // la obra dura lo que una vuelta a velocidad tranquila (~9 s), después el corte (~4 s)
      claves.forEach((k, i) => {
        const grupo = piezas.filter(p => p.clave === k).sort((a, b) => a.sub - b.sub || a.minY - b.minY);
        const reparto = Math.min(0.5, 0.05 * (grupo.length - 1));
        grupo.forEach((p, j) => { p.inicio = t + (grupo.length > 1 ? reparto * j / (grupo.length - 1) : 0); });
        pasos.push({ inicio: t, texto: String(i + 1).padStart(2, "0") + " · " + titulo(k) });
        t += reparto + DUR_PIEZA;
      });
      piezas.sort((a, b) => a.inicio - b.inicio).forEach((p, i) => { p.orden = i / Math.max(1, piezas.length - 1); });

      const fin = t;
      const finObra = fin + 0.55;   // termina de rellenarse la última pieza
      // el corte barre la casa de punta a punta y la deja vacía: el ciclo vuelve a empezar desde cero, sin salto
      const sosten = lineal ? 2.6 : 0.6;
      T = { obra: finObra, corteIn: finObra + sosten, corteFin: finObra + sosten + 3.8 };
      T.loop = T.corteFin + 0.6;

      // Eje del corte longitudinal: el lado largo de la huella; el plano corta en el sentido del largo
      const tam = muros.getSize(new THREE.Vector3());
      muros.getCenter(centro);
      const largoEnX = tam.x >= tam.z;
      eje = largoEnX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);   // normal del plano = eje corto
      if (lineal) eje = largoEnX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);   // obra lineal: secciones transversales a lo largo de la traza
      // recorrido del corte: de un borde al otro de todo lo visible, medido sobre el eje corto
      ejeMin = Infinity; ejeMax = -Infinity;
      for (const c of crudo) if (c.m.visible) {
        for (const x of [c.caja.min.x, c.caja.max.x]) for (const z of [c.caja.min.z, c.caja.max.z]) {
          const u = eje.x * x + eje.z * z;
          ejeMin = Math.min(ejeMin, u); ejeMax = Math.max(ejeMax, u);
        }
      }

      // Giro: una vuelta completa por ciclo, continuo; casi toda mientras se construye. Más rápido mientras se construye, lento mientras corta;
      // la velocidad cambia de a poco y es la misma al final y al principio del ciclo (sin tirones en el loop).
      {
        const N = 800, dt = T.loop / N, lento = 0.2;
        const peso = t => t < T.corteIn - 1.2 ? 0 : t < T.corteIn ? ease((t - T.corteIn + 1.2) / 1.2) : t < T.corteFin ? 1 : 1 - ease((t - T.corteFin) / (T.loop - T.corteFin));
        let W = 0;
        for (let i = 0; i < N; i++) W += peso((i + 0.5) * dt) * dt;
        const rapido = (2 * Math.PI - lento * W) / (T.loop - W);
        tablaGiro = [0];
        for (let i = 0; i < N; i++) { const w = peso((i + 0.5) * dt); tablaGiro.push(tablaGiro[i] + (rapido + (lento - rapido) * w) * dt); }
        info.velocidad = { rapido: +rapido.toFixed(2), lento };
      }
      // en la mitad del corte, la cara cortada mira 30° al costado de la cámara (corte perspectivado)
      const hEje = Math.atan2(eje.x, eje.z), hCam = Math.PI / 4;
      base0 = hCam - THREE.MathUtils.degToRad(30) - hEje - giro((T.corteIn + T.corteFin) / 2);


      info = { ...info, niveles: niveles.map(n => +n.toFixed(2)), pasos: pasos.map(p => p.texto + ' @' + p.inicio.toFixed(1)), piezas: piezas.length };
      radio = 1;
      for (const c of crudo) if (c.m.visible)
        for (const x of [c.caja.min.x, c.caja.max.x]) for (const z of [c.caja.min.z, c.caja.max.z])
          radio = Math.max(radio, Math.hypot(x - centro.x, z - centro.z));
      // grilla de piso circular (gira con la casa sin que asomen esquinas por debajo de la línea de suelo)
      if (!lineal) {
        const R = radio * 1.08, paso = 1.5, pts = [];
        for (let x = -Math.floor(R / paso) * paso; x <= R; x += paso) {
          const h = Math.sqrt(Math.max(0, R * R - x * x));
          pts.push(x, 0, -h, x, 0, h, -h, 0, x, h, 0, x);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        const grilla = new THREE.LineSegments(geo, grillaMat);
        grilla.position.set(centro.x, nivel0 - 0.03, centro.z);
        rig.add(grilla);
      }
      alto = muros.max.y - nivel0;
      listo = true;
      encuadrar();
      if (opts.onReady) opts.onReady();
      traficoP.then(d => { if (d) armarTrafico(d, modelo); });
    }, xhr => { if (opts.onProgress) opts.onProgress(xhr.loaded, xhr.total); },
    err => { if (opts.onError) opts.onError(err); else console.error(err); });

    const lima = new THREE.Color(PAL.lima), reposo = new THREE.Color(PAL.profundo);
    let faseActual = "";

    // giro acumulado dentro de un ciclo (interpolado de la tabla)
    function giro(t) {
      const n = tablaGiro.length - 1, x = clamp(t / T.loop) * n, i = Math.min(n - 1, Math.floor(x));
      return mix(tablaGiro[i], tablaGiro[i + 1], x - i);
    }

    function pose(reloj) {
      const vuelta = Math.floor(reloj / T.loop), t = reloj % T.loop;
      const angulo = base0 + vuelta * 2 * Math.PI + giro(t);
      rig.rotation.y = angulo;
      rig.updateMatrixWorld(true);

      for (const p of piezas) {
        const dB = lineal ? 0.9 : 0.5, dR = lineal ? 0.95 : 0.55;
        const kb = ease((t - p.inicio) / dB);
        const kr = ease((t - p.inicio - 0.25) / dR);
        if (p.local) {
          p.local.constant = mix(p.minY, p.maxY, kr);
          p.planoRelleno.copy(p.local).applyMatrix4(rig.matrixWorld);
          p.local.constant = mix(p.minY, p.maxY, kb);
          p.planoBorde.copy(p.local).applyMatrix4(rig.matrixWorld);
        } else {
          p.planoRelleno.constant = mix(p.minY, p.maxY, kr);
          p.planoBorde.constant = mix(p.minY, p.maxY, kb);
        }
        const kq = ease((t - p.inicio - 0.8) / 0.8);
        const mat = p.bordes.material;
        mat.color.copy(lima).lerp(reposo, kq);
        const pico = p.terreno ? 0.5 : p.sis === "equipamiento" ? 0.5 : 0.95;
        const resto = p.terreno || p.sis === "equipamiento" || (lineal && p.cls.indexOf("IfcGeo") === 0) ? 0 : 0.3;
        mat.opacity = kb > 0 ? mix(pico, resto, kq) : 0;
        p.bordes.visible = mat.opacity > 0.01;
      }

      // corte longitudinal: el plano entra por el lado que da a la cámara y barre la casa hasta el otro borde.
      // No gira: va siempre paralelo al eje largo, pegado a la casa.
      const kc = t < T.corteIn ? 0 : ease((t - T.corteIn) / (T.corteFin - T.corteIn));
      const anguloCorte = base0 + vuelta * 2 * Math.PI + giro((T.corteIn + T.corteFin) / 2);
      const dirMundo = eje.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), anguloCorte);
      const signo = dirMundo.x * 0.7071 + dirMundo.z * 0.7071 >= 0 ? 1 : -1;
      // u = signo·(eje·p): cuanto mayor, más cerca de la cámara. Se conserva u <= frente.
      const uMin = signo > 0 ? ejeMin : -ejeMax, uMax = signo > 0 ? ejeMax : -ejeMin;
      const frente = mix(uMax + 0.3, uMin - 0.3, kc);
      corteLocal.normal.copy(eje).multiplyScalar(-signo);
      corteLocal.constant = t < T.corteIn ? 1e4 : frente;
      corte.copy(corteLocal).applyMatrix4(rig.matrixWorld);
      for (const p of piezas) if (p.poche) p.poche.visible = kc > 0.001;
      if (trafico) { rig.updateMatrixWorld(true); moverTrafico(t); }

      let fase = "";
      for (const paso of pasos) if (t >= paso.inicio) fase = paso.texto;
      if (t >= T.obra) fase = lineal ? "Obra en servicio" : "Modelo coordinado";
      if (t >= T.corteIn) fase = lineal ? "Secciones transversales" : "Corte longitudinal";
      if (fase !== faseActual) { faseActual = fase; if (opts.onPhase) opts.onPhase(fase); }
    }

    // ---- tránsito (obra lineal): todo es función del tiempo del ciclo, así __ir(t) es determinista ----
    function armarTrafico(d, modelo) {
      const exag = modelo.scale.y || 1;
      const pc = piezas.find(p => p.cls === "IfcGeoCalzada"), pb = piezas.find(p => p.cls === "IfcGeoBalasto");
      if (!pc || !pb) return;
      const caja = new THREE.Group();   // dentro del modelo (hereda el enderezado) sin la exageración vertical
      caja.scale.y = 1 / exag;
      modelo.add(caja);
      // planos de borde, en coordenadas del modelo: los vehículos entran y salen por los bordes de la obra
      const borde = (nx, c) => ({ local: new THREE.Plane(new THREE.Vector3(nx, 0, 0), c), mundo: new THREE.Plane() });
      const v = d.via, X = 197;
      const bAutos = [borde(1, X), borde(-1, X)], bTren = [borde(1, -v.x0), borde(-1, v.x1)];
      const clipAutos = [pc.planoRelleno, corte, ...bAutos.map(b => b.mundo)];
      const clipTren = [pb.planoRelleno, corte, ...bTren.map(b => b.mundo)];
      const mat = (color, clip) => new THREE.MeshBasicMaterial({ color, clippingPlanes: clip });
      const caja3 = (w, h, l, m, y0) => { const g = new THREE.BoxGeometry(l, h, w); g.translate(0, y0 + h / 2, 0); return new THREE.Mesh(g, m); };

      // vía: cuatro rieles (líneas de un píxel no titilan como cintas finas)
      const yR = (v.y + 0.15) * exag, pts = [];
      for (const z of v.vias) for (const dz of [-1.2, 1.2]) pts.push(v.x0, yR, z + dz, v.x1, yR, z + dz);
      const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      caja.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: PAL.muro, clippingPlanes: [pb.planoRelleno, corte] })));

      // tren: 4 coches oscuros sobre el balasto claro, con una franja lima en el techo y el frente lima
      const tren = new THREE.Group(), cuerpo = mat(PAL.petroleo, clipTren), techo = mat(PAL.lima, clipTren), nariz = mat(PAL.lima, clipTren);
      const LC = 22, GAP = 1, NC = 4, LT = NC * LC + (NC - 1) * GAP;
      for (let i = 0; i < NC; i++) {
        const c = new THREE.Group(); c.position.x = -i * (LC + GAP) - LC / 2;
        c.add(caja3(4.6, 5.2, LC, cuerpo, 0), caja3(1.2, 0.4, LC - 2, techo, 5.2));
        if (i === 0) { const n = caja3(4.3, 3.0, 1.2, nariz, 1.2); n.position.x = LC / 2 - 0.5; c.add(n); }
        tren.add(c);
      }
      tren.position.set(0, yR + 0.3, v.vias[v.tren.via]);
      if (v.tren.sentido < 0) tren.rotation.y = Math.PI;
      caja.add(tren);

      // autos: cuerpo lima con cabina petróleo, agrandados para que se lean a esta escala
      const cuerpoA = mat(PAL.lima, clipAutos), cabina = mat(PAL.petroleo, clipAutos);
      const rutas = d.rutas.map(r => {
        const P = r.puntos.map(q => new THREE.Vector3(q[0], q[1] * exag, q[2]));
        const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
        const autos = [];
        for (let i = 0; i < r.autos; i++) {
          const a = new THREE.Group();
          a.add(caja3(4.0, 2.2, 10, cuerpoA, 0), caja3(3.4, 1.2, 5, cabina, 2.2));
          caja.add(a); autos.push(a);
        }
        return { id: r.id, P, S, L: S[S.length - 1], autos };
      });
      const VA = 28, VT = 70;
      const tHero = T.obra + 1.8;   // el tren entra con la obra terminada y cruza el puente poco después
      // fase de cada auto; el primero de la ruta del bajo pasa bajo el puente cuando el tren lo cruza
      const h = d.hero;
      for (const r of rutas) {
        let s0 = 0;
        if (h && r.id === h.ruta) {
          let best = Infinity;
          r.P.forEach((q, i) => { const e = Math.hypot(q.x - h.x, q.z - h.z); if (e < best) { best = e; s0 = r.S[i]; } });
          s0 -= VA * tHero;
        }
        r.s0 = s0;
      }
      const xHero = h ? h.x + 2 : 37;
      trafico = { caja, tren, rutas, bAutos, bTren, LT, VA, VT, tHero, xHero };
      info.tHero = +tHero.toFixed(2);
    }
    function enRuta(r, s, out) {
      s = ((s % r.L) + r.L) % r.L;
      let lo = 0, hi = r.S.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.S[m] <= s) lo = m; else hi = m; }
      const a = r.P[lo], b = r.P[hi], k = (s - r.S[lo]) / Math.max(1e-6, r.S[hi] - r.S[lo]);
      out.position.set(mix(a.x, b.x, k), mix(a.y, b.y, k), mix(a.z, b.z, k));
      out.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
    }
    function moverTrafico(t) {
      const tr = trafico, mw = tr.caja.parent.matrixWorld;
      for (const b of tr.bAutos.concat(tr.bTren)) b.mundo.copy(b.local).applyMatrix4(mw);
      const veh = [];
      for (const r of tr.rutas) r.autos.forEach((a, i) => {
        enRuta(r, r.s0 + i * r.L / r.autos.length + tr.VA * t, a);
        veh.push({ id: r.id + i, x: +a.position.x.toFixed(1), y: +(a.position.y / (tr.caja.parent.scale.y || 1)).toFixed(2), z: +a.position.z.toFixed(1), rumbo: +a.rotation.y.toFixed(2) });
      });
      // el frente del tren: su mitad pasa por el puente en tHero
      const sen = tr.tren.rotation.y ? -1 : 1;
      const xf = tr.xHero + sen * (tr.LT / 2 + tr.VT * (t - tr.tHero));
      tr.tren.position.x = xf;
      tr.tren.visible = xf > -1e3 && xf - tr.LT < 1e3;
      veh.push({ id: "tren", x: +xf.toFixed(1), y: 0, z: +tr.tren.position.z.toFixed(1), rumbo: 0 });
      info.vehiculos = veh;
    }

    function render() { renderer.render(scene, camera); }

    let visible = true, reloj = 0, ultimo = performance.now(), raf = 0;
    function tick(ahora) {
      raf = 0;
      const dt = Math.max(0, Math.min(0.1, (ahora - ultimo) / 1000));
      ultimo = ahora;
      if (listo) { reloj += dt; pose(reloj); render(); }
      if (visible && !document.hidden) raf = requestAnimationFrame(tick);
    }
    function arrancar() {
      if (quieto) { if (listo) { pose(mix(T.corteIn, T.corteFin, 0.45)); render(); } return; }
      if (!raf && visible && !document.hidden) { ultimo = performance.now(); raf = requestAnimationFrame(tick); }
    }

    if ("IntersectionObserver" in window) {
      new IntersectionObserver(es => { visible = es[0].isIntersecting; arrancar(); }).observe(host);
    }
    document.addEventListener("visibilitychange", arrancar);
    new ResizeObserver(encuadrar).observe(host);
    const esperar = setInterval(() => { if (listo) { clearInterval(esperar); arrancar(); } }, 100);
    // para revisar la animación cuadro a cuadro: host.__ir(segundos)
    host.__ir = s => { reloj = s; if (listo) { pose(reloj); render(); } return Object.assign({ T }, info); };
    return { renderer };
  }

  // Montaje automático: <div data-modelo3d="ruta.glb">. Three se carga recién cuando la pieza se acerca a la pantalla.
  const CDN = "https://cdn.jsdelivr.net/npm/three@0.128.0/";
  const yo = document.currentScript;
  const LOCAL = yo && yo.dataset.three;   // carpeta con three.min.js y GLTFLoader.js (copia local, sin CDN)
  const script = src => new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = mal;
    document.head.appendChild(s);
  });
  async function asegurarThree() {
    if (!window.THREE) await script(LOCAL ? LOCAL + "three.min.js" : CDN + "build/three.min.js");
    if (!THREE.GLTFLoader) await script(LOCAL ? LOCAL + "GLTFLoader.js" : CDN + "examples/js/loaders/GLTFLoader.js");
  }
  function auto() {
    document.querySelectorAll("[data-modelo3d]").forEach(el => {
      const fig = el.closest("figure") || el.parentElement || el;
      const fase = fig.querySelector("[data-fase]");
      const carga = fig.querySelector(".modelo3d-carga");
      const empezar = async () => {
        try {
          await asegurarThree();
          mount(el, {
            url: el.dataset.modelo3d,
            suelo: el.dataset.suelo ? +el.dataset.suelo : undefined,
            modo: el.dataset.modo,
            trafico: el.dataset.trafico,
            onProgress: (a, b) => { if (carga) carga.textContent = b ? `Cargando modelo · ${Math.round(a / b * 100)}%` : `Cargando modelo · ${(a / 1048576).toFixed(1)} MB`; },
            onReady: () => { if (carga) carga.remove(); },
            onPhase: f => { if (fase) fase.textContent = f; },
            onError: () => { if (carga) carga.textContent = "No se pudo cargar el modelo"; }
          });
        } catch (e) { if (carga) carga.textContent = "No se pudo cargar el modelo"; }
      };
      if (!("IntersectionObserver" in window)) return empezar();
      const io = new IntersectionObserver(es => {
        if (es[0].isIntersecting) { io.disconnect(); empezar(); }
      }, { rootMargin: "400px 0px" });
      io.observe(el);
    });
  }

  window.ModeloConstruccion = { mount, auto };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto);
  else auto();
})();
