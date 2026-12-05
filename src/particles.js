import * as THREE from 'three';

export function createParticleSystem(scene) {
  const particles = [];
  const cubeGeo = new THREE.BoxGeometry(0.45, 0.45, 0.45);

  function spawn(x, y, z, vx, vy, vz, color, life, scale = 1) {
    if (particles.length > 180) return;
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(cubeGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(scale);
    scene.add(mesh);

    particles.push({ mesh, mat, vx, vy, vz, life, maxLife: life, scale });
  }

  function spawnSmoke(x, y, z) {
    spawn(
      x + (Math.random() - 0.5) * 0.8,
      y,
      z + (Math.random() - 0.5) * 0.8,
      (Math.random() - 0.5) * 2.5,
      1.8 + Math.random() * 1.5,
      (Math.random() - 0.5) * 2.5,
      0xe2e8f0,
      0.45,
      0.9 + Math.random() * 0.6
    );
  }

  function spawnBoostTrail(x, y, z) {
    spawn(
      x + (Math.random() - 0.5) * 0.4,
      y,
      z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 2,
      0.8 + Math.random(),
      (Math.random() - 0.5) * 2,
      Math.random() < 0.5 ? 0x38bdf8 : 0xfacc15,
      0.28,
      0.75
    );
  }

  function spawnSparks(x, y, z, count = 10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 12;
      spawn(
        x,
        y,
        z,
        Math.cos(a) * spd,
        4 + Math.random() * 8,
        Math.sin(a) * spd,
        Math.random() < 0.5 ? 0xfacc15 : 0xf97316,
        0.38,
        0.55
      );
    }
  }

  function spawnBurst(x, y, z, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 9;
      spawn(
        x,
        y,
        z,
        Math.cos(a) * spd,
        5 + Math.random() * 9,
        Math.sin(a) * spd,
        color,
        0.55,
        0.85
      );
    }
  }

  function spawnExplosion(x, y, z) {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 16;
      const col = i % 3 === 0 ? 0xef4444 : i % 3 === 1 ? 0xf97316 : 0xfacc15;
      spawn(x, y + 0.8, z, Math.cos(a) * spd, 6 + Math.random() * 14, Math.sin(a) * spd, col, 0.75, 1.4);
    }
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        scene.remove(p.mesh);
        p.mat.dispose();
        particles.splice(i, 1);
        continue;
      }

      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += 4 * dt;
      p.mesh.rotation.y += 4 * dt;

      const frac = p.life / p.maxLife;
      p.mat.opacity = frac * 0.9;
      p.mesh.scale.setScalar(p.scale * (0.4 + 0.6 * frac));
    }
  }

  return {
    spawnSmoke,
    spawnBoostTrail,
    spawnSparks,
    spawnBurst,
    spawnExplosion,
    update,
  };
}
