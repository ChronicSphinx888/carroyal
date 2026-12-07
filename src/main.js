import * as THREE from 'three';
import { createCarMesh } from './carMesh.js';
import { createCarState, updateCarPhysics, resolveCarCollisions, applyDamage } from './carPhysics.js';
import { createArena } from './mapGen.js';
import { createStorm } from './storm.js';
import { updateAI } from './ai.js';
import { createParticleSystem } from './particles.js';
import { createChaseCamera } from './camera.js';
import { createHUD } from './hud.js';
import { createWeaponSystem } from './weapons.js';
import { detectMobileDevice, createMobileControls } from './mobileControls.js';

const RIVAL_PRESETS = [
  { name: 'Blaze', color: 0xef4444, accent: 0xfef08a },
  { name: 'Vortex', color: 0x8b5cf6, accent: 0x38bdf8 },
  { name: 'Viper', color: 0x10b981, accent: 0xfacc15 },
  { name: 'Nova', color: 0xf97316, accent: 0xffffff },
  { name: 'Shadow', color: 0x334155, accent: 0xf43f5e },
  { name: 'Titan', color: 0xeab308, accent: 0x0f172a },
  { name: 'Cobalt', color: 0x06b6d4, accent: 0xfef9c3 },
  { name: 'Crimson', color: 0xbe123c, accent: 0xfde047 },
  { name: 'Pulse', color: 0xec4899, accent: 0x22d3ee },
];

const container = document.getElementById('game-container');

// Renderer setup
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// Scene & Camera
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 900);
const chaseCam = createChaseCamera(camera);

// World systems
const arena = createArena(scene);
const storm = createStorm(scene, arena.islandRadius);
const particles = createParticleSystem(scene);
const weapons = createWeaponSystem(scene);

// Match state
let gameState = 'menu'; // 'menu' | 'playing' | 'victory' | 'defeat'
let cars = [];
let playerCar = null;
let aliveCount = 10;

// Control mode detection & mobile touch setup
const isMobileDetected = detectMobileDevice();
let controlMode = isMobileDetected ? 'mobile' : 'desktop';
const mobileControls = createMobileControls();
mobileControls.setEnabled(controlMode === 'mobile');

// Input tracking
const keys = new Set();
let mouseGunDown = false;
let mouseMissileDown = false;

window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);

  if (e.code === 'KeyR' && (gameState === 'victory' || gameState === 'defeat')) {
    startMatch();
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

renderer.domElement.addEventListener('mousedown', (e) => {
  if (gameState !== 'playing' || controlMode === 'mobile') return;
  if (e.button === 0) mouseGunDown = true;
  if (e.button === 2) mouseMissileDown = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouseGunDown = false;
  if (e.button === 2) mouseMissileDown = false;
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function getPlayerInput() {
  const forward = keys.has('KeyW') || keys.has('ArrowUp');
  const backward = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const handbrake = keys.has('Space');
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');

  const kbThrottle = (forward ? 1 : 0) - (backward ? 1 : 0);
  const kbSteer = (left ? 1 : 0) - (right ? 1 : 0);
  const touch = mobileControls.getInput();

  return {
    throttle: THREE.MathUtils.clamp(kbThrottle + touch.throttle, -1, 1),
    steer: THREE.MathUtils.clamp(kbSteer + touch.steer, -1, 1),
    handbrake: handbrake || touch.handbrake,
    boost: boost || touch.boost,
    fireGun: mouseGunDown || keys.has('KeyF') || keys.has('KeyJ') || touch.fireGun,
    fireMissile: mouseMissileDown || keys.has('KeyE') || keys.has('KeyK') || touch.fireMissile,
  };
}

function clearCars() {
  for (let i = 0; i < cars.length; i++) {
    scene.remove(cars[i].meshData.group);
  }
  cars = [];
  playerCar = null;
}

function spawnCars() {
  clearCars();
  const total = 10;
  const spawnRadius = 104;

  for (let i = 0; i < total; i++) {
    const isPlayer = i === 0;
    const angle = (i / total) * Math.PI * 2;
    const x = Math.cos(angle) * spawnRadius;
    const z = Math.sin(angle) * spawnRadius;
    // Face inward toward arena center (0,0) -> forward = (-sin(h), -cos(h))
    const heading = Math.atan2(x, z);

    const preset = isPlayer
      ? { name: 'YOU', color: 0x2563eb, accent: 0xfacc15 }
      : RIVAL_PRESETS[i - 1];

    const meshData = createCarMesh({
      color: preset.color,
      accentColor: preset.accent,
      name: preset.name,
      isPlayer,
    });
    const groundY = arena.getGroundHeight(x, z);
    meshData.group.position.set(x, groundY, z);
    meshData.group.rotation.y = heading;
    scene.add(meshData.group);

    const car = createCarState({
      id: i,
      name: preset.name,
      color: preset.color,
      accentColor: preset.accent,
      isPlayer,
      x,
      z,
      heading,
      meshData,
    });
    car.y = groundY;
    cars.push(car);

    if (isPlayer) {
      playerCar = car;
    }
  }

  aliveCount = total;
}

const hud = createHUD({
  onStart: startMatch,
  onRestart: startMatch,
  initialMode: controlMode,
  isMobileDetected,
  onModeChange: (mode) => {
    controlMode = mode;
    mobileControls.setEnabled(mode === 'mobile');
  },
});

function eliminateCar(victim, attacker = null, cause = 'ram') {
  if (!victim.alive) return;
  victim.alive = false;
  victim.hp = 0;
  victim.meshData.group.visible = false;
  particles.spawnExplosion(victim.x, victim.y, victim.z);

  const placement = aliveCount;
  aliveCount = Math.max(0, aliveCount - 1);

  if (attacker && attacker !== victim) {
    attacker.kills += 1;
    const verb =
      cause === 'gun' ? 'gunned down' : cause === 'missile' ? 'blasted with a missile' : 'wrecked';
    hud.addKillFeed(`${attacker.name} ${verb} ${victim.name}`);
  } else {
    hud.addKillFeed(`${victim.name} lost to the Storm`);
  }

  if (victim.isPlayer) {
    chaseCam.addShake(1.8);
    gameState = 'defeat';
    mobileControls.reset();
    hud.showEndScreen({
      victory: false,
      placement,
      totalCars: cars.length,
      kills: playerCar.kills,
      damageDealt: playerCar.damageDealt,
      killerName: attacker ? attacker.name : null,
    });
    return;
  }

  if (playerCar && playerCar.alive && aliveCount === 1) {
    gameState = 'victory';
    mobileControls.reset();
    hud.showEndScreen({
      victory: true,
      placement: 1,
      totalCars: cars.length,
      kills: playerCar.kills,
      damageDealt: playerCar.damageDealt,
      killerName: null,
    });
  }
}

function startMatch() {
  arena.resetPickups();
  storm.reset();
  weapons.reset();
  mobileControls.reset();
  spawnCars();
  chaseCam.snapToCar(playerCar);
  gameState = 'playing';
  hud.showPlaying();
  hud.showBanner('DROP IN! LAST CAR STANDING WINS!', 2.6);
}

// Spawn cars initially so the menu orbit showcases the live arena
spawnCars();
hud.showMenu();

// Inspection hook for testing/debugging
let lastFps = 60;
window.__GAME__ = {
  getState: () => ({
    gameState,
    controlMode,
    isMobileDetected,
    aliveCount,
    totalCars: cars.length,
    player: playerCar
      ? {
          x: Number(playerCar.x.toFixed(2)),
          y: Number(playerCar.y.toFixed(2)),
          z: Number(playerCar.z.toFixed(2)),
          speed: Number(playerCar.speed.toFixed(2)),
          hp: Math.round(playerCar.hp),
          shield: Math.round(playerCar.shield),
          boost: Math.round(playerCar.boost),
          gunAmmo: playerCar.gunAmmo,
          missileAmmo: playerCar.missileAmmo,
          drifting: playerCar.drifting,
          kills: playerCar.kills,
        }
      : null,
    activeProjectiles: weapons.getActiveCount(),
    storm: storm.getState(),
    fps: Math.round(lastFps),
  }),
};

// Main loop
let lastTime = performance.now();
let elapsed = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) * 0.001, 0.05);
  lastTime = now;
  elapsed += dt;
  if (dt > 0) {
    lastFps = lastFps * 0.9 + (1 / dt) * 0.1;
  }

  arena.updateEnvironment(dt, elapsed, playerCar);
  particles.update(dt);

  if (gameState === 'menu') {
    chaseCam.updateOrbit(elapsed);
    renderer.render(scene, camera);
    return;
  }

  if (gameState === 'playing') {
    storm.update(dt, elapsed);
    const stormState = storm.getState();
    if (stormState.justStartedShrinking) {
      hud.showBanner(`⚠️ STORM PHASE ${stormState.phase} SHRINKING!`, 2.8);
    }

    // Update player & AI cars
    const playerInput = getPlayerInput();
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.alive) continue;
      const input = c.isPlayer ? playerInput : updateAI(c, cars, arena, storm, dt);
      updateCarPhysics(c, input, dt, arena, particles);

      if (input.fireGun) {
        weapons.fireGun(c);
      }
      if (input.fireMissile) {
        weapons.fireMissile(c, cars);
      }

      // Storm DPS check
      if (!storm.isInsideSafeZone(c.x, c.z)) {
        const dps = storm.getStormDPS();
        applyDamage(c, dps * dt, null);
        if (c.hp <= 0) {
          const recentAttacker =
            c.lastAttacker && elapsed - c.lastAttackerTime < 6 ? c.lastAttacker : null;
          eliminateCar(c, recentAttacker);
        }
      }
    }

    // Update projectiles (machine gun bullets & homing missiles)
    weapons.update(
      dt,
      cars,
      arena,
      particles,
      (victim, attacker, cause) => eliminateCar(victim, attacker, cause),
      (dmg) => {
        chaseCam.addShake(Math.min(1.5, dmg * 0.04));
        hud.triggerDamageFlash();
      }
    );

    // Car-to-car ramming collisions
    resolveCarCollisions(
      cars,
      particles,
      (victim, attacker) => eliminateCar(victim, attacker),
      (dmg) => {
        chaseCam.addShake(Math.min(1.4, dmg * 0.035));
        hud.triggerDamageFlash();
      }
    );

    const playerInStorm = !storm.isInsideSafeZone(playerCar.x, playerCar.z);
    mobileControls.updateAmmo(playerCar.gunAmmo, playerCar.missileAmmo);
    hud.update(dt, {
      cars,
      player: playerCar,
      stormState,
      inStorm: playerInStorm,
      arena,
      aliveCount,
    });
  }

  if (playerCar) {
    chaseCam.update(playerCar, dt);
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
