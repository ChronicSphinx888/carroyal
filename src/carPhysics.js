import * as THREE from 'three';

const CAR_RADIUS = 1.65;
const GRAVITY = 38;

export function createCarState({ id, name, color, accentColor, isPlayer, x, z, heading, meshData }) {
  return {
    id,
    name,
    color,
    accentColor,
    isPlayer,
    x,
    y: 0,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading,
    angularVel: 0,
    speed: 0,
    forwardSpeed: 0,
    steerAngle: 0,
    drifting: false,
    boosting: false,
    boost: 100,
    gunAmmo: 0,
    maxGunAmmo: 80,
    missileAmmo: 0,
    maxMissileAmmo: 6,
    gunCooldown: 0,
    missileCooldown: 0,
    muzzleFlashTimer: 0,
    hp: 100,
    maxHp: 100,
    shield: 50,
    maxShield: 50,
    alive: true,
    grounded: true,
    kills: 0,
    damageDealt: 0,
    hitCooldown: 0,
    lastAttacker: null,
    lastAttackerTime: 0,
    meshData,
    aiState: {
      stuckTimer: 0,
      reverseTimer: 0,
      turnDir: 1,
      wanderAngle: Math.random() * Math.PI * 2,
      wanderTimer: 0,
    },
  };
}

export function applyDamage(car, amount, attacker = null) {
  if (!car.alive || amount <= 0) return 0;

  let remaining = amount;
  if (car.shield > 0) {
    const absorbed = Math.min(car.shield, remaining);
    car.shield -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) {
    car.hp = Math.max(0, car.hp - remaining);
  }

  if (attacker && attacker !== car) {
    car.lastAttacker = attacker;
    car.lastAttackerTime = performance.now() * 0.001;
    attacker.damageDealt += amount;
  }

  car.meshData.updateHealthBar(car.hp, car.maxHp, car.shield, car.maxShield);
  return amount;
}

export function updateCarPhysics(car, input, dt, arena, particles, onPickup = null) {
  if (!car.alive) return;

  car.hitCooldown = Math.max(0, car.hitCooldown - dt);
  car.gunCooldown = Math.max(0, car.gunCooldown - dt);
  car.missileCooldown = Math.max(0, car.missileCooldown - dt);
  car.muzzleFlashTimer = Math.max(0, car.muzzleFlashTimer - dt);

  const throttle = THREE.MathUtils.clamp(input.throttle || 0, -1, 1);
  const steer = THREE.MathUtils.clamp(input.steer || 0, -1, 1);
  const handbrake = Boolean(input.handbrake);
  const wantsBoost = Boolean(input.boost) && car.boost > 2 && throttle >= 0;

  car.boosting = wantsBoost;
  if (car.boosting) {
    car.boost = Math.max(0, car.boost - 34 * dt);
  } else {
    const rechargeRate = car.drifting ? 22 : 7;
    car.boost = Math.min(100, car.boost + rechargeRate * dt);
  }

  // Forward & Right unit vectors (local forward = -Z, right = +X)
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const fwdX = -sinH;
  const fwdZ = -cosH;
  const rightX = cosH;
  const rightZ = -sinH;

  // Decompose current horizontal velocity into forward and lateral components
  let fwdSpeed = car.vx * fwdX + car.vz * fwdZ;
  let latSpeed = car.vx * rightX + car.vz * rightZ;

  const maxSpeed = car.boosting ? 56 : 40;
  const accel = car.boosting ? 54 : 32;
  const reverseAccel = 22;
  const maxReverseSpeed = -18;

  if (car.grounded) {
    if (throttle > 0) {
      fwdSpeed += throttle * accel * dt;
    } else if (throttle < 0) {
      if (fwdSpeed > 2) {
        // Braking
        fwdSpeed = Math.max(0, fwdSpeed - 46 * dt);
      } else {
        // Reversing
        fwdSpeed += throttle * reverseAccel * dt;
      }
    } else {
      // Natural rolling drag
      fwdSpeed *= Math.exp(-1.8 * dt);
    }

    if (car.boosting) {
      fwdSpeed = Math.max(fwdSpeed, 26);
    }

    fwdSpeed = THREE.MathUtils.clamp(fwdSpeed, maxReverseSpeed, maxSpeed);

    // Steering & Drift physics
    const speedFactor = Math.min(1, Math.abs(fwdSpeed) / 7);
    const reverseSign = fwdSpeed >= -0.5 ? 1 : -1;
    const isDrifting = handbrake && Math.abs(fwdSpeed) > 10 && Math.abs(steer) > 0.1;
    car.drifting = isDrifting;

    const baseTurnRate = isDrifting ? 3.2 : 2.35;
    const targetAngVel = steer * baseTurnRate * speedFactor * reverseSign;
    car.angularVel = THREE.MathUtils.lerp(car.angularVel, targetAngVel, Math.min(1, 12 * dt));
    car.heading += car.angularVel * dt;

    // Lateral grip: low grip when drifting -> car slides sideways cleanly
    const lateralGrip = isDrifting ? 2.1 : handbrake ? 3.2 : 9.5;
    latSpeed *= Math.exp(-lateralGrip * dt);

    if (handbrake && Math.abs(fwdSpeed) > 4) {
      fwdSpeed *= Math.exp(-1.1 * dt);
    }
  } else {
    // Airborne: minimal air steering
    car.drifting = false;
    car.angularVel = THREE.MathUtils.lerp(car.angularVel, steer * 0.7, Math.min(1, 3 * dt));
    car.heading += car.angularVel * dt;
  }

  // Reconstruct world velocity from updated heading
  const nSinH = Math.sin(car.heading);
  const nCosH = Math.cos(car.heading);
  const nFwdX = -nSinH;
  const nFwdZ = -nCosH;
  const nRightX = nCosH;
  const nRightZ = -nSinH;

  car.vx = nFwdX * fwdSpeed + nRightX * latSpeed;
  car.vz = nFwdZ * fwdSpeed + nRightZ * latSpeed;
  car.forwardSpeed = fwdSpeed;
  car.speed = Math.hypot(car.vx, car.vz);

  // Move horizontally
  car.x += car.vx * dt;
  car.z += car.vz * dt;

  // Vertical movement & ramp launches
  const prevGroundY = arena.getGroundHeight(car.x - car.vx * dt, car.z - car.vz * dt);
  const groundY = arena.getGroundHeight(car.x, car.z);

  if (car.grounded) {
    const slopeVy = (groundY - prevGroundY) / Math.max(dt, 0.001);
    // Launch off ramp edge if ground suddenly drops
    if (groundY < car.y - 0.45 && fwdSpeed > 14) {
      car.grounded = false;
      car.vy = Math.max(4, Math.min(18, slopeVy * 0.45 + fwdSpeed * 0.22));
    } else {
      car.y = groundY;
      car.vy = 0;
    }
  } else {
    car.vy -= GRAVITY * dt;
    car.y += car.vy * dt;
    if (car.y <= groundY) {
      car.y = groundY;
      car.vy = 0;
      car.grounded = true;
    }
  }

  // Island water boundary hazard: slow down and gently push back toward island
  const distFromCenter = Math.hypot(car.x, car.z);
  const waterEdge = arena.islandRadius - 7;
  if (distFromCenter > waterEdge) {
    const nx = car.x / distFromCenter;
    const nz = car.z / distFromCenter;
    if (distFromCenter > arena.islandRadius + 4) {
      car.x = nx * (arena.islandRadius + 4);
      car.z = nz * (arena.islandRadius + 4);
      car.vx -= nx * 16;
      car.vz -= nz * 16;
    } else {
      car.vx *= Math.exp(-3.5 * dt);
      car.vz *= Math.exp(-3.5 * dt);
    }
  }

  // Static obstacle collisions (circle vs circle)
  for (let i = 0; i < arena.obstacles.length; i++) {
    const obs = arena.obstacles[i];
    const dx = car.x - obs.x;
    const dz = car.z - obs.z;
    const minDist = CAR_RADIUS + obs.radius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist && distSq > 0.0001) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;
      car.x += nx * overlap;
      car.z += nz * overlap;

      const vn = car.vx * nx + car.vz * nz;
      if (vn < 0) {
        car.vx -= 1.35 * vn * nx;
        car.vz -= 1.35 * vn * nz;
        car.vx *= 0.82;
        car.vz *= 0.82;
        if (Math.abs(vn) > 10 && particles) {
          particles.spawnSparks(car.x - nx * CAR_RADIUS, car.y + 0.8, car.z - nz * CAR_RADIUS, 6);
        }
      }
    }
  }

  // Boost Pads check
  for (let i = 0; i < arena.boostPads.length; i++) {
    const pad = arena.boostPads[i];
    const dx = car.x - pad.x;
    const dz = car.z - pad.z;
    if (dx * dx + dz * dz < 11) {
      car.boost = Math.min(100, car.boost + 45 * dt);
      if (car.grounded) {
        car.vx += nFwdX * 36 * dt;
        car.vz += nFwdZ * 36 * dt;
      }
    }
  }

  // Pickups check
  for (let i = 0; i < arena.pickups.length; i++) {
    const p = arena.pickups[i];
    if (!p.active) continue;
    const dx = car.x - p.x;
    const dz = car.z - p.z;
    if (dx * dx + dz * dz < 9.5) {
      let consumed = false;
      if (p.type === 'medkit' && car.hp < car.maxHp) {
        car.hp = Math.min(car.maxHp, car.hp + 35);
        consumed = true;
      } else if (p.type === 'shield' && car.shield < car.maxShield) {
        car.shield = Math.min(car.maxShield, car.shield + 35);
        consumed = true;
      } else if (p.type === 'nitro' && car.boost < 99) {
        car.boost = 100;
        consumed = true;
      } else if (p.type === 'gun' && car.gunAmmo < car.maxGunAmmo) {
        car.gunAmmo = Math.min(car.maxGunAmmo, car.gunAmmo + 40);
        consumed = true;
      } else if (p.type === 'missile' && car.missileAmmo < car.maxMissileAmmo) {
        car.missileAmmo = Math.min(car.maxMissileAmmo, car.missileAmmo + 3);
        consumed = true;
      }
      if (consumed) {
        p.active = false;
        p.respawnTimer = p.type === 'gun' || p.type === 'missile' ? 10 : 14;
        p.mesh.visible = false;
        car.meshData.updateHealthBar(car.hp, car.maxHp, car.shield, car.maxShield);
        if (particles) {
          particles.spawnBurst(p.x, p.y + 1, p.z, p.color, 10);
        }
        if (onPickup) {
          onPickup(car, p.type);
        }
      }
    }
  }

  // Visual updates on Three.js mesh
  const md = car.meshData;
  md.group.position.set(car.x, car.y, car.z);
  md.group.rotation.y = car.heading;

  // Body roll & pitch
  const targetRoll = THREE.MathUtils.clamp(-latSpeed * 0.012 - steer * 0.05, -0.18, 0.18);
  const targetPitch = THREE.MathUtils.clamp(
    (throttle < 0 && fwdSpeed > 2 ? 0.06 : throttle > 0 ? -0.04 : 0) + (car.boosting ? -0.04 : 0),
    -0.12,
    0.12
  );
  md.bodyGroup.rotation.z = THREE.MathUtils.lerp(md.bodyGroup.rotation.z, targetRoll, Math.min(1, 10 * dt));
  md.bodyGroup.rotation.x = THREE.MathUtils.lerp(md.bodyGroup.rotation.x, targetPitch, Math.min(1, 10 * dt));

  // Front wheel steering & wheel spin
  car.steerAngle = THREE.MathUtils.lerp(car.steerAngle, steer * 0.45, Math.min(1, 14 * dt));
  for (let i = 0; i < md.frontWheelPivots.length; i++) {
    md.frontWheelPivots[i].rotation.y = car.steerAngle;
  }
  const spinDelta = (fwdSpeed / 0.46) * dt;
  for (let i = 0; i < md.wheels.length; i++) {
    md.wheels[i].rotation.x -= spinDelta;
  }

  // Weapon mount visibility & muzzle flash
  md.gunMount.visible = car.gunAmmo > 0;
  md.missileMount.visible = car.missileAmmo > 0;
  for (let i = 0; i < md.muzzleFlashes.length; i++) {
    md.muzzleFlashes[i].visible = car.muzzleFlashTimer > 0;
  }

  // Brake lights & boost flames
  md.brakeMat.emissiveIntensity = throttle < 0 || handbrake ? 2.0 : 0.4;
  for (let i = 0; i < md.boostFlames.length; i++) {
    const flame = md.boostFlames[i];
    flame.visible = car.boosting;
    if (car.boosting) {
      const flicker = 0.85 + Math.random() * 0.45;
      flame.scale.set(1, 1, flicker);
    }
  }

  // Drift smoke & boost trail particles
  if (particles && car.grounded) {
    if (car.drifting && Math.random() < 0.75) {
      particles.spawnSmoke(car.x - nFwdX * 1.4, car.y + 0.25, car.z - nFwdZ * 1.4);
    }
    if (car.boosting && Math.random() < 0.65) {
      particles.spawnBoostTrail(car.x - nFwdX * 2.3, car.y + 0.45, car.z - nFwdZ * 2.3);
    }
  }
}

export function resolveCarCollisions(cars, particles, onEliminate, onPlayerHit) {
  const minDist = CAR_RADIUS * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (!a.alive) continue;

    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (!b.alive) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDistSq || distSq < 0.0001) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;

      // Separate cars equally
      a.x -= nx * overlap * 0.5;
      a.z -= nz * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.z += nz * overlap * 0.5;

      // Relative velocity along normal
      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;

      if (velAlongNormal < 0) {
        const impactSpeed = -velAlongNormal;
        const restitution = 0.72;
        const impulse = (-(1 + restitution) * velAlongNormal) * 0.5;

        a.vx -= impulse * nx;
        a.vz -= impulse * nz;
        b.vx += impulse * nx;
        b.vz += impulse * nz;

        if (impactSpeed > 7 && a.hitCooldown <= 0 && b.hitCooldown <= 0) {
          a.hitCooldown = 0.28;
          b.hitCooldown = 0.28;

          const midX = (a.x + b.x) * 0.5;
          const midY = Math.max(a.y, b.y) + 0.9;
          const midZ = (a.z + b.z) * 0.5;
          if (particles) {
            particles.spawnSparks(midX, midY, midZ, 14);
          }

          // Determine rammer vs victim based on speed toward collision
          const aApproach = a.vx * nx + a.vz * nz + impactSpeed * 0.5;
          const bApproach = -(b.vx * nx + b.vz * nz) + impactSpeed * 0.5;
          const aTotal = a.speed + (a.boosting ? 14 : 0);
          const bTotal = b.speed + (b.boosting ? 14 : 0);

          const baseDmg = Math.min(48, impactSpeed * 1.15);

          if (aTotal >= bTotal + 2) {
            const dmg = baseDmg * (a.boosting ? 1.35 : 1.0);
            applyDamage(b, dmg, a);
            applyDamage(a, dmg * 0.18, b);
            if (b.isPlayer && onPlayerHit) onPlayerHit(dmg);
            if (a.isPlayer && onPlayerHit) onPlayerHit(dmg * 0.25);
          } else if (bTotal >= aTotal + 2) {
            const dmg = baseDmg * (b.boosting ? 1.35 : 1.0);
            applyDamage(a, dmg, b);
            applyDamage(b, dmg * 0.18, a);
            if (a.isPlayer && onPlayerHit) onPlayerHit(dmg);
            if (b.isPlayer && onPlayerHit) onPlayerHit(dmg * 0.25);
          } else {
            applyDamage(a, baseDmg * 0.5, b);
            applyDamage(b, baseDmg * 0.5, a);
            if ((a.isPlayer || b.isPlayer) && onPlayerHit) onPlayerHit(baseDmg * 0.5);
          }

          if (a.hp <= 0 && a.alive) {
            onEliminate(a, b);
          }
          if (b.hp <= 0 && b.alive) {
            onEliminate(b, a);
          }
        }
      }
    }
  }
}
