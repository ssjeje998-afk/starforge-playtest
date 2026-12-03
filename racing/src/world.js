// world.js — the 3D Sunset Coast: road ribbon, sunset sky, trackside props,
// low-poly cars, particles, chase/hood camera. Fresh Three.js rendering;
// the race rules live in race.js / car.js / track.js (same game, ported).
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three-addons/loaders/GLTFLoader.js';
import { buildTrack, trackPointAt, HALF_WIDTH } from './track.js';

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
    this._buildParticles();

    this.carMeshes = new Map();
    this.padMeshes = [];
    this.padGlow = [];
    // The Blender-built kart (game/assets/kart.glb, our own model, made by
    // tools/make_kart.py). Loads in the background while the title screen
    // shows; cars built before it arrives use the box car and are swapped
    // in place once it lands, so a fast START never sees a missing model.
    this.kartTemplate = null;
    this._kartPending = false;
    this._raceCars = null;
    new GLTFLoader().loadAsync('assets/kart.glb').then((gltf) => {
      this.kartTemplate = gltf.scene;
      this.kartTemplate.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      if (this._kartPending) this._swapToKart();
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
    // Dry coastal ground.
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
      new THREE.PlaneGeometry(560, 380),
      new THREE.MeshStandardMaterial({ map: gTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(144, -0.15, 96);
    ground.receiveShadow = true;
    this.scene.add(ground);
    // Sea to the south + beach strip.
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 260),
      new THREE.MeshStandardMaterial({ color: 0x1e4d6e, roughness: 0.18, metalness: 0.35 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(144, -0.4, 410);
    this.scene.add(sea);
    const beach = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 18),
      new THREE.MeshStandardMaterial({ color: 0xd9b380, roughness: 1 }));
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(144, -0.25, 288);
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

    // Rubbered-in racing line: a translucent dark band down the middle of
    // the road, where the tyres have laid rubber. Sits just above the
    // asphalt (0.035) so the dashed centre line (0.05) still reads over it.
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
    // Orange caps on the barriers — a colour accent that reads at speed.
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

    // Palms: instanced trunks + instanced fronds, scattered outside the road.
    const palmSpots = [];
    for (let i = 0; i < n; i += 9) {
      const p = pts[i];
      const side = rnd() > 0.5 ? 1 : -1;
      const off = side * (ROAD_HALF + 6 + rnd() * 14);
      const x = p.x + p.lx * off, z = p.z + p.lz * off;
      if (z > 235 || x < 4 || x > 284 || z < 4 || z > 188) continue; // keep off the sea/beach/edges
      if (Math.abs(x - 112) < 26 && Math.abs(z - 128) < 12) continue; // grandstand clearing
      palmSpots.push({ x, z, h: 5.5 + rnd() * 3, lean: (rnd() - 0.5) * 0.2 });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 1, 7);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    const frondGeo = new THREE.BoxGeometry(3.6, 0.1, 0.9);
    frondGeo.translate(1.8, 0, 0);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3d, roughness: 0.9, side: THREE.DoubleSide });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmSpots.length * 6);
    palmSpots.forEach((s, i) => {
      e.set(0, rnd() * Math.PI * 2, s.lean);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(1, s.h, 1));
      trunks.setMatrixAt(i, m4);
      for (let f = 0; f < 6; f++) {
        const a = (f / 6) * Math.PI * 2 + rnd() * 0.4;
        e.set(0, a, 0.5 + rnd() * 0.25);
        q.setFromEuler(e);
        m4.compose(new THREE.Vector3(s.x, s.h, s.z), q, new THREE.Vector3(1, 1, 1));
        fronds.setMatrixAt(i * 6 + f, m4);
      }
    });
    trunks.castShadow = true;
    fronds.castShadow = true;
    this.scene.add(trunks, fronds);

    // Grandstand on the north side of the start straight.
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
    // Crowd: colourful dots on the tiers.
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
    this.padMeshes = [];
    this.padGlow = [];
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

  // Build one car's mesh: the Blender kart when it has loaded, else the
  // box car fallback. The kart is cloned per car and its "Paint" material
  // is replaced with a per-car instance in the car's colour.
  _buildCarMesh(car) {
    if (!this.kartTemplate) return buildCarMesh(car.color, car.dark);
    const clone = this.kartTemplate.clone(true);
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

  // Swap box cars for the kart once the GLB has loaded (only used when a
  // race started before the load finished, e.g. ?shot= auto-start).
  _swapToKart() {
    if (!this.kartTemplate || !this._kartPending || !this._raceCars) return;
    this._kartPending = false;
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
    this._kartPending = !this.kartTemplate;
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
    const glowTex = radialTexture('rgba(0,255,240,0.9)', 'rgba(0,255,240,0)');
    for (const pad of pads) {
      const p = trackPointAt(this.track, pad.s);
      const x = (p.x - Math.sin(p.angle) * pad.d) * SCALE;
      const z = (p.y + Math.cos(p.angle) * pad.d) * SCALE;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 0.18, 2.6),
        new THREE.MeshStandardMaterial({ color: 0x00e5d4, emissive: 0x00fff0, emissiveIntensity: 1.4, roughness: 0.3 }));
      mesh.position.set(x, 0.12, z);
      mesh.rotation.y = -p.angle;
      this.scene.add(mesh);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, opacity: 0.55, depthWrite: false }));
      glow.position.set(x, 0.8, z);
      glow.scale.set(9, 4.5, 1);
      this.scene.add(glow);
      this.padMeshes.push(mesh);
      this.padGlow.push(glow);
    }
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
    f.material.color.setHex(boost ? 0xffd23e : 0xff7a1a);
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
    // Nitro pads pulse.
    const pulse = 1.1 + Math.sin(this.time * 4) * 0.5;
    for (const m of this.padMeshes) m.material.emissiveIntensity = pulse;
    for (const g of this.padGlow) g.material.opacity = 0.35 + Math.sin(this.time * 4) * 0.18;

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
      f.scale.set(flick * (u.boost ? 1.5 : 1), flick, flick);
      f.material.opacity = 0.95 * (1 - k);
    }

    this._updateCamera(rawDt, race, player);
    this.renderer.render(this.scene, this.camera);
  }

  _updateCamera(dt, race, player) {
    const cam = this.camera;
    let desired, look;
    if (this.camMode === 'orbit' || !player) {
      // Title flyover: glide along the circuit, looking ahead down the road.
      this.orbitT += dt * 26;
      const s = this.orbitT % this.track.total;
      const p = trackPointAt(this.track, s);
      const ahead = trackPointAt(this.track, s + 260);
      desired = new THREE.Vector3(
        (p.x - Math.sin(p.angle) * 260) * SCALE, 17,
        (p.y + Math.cos(p.angle) * 260) * SCALE);
      look = new THREE.Vector3(ahead.x * SCALE, 1.5, ahead.y * SCALE);
      const k = 1 - Math.exp(-1.2 * dt);
      this._camPos.lerp(desired, k);
      this._lookAt.lerp(look, k);
    } else if (this.camMode === 'hood') {
      const fwd = new THREE.Vector3(Math.cos(player.angle), 0, Math.sin(player.angle));
      const pos = new THREE.Vector3(player.x * SCALE, 0, player.y * SCALE);
      desired = pos.clone().addScaledVector(fwd, 0.9).add(new THREE.Vector3(0, 1.55, 0));
      look = pos.clone().addScaledVector(fwd, 60).add(new THREE.Vector3(0, 0.6, 0));
      const k = 1 - Math.exp(-18 * dt);
      this._camPos.lerp(desired, k);
      this._lookAt.lerp(look, k);
    } else {
      // Chase: behind and above the player car, looking ahead down the road.
      const fwd = new THREE.Vector3(Math.cos(player.angle), 0, Math.sin(player.angle));
      const pos = new THREE.Vector3(player.x * SCALE, 0, player.y * SCALE);
      desired = pos.clone().addScaledVector(fwd, -11).add(new THREE.Vector3(0, 4.4, 0));
      look = pos.clone().addScaledVector(fwd, 17).add(new THREE.Vector3(0, 1.0, 0));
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
