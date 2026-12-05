import * as THREE from 'three';

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Computes AI driving inputs: { throttle, steer, handbrake, boost }.
 * Forward vector is (-sin(heading), -cos(heading)).
 */
export function updateAI(car, allCars, arena, storm, dt) {
  if (!car.alive) return { throttle: 0, steer: 0, handbrake: false, boost: false };

  const ai = car.aiState;
  const stormState = storm.getState();

  // Stuck detection & recovery
  if (car.speed < 2.2) {
    ai.stuckTimer += dt;
    if (ai.stuckTimer > 1.1) {
      ai.reverseTimer = 0.85;
      ai.stuckTimer = 0;
      ai.turnDir = Math.random() < 0.5 ? 1 : -1;
    }
  } else {
    ai.stuckTimer = Math.max(0, ai.stuckTimer - dt * 2);
  }

  if (ai.reverseTimer > 0) {
    ai.reverseTimer -= dt;
    return { throttle: -1, steer: ai.turnDir, handbrake: false, boost: false };
  }

  let targetX = stormState.nextCenter.x;
  let targetZ = stormState.nextCenter.z;
  let wantBoost = false;
  let fireGun = false;
  let fireMissile = false;

  const distToStormCenter = Math.hypot(
    car.x - stormState.currentCenter.x,
    car.z - stormState.currentCenter.z
  );
  const nearStormEdge = distToStormCenter > Math.max(8, stormState.currentRadius - 14);
  const nearWater = Math.hypot(car.x, car.z) > arena.islandRadius - 16;

  // Check if an opponent is in front of the AI for firing weapons
  let combatTarget = null;
  let combatDistSq = 9500;
  for (let i = 0; i < allCars.length; i++) {
    const other = allCars[i];
    if (!other.alive || other === car) continue;
    if (!storm.isInsideSafeZone(other.x, other.z)) continue;
    const dSq = (other.x - car.x) ** 2 + (other.z - car.z) ** 2;
    if (dSq < combatDistSq) {
      combatDistSq = dSq;
      combatTarget = other;
    }
  }

  if (combatTarget) {
    const tdx = combatTarget.x - car.x;
    const tdz = combatTarget.z - car.z;
    const targetHeading = Math.atan2(-tdx, -tdz);
    const aimDiff = Math.abs(normalizeAngle(targetHeading - car.heading));
    const dist = Math.sqrt(combatDistSq);
    if (aimDiff < 0.35) {
      if (car.gunAmmo > 0 && dist < 68) fireGun = true;
      if (car.missileAmmo > 0 && dist < 85 && dist > 10) fireMissile = true;
    }
  }

  if (nearStormEdge || nearWater) {
    // Priority 1: Get safely inside the zone / away from ocean
    targetX = stormState.nextCenter.x;
    targetZ = stormState.nextCenter.z;
    wantBoost = car.boost > 25;
  } else if (car.hp < 55) {
    // Priority 2: Look for nearest active medkit or shield
    let bestPickup = null;
    let bestDistSq = 4500;
    for (let i = 0; i < arena.pickups.length; i++) {
      const p = arena.pickups[i];
      if (!p.active || (p.type !== 'medkit' && p.type !== 'shield')) continue;
      const dSq = (p.x - car.x) ** 2 + (p.z - car.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPickup = p;
      }
    }
    if (bestPickup) {
      targetX = bestPickup.x;
      targetZ = bestPickup.z;
    }
  } else if (car.gunAmmo === 0 && car.missileAmmo === 0) {
    // Priority 2.5: Grab nearby weapon pickup if unarmed
    let bestWeapon = null;
    let bestDistSq = 4200;
    for (let i = 0; i < arena.pickups.length; i++) {
      const p = arena.pickups[i];
      if (!p.active || (p.type !== 'gun' && p.type !== 'missile')) continue;
      if (!storm.isInsideSafeZone(p.x, p.z)) continue;
      const dSq = (p.x - car.x) ** 2 + (p.z - car.z) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestWeapon = p;
      }
    }
    if (bestWeapon) {
      targetX = bestWeapon.x;
      targetZ = bestWeapon.z;
    } else if (combatTarget) {
      targetX = combatTarget.x + combatTarget.vx * 0.35;
      targetZ = combatTarget.z + combatTarget.vz * 0.35;
    }
  } else if (combatTarget) {
    // Priority 3: Hunt nearest alive opponent inside safe zone
    targetX = combatTarget.x + combatTarget.vx * 0.35;
    targetZ = combatTarget.z + combatTarget.vz * 0.35;
    if (combatDistSq < 1200 && car.boost > 35) {
      wantBoost = true;
    }
  } else {
    // Roam around safe zone
    ai.wanderTimer -= dt;
    if (ai.wanderTimer <= 0) {
      ai.wanderTimer = 2.5 + Math.random() * 2.5;
      ai.wanderAngle = Math.random() * Math.PI * 2;
    }
    const roamR = Math.min(45, stormState.currentRadius * 0.55);
    targetX = stormState.currentCenter.x + Math.cos(ai.wanderAngle) * roamR;
    targetZ = stormState.currentCenter.z + Math.sin(ai.wanderAngle) * roamR;
  }

  // Desired heading: forward = (-sin(heading), -cos(heading)) -> heading = atan2(-dx, -dz)
  const dx = targetX - car.x;
  const dz = targetZ - car.z;
  let desiredHeading = Math.atan2(-dx, -dz);

  // Obstacle avoidance feeler
  const fwdX = -Math.sin(car.heading);
  const fwdZ = -Math.cos(car.heading);
  const feelerX = car.x + fwdX * 9.5;
  const feelerZ = car.z + fwdZ * 9.5;

  for (let i = 0; i < arena.obstacles.length; i++) {
    const obs = arena.obstacles[i];
    const odx = feelerX - obs.x;
    const odz = feelerZ - obs.z;
    const avoidR = obs.radius + 3.2;
    if (odx * odx + odz * odz < avoidR * avoidR) {
      // Steer away from obstacle center
      const cross = fwdX * (obs.z - car.z) - fwdZ * (obs.x - car.x);
      desiredHeading += cross >= 0 ? 1.15 : -1.15;
      break;
    }
  }

  const angleDiff = normalizeAngle(desiredHeading - car.heading);
  const steer = THREE.MathUtils.clamp(angleDiff * 1.9, -1, 1);
  const handbrake = Math.abs(angleDiff) > 1.25 && car.speed > 18;
  const throttle = Math.abs(angleDiff) > 2.2 && car.speed > 16 ? 0.35 : 1.0;

  return {
    throttle,
    steer,
    handbrake,
    boost: wantBoost && Math.abs(angleDiff) < 0.45,
    fireGun,
    fireMissile,
  };
}
