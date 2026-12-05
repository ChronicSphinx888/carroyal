import * as THREE from 'three';

export function createChaseCamera(camera) {
  const currentPos = new THREE.Vector3(0, 12, 22);
  const currentLook = new THREE.Vector3(0, 1.5, 0);
  let shakeAmount = 0;

  function addShake(amount) {
    shakeAmount = Math.min(2.2, shakeAmount + amount);
  }

  function snapToCar(car) {
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    // Behind car is +sin(heading), +cos(heading)
    currentPos.set(car.x + sinH * 12, car.y + 5.2, car.z + cosH * 12);
    currentLook.set(car.x - sinH * 6, car.y + 1.4, car.z - cosH * 6);
    camera.position.copy(currentPos);
    camera.lookAt(currentLook);
  }

  function update(car, dt) {
    const sinH = Math.sin(car.heading);
    const cosH = Math.cos(car.heading);
    const rightX = cosH;
    const rightZ = -sinH;

    // Dynamic distance, height, lateral lag on turns, and FOV on acceleration/boost
    const speedNorm = Math.min(1, car.speed / 45);
    const followDist = 11.2 + speedNorm * 2.8 + (car.boosting ? 1.6 : 0);
    const followHeight = 4.6 + speedNorm * 0.9;
    const turnLag = THREE.MathUtils.clamp(car.angularVel * 0.95, -2.6, 2.6);

    const desiredPos = new THREE.Vector3(
      car.x + sinH * followDist + rightX * turnLag,
      car.y + followHeight,
      car.z + cosH * followDist + rightZ * turnLag
    );

    const desiredLook = new THREE.Vector3(
      car.x - sinH * (7.0 + speedNorm * 2.5),
      car.y + 1.5,
      car.z - cosH * (7.0 + speedNorm * 2.5)
    );

    const posAlpha = 1 - Math.exp(-7.5 * dt);
    const lookAlpha = 1 - Math.exp(-11.0 * dt);
    currentPos.lerp(desiredPos, posAlpha);
    currentLook.lerp(desiredLook, lookAlpha);

    // Dynamic FOV
    const targetFov = 62 + speedNorm * 11 + (car.boosting ? 7 : 0);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, 7 * dt));
      camera.updateProjectionMatrix();
    }

    camera.position.copy(currentPos);

    if (shakeAmount > 0.01) {
      camera.position.x += (Math.random() - 0.5) * shakeAmount;
      camera.position.y += (Math.random() - 0.5) * shakeAmount * 0.7;
      camera.position.z += (Math.random() - 0.5) * shakeAmount;
      shakeAmount = Math.max(0, shakeAmount - 4.5 * dt);
    }

    camera.lookAt(currentLook);
  }

  function updateOrbit(time) {
    const r = 96;
    const angle = time * 0.16;
    camera.position.set(Math.cos(angle) * r, 46, Math.sin(angle) * r);
    camera.lookAt(0, 4, 0);
    if (Math.abs(camera.fov - 60) > 0.1) {
      camera.fov = 60;
      camera.updateProjectionMatrix();
    }
  }

  return {
    addShake,
    snapToCar,
    update,
    updateOrbit,
  };
}
