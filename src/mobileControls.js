/**
 * Detects whether the current device is primarily touch/mobile.
 */
export function detectMobileDevice() {
  const coarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  const uaMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  return Boolean(coarsePointer || hasTouch || uaMobile);
}

/**
 * Virtual joystick + multi-touch action buttons using Pointer Events.
 */
export function createMobileControls() {
  const container = document.getElementById('mobile-controls');
  const joyBase = document.getElementById('touch-joystick-base');
  const joyKnob = document.getElementById('touch-joystick-knob');

  const btnGas = document.getElementById('touch-gas');
  const btnBrake = document.getElementById('touch-brake');
  const btnDrift = document.getElementById('touch-drift');
  const btnNitro = document.getElementById('touch-nitro');
  const btnGun = document.getElementById('touch-gun');
  const btnMissile = document.getElementById('touch-missile');
  const gunAmmoBadge = document.getElementById('touch-gun-ammo');
  const missileAmmoBadge = document.getElementById('touch-missile-ammo');

  const MAX_RADIUS = 48;
  let enabled = false;
  let joyPointerId = null;
  let joySteer = 0;
  let joyThrottle = 0;

  const activePointers = {
    gas: new Set(),
    brake: new Set(),
    drift: new Set(),
    nitro: new Set(),
    gun: new Set(),
    missile: new Set(),
  };

  function updateJoystick(clientX, clientY) {
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      const scale = MAX_RADIUS / dist;
      dx *= scale;
      dy *= scale;
    }

    joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;

    // Dragging left (dx < 0) -> positive steer (+1, left turn in carPhysics)
    joySteer = -dx / MAX_RADIUS;
    if (Math.abs(joySteer) < 0.08) joySteer = 0;

    // Vertical push beyond 0.25 deadzone contributes throttle
    const normY = -dy / MAX_RADIUS;
    joyThrottle = Math.abs(normY) > 0.25 ? normY : 0;
  }

  function resetJoystick() {
    joyPointerId = null;
    joySteer = 0;
    joyThrottle = 0;
    joyKnob.style.transform = 'translate(-50%, -50%)';
    joyBase.classList.remove('active');
  }

  joyBase.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    e.preventDefault();
    joyPointerId = e.pointerId;
    joyBase.setPointerCapture(e.pointerId);
    joyBase.classList.add('active');
    updateJoystick(e.clientX, e.clientY);
  });

  joyBase.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoystick(e.clientX, e.clientY);
  });

  const endJoystick = (e) => {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    resetJoystick();
  };
  joyBase.addEventListener('pointerup', endJoystick);
  joyBase.addEventListener('pointercancel', endJoystick);

  function bindHoldButton(el, key) {
    const syncClass = () => {
      el.classList.toggle('pressed', activePointers[key].size > 0);
    };

    el.addEventListener('pointerdown', (e) => {
      if (!enabled) return;
      e.preventDefault();
      activePointers[key].add(e.pointerId);
      el.setPointerCapture(e.pointerId);
      syncClass();
    });

    const release = (e) => {
      if (!activePointers[key].has(e.pointerId)) return;
      e.preventDefault();
      activePointers[key].delete(e.pointerId);
      syncClass();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  bindHoldButton(btnGas, 'gas');
  bindHoldButton(btnBrake, 'brake');
  bindHoldButton(btnDrift, 'drift');
  bindHoldButton(btnNitro, 'nitro');
  bindHoldButton(btnGun, 'gun');
  bindHoldButton(btnMissile, 'missile');

  function setEnabled(val) {
    enabled = Boolean(val);
    container.classList.toggle('hidden', !enabled);
    if (!enabled) {
      reset();
    }
  }

  function reset() {
    resetJoystick();
    Object.keys(activePointers).forEach((k) => activePointers[k].clear());
    [btnGas, btnBrake, btnDrift, btnNitro, btnGun, btnMissile].forEach((el) =>
      el.classList.remove('pressed')
    );
  }

  function updateAmmo(gunAmmo, missileAmmo) {
    gunAmmoBadge.textContent = String(gunAmmo);
    btnGun.classList.toggle('loaded', gunAmmo > 0);
    missileAmmoBadge.textContent = String(missileAmmo);
    btnMissile.classList.toggle('loaded', missileAmmo > 0);
  }

  function getInput() {
    if (!enabled) {
      return {
        throttle: 0,
        steer: 0,
        handbrake: false,
        boost: false,
        fireGun: false,
        fireMissile: false,
      };
    }

    const gas = activePointers.gas.size > 0 ? 1 : 0;
    const brake = activePointers.brake.size > 0 ? 1 : 0;
    const pedalThrottle = gas - brake;

    return {
      throttle: pedalThrottle !== 0 ? pedalThrottle : joyThrottle,
      steer: joySteer,
      handbrake: activePointers.drift.size > 0,
      boost: activePointers.nitro.size > 0,
      fireGun: activePointers.gun.size > 0,
      fireMissile: activePointers.missile.size > 0,
    };
  }

  return {
    setEnabled,
    reset,
    updateAmmo,
    getInput,
  };
}
