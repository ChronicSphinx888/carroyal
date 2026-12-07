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
import { createMultiplayerManager } from './multiplayer.js';
import { createAudioSystem } from './audio.js';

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

const isMobileDetected = detectMobileDevice();

// Renderer setup
const renderer = new THREE.WebGLRenderer({ antialias: !isMobileDetected, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobileDetected ? 1.25 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = isMobileDetected ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

// Scene & Camera
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 900);
const chaseCam = createChaseCamera(camera);

// World systems
const arena = createArena(scene, { isMobile: isMobileDetected });
const storm = createStorm(scene, arena.islandRadius);
const particles = createParticleSystem(scene);
const weapons = createWeaponSystem(scene);
const audio = createAudioSystem();

// Match state
let gameState = 'menu'; // 'menu' | 'playing' | 'victory' | 'defeat'
let playMode = 'solo'; // 'solo' | 'multi'
let cars = [];
let playerCar = null;
let aliveCount = 10;
let netBroadcastTimer = 0;
let netInputTimer = 0;
let netSeq = 0;
let lastSnapshotSeq = 0;
let timeSinceSnapshot = 0;
let latestRemoteSnapshot = null;

// Control mode setup
let controlMode = isMobileDetected ? 'mobile' : 'desktop';
const mobileControls = createMobileControls();
mobileControls.setEnabled(controlMode === 'mobile');

// Input tracking
const keys = new Set();
let mouseGunDown = false;
let mouseMissileDown = false;

window.addEventListener('keydown', (e) => {
  audio.unlock();
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);

  if (e.code === 'KeyR' && (gameState === 'victory' || gameState === 'defeat')) {
    handleRestart();
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

window.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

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

const PLAYER_PALETTE = [
  { color: 0x2563eb, accent: 0xfacc15 },
  ...RIVAL_PRESETS,
];

function spawnCars(humanRoster = [], fillWithAI = true) {
  clearCars();
  const spawnRadius = 104;
  const localSlot = mp ? mp.getLocalSlotId() : 0;
  const humanMap = new Map(humanRoster.map((p) => [p.slotId, p]));

  const slotsToSpawn = fillWithAI
    ? Array.from({ length: 10 }, (_, idx) => idx)
    : [...humanRoster].sort((a, b) => a.slotId - b.slotId).map((p) => p.slotId);

  const total = slotsToSpawn.length || 1;
  if (slotsToSpawn.length === 0) slotsToSpawn.push(0);

  for (let idx = 0; idx < slotsToSpawn.length; idx++) {
    const slotId = slotsToSpawn[idx];
    const isPlayer = slotId === localSlot;
    const angle = (idx / total) * Math.PI * 2;
    const x = Math.cos(angle) * spawnRadius;
    const z = Math.sin(angle) * spawnRadius;
    // Face inward toward arena center (0,0) -> forward = (-sin(h), -cos(h))
    const heading = Math.atan2(x, z);

    const human = humanMap.get(slotId);
    const palette = PLAYER_PALETTE[slotId % PLAYER_PALETTE.length];
    const displayName = human ? human.name : slotId === 0 ? 'YOU' : palette.name;

    const meshData = createCarMesh({
      color: palette.color,
      accentColor: palette.accent,
      name: displayName,
      isPlayer,
    });
    const groundY = arena.getGroundHeight(x, z);
    meshData.group.position.set(x, groundY, z);
    meshData.group.rotation.y = heading;
    scene.add(meshData.group);

    const car = createCarState({
      id: slotId,
      name: displayName,
      color: palette.color,
      accentColor: palette.accent,
      isPlayer,
      x,
      z,
      heading,
      meshData,
    });
    car.y = groundY;
    car.targetX = x;
    car.targetY = groundY;
    car.targetZ = z;
    car.targetVx = 0;
    car.targetVz = 0;
    car.targetHeading = heading;
    cars.push(car);

    if (isPlayer) {
      playerCar = car;
    }
  }

  if (!playerCar && cars.length > 0) {
    playerCar = cars[0];
  }
  aliveCount = cars.length;
}

const mp = createMultiplayerManager({
  onStatus: (text, isError) => hud.setMpStatus(text, isError),
  onLobbyUpdate: (info) => hud.updateMpLobby(info),
  onMatchStart: ({ players, fillWithAI }) => startMatch(players, fillWithAI),
  onReturnToLobby: () => {
    gameState = 'menu';
    mobileControls.reset();
    hud.showMenu();
    hud.setPlayMode('multi');
  },
  onState: (snapshot) => {
    latestRemoteSnapshot = snapshot;
  },
  onRemoteFire: (fireData) => {
    if (gameState !== 'playing' || !fireData) return;
    const car = cars.find((c) => c.id === fireData.slotId);
    if (!car || !car.alive) return;
    const overridePose = {
      x: fireData.x,
      y: fireData.y,
      z: fireData.z,
      vx: fireData.vx || 0,
      vz: fireData.vz || 0,
      h: fireData.h,
    };
    if (fireData.weapon === 'gun') {
      weapons.fireGun(car, { overridePose });
    } else if (fireData.weapon === 'missile') {
      weapons.fireMissile(car, cars, { overridePose });
    }
  },
  onEvent: (evt) => {
    if (!evt) return;
    if (evt.type === 'killFeed') {
      hud.addKillFeed(evt.text);
    } else if (evt.type === 'banner') {
      hud.showBanner(evt.text, 2.8);
    } else if (evt.type === 'hit' && evt.slotId === mp.getLocalSlotId()) {
      chaseCam.addShake(Math.min(1.5, evt.dmg * 0.04));
      hud.triggerDamageFlash();
    } else if (evt.type === 'explosion') {
      particles.spawnExplosion(evt.x, evt.y, evt.z);
      audio.playExplosion(0.8);
    } else if (evt.type === 'end' && evt.slotId === mp.getLocalSlotId()) {
      gameState = evt.victory ? 'victory' : 'defeat';
      mobileControls.reset();
      if (evt.victory) audio.playVictory();
      else audio.playDefeat();
      hud.showEndScreen({
        victory: evt.victory,
        placement: evt.placement,
        totalCars: evt.totalCars,
        kills: evt.kills,
        damageDealt: evt.damageDealt,
        killerName: evt.killerName,
        restartLabel: mp.getRole() === 'client' ? 'BACK TO LOBBY' : 'PLAY AGAIN',
      });
    }
  },
  onDisconnected: () => {
    hud.resetMpUI();
    if (gameState !== 'menu') {
      gameState = 'menu';
      hud.showMenu();
    }
  },
});

function handleRestart() {
  if (mp.getRole() === 'host') {
    mp.startMatch();
  } else if (mp.getRole() === 'client') {
    returnToMenuOrLobby();
  } else {
    startMatch([]);
  }
}

function returnToMenuOrLobby() {
  const role = mp.getRole();
  mobileControls.reset();
  if (role === 'host') {
    mp.returnToLobby();
    return;
  }
  if (role === 'client') {
    mp.leaveRoom();
    hud.resetMpUI();
    hud.setMpStatus('');
  }
  gameState = 'menu';
  hud.showMenu();
}

const hud = createHUD({
  onStart: () => {
    mp.leaveRoom();
    startMatch([]);
  },
  onRestart: handleRestart,
  onEndMatch: returnToMenuOrLobby,
  onBackToLobby: returnToMenuOrLobby,
  onToggleSound: () => audio.toggleMute(),
  initialMode: controlMode,
  isMobileDetected,
  onModeChange: (mode) => {
    controlMode = mode;
    mobileControls.setEnabled(mode === 'mobile');
  },
  onPlayModeChange: (mode) => {
    playMode = mode;
    if (mode === 'solo' && mp.getRole() !== 'solo') {
      mp.leaveRoom();
      hud.resetMpUI();
      hud.setMpStatus('');
    }
  },
  onHostRoom: (name) => mp.hostRoom(name, true),
  onJoinRoom: (code, name) => mp.joinRoom(code, name),
  onStartMultiMatch: () => mp.startMatch(),
  onLeaveRoom: () => mp.leaveRoom(),
  onRefreshGames: async () => {
    hud.renderAvailableGames([], true);
    const games = await mp.listAvailableGames((partial) => {
      hud.renderAvailableGames(partial, true);
    });
    hud.renderAvailableGames(games, false);
  },
  onToggleFillAI: (checked) => mp.setFillWithAI(checked),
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
    const feedMsg = `${attacker.name} ${verb} ${victim.name}`;
    hud.addKillFeed(feedMsg);
    mp.broadcastEvent({ type: 'killFeed', text: feedMsg });
  } else {
    const feedMsg = `${victim.name} lost to the Storm`;
    hud.addKillFeed(feedMsg);
    mp.broadcastEvent({ type: 'killFeed', text: feedMsg });
  }

  mp.broadcastEvent({ type: 'explosion', x: victim.x, y: victim.y, z: victim.z });

  const endPayload = {
    type: 'end',
    slotId: victim.id,
    victory: false,
    placement,
    totalCars: cars.length,
    kills: victim.kills,
    damageDealt: victim.damageDealt,
    killerName: attacker ? attacker.name : null,
  };
  if (victim.id !== mp.getLocalSlotId() && mp.isHumanSlot(victim.id)) {
    mp.broadcastEvent(endPayload);
  }

  if (victim.isPlayer) {
    chaseCam.addShake(1.8);
    audio.playExplosion(1.1);
    audio.playDefeat();
    gameState = 'defeat';
    mobileControls.reset();
    hud.showEndScreen(endPayload);
    return;
  }

  if (cars.length > 1 && aliveCount === 1) {
    const survivor = cars.find((c) => c.alive);
    if (survivor) {
      const winPayload = {
        type: 'end',
        slotId: survivor.id,
        victory: true,
        placement: 1,
        totalCars: cars.length,
        kills: survivor.kills,
        damageDealt: survivor.damageDealt,
        killerName: null,
      };
      if (survivor.isPlayer) {
        gameState = 'victory';
        audio.playVictory();
        mobileControls.reset();
        hud.showEndScreen(winPayload);
      } else if (mp.isHumanSlot(survivor.id)) {
        mp.broadcastEvent(winPayload);
      }
    }
  }
}

function startMatch(humanRoster = [], fillWithAI = true) {
  audio.unlock();
  arena.resetPickups();
  storm.reset();
  weapons.reset();
  mobileControls.reset();
  netSeq = 0;
  lastSnapshotSeq = 0;
  timeSinceSnapshot = 0;
  latestRemoteSnapshot = null;
  spawnCars(humanRoster, fillWithAI);
  chaseCam.snapToCar(playerCar);
  gameState = 'playing';
  const role = mp.getRole();
  hud.setEndMatchLabel(role === 'host' ? '🏁 END MATCH' : role === 'client' ? '🚪 LEAVE' : '🏠 MENU');
  hud.showPlaying();
  hud.showBanner('DROP IN! LAST CAR STANDING WINS!', 2.6);
}

// Spawn cars initially so the menu orbit showcases the live arena
spawnCars([]);
hud.showMenu();

const appVersionEl = document.getElementById('app-version');
if (appVersionEl) {
  appVersionEl.textContent = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v1.1.0';
}

// Check URL ?room=XXXX invite link
const inviteCode = new URLSearchParams(window.location.search).get('room');
if (inviteCode) {
  playMode = 'multi';
  hud.prefillJoinCode(inviteCode);
}

// Inspection hook for testing/debugging
let lastFps = 60;
window.__GAME__ = {
  getState: () => ({
    gameState,
    playMode,
    mpRole: mp.getRole(),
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
    audio.updateEngine({ active: false });
    chaseCam.updateOrbit(elapsed);
    renderer.render(scene, camera);
    return;
  }

  if (gameState === 'playing') {
    const role = mp.getRole();

    if (role === 'client') {
      // Guest client: run local 60fps driving physics for own car (0ms latency!)
      const localInput = getPlayerInput();
      if (playerCar && playerCar.alive) {
        updateCarPhysics(playerCar, localInput, dt, arena, particles, (car, type) => {
          if (car.isPlayer) audio.playPickup(type);
        });

        // Instant local visual firing + immediate fire message with exact moving pose
        if (localInput.fireGun && weapons.fireGun(playerCar, { visualOnly: true })) {
          audio.playGunshot();
          mp.sendFire({
            weapon: 'gun',
            x: Number(playerCar.x.toFixed(2)),
            y: Number(playerCar.y.toFixed(2)),
            z: Number(playerCar.z.toFixed(2)),
            vx: Number(playerCar.vx.toFixed(1)),
            vz: Number(playerCar.vz.toFixed(1)),
            h: Number(playerCar.heading.toFixed(3)),
          });
        }
        if (localInput.fireMissile && weapons.fireMissile(playerCar, cars, { visualOnly: true })) {
          audio.playMissileLaunch();
          mp.sendFire({
            weapon: 'missile',
            x: Number(playerCar.x.toFixed(2)),
            y: Number(playerCar.y.toFixed(2)),
            z: Number(playerCar.z.toFixed(2)),
            vx: Number(playerCar.vx.toFixed(1)),
            vz: Number(playerCar.vz.toFixed(1)),
            h: Number(playerCar.heading.toFixed(3)),
          });
        }
      }

      // Advance local visual projectiles at 60fps (no damage applied on guest)
      weapons.update(
        dt,
        cars,
        arena,
        particles,
        () => {},
        () => {},
        () => audio.playExplosion(0.9)
      );

      // Send compact pose at 15 Hz
      netInputTimer += dt;
      if (playerCar && netInputTimer >= 0.066) {
        netInputTimer = 0;
        mp.sendPose({
          x: Number(playerCar.x.toFixed(2)),
          y: Number(playerCar.y.toFixed(2)),
          z: Number(playerCar.z.toFixed(2)),
          vx: Number(playerCar.vx.toFixed(1)),
          vz: Number(playerCar.vz.toFixed(1)),
          h: Number(playerCar.heading.toFixed(3)),
          sp: Number(playerCar.speed.toFixed(1)),
          dr: playerCar.drifting ? 1 : 0,
          bs: playerCar.boosting ? 1 : 0,
        });
      }

      timeSinceSnapshot += dt;
      if (latestRemoteSnapshot) {
        const snap = latestRemoteSnapshot;
        latestRemoteSnapshot = null;
        const seq = snap.seq || 0;
        if (seq === 0 || seq > lastSnapshotSeq) {
          lastSnapshotSeq = seq;
          timeSinceSnapshot = 0;
          aliveCount = snap.aliveCount ?? aliveCount;
          if (snap.storm) storm.applyRemoteState(snap.storm);
          if (snap.pickups) arena.applyPickupStates(snap.pickups);
          weapons.syncRemoteProjectiles(snap.projectiles, playerCar ? playerCar.id : -1);

          if (Array.isArray(snap.cars)) {
            for (let i = 0; i < snap.cars.length && i < cars.length; i++) {
              const sc = snap.cars[i];
              const c = cars[i];
              const [a, x, y, z, vx, vz, h, sp, hp, sh, bo, ga, ma, dr, bs, k] = sc;
              c.alive = Boolean(a);
              c.meshData.group.visible = c.alive;
              c.hp = hp;
              c.shield = sh;
              c.gunAmmo = ga;
              c.missileAmmo = ma;
              c.kills = k;
              c.meshData.updateHealthBar(c.hp, c.maxHp, c.shield, c.maxShield);

              if (c !== playerCar) {
                c.targetX = x;
                c.targetY = y;
                c.targetZ = z;
                c.targetVx = vx;
                c.targetVz = vz;
                c.targetHeading = h;
                c.speed = sp;
                c.drifting = Boolean(dr);
                c.boosting = Boolean(bs);
              } else {
                c.boost = bo;
              }
            }
          }
        }
      }

      // Advance remote projectiles smoothly at 60fps between snapshots
      weapons.stepRemoteProjectiles(dt);

      // Dead-reckoning (clamped to 0.25s) & smooth interpolation of remote cars
      const lerpAlpha = 1 - Math.exp(-15 * dt);
      const canPredict = timeSinceSnapshot <= 0.25;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c.alive || c === playerCar) continue;
        if (canPredict) {
          c.targetX += (c.targetVx || 0) * dt;
          c.targetZ += (c.targetVz || 0) * dt;
        }
        c.x = THREE.MathUtils.lerp(c.x, c.targetX, lerpAlpha);
        c.y = THREE.MathUtils.lerp(c.y, c.targetY, lerpAlpha);
        c.z = THREE.MathUtils.lerp(c.z, c.targetZ, lerpAlpha);
        let diff = c.targetHeading - c.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        c.heading += diff * lerpAlpha;

        const md = c.meshData;
        md.group.position.set(c.x, c.y, c.z);
        md.group.rotation.y = c.heading;
        md.gunMount.visible = c.gunAmmo > 0;
        md.missileMount.visible = c.missileAmmo > 0;
        for (let w = 0; w < md.wheels.length; w++) {
          md.wheels[w].rotation.x -= (c.speed / 0.46) * dt;
        }
        for (let f = 0; f < md.boostFlames.length; f++) {
          md.boostFlames[f].visible = c.boosting;
        }
      }

      const stormState = storm.getState();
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
    } else {
      // Solo or Host authoritative simulation
      storm.update(dt, elapsed);
      const stormState = storm.getState();
      if (stormState.justStartedShrinking) {
        const bannerText = `⚠️ STORM PHASE ${stormState.phase} SHRINKING!`;
        hud.showBanner(bannerText, 2.8);
        audio.playStormWarning();
        mp.broadcastEvent({ type: 'banner', text: bannerText });
      }

      const playerInput = getPlayerInput();
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c.alive) continue;

        if (!c.isPlayer && mp.isHumanSlot(c.id)) {
          const rp = mp.getRemotePose(c.id);
          c.hitCooldown = Math.max(0, c.hitCooldown - dt);
          c.gunCooldown = Math.max(0, c.gunCooldown - dt);
          c.missileCooldown = Math.max(0, c.missileCooldown - dt);
          c.muzzleFlashTimer = Math.max(0, c.muzzleFlashTimer - dt);

          if (rp) {
            const alpha = 1 - Math.exp(-20 * dt);
            c.x = THREE.MathUtils.lerp(c.x, rp.x, alpha);
            c.y = THREE.MathUtils.lerp(c.y, rp.y, alpha);
            c.z = THREE.MathUtils.lerp(c.z, rp.z, alpha);
            let hDiff = rp.h - c.heading;
            while (hDiff > Math.PI) hDiff -= Math.PI * 2;
            while (hDiff < -Math.PI) hDiff += Math.PI * 2;
            c.heading += hDiff * alpha;
            c.vx = rp.vx || 0;
            c.vz = rp.vz || 0;
            c.speed = rp.sp || 0;
            c.drifting = Boolean(rp.dr);
            c.boosting = Boolean(rp.bs);

            const md = c.meshData;
            md.group.position.set(c.x, c.y, c.z);
            md.group.rotation.y = c.heading;
            md.gunMount.visible = c.gunAmmo > 0;
            md.missileMount.visible = c.missileAmmo > 0;
            for (let w = 0; w < md.wheels.length; w++) {
              md.wheels[w].rotation.x -= (c.speed / 0.46) * dt;
            }
            for (let f = 0; f < md.boostFlames.length; f++) {
              md.boostFlames[f].visible = c.boosting;
            }
          }

          // Host still checks pickups & storm DPS for remote human cars
          for (let pIdx = 0; pIdx < arena.pickups.length; pIdx++) {
            const p = arena.pickups[pIdx];
            if (!p.active) continue;
            const pdx = c.x - p.x;
            const pdz = c.z - p.z;
            if (pdx * pdx + pdz * pdz < 9.5) {
              let consumed = false;
              if (p.type === 'medkit' && c.hp < c.maxHp) {
                c.hp = Math.min(c.maxHp, c.hp + 35);
                consumed = true;
              } else if (p.type === 'shield' && c.shield < c.maxShield) {
                c.shield = Math.min(c.maxShield, c.shield + 35);
                consumed = true;
              } else if (p.type === 'nitro' && c.boost < 99) {
                c.boost = 100;
                consumed = true;
              } else if (p.type === 'gun' && c.gunAmmo < c.maxGunAmmo) {
                c.gunAmmo = Math.min(c.maxGunAmmo, c.gunAmmo + 40);
                consumed = true;
              } else if (p.type === 'missile' && c.missileAmmo < c.maxMissileAmmo) {
                c.missileAmmo = Math.min(c.maxMissileAmmo, c.missileAmmo + 3);
                consumed = true;
              }
              if (consumed) {
                p.active = false;
                p.respawnTimer = p.type === 'gun' || p.type === 'missile' ? 10 : 14;
                p.mesh.visible = false;
                c.meshData.updateHealthBar(c.hp, c.maxHp, c.shield, c.maxShield);
              }
            }
          }
        } else {
          const input = c.isPlayer ? playerInput : updateAI(c, cars, arena, storm, dt);
          updateCarPhysics(c, input, dt, arena, particles, (car, type) => {
            if (car.isPlayer) audio.playPickup(type);
          });

          if (input.fireGun && weapons.fireGun(c) && c.isPlayer) {
            audio.playGunshot();
          }
          if (input.fireMissile && weapons.fireMissile(c, cars) && c.isPlayer) {
            audio.playMissileLaunch();
          }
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
          audio.playCollision(Math.min(1, dmg / 30));
        },
        (ex, _ey, ez) => {
          if (playerCar && Math.hypot(ex - playerCar.x, ez - playerCar.z) < 75) {
            audio.playExplosion(0.9);
          }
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
          audio.playCollision(Math.min(1, dmg / 30));
        }
      );

      // Broadcast compact state snapshot if hosting multiplayer (15 Hz)
      if (role === 'host') {
        netBroadcastTimer += dt;
        if (netBroadcastTimer >= 0.066) {
          netBroadcastTimer = 0;
          netSeq += 1;
          const payload = {
            seq: netSeq,
            aliveCount,
            projectiles: weapons.getProjectileSnapshots(),
            cars: cars.map((c) => [
              c.alive ? 1 : 0,
              Number(c.x.toFixed(2)),
              Number(c.y.toFixed(2)),
              Number(c.z.toFixed(2)),
              Number(c.vx.toFixed(1)),
              Number(c.vz.toFixed(1)),
              Number(c.heading.toFixed(3)),
              Number(c.speed.toFixed(1)),
              Math.round(c.hp),
              Math.round(c.shield),
              Math.round(c.boost),
              c.gunAmmo,
              c.missileAmmo,
              c.drifting ? 1 : 0,
              c.boosting ? 1 : 0,
              c.kills,
            ]),
          };
          if (netSeq === 1 || netSeq % 3 === 0) {
            payload.storm = stormState;
            payload.pickups = arena.getPickupStates();
          }
          mp.broadcastState(payload);
        }
      }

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
  }

  if (playerCar) {
    chaseCam.update(playerCar, dt);
    audio.updateEngine({
      speed: playerCar.speed,
      boosting: playerCar.boosting,
      drifting: playerCar.drifting,
      active: gameState === 'playing' && playerCar.alive,
    });
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
