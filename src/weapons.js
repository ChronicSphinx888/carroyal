import * as THREE from 'three';
import { applyDamage } from './carPhysics.js';

const CAR_HIT_RADIUS = 1.95;

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createWeaponSystem(scene) {
  const projectiles = [];

  const bulletGeo = new THREE.BoxGeometry(0.18, 0.18, 1.35);
  const bulletMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const missileBodyGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.15, 8);
  missileBodyGeo.rotateX(Math.PI / 2);
  const missileNoseGeo = new THREE.ConeGeometry(0.22, 0.45, 8);
  missileNoseGeo.rotateX(-Math.PI / 2);
  const missileFlameGeo = new THREE.ConeGeometry(0.16, 0.55, 8);
  missileFlameGeo.rotateX(Math.PI / 2);

  const missileBodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const missileNoseMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 0.6,
  });
  const missileFlameMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });

  let barrelToggle = 1;

  function fireGun(car, { visualOnly = false, overridePose = null } = {}) {
    if (!car.alive || car.gunAmmo <= 0 || car.gunCooldown > 0) return false;

    if (!visualOnly) {
      car.gunAmmo -= 1;
    }
    car.gunCooldown = 0.11;
    car.muzzleFlashTimer = 0.055;
    barrelToggle *= -1;

    const baseX = overridePose ? overridePose.x : car.x;
    const baseY = overridePose ? overridePose.y : car.y;
    const baseZ = overridePose ? overridePose.z : car.z;
    const baseVx = overridePose ? overridePose.vx : car.vx;
    const baseVz = overridePose ? overridePose.vz : car.vz;
    const baseH = overridePose ? overridePose.h : car.heading;

    const spread = (Math.random() - 0.5) * 0.04;
    const h = baseH + spread;
    const sinH = Math.sin(h);
    const cosH = Math.cos(h);
    const fwdX = -sinH;
    const fwdZ = -cosH;
    const rightX = cosH;
    const rightZ = -sinH;

    const spawnX = baseX + fwdX * 1.45 + rightX * (0.28 * barrelToggle);
    const spawnY = baseY + 1.82;
    const spawnZ = baseZ + fwdZ * 1.45 + rightZ * (0.28 * barrelToggle);

    const mesh = new THREE.Mesh(bulletGeo, bulletMat);
    mesh.position.set(spawnX, spawnY, spawnZ);
    mesh.rotation.y = h;
    scene.add(mesh);

    const speed = 115;
    projectiles.push({
      type: 'bullet',
      owner: car,
      visualOnly,
      mesh,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vx: fwdX * speed + baseVx * 0.25,
      vy: 0,
      vz: fwdZ * speed + baseVz * 0.25,
      heading: h,
      speed,
      life: 1.4,
      target: null,
    });

    return true;
  }

  function acquireTarget(car, allCars) {
    let bestTarget = null;
    let bestScore = Infinity;
    const maxRange = 95;
    const maxCone = (50 * Math.PI) / 180;

    for (let i = 0; i < allCars.length; i++) {
      const other = allCars[i];
      if (!other.alive || other === car) continue;
      const dx = other.x - car.x;
      const dz = other.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange || dist < 3) continue;

      const angleToTarget = Math.atan2(-dx, -dz);
      const diff = Math.abs(normalizeAngle(angleToTarget - car.heading));
      if (diff <= maxCone) {
        const score = dist + diff * 35;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = other;
        }
      }
    }
    return bestTarget;
  }

  function fireMissile(car, allCars, { visualOnly = false, overridePose = null } = {}) {
    if (!car.alive || car.missileAmmo <= 0 || car.missileCooldown > 0) return false;

    if (!visualOnly) {
      car.missileAmmo -= 1;
    }
    car.missileCooldown = 0.85;

    const baseX = overridePose ? overridePose.x : car.x;
    const baseY = overridePose ? overridePose.y : car.y;
    const baseZ = overridePose ? overridePose.z : car.z;
    const h = overridePose ? overridePose.h : car.heading;
    const sinH = Math.sin(h);
    const cosH = Math.cos(h);
    const fwdX = -sinH;
    const fwdZ = -cosH;
    const rightX = cosH;
    const rightZ = -sinH;

    const spawnX = baseX + fwdX * 1.3 + rightX * 0.85;
    const spawnY = baseY + 1.85;
    const spawnZ = baseZ + fwdZ * 1.3 + rightZ * 0.85;

    const group = new THREE.Group();
    const body = new THREE.Mesh(missileBodyGeo, missileBodyMat);
    const nose = new THREE.Mesh(missileNoseGeo, missileNoseMat);
    nose.position.z = -0.78;
    const flame = new THREE.Mesh(missileFlameGeo, missileFlameMat);
    flame.position.z = 0.82;
    group.add(body, nose, flame);

    group.position.set(spawnX, spawnY, spawnZ);
    group.rotation.y = h;
    scene.add(group);

    const speed = 68;
    const target = acquireTarget(car, allCars);

    projectiles.push({
      type: 'missile',
      owner: car,
      visualOnly,
      mesh: group,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
      vx: fwdX * speed,
      vy: 0,
      vz: fwdZ * speed,
      heading: h,
      speed,
      life: 3.5,
      target,
    });

    return true;
  }

  function detonateMissile(proj, directHitCar, cars, particles, onEliminate, onPlayerHit) {
    if (particles) {
      particles.spawnExplosion(proj.x, proj.y, proj.z);
    }

    const splashRadius = 8.5;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.alive) continue;

      const dx = c.x - proj.x;
      const dz = c.z - proj.z;
      const dist = Math.hypot(dx, dz);

      if (c === directHitCar) {
        applyDamage(c, 42, proj.owner);
        const nx = dist > 0.01 ? dx / dist : -Math.sin(proj.heading);
        const nz = dist > 0.01 ? dz / dist : -Math.cos(proj.heading);
        c.vx += nx * 16;
        c.vz += nz * 16;
        if (c.isPlayer && onPlayerHit) onPlayerHit(42);
        if (c.hp <= 0 && c.alive) onEliminate(c, proj.owner, 'missile');
      } else if (dist < splashRadius && c !== proj.owner) {
        const falloff = 1 - dist / splashRadius;
        const splashDmg = Math.max(6, 24 * falloff);
        applyDamage(c, splashDmg, proj.owner);
        const nx = dist > 0.01 ? dx / dist : 0;
        const nz = dist > 0.01 ? dz / dist : 1;
        c.vx += nx * 12 * falloff;
        c.vz += nz * 12 * falloff;
        if (c.isPlayer && onPlayerHit) onPlayerHit(splashDmg);
        if (c.hp <= 0 && c.alive) onEliminate(c, proj.owner, 'missile');
      } else if (c.isPlayer && dist < 18 && onPlayerHit) {
        onPlayerHit(10 * (1 - dist / 18));
      }
    }
  }

  function removeProjectile(index) {
    const p = projectiles[index];
    scene.remove(p.mesh);
    projectiles.splice(index, 1);
  }

  function update(dt, cars, arena, particles, onEliminate, onPlayerHit, onExplosion = null) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.type === 'missile') {
          if (p.visualOnly) {
            if (particles) particles.spawnExplosion(p.x, p.y, p.z);
          } else {
            detonateMissile(p, null, cars, particles, onEliminate, onPlayerHit);
          }
          if (onExplosion) onExplosion(p.x, p.y, p.z);
        }
        removeProjectile(i);
        continue;
      }

      if (p.type === 'missile') {
        // Homing guidance toward target
        if (p.target && p.target.alive) {
          const dx = p.target.x - p.x;
          const dz = p.target.z - p.z;
          const desiredHeading = Math.atan2(-dx, -dz);
          const diff = normalizeAngle(desiredHeading - p.heading);
          const maxTurn = 2.8 * dt;
          p.heading += THREE.MathUtils.clamp(diff, -maxTurn, maxTurn);
          p.vx = -Math.sin(p.heading) * p.speed;
          p.vz = -Math.cos(p.heading) * p.speed;
        }

        // Hover gently above terrain
        const groundY = arena.getGroundHeight(p.x, p.z);
        const targetY = groundY + 1.5;
        p.vy = (targetY - p.y) * 5.0;

        if (particles && Math.random() < 0.75) {
          particles.spawnSmoke(p.x, p.y, p.z);
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y = p.heading;

      // Terrain hit check
      const groundH = arena.getGroundHeight(p.x, p.z);
      if (p.y < groundH + 0.15) {
        if (p.type === 'missile') {
          if (p.visualOnly) {
            if (particles) particles.spawnExplosion(p.x, p.y, p.z);
          } else {
            detonateMissile(p, null, cars, particles, onEliminate, onPlayerHit);
          }
          if (onExplosion) onExplosion(p.x, p.y, p.z);
        } else if (particles) {
          particles.spawnSparks(p.x, groundH + 0.2, p.z, 3);
        }
        removeProjectile(i);
        continue;
      }

      // Obstacle hit check
      let hitObstacle = false;
      for (let o = 0; o < arena.obstacles.length; o++) {
        const obs = arena.obstacles[o];
        const dx = p.x - obs.x;
        const dz = p.z - obs.z;
        if (dx * dx + dz * dz < (obs.radius + 0.35) ** 2) {
          hitObstacle = true;
          break;
        }
      }
      if (hitObstacle) {
        if (p.type === 'missile') {
          if (p.visualOnly) {
            if (particles) particles.spawnExplosion(p.x, p.y, p.z);
          } else {
            detonateMissile(p, null, cars, particles, onEliminate, onPlayerHit);
          }
          if (onExplosion) onExplosion(p.x, p.y, p.z);
        } else if (particles) {
          particles.spawnSparks(p.x, p.y, p.z, 4);
        }
        removeProjectile(i);
        continue;
      }

      // Car hit check
      let hitCar = null;
      for (let c = 0; c < cars.length; c++) {
        const car = cars[c];
        if (!car.alive || car === p.owner) continue;
        const dx = p.x - car.x;
        const dz = p.z - car.z;
        const dy = Math.abs(p.y - (car.y + 1.1));
        if (dx * dx + dz * dz < CAR_HIT_RADIUS * CAR_HIT_RADIUS && dy < 2.2) {
          hitCar = car;
          break;
        }
      }

      if (hitCar) {
        if (p.visualOnly) {
          if (p.type === 'missile') {
            if (particles) particles.spawnExplosion(p.x, p.y, p.z);
            if (onExplosion) onExplosion(p.x, p.y, p.z);
          } else if (particles) {
            particles.spawnSparks(p.x, p.y, p.z, 6);
          }
        } else if (p.type === 'missile') {
          detonateMissile(p, hitCar, cars, particles, onEliminate, onPlayerHit);
          if (onExplosion) onExplosion(p.x, p.y, p.z);
        } else {
          applyDamage(hitCar, 11, p.owner);
          if (particles) {
            particles.spawnSparks(p.x, p.y, p.z, 6);
          }
          if (hitCar.isPlayer && onPlayerHit) {
            onPlayerHit(11);
          }
          if (hitCar.hp <= 0 && hitCar.alive) {
            onEliminate(hitCar, p.owner, 'gun');
          }
        }
        removeProjectile(i);
      }
    }

    return projectiles.length;
  }

  const remoteMeshes = [];

  function clearRemoteProjectiles() {
    for (let i = 0; i < remoteMeshes.length; i++) {
      scene.remove(remoteMeshes[i].mesh);
    }
    remoteMeshes.length = 0;
  }

  function getProjectileSnapshots() {
    return projectiles.map((p) => ({
      t: p.type === 'missile' ? 'm' : 'b',
      o: p.owner ? p.owner.id : -1,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      vx: Number(p.vx.toFixed(1)),
      vz: Number(p.vz.toFixed(1)),
      h: Number(p.heading.toFixed(3)),
    }));
  }

  function syncRemoteProjectiles(list, ignoreOwnerId = -1) {
    if (!Array.isArray(list)) return;
    const filtered = ignoreOwnerId >= 0 ? list.filter((d) => d.o !== ignoreOwnerId) : list;

    while (remoteMeshes.length > filtered.length) {
      const item = remoteMeshes.pop();
      scene.remove(item.mesh);
    }
    for (let i = 0; i < filtered.length; i++) {
      const data = filtered[i];
      let entry = remoteMeshes[i];
      if (!entry || entry.type !== data.t) {
        if (entry) scene.remove(entry.mesh);
        let mesh;
        if (data.t === 'm') {
          const group = new THREE.Group();
          const body = new THREE.Mesh(missileBodyGeo, missileBodyMat);
          const nose = new THREE.Mesh(missileNoseGeo, missileNoseMat);
          nose.position.z = -0.78;
          const flame = new THREE.Mesh(missileFlameGeo, missileFlameMat);
          flame.position.z = 0.82;
          group.add(body, nose, flame);
          mesh = group;
        } else {
          mesh = new THREE.Mesh(bulletGeo, bulletMat);
        }
        scene.add(mesh);
        entry = { type: data.t, mesh, x: data.x, y: data.y, z: data.z, vx: data.vx || 0, vz: data.vz || 0, h: data.h };
        remoteMeshes[i] = entry;
      } else {
        entry.x = data.x;
        entry.y = data.y;
        entry.z = data.z;
        entry.vx = data.vx || 0;
        entry.vz = data.vz || 0;
        entry.h = data.h;
      }
      entry.mesh.position.set(entry.x, entry.y, entry.z);
      entry.mesh.rotation.y = entry.h;
    }
  }

  function stepRemoteProjectiles(dt) {
    for (let i = 0; i < remoteMeshes.length; i++) {
      const entry = remoteMeshes[i];
      entry.x += entry.vx * dt;
      entry.z += entry.vz * dt;
      entry.mesh.position.set(entry.x, entry.y, entry.z);
    }
  }

  function reset() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      scene.remove(projectiles[i].mesh);
    }
    projectiles.length = 0;
    clearRemoteProjectiles();
  }

  return {
    fireGun,
    fireMissile,
    update,
    reset,
    getProjectileSnapshots,
    syncRemoteProjectiles,
    stepRemoteProjectiles,
    getActiveCount: () => projectiles.length + remoteMeshes.length,
  };
}
