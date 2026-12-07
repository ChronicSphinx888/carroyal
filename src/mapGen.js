import * as THREE from 'three';

const ISLAND_RADIUS = 152;

/**
 * Deterministic height function for the battle island terrain.
 */
export function getTerrainHeight(x, z) {
  const r = Math.hypot(x, z);
  if (r > ISLAND_RADIUS + 8) return -3.2;

  // Flat central plaza (r < 28)
  const plazaBlend = THREE.MathUtils.smoothstep(r, 24, 48);

  // Rolling hills
  const hills =
    (Math.sin(x * 0.032) * Math.cos(z * 0.032) * 3.2 +
      Math.sin(x * 0.065 + 1.1) * Math.sin(z * 0.055) * 1.4) *
    plazaBlend;

  // Gentle drop-off near beach & into ocean
  const beachDrop = THREE.MathUtils.smoothstep(r, ISLAND_RADIUS - 18, ISLAND_RADIUS + 5) * 4.5;

  return Math.max(-3.2, 0.35 + hills - beachDrop);
}

export function createArena(scene, { isMobile = false } = {}) {
  const obstacles = [];
  const ramps = [];
  const boostPads = [];
  const pickups = [];

  // Sky & Fog
  scene.fog = new THREE.FogExp2(0x87ceeb, 0.0021);

  const skyGeo = new THREE.SphereGeometry(520, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1d4ed8) },
      midColor: { value: new THREE.Color(0x60a5fa) },
      bottomColor: { value: new THREE.Color(0xfef08a) },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        vec3 col = mix(bottomColor, midColor, smoothstep(-0.05, 0.25, h));
        col = mix(col, topColor, smoothstep(0.25, 0.85, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // Glowing Sun Disc
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfef9c3, fog: false })
  );
  sunDisc.position.set(180, 190, -210);
  sunDisc.lookAt(0, 0, 0);
  scene.add(sunDisc);

  // Stylized low-poly clouds
  const clouds = [];
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: true,
  });
  for (let i = 0; i < 16; i++) {
    const cloudGroup = new THREE.Group();
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(4 + (p % 2) * 2.2, 0), cloudMat);
      puff.position.set((p - 1) * 4.5, (p % 2) * 1.4, ((p + i) % 2) * 2.2);
      puff.scale.set(1.4, 0.75, 1.0);
      cloudGroup.add(puff);
    }
    const angle = (i / 16) * Math.PI * 2;
    const dist = 130 + (i % 4) * 45;
    cloudGroup.position.set(Math.cos(angle) * dist, 68 + (i % 5) * 9, Math.sin(angle) * dist);
    scene.add(cloudGroup);
    clouds.push({ mesh: cloudGroup, speed: 0.8 + (i % 3) * 0.4, angle, dist });
  }

  // Lighting: Hemisphere + Directional Sun with Shadows
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x365314, 0.85);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
  sunLight.position.set(95, 125, -105);
  sunLight.castShadow = true;
  const shadowRes = isMobile ? 1024 : 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 360;
  const shadowSize = 115;
  sunLight.shadow.camera.left = -shadowSize;
  sunLight.shadow.camera.right = shadowSize;
  sunLight.shadow.camera.top = shadowSize;
  sunLight.shadow.camera.bottom = -shadowSize;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Stylized Ocean Water
  const waterGeo = new THREE.PlaneGeometry(1100, 1100, 32, 32);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.25,
    metalness: 0.15,
    flatShading: true,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = -0.65;
  water.receiveShadow = true;
  scene.add(water);

  // Vertex-colored Island Terrain
  const terrainSize = 330;
  const segs = 110;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const grassA = new THREE.Color(0x4ade80);
  const grassB = new THREE.Color(0x22c55e);
  const roadCol = new THREE.Color(0x475569);
  const plazaCol = new THREE.Color(0x94a3b8);
  const sandCol = new THREE.Color(0xfde68a);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getTerrainHeight(vx, vz);
    posAttr.setY(i, vy);

    const r = Math.hypot(vx, vz);
    if (r > ISLAND_RADIUS - 16) {
      tmpCol.copy(sandCol);
    } else if (r < 24) {
      tmpCol.copy(plazaCol);
    } else if (Math.abs(r - 78) < 5.5 || (Math.abs(vx) < 4.5 && r < 120) || (Math.abs(vz) < 4.5 && r < 120)) {
      tmpCol.copy(roadCol);
    } else {
      const n = 0.5 + 0.5 * Math.sin(vx * 0.08 + vz * 0.07);
      tmpCol.copy(grassA).lerp(grassB, n);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.05,
    flatShading: true,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // Helper to add a static cylindrical/circular obstacle
  function addObstacle(x, z, radius, type) {
    obstacles.push({ x, z, radius, type });
  }

  // Central Battle Plaza Monument + 4 Corner Pillars
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.7, flatShading: true });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.5 });

  const centerBase = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.2, 1.4, 8), stoneMat);
  centerBase.position.set(0, getTerrainHeight(0, 0) + 0.7, 0);
  centerBase.castShadow = true;
  centerBase.receiveShadow = true;
  scene.add(centerBase);

  const centerObelisk = new THREE.Mesh(new THREE.ConeGeometry(2.2, 9.5, 6), goldMat);
  centerObelisk.position.set(0, getTerrainHeight(0, 0) + 6.0, 0);
  centerObelisk.castShadow = true;
  scene.add(centerObelisk);
  addObstacle(0, 0, 4.6, 'monument');

  const pillarOffsets = [
    [16, 16],
    [-16, 16],
    [16, -16],
    [-16, -16],
  ];
  pillarOffsets.forEach(([px, pz]) => {
    const py = getTerrainHeight(px, pz);
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 7.5, 3.2), stoneMat);
    pillar.position.set(px, py + 3.75, pz);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    scene.add(pillar);
    addObstacle(px, pz, 2.3, 'pillar');
  });

  // Driveable Fortnite-style Wooden Build Ramps
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85, flatShading: true });
  const plankTrimMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 });

  function addRamp(x, z, angleY, width = 8, length = 12, height = 3.6) {
    const baseY = getTerrainHeight(x, z);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(x, baseY, z);
    rampGroup.rotation.y = angleY;

    const slopeLen = Math.hypot(length, height);
    const slopeAngle = Math.atan2(height, length);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.45, slopeLen), woodMat);
    deck.position.set(0, height * 0.5 - 0.15, 0);
    deck.rotation.x = slopeAngle;
    deck.castShadow = true;
    deck.receiveShadow = true;
    rampGroup.add(deck);

    // Side rails for Fortnite build look
    [-width * 0.47, width * 0.47].forEach((rx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, slopeLen), plankTrimMat);
      rail.position.set(rx, height * 0.5 + 0.12, 0);
      rail.rotation.x = slopeAngle;
      rampGroup.add(rail);
    });

    scene.add(rampGroup);
    ramps.push({ x, z, angleY, width, length, height, baseY });
  }

  const rampConfigs = [
    [0, -45, 0],
    [0, 45, Math.PI],
    [-45, 0, Math.PI / 2],
    [45, 0, -Math.PI / 2],
    [68, -68, -Math.PI / 4],
    [-68, 68, (3 * Math.PI) / 4],
    [68, 68, (-3 * Math.PI) / 4],
    [-68, -68, Math.PI / 4],
  ];
  rampConfigs.forEach(([rx, rz, ang]) => addRamp(rx, rz, ang));

  // Colorful Shipping Containers
  const containerColors = [0xef4444, 0x3b82f6, 0xf59e0b, 0x10b981, 0x8b5cf6];
  const containerPositions = [
    [52, -32, 0.3],
    [-55, -28, -0.5],
    [34, 58, 1.1],
    [-38, 56, 0.2],
    [96, 18, 1.5],
    [-95, -14, -1.2],
  ];
  containerPositions.forEach(([cx, cz, rot], idx) => {
    const cy = getTerrainHeight(cx, cz);
    const cMat = new THREE.MeshStandardMaterial({
      color: containerColors[idx % containerColors.length],
      roughness: 0.55,
      flatShading: true,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.6, 8.6), cMat);
    box.position.set(cx, cy + 1.8, cz);
    box.rotation.y = rot;
    box.castShadow = true;
    box.receiveShadow = true;
    scene.add(box);
    addObstacle(cx, cz, 4.4, 'container');
  });

  // Stylized Trees & Boulders (deterministic placement)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
  const leavesMatA = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.8, flatShading: true });
  const leavesMatB = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.8, flatShading: true });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9, flatShading: true });

  for (let i = 0; i < 42; i++) {
    const angle = i * 2.39996; // Golden angle
    const radius = 34 + ((i * 19) % 98);
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;

    // Keep roads & central plaza clear
    if (Math.abs(tx) < 10 || Math.abs(tz) < 10 || Math.abs(radius - 78) < 9) continue;

    const ty = getTerrainHeight(tx, tz);
    if (ty < 0) continue;

    if (i % 3 === 0) {
      // Faceted Boulder
      const scale = 1.6 + (i % 3) * 0.6;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), rockMat);
      rock.position.set(tx, ty + scale * 0.55, tz);
      rock.rotation.set(i, i * 0.7, 0);
      rock.castShadow = true;
      rock.receiveShadow = true;
      scene.add(rock);
      addObstacle(tx, tz, scale * 0.95, 'rock');
    } else {
      // Stylized Pine / Round Tree
      const tree = new THREE.Group();
      tree.position.set(tx, ty, tz);

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 3.2, 6), trunkMat);
      trunk.position.y = 1.6;
      trunk.castShadow = true;
      tree.add(trunk);

      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(2.6, 3.8, 7), i % 2 === 0 ? leavesMatA : leavesMatB);
      cone1.position.y = 4.2;
      cone1.castShadow = true;
      tree.add(cone1);

      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.9, 3.0, 7), leavesMatB);
      cone2.position.y = 6.2;
      cone2.castShadow = true;
      tree.add(cone2);

      scene.add(tree);
      addObstacle(tx, tz, 1.3, 'tree');
    }
  }

  // Boost Pads
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const padCoords = [
    [0, -78],
    [0, 78],
    [-78, 0],
    [78, 0],
    [55, 55],
    [-55, -55],
  ];
  padCoords.forEach(([px, pz]) => {
    const py = getTerrainHeight(px, pz);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.3, 0.2, 16), padMat);
    pad.position.set(px, py + 0.12, pz);
    scene.add(pad);
    boostPads.push({ x: px, y: py, z: pz });
  });

  // Pickups (Medkit, Shield, Nitro)
  const pickupConfigs = [
    { type: 'shield', color: 0x38bdf8, x: 26, z: 0 },
    { type: 'shield', color: 0x38bdf8, x: -26, z: 0 },
    { type: 'shield', color: 0x38bdf8, x: 56, z: -56 },
    { type: 'shield', color: 0x38bdf8, x: -56, z: 56 },
    { type: 'medkit', color: 0x4ade80, x: 0, z: 26 },
    { type: 'medkit', color: 0x4ade80, x: 0, z: -26 },
    { type: 'medkit', color: 0x4ade80, x: 88, z: 42 },
    { type: 'medkit', color: 0x4ade80, x: -88, z: -42 },
    { type: 'nitro', color: 0xf97316, x: 42, z: -88 },
    { type: 'nitro', color: 0xf97316, x: -42, z: 88 },
    { type: 'nitro', color: 0xf97316, x: 95, z: -30 },
    { type: 'nitro', color: 0xf97316, x: -95, z: 30 },
    // Machine Gun pickups (amber/yellow)
    { type: 'gun', color: 0xfacc15, x: 78, z: 0 },
    { type: 'gun', color: 0xfacc15, x: -78, z: 0 },
    { type: 'gun', color: 0xfacc15, x: 0, z: -72 },
    { type: 'gun', color: 0xfacc15, x: 0, z: 72 },
    { type: 'gun', color: 0xfacc15, x: 32, z: -32 },
    { type: 'gun', color: 0xfacc15, x: -32, z: 32 },
    { type: 'gun', color: 0xfacc15, x: 64, z: 45 },
    { type: 'gun', color: 0xfacc15, x: -64, z: -45 },
    // Homing Missile pickups (magenta/red)
    { type: 'missile', color: 0xf43f5e, x: 22, z: 22 },
    { type: 'missile', color: 0xf43f5e, x: -22, z: -22 },
    { type: 'missile', color: 0xf43f5e, x: 55, z: -55 },
    { type: 'missile', color: 0xf43f5e, x: -55, z: 55 },
    { type: 'missile', color: 0xf43f5e, x: 86, z: 12 },
    { type: 'missile', color: 0xf43f5e, x: -86, z: -12 },
  ];

  pickupConfigs.forEach((cfg) => {
    const py = getTerrainHeight(cfg.x, cfg.z);
    let geo;
    if (cfg.type === 'shield') {
      geo = new THREE.OctahedronGeometry(1.1, 0);
    } else if (cfg.type === 'medkit') {
      geo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
    } else if (cfg.type === 'nitro') {
      geo = new THREE.ConeGeometry(1.0, 2.0, 6);
    } else if (cfg.type === 'gun') {
      geo = new THREE.BoxGeometry(1.8, 0.85, 1.2);
    } else {
      geo = new THREE.CylinderGeometry(0.42, 0.52, 2.2, 8);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: cfg.color,
      emissive: cfg.color,
      emissiveIntensity: 0.55,
      roughness: 0.25,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cfg.x, py + 1.4, cfg.z);
    mesh.castShadow = true;
    scene.add(mesh);

    pickups.push({
      type: cfg.type,
      color: cfg.color,
      x: cfg.x,
      y: py,
      z: cfg.z,
      mesh,
      active: true,
      respawnTimer: 0,
    });
  });

  /**
   * Combined ground height including driveable wooden ramps.
   */
  function getGroundHeight(x, z) {
    let h = getTerrainHeight(x, z);

    for (let i = 0; i < ramps.length; i++) {
      const r = ramps[i];
      const dx = x - r.x;
      const dz = z - r.z;
      const cosA = Math.cos(-r.angleY);
      const sinA = Math.sin(-r.angleY);
      const localX = dx * cosA - dz * sinA;
      const localZ = dx * sinA + dz * cosA;

      if (Math.abs(localX) <= r.width * 0.5 && Math.abs(localZ) <= r.length * 0.5) {
        // LocalZ goes from +length/2 (low end) to -length/2 (high end)
        const t = (r.length * 0.5 - localZ) / r.length;
        const rampH = r.baseY + t * r.height;
        if (rampH > h) h = rampH;
      }
    }
    return h;
  }

  function updateEnvironment(dt, time, playerPos) {
    // Animate clouds
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.angle += (c.speed * dt) / c.dist;
      c.mesh.position.x = Math.cos(c.angle) * c.dist;
      c.mesh.position.z = Math.sin(c.angle) * c.dist;
    }

    // Subtle water bob
    water.position.y = -0.65 + Math.sin(time * 1.4) * 0.08;

    // Pickups bob, spin & respawn
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (!p.active) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.active = true;
          p.mesh.visible = true;
        }
      } else {
        p.mesh.rotation.y += 2.1 * dt;
        p.mesh.position.y = p.y + 1.45 + Math.sin(time * 3.2 + i) * 0.25;
      }
    }

    // Keep directional shadow frustum centered near player
    if (playerPos) {
      sunLight.position.set(playerPos.x + 95, 125, playerPos.z - 105);
      sunLight.target.position.set(playerPos.x, 0, playerPos.z);
    }
  }

  function resetPickups() {
    for (let i = 0; i < pickups.length; i++) {
      pickups[i].active = true;
      pickups[i].respawnTimer = 0;
      pickups[i].mesh.visible = true;
    }
  }

  function getPickupStates() {
    return pickups.map((p) => (p.active ? 1 : 0));
  }

  function applyPickupStates(flags) {
    if (!Array.isArray(flags)) return;
    const len = Math.min(flags.length, pickups.length);
    for (let i = 0; i < len; i++) {
      const isActive = Boolean(flags[i]);
      pickups[i].active = isActive;
      pickups[i].mesh.visible = isActive;
    }
  }

  return {
    islandRadius: ISLAND_RADIUS,
    getTerrainHeight,
    getGroundHeight,
    obstacles,
    ramps,
    boostPads,
    pickups,
    updateEnvironment,
    resetPickups,
    getPickupStates,
    applyPickupStates,
    sunLight,
  };
}
