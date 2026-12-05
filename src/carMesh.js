import * as THREE from 'three';

/**
 * Builds a stylized low-poly arcade battle car from Three.js geometric primitives.
 * Local forward is -Z, right is +X, up is +Y.
 */
export function createCarMesh({ color = 0x3b82f6, accentColor = 0xfacc15, name = 'Racer', isPlayer = false }) {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const mainMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.35,
    metalness: 0.25,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.3,
    metalness: 0.4,
  });

  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.7,
    metalness: 0.2,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.15,
    metalness: 0.8,
  });

  // Lower chassis
  const chassisGeo = new THREE.BoxGeometry(2.1, 0.65, 4.3);
  const chassis = new THREE.Mesh(chassisGeo, mainMat);
  chassis.position.set(0, 0.68, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  // Hood slope / front nose
  const hoodGeo = new THREE.BoxGeometry(1.9, 0.32, 1.35);
  const hood = new THREE.Mesh(hoodGeo, mainMat);
  hood.position.set(0, 0.92, -1.35);
  hood.rotation.x = 0.14;
  hood.castShadow = true;
  bodyGroup.add(hood);

  // Racing stripe along hood & roof
  const stripeGeo = new THREE.BoxGeometry(0.48, 0.05, 3.8);
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(0, 1.03, 0.05);
  bodyGroup.add(stripe);

  // Cabin
  const cabinGeo = new THREE.BoxGeometry(1.72, 0.62, 1.85);
  const cabin = new THREE.Mesh(cabinGeo, mainMat);
  cabin.position.set(0, 1.26, 0.2);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  // Front windshield
  const windshieldGeo = new THREE.BoxGeometry(1.56, 0.5, 0.12);
  const windshield = new THREE.Mesh(windshieldGeo, glassMat);
  windshield.position.set(0, 1.24, -0.72);
  windshield.rotation.x = -0.35;
  bodyGroup.add(windshield);

  // Side windows
  const sideWinGeo = new THREE.BoxGeometry(1.76, 0.38, 1.25);
  const sideWin = new THREE.Mesh(sideWinGeo, glassMat);
  sideWin.position.set(0, 1.28, 0.22);
  bodyGroup.add(sideWin);

  // Rear window
  const rearWinGeo = new THREE.BoxGeometry(1.48, 0.42, 0.12);
  const rearWin = new THREE.Mesh(rearWinGeo, glassMat);
  rearWin.position.set(0, 1.24, 1.13);
  rearWin.rotation.x = 0.3;
  bodyGroup.add(rearWin);

  // Front ramming bumper
  const bumperGeo = new THREE.BoxGeometry(2.3, 0.36, 0.35);
  const bumper = new THREE.Mesh(bumperGeo, accentMat);
  bumper.position.set(0, 0.55, -2.22);
  bumper.castShadow = true;
  bodyGroup.add(bumper);

  // Side skirts
  const skirtGeo = new THREE.BoxGeometry(2.26, 0.2, 2.3);
  const skirt = new THREE.Mesh(skirtGeo, darkMat);
  skirt.position.set(0, 0.44, 0);
  bodyGroup.add(skirt);

  // Rear spoiler
  const wingGeo = new THREE.BoxGeometry(2.15, 0.1, 0.48);
  const wing = new THREE.Mesh(wingGeo, accentMat);
  wing.position.set(0, 1.48, 1.92);
  wing.rotation.x = 0.12;
  wing.castShadow = true;
  bodyGroup.add(wing);

  const strutGeo = new THREE.BoxGeometry(0.12, 0.45, 0.22);
  [-0.7, 0.7].forEach((sx) => {
    const strut = new THREE.Mesh(strutGeo, darkMat);
    strut.position.set(sx, 1.22, 1.88);
    bodyGroup.add(strut);
  });

  // Headlights
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 0.9,
  });
  const lightGeo = new THREE.BoxGeometry(0.42, 0.18, 0.12);
  [-0.68, 0.68].forEach((lx) => {
    const hl = new THREE.Mesh(lightGeo, headlightMat);
    hl.position.set(lx, 0.76, -2.14);
    bodyGroup.add(hl);
  });

  // Taillights / brake lights
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.6,
  });
  const brakeLights = [];
  [-0.68, 0.68].forEach((lx) => {
    const tl = new THREE.Mesh(lightGeo, brakeMat);
    tl.position.set(lx, 0.78, 2.14);
    bodyGroup.add(tl);
    brakeLights.push(tl);
  });

  // Exhaust pipes & boost flames
  const pipeGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.35, 8);
  pipeGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.16, 0.9, 8);
  flameGeo.rotateX(Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  });

  const boostFlames = [];
  [-0.48, 0.48].forEach((px) => {
    const pipe = new THREE.Mesh(pipeGeo, darkMat);
    pipe.position.set(px, 0.46, 2.2);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(px, 0.46, 2.75);
    flame.visible = false;
    bodyGroup.add(flame);
    boostFlames.push(flame);
  });

  // Roof beacon for player car so it's unmistakable
  if (isPlayer) {
    const finGeo = new THREE.ConeGeometry(0.18, 0.42, 4);
    const fin = new THREE.Mesh(finGeo, accentMat);
    fin.position.set(0, 1.72, 0.35);
    fin.rotation.y = Math.PI / 4;
    bodyGroup.add(fin);
  }

  // Roof-mounted Twin Machine Gun Turret (visible when car has gunAmmo > 0)
  const gunMount = new THREE.Group();
  gunMount.position.set(0, 1.62, -0.15);
  const gunBase = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.55), darkMat);
  gunMount.add(gunBase);

  const barrelGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8);
  barrelGeo.rotateX(Math.PI / 2);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 });
  const flashGeo = new THREE.SphereGeometry(0.15, 6, 6);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const muzzleFlashes = [];

  [-0.22, 0.22].forEach((bx) => {
    const barrel = new THREE.Mesh(barrelGeo, barrelMat);
    barrel.position.set(bx, 0.06, -0.55);
    gunMount.add(barrel);

    const flash = new THREE.Mesh(flashGeo, flashMat);
    flash.position.set(bx, 0.06, -1.16);
    flash.visible = false;
    gunMount.add(flash);
    muzzleFlashes.push(flash);
  });
  gunMount.visible = false;
  bodyGroup.add(gunMount);

  // Side/Roof Missile Launcher Pod (visible when car has missileAmmo > 0)
  const missileMount = new THREE.Group();
  missileMount.position.set(0.88, 1.38, 0.35);
  const podBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.95), darkMat);
  missileMount.add(podBox);

  const tipGeo = new THREE.ConeGeometry(0.09, 0.25, 6);
  tipGeo.rotateX(-Math.PI / 2);
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 0.6 });
  [-0.09, 0.09].forEach((tx) => {
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.set(tx, 0.04, -0.55);
    missileMount.add(tip);
  });
  missileMount.visible = false;
  bodyGroup.add(missileMount);

  // Wheels (4x): cylinder axle along X
  const tireGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.38, 14);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.4, 10);
  rimGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.7 });

  const wheels = [];
  const frontWheelPivots = [];
  const wheelCoords = [
    { x: -1.12, y: 0.46, z: -1.35, front: true },
    { x: 1.12, y: 0.46, z: -1.35, front: true },
    { x: -1.12, y: 0.46, z: 1.35, front: false },
    { x: 1.12, y: 0.46, z: 1.35, front: false },
  ];

  wheelCoords.forEach((wc) => {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, wc.y, wc.z);

    const wheelGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheelGroup.add(tire, rim);

    pivot.add(wheelGroup);
    group.add(pivot);
    wheels.push(wheelGroup);
    if (wc.front) {
      frontWheelPivots.push(pivot);
    }
  });

  // Floating nameplate & health/shield bar for AI cars
  let updateHealthBar = () => {};
  if (!isPlayer) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;

    const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 2.85, 0);
    sprite.scale.set(3.6, 1.12, 1);
    group.add(sprite);

    let lastKey = '';
    updateHealthBar = (hp, maxHp, shield, maxShield) => {
      const key = `${Math.round(hp)}_${Math.round(shield)}`;
      if (key === lastKey) return;
      lastKey = key;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Nameplate
      ctx.font = 'bold 24px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(28, 4, 200, 30);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(name, 128, 27);

      // Shield bar
      const barX = 36;
      const barW = 184;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.fillRect(barX - 2, 38, barW + 4, 30);

      const shieldFrac = Math.max(0, Math.min(1, shield / maxShield));
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(barX, 40, barW * shieldFrac, 10);

      // HP bar
      const hpFrac = Math.max(0, Math.min(1, hp / maxHp));
      ctx.fillStyle = hpFrac > 0.35 ? '#4ade80' : '#ef4444';
      ctx.fillRect(barX, 54, barW * hpFrac, 12);

      texture.needsUpdate = true;
    };

    updateHealthBar(100, 100, 50, 50);
  }

  return {
    group,
    bodyGroup,
    frontWheelPivots,
    wheels,
    boostFlames,
    brakeLights,
    brakeMat,
    flameMat,
    gunMount,
    muzzleFlashes,
    missileMount,
    updateHealthBar,
  };
}
