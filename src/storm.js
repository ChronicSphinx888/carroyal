import * as THREE from 'three';

const PHASES = [
  { wait: 10, shrink: 14, targetRadius: 105, dps: 4 },
  { wait: 8, shrink: 14, targetRadius: 68, dps: 7 },
  { wait: 7, shrink: 12, targetRadius: 36, dps: 11 },
  { wait: 6, shrink: 12, targetRadius: 14, dps: 16 },
  { wait: 5, shrink: 10, targetRadius: 0, dps: 24 },
];

export function createStorm(scene, islandRadius) {
  const initialRadius = islandRadius + 8;

  // Translucent purple/magenta storm wall cylinder
  const wallGeo = new THREE.CylinderGeometry(1, 1, 90, 64, 1, true);
  const wallMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x9333ea) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float bands = 0.5 + 0.5 * sin(vUv.x * 50.0 + vUv.y * 16.0 - uTime * 3.5);
        float alpha = mix(0.24, 0.52, bands);
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const stormWall = new THREE.Mesh(wallGeo, wallMat);
  stormWall.position.y = 40;
  scene.add(stormWall);

  // Next safe-zone ring on the ground
  const ringGeo = new THREE.RingGeometry(0.985, 1.0, 64);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75,
  });
  const nextRing = new THREE.Mesh(ringGeo, ringMat);
  nextRing.position.y = 0.65;
  scene.add(nextRing);

  const state = {
    phaseIndex: 0,
    mode: 'waiting', // 'waiting' | 'shrinking' | 'closed'
    timer: PHASES[0].wait,
    currentCenter: { x: 0, z: 0 },
    currentRadius: initialRadius,
    startCenter: { x: 0, z: 0 },
    startRadius: initialRadius,
    nextCenter: { x: 0, z: 0 },
    nextRadius: PHASES[0].targetRadius,
    justStartedShrinking: false,
  };

  function pickNextCenter(prevCenter, prevRadius, nextRadius) {
    if (nextRadius <= 1) return { x: 0, z: 0 };
    const maxShift = Math.max(0, (prevRadius - nextRadius) * 0.45);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * maxShift;
    return {
      x: THREE.MathUtils.clamp(prevCenter.x + Math.cos(angle) * dist, -55, 55),
      z: THREE.MathUtils.clamp(prevCenter.z + Math.sin(angle) * dist, -55, 55),
    };
  }

  function syncMeshes() {
    const r = Math.max(0.2, state.currentRadius);
    stormWall.position.x = state.currentCenter.x;
    stormWall.position.z = state.currentCenter.z;
    stormWall.scale.set(r, 1, r);

    if (state.nextRadius > 0.5 && state.mode !== 'closed') {
      nextRing.visible = true;
      nextRing.position.x = state.nextCenter.x;
      nextRing.position.z = state.nextCenter.z;
      nextRing.scale.set(state.nextRadius, 1, state.nextRadius);
    } else {
      nextRing.visible = false;
    }
  }

  function reset() {
    state.phaseIndex = 0;
    state.mode = 'waiting';
    state.timer = PHASES[0].wait;
    state.currentCenter = { x: 0, z: 0 };
    state.currentRadius = initialRadius;
    state.startCenter = { x: 0, z: 0 };
    state.startRadius = initialRadius;
    state.nextRadius = PHASES[0].targetRadius;
    state.nextCenter = pickNextCenter(state.currentCenter, initialRadius, state.nextRadius);
    state.justStartedShrinking = false;
    syncMeshes();
  }

  function update(dt, elapsed) {
    wallMat.uniforms.uTime.value = elapsed;
    state.justStartedShrinking = false;

    if (state.mode === 'closed') {
      syncMeshes();
      return;
    }

    const phase = PHASES[state.phaseIndex];
    state.timer -= dt;

    if (state.mode === 'waiting') {
      if (state.timer <= 0) {
        state.mode = 'shrinking';
        state.timer = phase.shrink;
        state.startCenter = { ...state.currentCenter };
        state.startRadius = state.currentRadius;
        state.justStartedShrinking = true;
      }
    } else if (state.mode === 'shrinking') {
      const t = 1 - Math.max(0, state.timer) / phase.shrink;
      state.currentRadius = THREE.MathUtils.lerp(state.startRadius, state.nextRadius, t);
      state.currentCenter.x = THREE.MathUtils.lerp(state.startCenter.x, state.nextCenter.x, t);
      state.currentCenter.z = THREE.MathUtils.lerp(state.startCenter.z, state.nextCenter.z, t);

      if (state.timer <= 0) {
        state.currentRadius = state.nextRadius;
        state.currentCenter = { ...state.nextCenter };
        if (state.phaseIndex < PHASES.length - 1) {
          state.phaseIndex++;
          const nextPhase = PHASES[state.phaseIndex];
          state.mode = 'waiting';
          state.timer = nextPhase.wait;
          state.nextRadius = nextPhase.targetRadius;
          state.nextCenter = pickNextCenter(state.currentCenter, state.currentRadius, state.nextRadius);
        } else {
          state.mode = 'closed';
          state.timer = 0;
        }
      }
    }

    syncMeshes();
  }

  function isInsideSafeZone(x, z) {
    const dx = x - state.currentCenter.x;
    const dz = z - state.currentCenter.z;
    return dx * dx + dz * dz <= state.currentRadius * state.currentRadius;
  }

  function getStormDPS() {
    const phase = PHASES[Math.min(state.phaseIndex, PHASES.length - 1)];
    return phase.dps;
  }

  function getState() {
    return {
      phase: state.phaseIndex + 1,
      mode: state.mode,
      timeRemaining: Math.max(0, state.timer),
      currentCenter: state.currentCenter,
      currentRadius: state.currentRadius,
      nextCenter: state.nextCenter,
      nextRadius: state.nextRadius,
      justStartedShrinking: state.justStartedShrinking,
    };
  }

  function applyRemoteState(s) {
    if (!s) return;
    state.phaseIndex = Math.max(0, (s.phase || 1) - 1);
    state.mode = s.mode || 'waiting';
    state.timer = s.timeRemaining ?? 0;
    if (s.currentCenter) state.currentCenter = { ...s.currentCenter };
    if (typeof s.currentRadius === 'number') state.currentRadius = s.currentRadius;
    if (s.nextCenter) state.nextCenter = { ...s.nextCenter };
    if (typeof s.nextRadius === 'number') state.nextRadius = s.nextRadius;
    state.justStartedShrinking = false;
    syncMeshes();
  }

  reset();

  return {
    reset,
    update,
    isInsideSafeZone,
    getStormDPS,
    getState,
    applyRemoteState,
  };
}
