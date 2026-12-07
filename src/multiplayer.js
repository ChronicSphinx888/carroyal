import mqtt from 'mqtt';

const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const TOPIC_ROOT = 'carroyal/v1';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_SLOTS = 10;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function makeClientId(prefix = 'cr') {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
}

function getDeviceId() {
  try {
    let id = sessionStorage.getItem('carroyal_dev_id');
    if (!id) {
      id = makeClientId('dev');
      sessionStorage.setItem('carroyal_dev_id', id);
    }
    return id;
  } catch {
    return makeClientId('dev');
  }
}

function emptyInput() {
  return {
    throttle: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    fireGun: false,
    fireMissile: false,
  };
}

/**
 * Cross-network multiplayer manager using MQTT over Secure WebSockets (WSS).
 * Works across cellular 4G/5G and Wi-Fi without WebRTC NAT/STUN/TURN issues.
 */
export function createMultiplayerManager(callbacks = {}) {
  let client = null;
  let role = 'solo'; // 'solo' | 'host' | 'client'
  let roomCode = '';
  let localSlotId = 0;
  let localClientId = '';
  let inMatch = false;
  let fillWithAI = true;
  let players = []; // [{ slotId, name, isHost, clientId }]

  let heartbeatTimer = null;
  let pruneTimer = null;
  let joinTimeout = null;

  const remoteInputs = new Map(); // slotId -> input
  const remotePoses = new Map(); // slotId -> pose
  const guestLastSeen = new Map(); // slotId -> timestamp

  function roomMetaTopic(code) {
    return `${TOPIC_ROOT}/rooms/${code}`;
  }

  function toHostTopic(code) {
    return `${TOPIC_ROOT}/room/${code}/to-host`;
  }

  function toClientsTopic(code) {
    return `${TOPIC_ROOT}/room/${code}/to-clients`;
  }

  function getRoomSummary() {
    return {
      roomCode,
      hostName: players[0]?.name || 'Host',
      playerCount: players.length,
      maxPlayers: MAX_SLOTS,
      inMatch,
      fillWithAI,
      ts: Date.now(),
    };
  }

  function emitStatus(text, isError = false) {
    if (callbacks.onStatus) callbacks.onStatus(text, isError);
  }

  function emitLobby() {
    if (callbacks.onLobbyUpdate) {
      callbacks.onLobbyUpdate({
        roomCode,
        role,
        fillWithAI,
        players: [...players].sort((a, b) => a.slotId - b.slotId),
      });
    }
  }

  function publishJson(topic, obj, opts = {}) {
    if (!client || !client.connected) return;
    client.publish(topic, JSON.stringify(obj), opts);
  }

  function publishRoomDirectory() {
    if (role !== 'host' || !roomCode || !client || !client.connected) return;
    publishJson(roomMetaTopic(roomCode), getRoomSummary(), { retain: true, qos: 0 });
  }

  function clearRoomDirectory() {
    if (role === 'host' && roomCode && client && client.connected) {
      client.publish(roomMetaTopic(roomCode), '', { retain: true, qos: 0 });
    }
  }

  function stopTimers() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (pruneTimer) {
      clearInterval(pruneTimer);
      pruneTimer = null;
    }
    if (joinTimeout) {
      clearTimeout(joinTimeout);
      joinTimeout = null;
    }
  }

  function leaveRoom() {
    stopTimers();

    if (role === 'client' && roomCode && client && client.connected) {
      publishJson(toHostTopic(roomCode), {
        type: 'leave',
        slotId: localSlotId,
        clientId: localClientId,
      });
    }
    if (role === 'host') {
      clearRoomDirectory();
    }

    remoteInputs.clear();
    remotePoses.clear();
    guestLastSeen.clear();

    if (client) {
      const oldClient = client;
      client = null;
      try {
        oldClient.end(false, {}, () => {});
        setTimeout(() => {
          try {
            oldClient.end(true);
          } catch {}
        }, 350);
      } catch {}
    }

    role = 'solo';
    roomCode = '';
    localSlotId = 0;
    localClientId = '';
    inMatch = false;
    fillWithAI = true;
    players = [];
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => {
      if (role === 'host') {
        clearRoomDirectory();
      } else if (role === 'client' && roomCode && client && client.connected) {
        publishJson(toHostTopic(roomCode), {
          type: 'leave',
          slotId: localSlotId,
          clientId: localClientId,
        });
      }
    });
  }

  function findFreeSlot() {
    const used = new Set(players.map((p) => p.slotId));
    for (let i = 1; i < MAX_SLOTS; i++) {
      if (!used.has(i)) return i;
    }
    return -1;
  }

  function publicPlayers() {
    return players.map(({ slotId, name, isHost }) => ({ slotId, name, isHost }));
  }

  function removeGuest(slotId) {
    remoteInputs.delete(slotId);
    remotePoses.delete(slotId);
    guestLastSeen.delete(slotId);
    const before = players.length;
    players = players.filter((p) => p.slotId !== slotId);
    if (players.length !== before) {
      publishJson(toClientsTopic(roomCode), {
        type: 'lobby',
        players: publicPlayers(),
        fillWithAI,
      });
      publishRoomDirectory();
      emitLobby();
      if (callbacks.onGuestLeft) callbacks.onGuestLeft(slotId);
    }
  }

  function hostRoom(playerName = 'Host') {
    leaveRoom();
    const cleanName = String(playerName || 'Host').trim().slice(0, 14) || 'Host';
    roomCode = generateRoomCode();
    role = 'host';
    localSlotId = 0;
    localClientId = makeClientId('host');
    inMatch = false;
    fillWithAI = true;
    players = [{ slotId: 0, name: cleanName, isHost: true, clientId: localClientId }];

    emitStatus(`Creating room ${roomCode}...`);

    client = mqtt.connect(BROKER_URL, {
      clientId: localClientId,
      protocolVersion: 5,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 2000,
      connectTimeout: 10000,
      will: {
        topic: roomMetaTopic(roomCode),
        payload: '',
        retain: true,
        qos: 0,
      },
    });

    client.on('connect', () => {
      if (role !== 'host') return;
      client.subscribe(toHostTopic(roomCode), { qos: 0 }, (err) => {
        if (err) {
          emitStatus('Failed to open room channel.', true);
          return;
        }
        publishRoomDirectory();
        emitStatus(`Room ${roomCode} ready! Share code or link with friends.`);
        emitLobby();
      });

      stopTimers();
      heartbeatTimer = setInterval(publishRoomDirectory, 4000);
      pruneTimer = setInterval(() => {
        const now = Date.now();
        guestLastSeen.forEach((lastTs, slotId) => {
          if (now - lastTs > 6000) {
            removeGuest(slotId);
          }
        });
      }, 2500);
    });

    client.on('message', (_topic, payload) => {
      if (role !== 'host') return;
      let data;
      try {
        data = JSON.parse(payload.toString());
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;

      if (data.type === 'join') {
        // Deduplicate if same clientId or same deviceId retries/rejoins
        const existing = players.find(
          (p) =>
            !p.isHost &&
            (p.clientId === data.clientId || (data.deviceId && p.deviceId === data.deviceId))
        );
        if (existing) {
          const guestName =
            String(data.name || existing.name).trim().slice(0, 14) || existing.name;
          existing.name = guestName;
          existing.clientId = data.clientId;
          if (data.deviceId) existing.deviceId = data.deviceId;
          guestLastSeen.set(existing.slotId, Date.now());
          publishJson(toClientsTopic(roomCode), {
            type: 'welcome',
            targetClientId: data.clientId,
            slotId: existing.slotId,
            roomCode,
            fillWithAI,
            inMatch,
            players: publicPlayers(),
          });
          publishJson(toClientsTopic(roomCode), {
            type: 'lobby',
            players: publicPlayers(),
            fillWithAI,
          });
          publishRoomDirectory();
          emitLobby();
          return;
        }

        const slot = findFreeSlot();
        if (slot === -1) {
          publishJson(toClientsTopic(roomCode), {
            type: 'error',
            targetClientId: data.clientId,
            message: 'Room is full (10/10).',
          });
          return;
        }

        const guestName = String(data.name || `Racer ${slot}`).trim().slice(0, 14) || `Racer ${slot}`;
        players.push({
          slotId: slot,
          name: guestName,
          isHost: false,
          clientId: data.clientId,
          deviceId: data.deviceId || '',
        });
        remoteInputs.set(slot, emptyInput());
        guestLastSeen.set(slot, Date.now());

        publishJson(toClientsTopic(roomCode), {
          type: 'welcome',
          targetClientId: data.clientId,
          slotId: slot,
          roomCode,
          fillWithAI,
          inMatch,
          players: publicPlayers(),
        });
        publishJson(toClientsTopic(roomCode), {
          type: 'lobby',
          players: publicPlayers(),
          fillWithAI,
        });
        publishRoomDirectory();
        emitLobby();
      } else if (data.type === 'input' && typeof data.slotId === 'number') {
        remoteInputs.set(data.slotId, data.input || emptyInput());
        guestLastSeen.set(data.slotId, Date.now());
      } else if (data.type === 'pose' && typeof data.slotId === 'number') {
        remotePoses.set(data.slotId, data.pose || null);
        guestLastSeen.set(data.slotId, Date.now());
      } else if (data.type === 'fire' && typeof data.slotId === 'number') {
        guestLastSeen.set(data.slotId, Date.now());
        if (callbacks.onRemoteFire) callbacks.onRemoteFire(data);
      } else if (data.type === 'ping' && typeof data.slotId === 'number') {
        guestLastSeen.set(data.slotId, Date.now());
      } else if (data.type === 'leave') {
        if (typeof data.slotId === 'number') {
          removeGuest(data.slotId);
        } else if (data.clientId) {
          const found = players.find((p) => p.clientId === data.clientId && !p.isHost);
          if (found) removeGuest(found.slotId);
        }
      }
    });

    client.on('error', (err) => {
      emitStatus(`Host connection error: ${err?.message || 'Unable to reach relay'}`, true);
    });
  }

  function joinRoom(codeInput, playerName = 'Guest') {
    const cleanCode = String(codeInput || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (cleanCode.length !== 4) {
      emitStatus('Enter a valid 4-character room code.', true);
      return;
    }

    leaveRoom();
    const cleanName = String(playerName || 'Guest').trim().slice(0, 14) || 'Guest';
    role = 'client';
    roomCode = cleanCode;
    localClientId = makeClientId('guest');
    emitStatus(`Connecting to room ${cleanCode}...`);

    const deviceId = getDeviceId();
    client = mqtt.connect(BROKER_URL, {
      clientId: localClientId,
      protocolVersion: 5,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 2000,
      connectTimeout: 10000,
      will: {
        topic: toHostTopic(cleanCode),
        payload: JSON.stringify({ type: 'leave', clientId: localClientId }),
        qos: 0,
      },
    });

    let joined = false;
    joinTimeout = setTimeout(() => {
      if (!joined && role === 'client') {
        emitStatus(`Timed out connecting to ${cleanCode}. Check code or host status.`, true);
        if (callbacks.onDisconnected) callbacks.onDisconnected();
        leaveRoom();
      }
    }, 8000);

    client.on('connect', () => {
      if (role !== 'client') return;
      emitStatus(`Dialing room ${cleanCode}...`);
      client.subscribe(toClientsTopic(cleanCode), { qos: 0 }, (err) => {
        if (err) {
          emitStatus('Failed to subscribe to room.', true);
          return;
        }
        publishJson(toHostTopic(cleanCode), {
          type: 'join',
          clientId: localClientId,
          deviceId,
          name: cleanName,
        });
      });
    });

    client.on('message', (_topic, payload) => {
      if (role !== 'client') return;
      let data;
      try {
        data = JSON.parse(payload.toString());
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;

      if (data.type === 'welcome' && data.targetClientId === localClientId) {
        joined = true;
        if (joinTimeout) {
          clearTimeout(joinTimeout);
          joinTimeout = null;
        }
        localSlotId = data.slotId;
        roomCode = data.roomCode || cleanCode;
        if (typeof data.fillWithAI === 'boolean') fillWithAI = data.fillWithAI;
        inMatch = Boolean(data.inMatch);
        players = data.players || [];
        emitStatus(
          inMatch
            ? `Joined room ${roomCode}! Match in progress — waiting for host to start next round...`
            : `Joined room ${roomCode}! Waiting for host to start...`
        );
        emitLobby();

        if (!heartbeatTimer) {
          heartbeatTimer = setInterval(() => {
            if (role === 'client') {
              publishJson(toHostTopic(roomCode), { type: 'ping', slotId: localSlotId });
            }
          }, 2000);
        }
      } else if (data.type === 'lobby') {
        if (typeof data.fillWithAI === 'boolean') fillWithAI = data.fillWithAI;
        players = data.players || [];
        emitLobby();
      } else if (data.type === 'returnToLobby') {
        inMatch = false;
        if (typeof data.fillWithAI === 'boolean') fillWithAI = data.fillWithAI;
        if (Array.isArray(data.players)) players = data.players;
        emitStatus(`Returned to room ${roomCode} lobby.`);
        emitLobby();
        if (callbacks.onReturnToLobby) callbacks.onReturnToLobby();
      } else if (data.type === 'start') {
        players = data.players || players;
        if (typeof data.fillWithAI === 'boolean') fillWithAI = data.fillWithAI;
        inMatch = true;
        if (callbacks.onMatchStart) callbacks.onMatchStart({ players: [...players], fillWithAI });
      } else if (data.type === 'state') {
        if (callbacks.onState) callbacks.onState(data.snapshot);
      } else if (data.type === 'event') {
        if (callbacks.onEvent) callbacks.onEvent(data.event);
      } else if (data.type === 'error' && data.targetClientId === localClientId) {
        if (joinTimeout) clearTimeout(joinTimeout);
        emitStatus(data.message || 'Unable to join room.', true);
        leaveRoom();
      }
    });

    client.on('error', (err) => {
      if (joinTimeout) clearTimeout(joinTimeout);
      emitStatus(`Connection error: ${err?.message || 'Unable to reach relay'}`, true);
      if (callbacks.onDisconnected) callbacks.onDisconnected();
      leaveRoom();
    });
  }

  function listAvailableGames(onProgress) {
    return new Promise((resolve) => {
      const found = new Map();
      const now = Date.now();

      if (role === 'host' && roomCode) {
        found.set(roomCode, getRoomSummary());
        if (onProgress) onProgress(Array.from(found.values()));
      }

      const scanClient = mqtt.connect(BROKER_URL, {
        clientId: makeClientId('scan'),
        protocolVersion: 5,
        clean: true,
        keepalive: 15,
        reconnectPeriod: 0,
        connectTimeout: 6000,
      });

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        try {
          scanClient.end(true);
        } catch {}
        resolve(Array.from(found.values()));
      };

      const timeout = setTimeout(finish, 1800);

      scanClient.on('connect', () => {
        scanClient.subscribe(`${TOPIC_ROOT}/rooms/+`, { qos: 0 });
      });

      scanClient.on('message', (_topic, payload) => {
        const text = payload.toString();
        if (!text) return;
        try {
          const info = JSON.parse(text);
          if (!info || !info.roomCode) return;
          // Ignore stale retained entries older than 16 seconds
          if (typeof info.ts === 'number' && Math.max(now, Date.now()) - info.ts > 16000) return;
          found.set(info.roomCode, info);
          if (onProgress) onProgress(Array.from(found.values()));
        } catch {}
      });

      scanClient.on('error', () => {
        finish();
      });
    });
  }

  function setFillWithAI(val) {
    if (role !== 'host') return;
    fillWithAI = Boolean(val);
    publishJson(toClientsTopic(roomCode), {
      type: 'lobby',
      players: publicPlayers(),
      fillWithAI,
    });
    publishRoomDirectory();
    emitLobby();
  }

  function returnToLobby() {
    if (role !== 'host') return;
    inMatch = false;
    publishJson(toClientsTopic(roomCode), {
      type: 'returnToLobby',
      players: publicPlayers(),
      fillWithAI,
    });
    publishRoomDirectory();
    emitStatus(`Room ${roomCode} back in lobby — more players can join!`);
    emitLobby();
    if (callbacks.onReturnToLobby) callbacks.onReturnToLobby();
  }

  function startMatch() {
    if (role !== 'host') return;
    inMatch = true;
    publishJson(toClientsTopic(roomCode), {
      type: 'start',
      players: publicPlayers(),
      fillWithAI,
    });
    publishRoomDirectory();
    if (callbacks.onMatchStart) callbacks.onMatchStart({ players: publicPlayers(), fillWithAI });
  }

  function broadcastState(snapshot) {
    if (role !== 'host' || players.length <= 1) return;
    publishJson(toClientsTopic(roomCode), { type: 'state', snapshot });
  }

  function broadcastEvent(event) {
    if (role !== 'host' || players.length <= 1) return;
    publishJson(toClientsTopic(roomCode), { type: 'event', event });
  }

  function sendInput(input) {
    if (role !== 'client' || !roomCode) return;
    publishJson(toHostTopic(roomCode), { type: 'input', slotId: localSlotId, input });
  }

  function sendPose(pose) {
    if (role !== 'client' || !roomCode) return;
    publishJson(toHostTopic(roomCode), { type: 'pose', slotId: localSlotId, pose });
  }

  function sendFire(fireData) {
    if (role !== 'client' || !roomCode) return;
    publishJson(toHostTopic(roomCode), { type: 'fire', slotId: localSlotId, ...fireData });
  }

  function getRemoteInput(slotId) {
    return remoteInputs.get(slotId) || emptyInput();
  }

  function getRemotePose(slotId) {
    return remotePoses.get(slotId) || null;
  }

  function isHumanSlot(slotId) {
    return players.some((p) => p.slotId === slotId);
  }

  return {
    hostRoom,
    joinRoom,
    leaveRoom,
    listAvailableGames,
    setFillWithAI,
    getFillWithAI: () => fillWithAI,
    returnToLobby,
    startMatch,
    broadcastState,
    broadcastEvent,
    sendInput,
    sendPose,
    sendFire,
    getRemoteInput,
    getRemotePose,
    isHumanSlot,
    getRole: () => role,
    getRoomCode: () => roomCode,
    getLocalSlotId: () => localSlotId,
    getPlayers: publicPlayers,
  };
}
