import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x020617, 0.035);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
camera.position.set(0, 3, 9);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 4; controls.maxDistance = 25;

scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(5, 6, 4);
scene.add(sun);

// Low-poly planet: an icosphere with jittered vertices and per-face colors.
const geo = new THREE.IcosahedronGeometry(2, 3).toNonIndexed();
const pos = geo.attributes.position, colors = [];
const palette = [new THREE.Color('#22d3ee'), new THREE.Color('#10b981'), new THREE.Color('#facc15'), new THREE.Color('#f1f5f9')];
for (let i = 0; i < pos.count; i += 3) {
  const v = new THREE.Vector3().fromBufferAttribute(pos, i);
  const h = Math.sin(v.x * 2.1) * Math.cos(v.y * 1.7) + Math.sin(v.z * 2.7);
  const c = palette[h > 1.1 ? 3 : h > 0.4 ? 2 : h > -0.2 ? 1 : 0];
  for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
}
geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
const planet = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 }));
scene.add(planet);

const glow = new THREE.Mesh(new THREE.SphereGeometry(2.35, 32, 32), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.12, side: THREE.BackSide }));
scene.add(glow);

const moons = [];
for (let i = 0; i < 3; i++) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25 + i * 0.08, 1), new THREE.MeshStandardMaterial({ color: ['#f472b6', '#a78bfa', '#fb923c'][i], flatShading: true }));
  m.userData = { r: 3.4 + i * 1.2, speed: 0.6 - i * 0.15, phase: i * 2 };
  moons.push(m); scene.add(m);
}

const stars = new THREE.BufferGeometry();
stars.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 1500 * 3 }, () => (Math.random() - 0.5) * 120), 3));
scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12 })));

// Tap a moon to make it jump.
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
renderer.domElement.addEventListener('click', (e) => {
  ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(moons)[0];
  if (hit) hit.object.userData.jump = 1;
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  planet.rotation.y = t * 0.15;
  for (const m of moons) {
    const u = m.userData;
    u.jump = Math.max(0, (u.jump || 0) - 0.02);
    m.position.set(Math.cos(t * u.speed + u.phase) * u.r, Math.sin(t * u.speed * 1.3) * 0.6 + u.jump * 1.5, Math.sin(t * u.speed + u.phase) * u.r);
    m.rotation.x = t;
  }
  controls.update();
  renderer.render(scene, camera);
});
