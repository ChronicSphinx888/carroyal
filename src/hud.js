export function createHUD({
  onStart,
  onRestart,
  initialMode = 'desktop',
  isMobileDetected = false,
  onModeChange,
  onHostRoom,
  onJoinRoom,
  onStartMultiMatch,
  onLeaveRoom,
  onPlayModeChange,
  onRefreshGames,
  onToggleFillAI,
  onEndMatch,
  onBackToLobby,
  onToggleSound,
}) {
  const hudEl = document.getElementById('hud');
  const startOverlay = document.getElementById('start-overlay');
  const playModeSoloBtn = document.getElementById('play-mode-solo');
  const playModeMultiBtn = document.getElementById('play-mode-multi');
  const soloPanel = document.getElementById('solo-panel');
  const mpPanel = document.getElementById('mp-panel');
  const mpNameInput = document.getElementById('mp-name');
  const mpJoinCodeInput = document.getElementById('mp-join-code');
  const mpSetupEl = document.getElementById('mp-setup');
  const mpLobbyEl = document.getElementById('mp-lobby');
  const mpRoomCodeEl = document.getElementById('mp-room-code');
  const mpPlayerListEl = document.getElementById('mp-player-list');
  const mpStartBtn = document.getElementById('btn-mp-start');
  const mpStatusEl = document.getElementById('mp-status');
  const mpGamesListEl = document.getElementById('mp-games-list');
  const mpRefreshBtn = document.getElementById('btn-mp-refresh');
  const mpAiToggleWrap = document.getElementById('mp-ai-toggle-wrap');
  const mpFillAiCheckbox = document.getElementById('mp-fill-ai');
  const endMatchBtn = document.getElementById('btn-end-match');
  const backLobbyBtn = document.getElementById('btn-back-lobby');
  const toggleSoundBtn = document.getElementById('btn-toggle-sound');
  const modeDesktopBtn = document.getElementById('mode-desktop');
  const modeMobileBtn = document.getElementById('mode-mobile');
  const detectedHintEl = document.getElementById('detected-hint');
  const controlsDesktopInfo = document.getElementById('controls-desktop-info');
  const controlsMobileInfo = document.getElementById('controls-mobile-info');
  const toggleControlsBtn = document.getElementById('btn-toggle-controls');
  const endOverlay = document.getElementById('end-overlay');
  const endCard = document.getElementById('end-card');
  const endBadge = document.getElementById('end-badge');
  const endTitle = document.getElementById('end-title');
  const endSubtitle = document.getElementById('end-subtitle');
  const endPlacement = document.getElementById('end-placement');
  const endKills = document.getElementById('end-kills');
  const endDamage = document.getElementById('end-damage');

  const aliveCountEl = document.getElementById('alive-count');
  const killCountEl = document.getElementById('kill-count');
  const stormPhaseLabel = document.getElementById('storm-phase-label');
  const stormStatusText = document.getElementById('storm-status-text');
  const centerBanner = document.getElementById('center-banner');
  const centerBannerText = document.getElementById('center-banner-text');

  const shieldBar = document.getElementById('shield-bar');
  const shieldText = document.getElementById('shield-text');
  const hpBar = document.getElementById('hp-bar');
  const hpText = document.getElementById('hp-text');
  const speedValue = document.getElementById('speed-value');
  const nitroBar = document.getElementById('nitro-bar');
  const driftIndicator = document.getElementById('drift-indicator');
  const gunCard = document.getElementById('gun-card');
  const gunAmmoEl = document.getElementById('gun-ammo');
  const missileCard = document.getElementById('missile-card');
  const missileAmmoEl = document.getElementById('missile-ammo');

  const killFeedEl = document.getElementById('kill-feed');
  const stormVignette = document.getElementById('storm-vignette');
  const damageFlash = document.getElementById('damage-flash');

  const minimapCanvas = document.getElementById('minimap');
  const mapCtx = minimapCanvas.getContext('2d');

  let bannerTimer = 0;
  let flashTimer = 0;
  let minimapTimer = 0;
  const killFeedEntries = [];

  let currentMode = initialMode;
  let currentPlayMode = 'solo';

  function syncControlsVisibility() {
    const isMobile = currentMode === 'mobile';
    const showLegend = currentPlayMode === 'solo';
    controlsDesktopInfo.classList.toggle('hidden', !showLegend || isMobile);
    controlsMobileInfo.classList.toggle('hidden', !showLegend || !isMobile);
  }

  function setControlMode(mode) {
    currentMode = mode === 'mobile' ? 'mobile' : 'desktop';
    const isMobile = currentMode === 'mobile';
    modeDesktopBtn.classList.toggle('active', !isMobile);
    modeMobileBtn.classList.toggle('active', isMobile);
    syncControlsVisibility();
    hudEl.classList.toggle('mobile-mode', isMobile);
    toggleControlsBtn.textContent = isMobile ? '📱 MODE: MOBILE' : '🎮 MODE: DESKTOP';
    if (onModeChange) onModeChange(currentMode);
  }

  detectedHintEl.textContent = isMobileDetected
    ? 'Auto-detected: Touch Device'
    : 'Auto-detected: Keyboard & Mouse';

  modeDesktopBtn.addEventListener('click', () => setControlMode('desktop'));
  modeMobileBtn.addEventListener('click', () => setControlMode('mobile'));
  toggleControlsBtn.addEventListener('click', () => {
    setControlMode(currentMode === 'mobile' ? 'desktop' : 'mobile');
  });

  setControlMode(initialMode);

  const btnPlayAgain = document.getElementById('btn-play-again');
  document.getElementById('btn-drop-in').addEventListener('click', onStart);
  btnPlayAgain.addEventListener('click', onRestart);

  function setPlayMode(mode) {
    const isMulti = mode === 'multi';
    currentPlayMode = isMulti ? 'multi' : 'solo';
    playModeSoloBtn.classList.toggle('active', !isMulti);
    playModeMultiBtn.classList.toggle('active', isMulti);
    soloPanel.classList.toggle('hidden', isMulti);
    mpPanel.classList.toggle('hidden', !isMulti);
    syncControlsVisibility();
    if (onPlayModeChange) onPlayModeChange(currentPlayMode);
    if (isMulti && onRefreshGames) onRefreshGames();
  }

  function renderAvailableGames(games, isLoading = false) {
    mpGamesListEl.innerHTML = '';
    if ((!games || games.length === 0) && isLoading) {
      const div = document.createElement('div');
      div.className = 'mp-empty';
      div.textContent = 'Scanning for open games...';
      mpGamesListEl.appendChild(div);
      return;
    }

    if (!games || games.length === 0) {
      const div = document.createElement('div');
      div.className = 'mp-empty';
      div.textContent = 'No open games found. Click HOST ROOM to start one!';
      mpGamesListEl.appendChild(div);
      return;
    }

    for (let i = 0; i < games.length; i++) {
      const g = games[i];
      const row = document.createElement('div');
      row.className = 'mp-game-row';

      const info = document.createElement('div');
      info.className = 'mp-game-info';

      const hostEl = document.createElement('span');
      hostEl.className = 'mp-game-host';
      hostEl.textContent = `${g.hostName}'s Arena`;

      const metaEl = document.createElement('span');
      metaEl.className = 'mp-game-meta';
      const botMode = g.fillWithAI === false ? 'Humans Only' : 'AI Bots';
      metaEl.innerHTML = `<span class="mp-game-code">${g.roomCode}</span> · ${g.playerCount}/${g.maxPlayers} · ${botMode} · ${g.inMatch ? 'In Match' : 'In Lobby'}`;

      info.appendChild(hostEl);
      info.appendChild(metaEl);

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      joinBtn.className = 'btn-secondary btn-small';
      joinBtn.textContent = 'JOIN';
      joinBtn.addEventListener('click', () => {
        if (onJoinRoom) onJoinRoom(g.roomCode, mpNameInput.value);
      });

      row.appendChild(info);
      row.appendChild(joinBtn);
      mpGamesListEl.appendChild(row);
    }

    if (isLoading) {
      const scanning = document.createElement('div');
      scanning.className = 'mp-empty';
      scanning.textContent = 'Scanning for more...';
      mpGamesListEl.appendChild(scanning);
    }
  }

  function setMpStatus(text, isError = false) {
    mpStatusEl.textContent = text || '';
    mpStatusEl.classList.toggle('error', Boolean(isError));
  }

  function resetMpUI() {
    mpSetupEl.classList.remove('hidden');
    mpLobbyEl.classList.add('hidden');
    mpRoomCodeEl.textContent = '----';
    mpPlayerListEl.innerHTML = '';
  }

  function updateMpLobby({ roomCode, role, players, fillWithAI = true }) {
    mpSetupEl.classList.add('hidden');
    mpLobbyEl.classList.remove('hidden');
    mpRoomCodeEl.textContent = roomCode || '----';
    mpStartBtn.classList.toggle('hidden', role !== 'host');
    mpAiToggleWrap.classList.toggle('hidden', role !== 'host');
    mpFillAiCheckbox.checked = Boolean(fillWithAI);

    mpPlayerListEl.innerHTML = '';
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const row = document.createElement('div');
      row.className = 'mp-player-item';
      row.innerHTML = `<span>${p.name}</span><span class="mp-player-tag">${p.isHost ? 'HOST' : `SLOT ${p.slotId + 1}`}</span>`;
      mpPlayerListEl.appendChild(row);
    }
    const aiCount = Math.max(0, 10 - players.length);
    const note = document.createElement('div');
    note.className = 'mp-ai-note';
    note.textContent = fillWithAI
      ? `+ ${aiCount} AI rivals will fill remaining slots`
      : `Human players only (${players.length} in arena — no AI bots)`;
    mpPlayerListEl.appendChild(note);
  }

  function prefillJoinCode(code) {
    if (!code) return;
    setPlayMode('multi');
    mpJoinCodeInput.value = String(code).toUpperCase().slice(0, 4);
  }

  playModeSoloBtn.addEventListener('click', () => setPlayMode('solo'));
  playModeMultiBtn.addEventListener('click', () => setPlayMode('multi'));
  document.getElementById('btn-mp-host').addEventListener('click', () => {
    if (onHostRoom) onHostRoom(mpNameInput.value);
  });
  document.getElementById('btn-mp-join').addEventListener('click', () => {
    if (onJoinRoom) onJoinRoom(mpJoinCodeInput.value, mpNameInput.value);
  });
  mpStartBtn.addEventListener('click', () => {
    if (onStartMultiMatch) onStartMultiMatch();
  });
  document.getElementById('btn-mp-leave').addEventListener('click', () => {
    resetMpUI();
    setMpStatus('');
    if (onLeaveRoom) onLeaveRoom();
    if (onRefreshGames) onRefreshGames();
  });
  mpRefreshBtn.addEventListener('click', () => {
    if (onRefreshGames) onRefreshGames();
  });
  mpFillAiCheckbox.addEventListener('change', () => {
    if (onToggleFillAI) onToggleFillAI(mpFillAiCheckbox.checked);
  });
  endMatchBtn.addEventListener('click', () => {
    if (onEndMatch) onEndMatch();
  });
  backLobbyBtn.addEventListener('click', () => {
    if (onBackToLobby) onBackToLobby();
  });
  toggleSoundBtn.addEventListener('click', () => {
    if (onToggleSound) {
      const isMuted = onToggleSound();
      toggleSoundBtn.textContent = isMuted ? '🔇' : '🔊';
    }
  });

  function setEndMatchLabel(label) {
    endMatchBtn.textContent = label;
  }
  document.getElementById('btn-mp-copy').addEventListener('click', () => {
    const code = mpRoomCodeEl.textContent;
    const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => setMpStatus(`Copied invite link for ${code}!`));
    } else {
      setMpStatus(`Share room code: ${code}`);
    }
  });

  function showMenu() {
    startOverlay.classList.remove('hidden');
    endOverlay.classList.add('hidden');
    hudEl.classList.add('hidden');
    stormVignette.style.opacity = '0';
  }

  function showPlaying() {
    startOverlay.classList.add('hidden');
    endOverlay.classList.add('hidden');
    hudEl.classList.remove('hidden');
    killFeedEntries.length = 0;
    killFeedEl.innerHTML = '';
  }

  function showEndScreen({ victory, placement, totalCars, kills, damageDealt, killerName, restartLabel }) {
    hudEl.classList.add('hidden');
    endOverlay.classList.remove('hidden');
    stormVignette.style.opacity = '0';
    btnPlayAgain.textContent = restartLabel || 'PLAY AGAIN';

    endCard.classList.remove('victory', 'defeat');
    endCard.classList.add(victory ? 'victory' : 'defeat');

    if (victory) {
      endBadge.textContent = '#1 CHAMPION';
      endTitle.textContent = 'VICTORY ROYALE!';
      endSubtitle.textContent = 'You outdrove and outlasted every rival in the arena!';
    } else {
      endBadge.textContent = 'ELIMINATED';
      endTitle.textContent = 'WRECKED!';
      endSubtitle.textContent = killerName
        ? `Eliminated by ${killerName}`
        : 'Consumed by the Storm!';
    }

    endPlacement.textContent = `#${placement} / ${totalCars}`;
    endKills.textContent = String(kills);
    endDamage.textContent = String(Math.round(damageDealt));
  }

  function showBanner(text, duration = 3.0) {
    centerBannerText.textContent = text;
    centerBanner.classList.remove('hidden');
    bannerTimer = duration;
  }

  function triggerDamageFlash() {
    flashTimer = 0.25;
    damageFlash.style.opacity = '0.85';
  }

  function addKillFeed(text) {
    killFeedEntries.unshift({ text, life: 5.0 });
    if (killFeedEntries.length > 4) {
      killFeedEntries.pop();
    }
    renderKillFeed();
  }

  function renderKillFeed() {
    killFeedEl.innerHTML = '';
    for (let i = 0; i < killFeedEntries.length; i++) {
      const div = document.createElement('div');
      div.className = 'kill-entry';
      div.textContent = killFeedEntries[i].text;
      killFeedEl.appendChild(div);
    }
  }

  function drawMinimap(cars, player, stormState, arena) {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = (w * 0.44) / arena.islandRadius;

    mapCtx.clearRect(0, 0, w, h);

    // Ocean background
    mapCtx.fillStyle = '#0369a1';
    mapCtx.fillRect(0, 0, w, h);

    // Island landmass
    mapCtx.beginPath();
    mapCtx.arc(cx, cy, arena.islandRadius * scale, 0, Math.PI * 2);
    mapCtx.fillStyle = '#22c55e';
    mapCtx.fill();
    mapCtx.lineWidth = 2;
    mapCtx.strokeStyle = '#fde68a';
    mapCtx.stroke();

    // Central plaza & ring road hint
    mapCtx.beginPath();
    mapCtx.arc(cx, cy, 78 * scale, 0, Math.PI * 2);
    mapCtx.strokeStyle = 'rgba(71, 85, 105, 0.7)';
    mapCtx.lineWidth = 3;
    mapCtx.stroke();

    // Storm overlay outside current safe circle using even-odd fill
    mapCtx.save();
    mapCtx.beginPath();
    mapCtx.rect(0, 0, w, h);
    mapCtx.arc(
      cx + stormState.currentCenter.x * scale,
      cy + stormState.currentCenter.z * scale,
      Math.max(1, stormState.currentRadius * scale),
      0,
      Math.PI * 2,
      true
    );
    mapCtx.fillStyle = 'rgba(147, 51, 234, 0.48)';
    mapCtx.fill('evenodd');
    mapCtx.restore();

    // Next safe zone dashed ring
    if (stormState.nextRadius > 1 && stormState.mode !== 'closed') {
      mapCtx.save();
      mapCtx.beginPath();
      mapCtx.setLineDash([4, 4]);
      mapCtx.arc(
        cx + stormState.nextCenter.x * scale,
        cy + stormState.nextCenter.z * scale,
        stormState.nextRadius * scale,
        0,
        Math.PI * 2
      );
      mapCtx.strokeStyle = '#ffffff';
      mapCtx.lineWidth = 1.5;
      mapCtx.stroke();
      mapCtx.restore();
    }

    // Active pickups
    for (let i = 0; i < arena.pickups.length; i++) {
      const p = arena.pickups[i];
      if (!p.active) continue;
      mapCtx.fillStyle =
        p.type === 'medkit'
          ? '#4ade80'
          : p.type === 'shield'
            ? '#38bdf8'
            : p.type === 'nitro'
              ? '#fb923c'
              : p.type === 'gun'
                ? '#facc15'
                : '#f43f5e';
      mapCtx.fillRect(cx + p.x * scale - 1.5, cy + p.z * scale - 1.5, 3, 3);
    }

    // Enemy cars
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (!c.alive || c.isPlayer) continue;
      mapCtx.beginPath();
      mapCtx.arc(cx + c.x * scale, cy + c.z * scale, 3.2, 0, Math.PI * 2);
      mapCtx.fillStyle = '#ef4444';
      mapCtx.fill();
      mapCtx.strokeStyle = '#ffffff';
      mapCtx.lineWidth = 1;
      mapCtx.stroke();
    }

    // Player chevron
    if (player.alive) {
      const px = cx + player.x * scale;
      const py = cy + player.z * scale;
      mapCtx.save();
      mapCtx.translate(px, py);
      mapCtx.rotate(-player.heading);
      mapCtx.beginPath();
      mapCtx.moveTo(0, -6);
      mapCtx.lineTo(4.5, 4.5);
      mapCtx.lineTo(0, 2);
      mapCtx.lineTo(-4.5, 4.5);
      mapCtx.closePath();
      mapCtx.fillStyle = '#facc15';
      mapCtx.fill();
      mapCtx.strokeStyle = '#0f172a';
      mapCtx.lineWidth = 1.2;
      mapCtx.stroke();
      mapCtx.restore();
    }
  }

  function update(dt, { cars, player, stormState, inStorm, arena, aliveCount }) {
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) {
        centerBanner.classList.add('hidden');
      }
    }

    if (flashTimer > 0) {
      flashTimer -= dt;
      if (flashTimer <= 0) {
        damageFlash.style.opacity = '0';
      }
    }

    // Expire kill feed entries
    let changed = false;
    for (let i = killFeedEntries.length - 1; i >= 0; i--) {
      killFeedEntries[i].life -= dt;
      if (killFeedEntries[i].life <= 0) {
        killFeedEntries.splice(i, 1);
        changed = true;
      }
    }
    if (changed) renderKillFeed();

    aliveCountEl.textContent = String(aliveCount);
    killCountEl.textContent = String(player.kills);

    stormPhaseLabel.textContent = `PHASE ${stormState.phase}`;
    const secs = Math.ceil(stormState.timeRemaining);
    if (stormState.mode === 'waiting') {
      stormStatusText.textContent = `SHRINKS IN ${secs}s`;
    } else if (stormState.mode === 'shrinking') {
      stormStatusText.textContent = `SHRINKING (${secs}s)`;
    } else {
      stormStatusText.textContent = 'FINAL ZONE';
    }

    shieldBar.style.width = `${(player.shield / player.maxShield) * 100}%`;
    shieldText.textContent = String(Math.ceil(player.shield));
    hpBar.style.width = `${(player.hp / player.maxHp) * 100}%`;
    hpText.textContent = String(Math.ceil(player.hp));

    const kmh = Math.round(player.speed * 3.1);
    speedValue.textContent = String(kmh);
    nitroBar.style.width = `${player.boost}%`;

    driftIndicator.classList.toggle('hidden', !player.drifting);
    gunAmmoEl.textContent = String(player.gunAmmo);
    gunCard.classList.toggle('loaded', player.gunAmmo > 0);
    missileAmmoEl.textContent = String(player.missileAmmo);
    missileCard.classList.toggle('loaded', player.missileAmmo > 0);
    missileCard.classList.toggle('missile-loaded', player.missileAmmo > 0);

    stormVignette.style.opacity = inStorm && player.alive ? '1' : '0';

    minimapTimer += dt;
    if (minimapTimer >= 0.066) {
      minimapTimer = 0;
      drawMinimap(cars, player, stormState, arena);
    }
  }

  return {
    showMenu,
    showPlaying,
    showEndScreen,
    showBanner,
    triggerDamageFlash,
    addKillFeed,
    setControlMode,
    setPlayMode,
    setMpStatus,
    updateMpLobby,
    resetMpUI,
    prefillJoinCode,
    renderAvailableGames,
    setEndMatchLabel,
    update,
  };
}
