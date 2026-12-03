// world.js — the 3D Sunset Coast (Three.js). Race rules live in race.js.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three-addons/loaders/GLTFLoader.js';
import { buildTrack, trackPointAt, obstacles, HALF_WIDTH, PAD_HALF_LEN, PAD_HALF_WID, wrapDelta } from './track.js';

export const SCALE = 0.08; // 1 px of the 2D track = 0.08 world units
const ROAD_HALF = HALF_WIDTH * SCALE; // 7.6

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function radialTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// Build a low-poly open-wheel-style racer from boxes, facing +X.
export function buildCarMesh(colorHex, darkHex) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const paint = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.35, metalness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141c2e, roughness: 0.15, metalness: 0.6 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.95 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.4 });

  const add = (geo, mat, x, y, z, parent = body) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  // Main body + nose taper + racing stripe.
  add(new THREE.BoxGeometry(4.4, 0.5, 2.0), paint, 0, 0.55, 0);
  add(new THREE.BoxGeometry(1.3, 0.36, 1.7), paint, 2.2, 0.48, 0);
  add(new THREE.BoxGeometry(4.42, 0.07, 0.5), white, 0, 0.83, 0);
  // Cockpit glass + driver helmet.
  add(new THREE.BoxGeometry(1.9, 0.5, 1.5), dark, -0.35, 1.0, 0);
  const helmet = add(new THREE.SphereGeometry(0.34, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }), -0.25, 1.38, 0);
  // Rear wing + struts.
  add(new THREE.BoxGeometry(0.16, 0.08, 2.2), paint, -2.15, 1.18, 0);
  add(new THREE.BoxGeometry(0.1, 0.4, 0.1), dark, -2.15, 0.95, 0.7);
  add(new THREE.BoxGeometry(0.1, 0.4, 0.1), dark, -2.15, 0.95, -0.7);
  // Headlights.
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff2b0, emissive: 0xffdf6a, emissiveIntensity: 0.9 });
  add(new THREE.BoxGeometry(0.08, 0.16, 0.3), lamp, 2.86, 0.5, 0.55);
  add(new THREE.BoxGeometry(0.08, 0.16, 0.3), lamp, 2.86, 0.5, -0.55);
  // Wheels with visible spokes (spin shows at speed).
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 14);
  wheelGeo.rotateX(Math.PI / 2);
  const wheels = [];
  const spokeGeo = new THREE.BoxGeometry(0.1, 0.72, 0.38);
  for (const [wx, wz, front] of [[1.45, 0.98, true], [1.45, -0.98, true], [-1.45, 0.98, false], [-1.45, -0.98, false]]) {
    const steer = new THREE.Group();
    steer.position.set(wx, 0.42, wz);
    const w = new THREE.Mesh(wheelGeo, tyre);
    w.castShadow = true;
    const s1 = new THREE.Mesh(spokeGeo, new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.4, metalness: 0.7 }));
    const s2 = s1.clone();
    s2.rotation.z = Math.PI / 2;
    w.add(s1, s2);
    steer.add(w);
    body.add(steer);
    wheels.push({ steer, mesh: w, front });
  }
  g.userData = { body, wheels, helmet, paint, darkHex };
  return g;
}

export class World {
  constructor(container) {
    this.container = container;
    this.track = buildTrack();
    this.camMode = 'chase';
    this.shakeT = 0;
    this.shakeAmp = 0;
    this.fovKick = 0;
    this.orbitT = 0;
    this.time = 0;

    const _qp = new URLSearchParams(location.search);
    this.renderer = new THREE.WebGLRenderer({ antialias: !_qp.has('noaa'), powerPreference: 'high-performance' });
    this.lowFx = _qp.has('noshadow');
    this.renderer.setPixelRatio(_qp.has('pr') ? parseFloat(_qp.get('pr')) || 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderer.shadowMap.enabled = !this.lowFx;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Sunset gradient sky.
    const skyTex = canvasTexture(512, (g, s) => {
      const grad = g.createLinearGradient(0, 0, 0, s);
      grad.addColorStop(0, '#1d0f3d');
      grad.addColorStop(0.42, '#5b2166');
      grad.addColorStop(0.62, '#c94b6d');
      grad.addColorStop(0.78, '#ff7a3c');
      grad.addColorStop(1, '#ffc46b');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
    skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping;
    this.scene.background = skyTex;
    this.scene.fog = new THREE.Fog(0x53305a, 150, 560);

    this.camera = new THREE.PerspectiveCamera(62, 1280 / 720, 0.1, 1200);
    this.camera.position.set(90, 20, 130);
    this._camPos = this.camera.position.clone();
    this._lookAt = new THREE.Vector3(112, 0, 156);

    // Warm low sun + purple sky fill.
    this.sun = new THREE.DirectionalLight(0xffb36b, 2.6);
    this.sun.castShadow = !this.lowFx;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 10; sc.far = 500;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(new THREE.HemisphereLight(0x8a6cff, 0x3a2415, 0.85));

    this._buildSkyProps();
    this._buildGround();
    this._buildRoad();
    this._buildProps();
    this._buildLighthouse();
    this._buildParticles();

    this.carMeshes = new Map();
    this.padMeshes = [];
    this.padGlow = [];
    this.padBeams = [];
    // The Blender-built sports car (assets/sportscar.glb, made by
    // tools/make_sportscar.py; it replaced the kart in the 2026-12-03
    // difficulty round). Loads in the background while the title shows;
    // cars built before it arrives use the box car and are swapped in
    // place once it lands, so a fast START never sees a missing model.
    this.carTemplate = null;
    this._carPending = false;
    this._raceCars = null;
    new GLTFLoader().loadAsync('assets/sportscar.glb').then((gltf) => {
      this.carTemplate = gltf.scene;
      this.carTemplate.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      if (this._carPending) this._swapToCar();
    }).catch(() => { /* keep the box cars */ });
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth || 1280;
    const h = this.container.clientHeight || 720;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ---- static scenery ----
  _buildSkyProps() {
    // Low sun disc + glow, ahead-east so it sits over the main straight.
    const sunTex = radialTexture('rgba(255,236,170,1)', 'rgba(255,110,40,0)');
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, fog: false, depthWrite: false }));
    sun.position.set(560, 52, 330);
    sun.scale.set(150, 150, 1);
    this.scene.add(sun);
    // Drifting clouds: flattened pink-white blobs.
    this.clouds = [];
    const rnd = mulberry32(42);
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffd9c2, transparent: true, opacity: 0.85, fog: false });
    for (let i = 0; i < 14; i++) {
      const cl = new THREE.Group();
      const n = 3 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(6 + rnd() * 7, 10, 8), cloudMat);
        s.position.set(j * 9 - n * 4 + rnd() * 4, rnd() * 2, rnd() * 6 - 3);
        s.scale.y = 0.32;
        cl.add(s);
      }
      cl.position.set(rnd() * 500 - 100, 55 + rnd() * 55, rnd() * 420 - 60);
      cl.userData.speed = 0.8 + rnd() * 1.2;
      this.scene.add(cl);
      this.clouds.push(cl);
    }
  }

  _buildGround() {
    // Dry coastal ground. It ends at the beach (z=186): the sea used to
    // start 130 units south and read as a thin band — now the beach is
    // 30 units off the southern road and the sea fills the horizon.
    const gTex = canvasTexture(256, (g, s) => {
      g.fillStyle = '#b08a5e';
      g.fillRect(0, 0, s, s);
      const rnd = mulberry32(7);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = rnd() > 0.5 ? 'rgba(140,100,60,0.25)' : 'rgba(200,160,110,0.25)';
        g.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 3, 2 + rnd() * 3);
      }
    });
    gTex.repeat.set(24, 18);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 280),
      new THREE.MeshStandardMaterial({ map: gTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(144, -0.15, 46);
    ground.receiveShadow = true;
    this.scene.add(ground);
    // Sea to the south + beach strip. The sea sits ABOVE the ground plane
    // (y -0.05 vs -0.15) so it is never hidden by it where they overlap.
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 260),
      new THREE.MeshStandardMaterial({ color: 0x1e4d6e, roughness: 0.18, metalness: 0.35 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(144, -0.05, 334);
    this.scene.add(sea);
    const beach = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 18),
      new THREE.MeshStandardMaterial({ color: 0xd9b380, roughness: 1 }));
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(144, -0.1, 195);
    beach.receiveShadow = true;
    this.scene.add(beach);
    // Distant islands on the horizon, for depth when the road runs south.
    const islandMat = new THREE.MeshStandardMaterial({ color: 0x2e5d43, roughness: 1 });
    const islandSand = new THREE.MeshStandardMaterial({ color: 0xd9b380, roughness: 1 });
    for (const [ix, iz, ir, ih] of [[60, 350, 26, 9], [150, 420, 34, 12], [235, 355, 22, 7]]) {
      const isl = new THREE.Mesh(new THREE.ConeGeometry(ir, ih, 9), islandMat);
      isl.position.set(ix, -0.4 + ih / 2 - 0.5, iz);
      this.scene.add(isl);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(ir * 0.98, ir * 1.06, 1.2, 9), islandSand);
      rim.position.set(ix, 0.1, iz);
      this.scene.add(rim);
    }
  }

  _trackFrames() {
    const t = this.track;
    const pts = [];
    const n = t.count;
    for (let i = 0; i < n; i++) {
      const s = (i / n) * t.total;
      const p = trackPointAt(t, s);
      pts.push({
        x: p.x * SCALE, z: p.y * SCALE,
        fx: Math.cos(p.angle), fz: Math.sin(p.angle),
        lx: -Math.sin(p.angle), lz: Math.cos(p.angle),
        s, angle: p.angle,
      });
    }
    return pts;
  }

  _buildRoad() {
    const pts = this._trackFrames();
    const n = pts.length;
    const strip = (offsetA, offsetB, colorFn, y = 0.02, uvScale = 12) => {
      const pos = [], col = [], uv = [], idx = [];
      const cA = new THREE.Color(), cB = new THREE.Color();
      let dist = 0;
      for (let i = 0; i <= n; i++) {
        const p = pts[i % n];
        const q = pts[(i + 1) % n];
        if (i > 0) dist += Math.hypot(q.x - p.x, q.z - p.z);
        const [ca, cb] = colorFn(i % n, dist);
        cA.set(ca); cB.set(cb);
        pos.push(p.x + p.lx * offsetA, y, p.z + p.lz * offsetA,
                 p.x + p.lx * offsetB, y, p.z + p.lz * offsetB);
        col.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b);
        uv.push(0, dist / uvScale, 1, dist / uvScale);
        if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };

    // Asphalt with a noise texture.
    const asphaltTex = canvasTexture(128, (g, s) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, s, s);
      const rnd = mulberry32(11);
      for (let i = 0; i < 1500; i++) {
        const v = 150 + Math.floor(rnd() * 60);
        g.fillStyle = `rgb(${v},${v},${v + 8})`;
        g.fillRect(rnd() * s, rnd() * s, 2, 2);
      }
    });
    asphaltTex.repeat.set(1, 1);
    const roadGeo = strip(-ROAD_HALF, ROAD_HALF, () => [0xffffff, 0xffffff], 0.0, 10);
    const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({
      color: 0x3a3a46, map: asphaltTex, roughness: 0.92 }));
    road.receiveShadow = true;
    this.scene.add(road);

    // Red/white curbs on both edges.
    const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    for (const side of [1, -1]) {
      const a = side * ROAD_HALF, b = side * (ROAD_HALF + 1.7);
      const geo = strip(Math.min(a, b), Math.max(a, b),
        (i) => (Math.floor(i / 5) % 2 === 0 ? [0xd92b2b, 0xd92b2b] : [0xf2ede2, 0xf2ede2]), 0.03);
      const curb = new THREE.Mesh(geo, curbMat);
      curb.receiveShadow = true;
      this.scene.add(curb);
    }
    // Solid white edge lines.
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xf2ede2 });
    for (const side of [1, -1]) {
      const geo = strip(side * (ROAD_HALF - 0.5), side * (ROAD_HALF - 0.15), () => [0xffffff, 0xffffff], 0.04);
      this.scene.add(new THREE.Mesh(geo, edgeMat));
    }
    // Dashed centre line.
    const dashPos = [], dashIdx = [];
    let v = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      if (Math.floor(i / 7) % 2 === 0) {
        const base = v;
        dashPos.push(p.x - p.lx * 0.28, 0.05, p.z - p.lz * 0.28,
                     p.x + p.lx * 0.28, 0.05, p.z + p.lz * 0.28,
                     q.x - q.lx * 0.28, 0.05, q.z - q.lz * 0.28,
                     q.x + q.lx * 0.28, 0.05, q.z + q.lz * 0.28);
        dashIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        v += 4;
      }
    }
    const dashGeo = new THREE.BufferGeometry();
    dashGeo.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
    dashGeo.setIndex(dashIdx);
    dashGeo.computeVertexNormals();
    this.scene.add(new THREE.Mesh(dashGeo, new THREE.MeshBasicMaterial({ color: 0xffe9a8 })));

    // Rubbered-in racing line: a translucent dark band down the middle
    // of the road, where the tyres have laid rubber.
    const lineGeo = strip(-1.7, 1.7, () => [0xffffff, 0xffffff], 0.035);
    this.scene.add(new THREE.Mesh(lineGeo, new THREE.MeshStandardMaterial({
      color: 0x241a20, transparent: true, opacity: 0.38,
      roughness: 1, depthWrite: false })));

    // Checkered start line at s = 0.
    const chkTex = canvasTexture(64, (g, s) => {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 ? '#111111' : '#f5f5f0';
        g.fillRect((x * s) / 8, (y * s) / 8, s / 8, s / 8);
      }
    });
    const p0 = pts[0];
    const start = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_HALF * 2, 3),
      new THREE.MeshStandardMaterial({ map: chkTex, roughness: 0.7 }));
    start.rotation.x = -Math.PI / 2;
    start.rotation.z = -p0.angle;
    start.position.set(p0.x, 0.06, p0.z);
    this.scene.add(start);
    this._frames = pts;
  }

  _buildProps() {
    const rnd = mulberry32(99);
    const pts = this._frames;
    const n = pts.length;

    // Barriers: instanced boxes hugging both edges of the whole circuit.
    const barrierGeo = new THREE.BoxGeometry(2.4, 0.9, 0.4);
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.7 });
    const spots = [];
    for (let i = 0; i < n; i += 5) {
      const p = pts[i];
      for (const side of [1, -1]) {
        const off = side * (ROAD_HALF + 2.4);
        spots.push({ x: p.x + p.lx * off, z: p.z + p.lz * off, a: p.angle });
      }
    }
    const barriers = new THREE.InstancedMesh(barrierGeo, barrierMat, spots.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    spots.forEach((s, i) => {
      e.set(0, -s.a, 0);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(s.x, 0.45, s.z), q, new THREE.Vector3(1, 1, 1));
      barriers.setMatrixAt(i, m4);
    });
    barriers.castShadow = true;
    barriers.receiveShadow = true;
    this.scene.add(barriers);
    // Orange caps on the barriers.
    const capGeo = new THREE.BoxGeometry(2.44, 0.14, 0.44);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xe86a1e, roughness: 0.6 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, spots.length);
    spots.forEach((s, i) => {
      e.set(0, -s.a, 0);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(s.x, 0.97, s.z), q, new THREE.Vector3(1, 1, 1));
      caps.setMatrixAt(i, m4);
    });
    this.scene.add(caps);

    // Palms, scattered outside the road.
    const palmSpots = [];
    for (let i = 0; i < n; i += 9) {
      const p = pts[i];
      const side = rnd() > 0.5 ? 1 : -1;
      const off = side * (ROAD_HALF + 6 + rnd() * 14);
      const x = p.x + p.lx * off, z = p.z + p.lz * off;
      if (z > 165 || x < 4 || x > 284 || z < 4 || z > 188) continue; // keep off the sea/beach/edges
      if (Math.abs(x - 112) < 26 && Math.abs(z - 128) < 12) continue; // grandstand clearing
      palmSpots.push({ x, z, h: 5.5 + rnd() * 3, lean: (rnd() - 0.5) * 0.2 });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 1, 7);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    // Fronds are tapered cone blades (wide at the trunk, sharp at the
    // tip), flattened and drooped — not flat planks. Two rings alternate:
    // an upper ring angled up, a lower ring drooping further.
    const frondGeo = new THREE.ConeGeometry(0.55, 3.8, 4);
    frondGeo.rotateZ(-Math.PI / 2);
    frondGeo.scale(1, 0.22, 1);
    frondGeo.translate(1.9, 0, 0);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3d, roughness: 0.9, side: THREE.DoubleSide });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length * 8);
    palmSpots.forEach((s, i) => {
      e.set(0, rnd() * Math.PI * 2, s.lean);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, s.h, 1));
      trunks.setMatrixAt(i, m4);
      for (let f = 0; f < 8; f++) {
        const a = (f / 8) * Math.PI * 2 + rnd() * 0.3;
        const low = f % 2;
        e.set(0, a, 0.35 + low * 0.45 + rnd() * 0.2);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(s.x, s.h - low * 0.4, s.z), q, new THREE.Vector3(1, 1, 1));
        fronds.setMatrixAt(i * 8 + f, m4);
      }
    });
    trunks.castShadow = true;
    fronds.castShadow = true;
    this.scene.add(trunks, fronds);

    // Broadleaf trees (round canopy) for variety, every 13th sample.
    const broad = [];
    for (let i = 4; i < n; i += 13) {
      const p = pts[i];
      const side = rnd() > 0.5 ? 1 : -1;
      const off = side * (ROAD_HALF + 9 + rnd() * 12);
      const x = p.x + p.lx * off, z = p.z + p.lz * off;
      if (z > 165 || x < 4 || x > 284 || z < 4 || z > 188) continue;
      if (Math.abs(x - 112) < 26 && Math.abs(z - 128) < 12) continue;
      broad.push({ x, z, h: 4 + rnd() * 2.5, r: 2.2 + rnd() * 1.2 });
    }
    const bTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, broad.length);
    const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2e6b2a, roughness: 1, flatShading: true });
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, broad.length);
    broad.forEach((s, i) => {
      e.set(0, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.15);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, s.h, 1));
      bTrunks.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(s.x, s.h + s.r * 0.7, s.z), q, new THREE.Vector3(s.r, s.r * 0.85, s.r));
      canopies.setMatrixAt(i, m4);
    });
    bTrunks.castShadow = true; canopies.castShadow = true;
    this.scene.add(bTrunks, canopies);

    // Obstacles on the road (from track.js): the visible hazard IS the
    // collision zone in race.js. Cones orange, rocks dark grey.
    const obs = obstacles(this.track);
    const mkObs = (geo, mat, list) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((ob, i) => {
        const p = trackPointAt(this.track, ob.s);
        const x = (p.x - Math.sin(p.angle) * ob.d) * SCALE;
        const z = (p.y + Math.cos(p.angle) * ob.d) * SCALE;
        e.set(0, rnd() * Math.PI * 2, 0);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(x, 0.55, z), q, new THREE.Vector3(1, 1, 1));
        m.setMatrixAt(i, m4);
      });
      m.castShadow = true;
      this.scene.add(m);
    };
    mkObs(new THREE.ConeGeometry(0.5, 1.2, 8), new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.6 }), obs.filter((o) => o.k === 0));
    mkObs(new THREE.DodecahedronGeometry(0.9, 0), new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 1, flatShading: true }), obs.filter((o) => o.k === 1));

    // Grandstand, north side of the start straight.
    const stand = new THREE.Group();
    const concrete = new THREE.MeshStandardMaterial({ color: 0xcfc8bd, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6 });
    for (let tier = 0; tier < 3; tier++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(46, 2.2, 4), concrete);
      step.position.set(0, 1.1 + tier * 2.2, -tier * 4);
      step.castShadow = true; step.receiveShadow = true;
      stand.add(step);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(48, 0.5, 14), roofMat);
    roof.position.set(0, 9.6, -5);
    roof.castShadow = true;
    stand.add(roof);
    for (const px of [-20, 0, 20]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9.6, 0.6), concrete);
      post.position.set(px, 4.8, -9);
      stand.add(post);
    }
    // Crowd dots on the tiers.
    const crowdGeo = new THREE.BoxGeometry(0.7, 0.9, 0.7);
    const crowdMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
    const crowd = new THREE.InstancedMesh(crowdGeo, crowdMat, 120);
    const crowdCols = [0xff5d5d, 0xffd23e, 0x7df9ff, 0xffffff, 0x9dff6e, 0xff9de2];
    const col = new THREE.Color();
    for (let i = 0; i < 120; i++) {
      const tier = i % 3;
      m4.compose(
        new THREE.Vector3(-21 + (i % 30) * 1.5 + (tier % 2) * 0.6, 2.6 + tier * 2.2, -tier * 4),
        q.identity(), new THREE.Vector3(1, 1, 1));
      crowd.setMatrixAt(i, m4);
      crowd.setColorAt(i, col.setHex(crowdCols[i % crowdCols.length]));
    }
    stand.add(crowd);
    stand.position.set(112, 0, 122);
    this.scene.add(stand);

    // Start gantry: posts + beam + checkered banner across the road at s=0.
    const p0 = pts[0];
    const gantry = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x222233, roughness: 0.6, metalness: 0.4 });
    for (const side of [1, -1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 7, 0.7), postMat);
      post.position.set(p0.lx * side * (ROAD_HALF + 1.5), 3.5, p0.lz * side * (ROAD_HALF + 1.5));
      post.castShadow = true;
      gantry.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, ROAD_HALF * 2 + 4), postMat);
    beam.position.set(0, 6.6, 0);
    beam.castShadow = true;
    gantry.add(beam);
    const bannerTex = canvasTexture(128, (g, s) => {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) {
        g.fillStyle = (x + y) % 2 ? '#111111' : '#f5f5f0';
        g.fillRect((x * s) / 16, (y * s) / 4, s / 16, s / 4);
      }
    });
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2 + 2, 1.3),
      new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide, roughness: 0.7 }));
    banner.position.set(0, 5.6, 0);
    gantry.add(banner);
    gantry.position.set(p0.x, 0, p0.z);
    gantry.rotation.y = -p0.angle;
    this.scene.add(gantry);
  }

  // The landmark: a red-and-white lighthouse on the beach at the south
  // end of the west straight — exactly where the cover shot looks when
  // the car heads south toward the sea. One glance has to read "sunset
  // coast": lighthouse + sea + low sun do that. Its beam sweeps slowly,
  // so the landmark is alive in motion as well as in stills.
  _buildLighthouse() {
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.7 });
    const red = new THREE.MeshStandardMaterial({ color: 0xd92b2b, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222233, roughness: 0.6, metalness: 0.4 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.15, metalness: 0.6 });
    const rock = new THREE.MeshStandardMaterial({ color: 0x5a5560, roughness: 1 });
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    add(new THREE.ConeGeometry(6, 3, 9), rock, 0, 1.5, 0);
    add(new THREE.CylinderGeometry(2.6, 3.0, 7, 12), white, 0, 6.5, 0);
    add(new THREE.CylinderGeometry(2.3, 2.6, 6, 12), red, 0, 13, 0);
    add(new THREE.CylinderGeometry(2.0, 2.3, 5, 12), white, 0, 18.5, 0);
    add(new THREE.CylinderGeometry(3.0, 3.0, 0.8, 12), dark, 0, 21.4, 0);
    add(new THREE.CylinderGeometry(1.8, 1.8, 2.6, 12), glass, 0, 23, 0);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xffdf6a, emissive: 0xffdf6a, emissiveIntensity: 2 }));
    lamp.position.set(0, 23, 0);
    g.add(lamp);
    add(new THREE.ConeGeometry(2.2, 1.8, 12), dark, 0, 25.2, 0);
    g.position.set(30, 0, 195);
    this.scene.add(g);
    // Rotating beam: two opposite cones, apex at the lamp, widening out.
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe9a8, transparent: true, opacity: 0.13,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      side: THREE.DoubleSide });
    const beam = new THREE.Group();
    const coneGeo = new THREE.ConeGeometry(4.5, 46, 10);
    const beamA = new THREE.Mesh(coneGeo, beamMat);
    beamA.rotation.z = Math.PI / 2; // apex toward -X, base toward +X
    beamA.position.x = 23;
    const beamB = new THREE.Mesh(coneGeo, beamMat);
    beamB.rotation.z = -Math.PI / 2;
    beamB.position.x = -23;
    beam.add(beamA, beamB);
    beam.position.set(30, 23, 195);
    this.scene.add(beam);
    this.lighthouseBeam = beam;
  }

  _buildParticles() {
    // Drift smoke: pooled sprites with a soft radial texture.
    this.smokeTex = radialTexture('rgba(220,220,220,0.85)', 'rgba(220,220,220,0)');
    this.smokePool = [];
    for (let i = 0; i < 48; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.smokeTex, transparent: true, opacity: 0, depthWrite: false }));
      sp.visible = false;
      sp.userData = { life: 0, max: 1, vel: new THREE.Vector3() };
      this.scene.add(sp);
      this.smokePool.push(sp);
    }
    // Nitro flames: pooled additive cones at the exhausts.
    this.flamePool = [];
    const flameGeo = new THREE.ConeGeometry(0.34, 1.5, 8);
    flameGeo.rotateZ(Math.PI / 2); // point backwards (-X)
    for (let i = 0; i < 16; i++) {
      const f = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({
        color: 0xffa62b, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      f.visible = false;
      f.userData = { life: 0 };
      this.scene.add(f);
      this.flamePool.push(f);
    }
  }

  // ---- cars ----
  clearCars() {
    for (const mesh of this.carMeshes.values()) this.scene.remove(mesh);
    this.carMeshes.clear();
    for (const m of this.padMeshes) this.scene.remove(m);
    for (const g of this.padGlow) this.scene.remove(g);
    for (const b of this.padBeams) this.scene.remove(b);
    this.padMeshes = [];
    this.padGlow = [];
    this.padBeams = [];
  }

  // Snap the chase camera behind a car immediately (race start: no sweep).
  snapCamera(car) {
    const fwd = new THREE.Vector3(Math.cos(car.angle), 0, Math.sin(car.angle));
    const pos = new THREE.Vector3(car.x * SCALE, 0, car.y * SCALE);
    this._camPos.copy(pos.clone().addScaledVector(fwd, -11).add(new THREE.Vector3(0, 4.4, 0)));
    this._lookAt.copy(pos.clone().addScaledVector(fwd, 17).add(new THREE.Vector3(0, 1.0, 0)));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._lookAt);
  }

  // Build one car's mesh: the Blender sports car when loaded, else the
  // box car fallback. The GLB is cloned per car and its "Paint" material
  // is replaced with a per-car instance in the car's colour.
  _buildCarMesh(car) {
    if (!this.carTemplate) return buildCarMesh(car.color, car.dark);
    const clone = this.carTemplate.clone(true);
    const paintMat = new THREE.MeshStandardMaterial({
      color: car.color, roughness: 0.35, metalness: 0.25 });
    clone.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const replaced = ms.map((m) => (m && m.name === 'Paint' ? paintMat : m));
      o.material = Array.isArray(o.material) ? replaced : replaced[0];
    });
    const body = clone.getObjectByName('Body');
    const helmet = clone.getObjectByName('Helmet');
    const wheels = [];
    for (const [name, front] of [['WheelFL', true], ['WheelFR', true],
                                 ['WheelRL', false], ['WheelRR', false]]) {
      const mesh = clone.getObjectByName(name);
      if (!mesh) continue;
      const steerName = front ? 'Steer' + name.slice(5) : null;
      const steer = steerName ? clone.getObjectByName(steerName) : mesh;
      wheels.push({ steer, mesh, front });
    }
    clone.userData = { body, wheels, helmet, paint: paintMat };
    return clone;
  }

  // Swap box cars for the sports car once the GLB has loaded (only used
  // when a race started before the load finished, e.g. ?shot= auto-start).
  _swapToCar() {
    if (!this.carTemplate || !this._carPending || !this._raceCars) return;
    this._carPending = false;
    for (const car of this._raceCars) {
      const old = this.carMeshes.get(car);
      if (old) this.scene.remove(old);
      const mesh = this._buildCarMesh(car);
      this.scene.add(mesh);
      this.carMeshes.set(car, mesh);
      this.syncCar(car, 0);
    }
  }

  addCars(cars) {
    this._raceCars = cars;
    this._carPending = !this.carTemplate;
    for (const car of cars) {
      const mesh = this._buildCarMesh(car);
      this.scene.add(mesh);
      this.carMeshes.set(car, mesh);
      this.syncCar(car, 0);
    }
  }

  syncCar(car, dt) {
    const mesh = this.carMeshes.get(car);
    if (!mesh) return;
    mesh.position.set(car.x * SCALE, 0, car.y * SCALE);
    mesh.rotation.y = -car.angle;
    const u = mesh.userData;
    // Roll into corners, pitch on accel/brake — subtle, keeps the car planted.
    const rollTarget = THREE.MathUtils.clamp(-car.vd * 0.0009, -0.09, 0.09);
    const pitchTarget = THREE.MathUtils.clamp(-car.v * 0.00002, -0.03, 0.03);
    u.body.rotation.x = rollTarget;
    u.body.rotation.z = pitchTarget;
    // Wheels: front steer yaw + spin from speed.
    const steerYaw = THREE.MathUtils.clamp(car.vd * 0.0012, -0.4, 0.4);
    for (const w of u.wheels) {
      if (w.front) w.steer.rotation.y = -steerYaw;
      w.mesh.rotation.z -= (car.v * SCALE * dt) / 0.42;
    }
  }

  addPads(pads) {
    // The pad IS the pickup zone (PAD_HALF_LEN x PAD_HALF_WID).
    const chevTex = canvasTexture(256, (g, s) => {
      g.fillStyle = '#003a3a';
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#00fff0';
      for (let i = 0; i < 3; i++) {
        const x0 = 30 + i * 78;
        g.beginPath();
        g.moveTo(x0, 28); g.lineTo(x0 + 52, 128); g.lineTo(x0, 228);
        g.lineTo(x0 + 34, 228); g.lineTo(x0 + 86, 128); g.lineTo(x0 + 34, 28);
        g.closePath();
        g.fill();
      }
    });
    const glowTex = radialTexture('rgba(0,255,240,0.9)', 'rgba(0,255,240,0)');
    const padLen = PAD_HALF_LEN * 2 * SCALE; // 5.44 world units
    const padWid = PAD_HALF_WID * 2 * SCALE; // 9.6 world units
    for (const pad of pads) {
      const p = trackPointAt(this.track, pad.s);
      const x = (p.x - Math.sin(p.angle) * pad.d) * SCALE;
      const z = (p.y + Math.cos(p.angle) * pad.d) * SCALE;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(padLen, 0.18, padWid),
        new THREE.MeshStandardMaterial({
          map: chevTex, color: 0x00e5d4,
          emissive: 0x00fff0, emissiveMap: chevTex, emissiveIntensity: 1.2,
          roughness: 0.3 }));
      mesh.position.set(x, 0.12, z);
      mesh.rotation.y = -p.angle;
      this.scene.add(mesh);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.5, depthWrite: false }));
      glow.position.set(x, 0.8, z);
      glow.scale.set(13, 7, 1);
      this.scene.add(glow);
      // Light beam above the pad, so the pickup reads from far away.
      const beam = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.18, depthWrite: false,
        blending: THREE.AdditiveBlending }));
      beam.position.set(x, 4.5, z);
      beam.scale.set(3.5, 9, 1);
      this.scene.add(beam);
      this.padMeshes.push(mesh);
      this.padGlow.push(glow);
      this.padBeams.push(beam);
    }
  }

  // Flash a car (paint emissive kick, decays in syncCar): the pickup /
  // boost moment lands on the car itself, not just in the HUD.
  flashCar(car) {
    const mesh = this.carMeshes.get(car);
    if (!mesh || !mesh.userData.paint) return;
    mesh.userData.flashT = 0.45;
  }

  // ---- effects ----
  _spawnSmoke(x, y, z, strength = 1) {
    const sp = this.smokePool.find((s) => !s.visible);
    if (!sp) return;
    sp.visible = true;
    sp.position.set(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8);
    sp.userData.life = 0;
    sp.userData.max = 0.7 + Math.random() * 0.4;
    sp.userData.vel.set((Math.random() - 0.5) * 1.5, 1.2 + Math.random(), (Math.random() - 0.5) * 1.5);
    sp.userData.strength = strength;
    sp.scale.set(1.2, 1.2, 1);
  }

  _spawnFlame(car, boost) {
    const f = this.flamePool.find((fl) => !fl.visible);
    if (!f) return;
    const mesh = this.carMeshes.get(car);
    if (!mesh) return;
    const back = new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -car.angle);
    const side = (Math.random() > 0.5 ? 0.5 : -0.5);
    const left = new THREE.Vector3(-Math.sin(car.angle), 0, Math.cos(car.angle));
    f.position.copy(mesh.position).addScaledVector(back, 2.5).addScaledVector(left, side);
    f.position.y = 0.55;
    f.rotation.y = -car.angle;
    f.visible = true;
    f.userData.life = 0;
    f.userData.max = 0.14 + Math.random() * 0.1;
    f.userData.boost = boost;
    f.userData.spark = false; // a reused spark sprite is a plain flame now
    f.material.color.setHex(boost ? 0xffd23e : 0xff7a1a);
  }

  // Barrier-clip spark: one pale-yellow flicker at the car's outer side
  // (the side that hit the barrier). Reuses the flame pool — a spark is
  // a short-lived flame sprite with a pale colour.
  _spawnSpark(car) {
    const f = this.flamePool.find((fl) => !fl.visible);
    if (!f) return;
    const mesh = this.carMeshes.get(car);
    if (!mesh) return;
    const side = new THREE.Vector3(-Math.sin(car.angle), 0, Math.cos(car.angle));
    f.position.copy(mesh.position).addScaledVector(side, (car.mistakeSide || 1) * 1.4 + (Math.random() - 0.5) * 1.2);
    f.position.y = 0.4 + Math.random() * 0.8;
    f.rotation.y = -car.angle;
    f.visible = true;
    f.userData.life = 0;
    f.userData.max = 0.25 + Math.random() * 0.15;
    f.userData.boost = false;
    f.userData.spark = true; // big + long-lived: must read at chase-cam distance
    f.material.color.setHex(0xffc93e);
  }

  burstSparks(car) {
    for (let i = 0; i < 6; i++) this._spawnSpark(car);
  }

  shake(amp, dur) {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeT = Math.max(this.shakeT, dur);
  }

  kickFov(amount) {
    this.fovKick = Math.max(this.fovKick, amount);
  }

  setCamMode(mode) {
    this.camMode = mode;
  }

  // ---- per-frame ----
  // dt: clamped step for animation; rawDt: wall-clock frame time, used for
  // camera follow so the camera cannot lag a whole corner behind at low fps.
  update(dt, race, playerInput, rawDt = dt) {
    this.time += dt;
    const player = race ? race.player : null;

    // Clouds drift.
    for (const cl of this.clouds) {
      cl.position.x += cl.userData.speed * dt;
      if (cl.position.x > 480) cl.position.x = -140;
    }
    // Lighthouse beam sweeps.
    if (this.lighthouseBeam) this.lighthouseBeam.rotation.y += dt * 0.45;
    // Pickup / boost flash: the paint flares in its OWN colour and decays
    // over 0.45 s of WALL time (rawDt). A cyan flash on orange paint adds
    // to white (the car blew out in every shot), and decaying on the
    // clamped render dt stretched the flash to ~6 s in headless.
    for (const mesh of this.carMeshes.values()) {
      const u = mesh.userData;
      if (!u.paint) continue;
      if (u.flashT > 0) {
        u.flashT = Math.max(0, u.flashT - rawDt);
        u.paint.emissive.setHex(u.paint.color.getHex());
        u.paint.emissiveIntensity = (u.flashT / 0.45) * 1.1;
      } else if (u.paint.emissiveIntensity !== 0) {
        u.paint.emissive.setHex(0x000000);
        u.paint.emissiveIntensity = 0;
      }
    }

    // Nitro pads pulse, each on its own phase so the circuit reads as a
    // string of beacons rather than one blinking slab.
    for (let i = 0; i < this.padMeshes.length; i++) {
      const ph = this.time * 4 + i * 1.3;
      this.padMeshes[i].material.emissiveIntensity = 1.2 + Math.sin(ph) * 0.55;
      this.padGlow[i].material.opacity = 0.38 + Math.sin(ph) * 0.16;
      this.padBeams[i].material.opacity = 0.14 + Math.sin(ph) * 0.07;
    }

    if (race) {
      for (const car of race.cars) {
        this.syncCar(car, dt);
        // Drift smoke at the rear wheels; thicker while the drift meter charges.
        const drifting = car.drift > 0.55 && car.v > 240;
        if (drifting || car.offTrack) {
          const mesh = this.carMeshes.get(car);
          if (mesh) {
            const back = new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -car.angle);
            const rear = mesh.position.clone().addScaledVector(back, 1.6);
            this._spawnSmoke(rear.x, 0.5, rear.z, car.isPlayer ? 1 : 0.7);
            if (car.driftCharge > 0.5) this._spawnSmoke(rear.x, 0.5, rear.z, 1);
          }
        }
        // Barrier-clip sparks: while a car rides the runoff mid-mistake
        // it keeps throwing sparks off its outer side — the mistake stays
        // visible for its whole duration, not just the first frame.
        if (car.mistakeT > 0 && car.offTrack) this._spawnSpark(car);
        // Nitro / drift-boost flames.
        if (car.nitroActive || car.driftBoostT > 0) {
          this._spawnFlame(car, car.driftBoostT > 0);
          if (car.isPlayer && Math.random() < 0.5) this._spawnFlame(car, car.driftBoostT > 0);
        }
      }
    }

    // Smoke lifecycle.
    for (const sp of this.smokePool) {
      if (!sp.visible) continue;
      const u = sp.userData;
      u.life += dt;
      if (u.life >= u.max) { sp.visible = false; sp.material.opacity = 0; continue; }
      const k = u.life / u.max;
      sp.position.addScaledVector(u.vel, dt);
      const sc = 1.2 + k * 4.5 * u.strength;
      sp.scale.set(sc, sc, 1);
      sp.material.opacity = 0.6 * (1 - k) * u.strength;
    }
    // Flame lifecycle.
    for (const f of this.flamePool) {
      if (!f.visible) continue;
      const u = f.userData;
      u.life += dt;
      if (u.life >= u.max) { f.visible = false; f.material.opacity = 0; continue; }
      const k = u.life / u.max;
      const flick = 0.8 + Math.random() * 0.5;
      const s = flick * (u.boost ? 1.5 : u.spark ? 2.5 : 1);
      f.scale.set(s, s, s);
      f.material.opacity = 0.95 * (1 - k);
    }

    this._updateCamera(rawDt, race, player);
    this.renderer.render(this.scene, this.camera);
  }

  // Camera lean (code-study pattern 9: the camera is part of the UI):
  // when a rival is close ahead, bias the look target a little toward
  // them, so the camera shows what you are chasing. The bias is small
  // (at most `maxLean` world units) and fades with distance.
  _leanLook(look, race, player, maxLean) {
    if (!race || !player) return;
    const threat = race.carAheadOf(player, 260, 200);
    if (!threat) return;
    const ds = wrapDelta(threat.s, player.s, race.track.total);
    const k = Math.max(0, 1 - ds / 260);
    const lateral = THREE.MathUtils.clamp((threat.d - player.d) * SCALE, -2, 2);
    const left = new THREE.Vector3(-Math.sin(player.angle), 0, Math.cos(player.angle));
    // lateral is ±2 at most, so lateral/2 * k * maxLean caps at maxLean.
    look.addScaledVector(left, (lateral / 2) * k * maxLean);
  }

  // Orbit pose for a given orbitT (shared by the flyover and the snap):
  // the camera glides along the circuit, looking 260 px ahead. The
  // first ~600 px glide low and close past the parked grid cars.
  _orbitPose(orbitT) {
    const s = ((orbitT - 400) % this.track.total + this.track.total) % this.track.total;
    const p = trackPointAt(this.track, s);
    const ahead = trackPointAt(this.track, s + 260);
    const showK = Math.min(1, orbitT / 600);
    const side = 60 + (260 - 60) * showK;
    const height = 6 + (17 - 6) * showK;
    // The title panel hugs the LEFT, so the road must sit in the open
    // RIGHT half: shift the look point 120 px to the LEFT of the road.
    // Without this the road is centred and the parked grid cars hide
    // behind the panel.
    const lookOff = 120;
    const lx = Math.sin(p.angle) * lookOff;
    const ly = -Math.cos(p.angle) * lookOff;
    return {
      desired: new THREE.Vector3(
        (p.x - Math.sin(p.angle) * side) * SCALE, height,
        (p.y + Math.cos(p.angle) * side) * SCALE),
      look: new THREE.Vector3((ahead.x + lx) * SCALE, 1.5, (ahead.y + ly) * SCALE),
    };
  }

  // Snap the title camera to the orbit start (400 px before the start
  // line, low and close past the grid) and restart the flyover there.
  // The camera used to lerp in from its spawn point, so the title's first
  // seconds showed a slow glide from the wrong side of the map — and at
  // low frame rates the lerp never caught the orbit. Snapping makes the
  // first frame already show the cars, at any frame rate.
  snapOrbit() {
    this.orbitT = 0;
    const { desired, look } = this._orbitPose(0);
    this._camPos.copy(desired);
    this._lookAt.copy(look);
    this.camera.position.copy(desired);
    this.camera.lookAt(look);
  }

  _updateCamera(dt, race, player) {
    const cam = this.camera;
    let desired, look;
    if (this.camMode === 'orbit' || !player) {
      // Title flyover: glide along the circuit, looking ahead down the road.
      // The orbit starts 400 px BEFORE the start line, so the five parked
      // grid cars stay ahead in frame for the first ~15 s.
      this.orbitT += dt * 26;
      ({ desired, look } = this._orbitPose(this.orbitT));
      const k = 1 - Math.exp(-1.2 * dt);
      this._camPos.lerp(desired, k);
      this._lookAt.lerp(look, k);
    } else if (this.camMode === 'hood') {
      const fwd = new THREE.Vector3(Math.cos(player.angle), 0, Math.sin(player.angle));
      const pos = new THREE.Vector3(player.x * SCALE, 0, player.y * SCALE);
      desired = pos.clone().addScaledVector(fwd, 0.9).add(new THREE.Vector3(0, 1.55, 0));
      look = pos.clone().addScaledVector(fwd, 60).add(new THREE.Vector3(0, 0.6, 0));
      this._leanLook(look, race, player, 0.9);
      const k = 1 - Math.exp(-18 * dt);
      this._camPos.lerp(desired, k);
      this._lookAt.lerp(look, k);
    } else {
      // Chase: behind and above the player car, looking ahead down the road.
      const fwd = new THREE.Vector3(Math.cos(player.angle), 0, Math.sin(player.angle));
      const pos = new THREE.Vector3(player.x * SCALE, 0, player.y * SCALE);
      desired = pos.clone().addScaledVector(fwd, -11).add(new THREE.Vector3(0, 4.4, 0));
      look = pos.clone().addScaledVector(fwd, 17).add(new THREE.Vector3(0, 1.0, 0));
      this._leanLook(look, race, player, 1.6);
      const k = 1 - Math.exp(-6 * dt);
      this._camPos.lerp(desired, k);
      this._lookAt.lerp(look, k);
    }

    // Screen shake.
    let sx = 0, sy = 0;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      sx = (Math.random() - 0.5) * this.shakeAmp;
      sy = (Math.random() - 0.5) * this.shakeAmp;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    cam.position.copy(this._camPos).add(new THREE.Vector3(sx, sy, 0));
    cam.lookAt(this._lookAt);

    // FOV: speed stretch + boost kick.
    const speedRatio = player ? Math.min(1, Math.max(0, player.v) / 500) : 0;
    this.fovKick = Math.max(0, this.fovKick - dt * 22);
    const targetFov = 62 + speedRatio * 7 + this.fovKick;
    if (Math.abs(cam.fov - targetFov) > 0.05) {
      cam.fov += (targetFov - cam.fov) * Math.min(1, 8 * dt);
      cam.updateProjectionMatrix();
    }

    // Sun + shadow frustum follow the player so shadows stay crisp.
    if (player) {
      const px = player.x * SCALE, pz = player.y * SCALE;
      this.sun.position.set(px + 90, 110, pz + 60);
      this.sun.target.position.set(px, 0, pz);
    }
  }
}
