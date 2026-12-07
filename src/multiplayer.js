import { Peer } from 'peerjs';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PUBLIC_SLOTS = ['PUB1', 'PUB2', 'PUB3', 'PUB4', 'PUB5', 'PUB6'];
const PEER_PREFIX = 'carroyal-';
const MAX_SLOTS = 10;
const PEER_OPTIONS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.relay.metered.ca:80' },
      {
        urls: 'turn:global.relay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:global.relay.metered.ca:80?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:global.relay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turns:global.relay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
  },
};

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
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
 * Manages PeerJS WebRTC P2P multiplayer rooms (Host-authoritative up to 10 slots)
 * plus public room discovery across tabs & online peers.
 */
export function createMultiplayerManager(callbacks = {}) {
  let peer = null;
  let role = 'solo'; // 'solo' | 'host' | 'client'
  let roomCode = '';
  let localSlotId = 0;
  let inMatch = false;
  let fillWithAI = true;
  let players = []; // [{ slotId, name, isHost }]

  // Host state
  const hostConnections = new Map(); // slotId -> DataConnection
  const remoteInputs = new Map(); // slotId -> input

  // Client state
  let hostConn = null;

  // Same-origin local tab discovery channel
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('carroyal-rooms') : null;
  if (bc) {
    bc.addEventListener('message', (e) => {
      if (e.data?.type === 'who' && role === 'host') {
        bc.postMessage({ type: 'roomInfo', ...getRoomSummary() });
      }
    });
  }

  function getRoomSummary() {
    return {
      roomCode,
      hostName: players[0]?.name || 'Host',
      playerCount: players.length,
      maxPlayers: MAX_SLOTS,
      inMatch,
      fillWithAI,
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

  function leaveRoom() {
    if (hostConn) {
      try {
        hostConn.close();
      } catch {}
      hostConn = null;
    }
    hostConnections.forEach((conn) => {
      try {
        conn.close();
      } catch {}
    });
    hostConnections.clear();
    remoteInputs.clear();

    if (peer) {
      try {
        peer.destroy();
      } catch {}
      peer = null;
    }

    role = 'solo';
    roomCode = '';
    localSlotId = 0;
    inMatch = false;
    fillWithAI = true;
    players = [];
  }

  function findFreeSlot() {
    const used = new Set(players.map((p) => p.slotId));
    for (let i = 1; i < MAX_SLOTS; i++) {
      if (!used.has(i)) return i;
    }
    return -1;
  }

  function broadcastToGuests(msg) {
    hostConnections.forEach((conn) => {
      if (conn.open) {
        conn.send(msg);
      }
    });
  }

  function setupHostPeer(candidates, idx, cleanName) {
    if (role !== 'host') return;
    const candidateCode = idx < candidates.length ? candidates[idx] : generateRoomCode();
    roomCode = candidateCode;
    emitStatus(`Creating room ${candidateCode}...`);

    const attemptPeer = new Peer(PEER_PREFIX + candidateCode, PEER_OPTIONS);
    peer = attemptPeer;
    let opened = false;

    attemptPeer.on('open', () => {
      if (peer !== attemptPeer) {
        attemptPeer.destroy();
        return;
      }
      opened = true;
      emitStatus(`Room ${roomCode} ready! Share code or link with friends.`);
      emitLobby();
    });

    attemptPeer.on('connection', (conn) => {
      let assignedSlot = -1;

      conn.on('data', (data) => {
        if (!data || typeof data !== 'object') return;

        if (data.type === 'probe') {
          conn.send({ type: 'roomInfo', ...getRoomSummary() });
          setTimeout(() => {
            try {
              conn.close();
            } catch {}
          }, 150);
          return;
        }

        if (data.type === 'join' && assignedSlot === -1) {
          const slot = findFreeSlot();
          if (slot === -1) {
            conn.send({ type: 'error', message: 'Room is full (10/10).' });
            setTimeout(() => conn.close(), 150);
            return;
          }
          assignedSlot = slot;
          const guestName = String(data.name || `Racer ${slot}`).trim().slice(0, 14) || `Racer ${slot}`;
          players.push({ slotId: slot, name: guestName, isHost: false });
          hostConnections.set(slot, conn);
          remoteInputs.set(slot, emptyInput());

          conn.send({
            type: 'welcome',
            slotId: slot,
            roomCode,
            fillWithAI,
            inMatch,
            players: [...players],
          });
          broadcastToGuests({ type: 'lobby', players: [...players], fillWithAI });
          emitLobby();
        } else if (data.type === 'input' && assignedSlot !== -1) {
          remoteInputs.set(assignedSlot, data.input || emptyInput());
        }
      });

      const handleDisconnect = () => {
        if (assignedSlot === -1) return;
        hostConnections.delete(assignedSlot);
        remoteInputs.delete(assignedSlot);
        players = players.filter((p) => p.slotId !== assignedSlot);
        broadcastToGuests({ type: 'lobby', players: [...players], fillWithAI });
        emitLobby();
        if (callbacks.onGuestLeft) callbacks.onGuestLeft(assignedSlot);
      };

      conn.on('close', handleDisconnect);
      conn.on('error', handleDisconnect);
    });

    attemptPeer.on('error', (err) => {
      if (!opened && err.type === 'unavailable-id' && idx < candidates.length) {
        try {
          attemptPeer.destroy();
        } catch {}
        setupHostPeer(candidates, idx + 1, cleanName);
        return;
      }
      emitStatus(`Host error: ${err.type || err.message || 'Connection failed'}`, true);
    });
  }

  function hostRoom(playerName = 'Host', isPublic = true) {
    leaveRoom();
    const cleanName = String(playerName || 'Host').trim().slice(0, 14) || 'Host';
    role = 'host';
    localSlotId = 0;
    inMatch = false;
    fillWithAI = true;
    players = [{ slotId: 0, name: cleanName, isHost: true }];

    const candidates = isPublic ? PUBLIC_SLOTS : [generateRoomCode()];
    setupHostPeer(candidates, 0, cleanName);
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
    emitStatus(`Connecting to room ${cleanCode}...`);

    peer = new Peer(undefined, PEER_OPTIONS);
    let joined = false;
    let joinTimeout = setTimeout(() => {
      if (!joined && role === 'client') {
        emitStatus(`Timed out connecting to ${cleanCode}. Check code or host status.`, true);
        if (callbacks.onDisconnected) callbacks.onDisconnected();
        leaveRoom();
      }
    }, 8000);

    peer.on('open', () => {
      emitStatus(`Dialing room ${cleanCode}...`);
      hostConn = peer.connect(PEER_PREFIX + cleanCode, { reliable: false });

      hostConn.on('open', () => {
        hostConn.send({ type: 'join', name: cleanName });
      });

      hostConn.on('data', (data) => {
        if (!data || typeof data !== 'object') return;

        if (data.type === 'welcome') {
          joined = true;
          clearTimeout(joinTimeout);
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
        } else if (data.type === 'error') {
          clearTimeout(joinTimeout);
          emitStatus(data.message || 'Unable to join room.', true);
          leaveRoom();
        }
      });

      const onHostGone = () => {
        clearTimeout(joinTimeout);
        if (role === 'client') {
          emitStatus('Disconnected from host.', true);
          if (callbacks.onDisconnected) callbacks.onDisconnected();
          leaveRoom();
        }
      };

      hostConn.on('close', onHostGone);
      hostConn.on('error', onHostGone);
    });

    peer.on('error', (err) => {
      clearTimeout(joinTimeout);
      emitStatus(`Connection error: ${err.type || err.message || 'Room not found'}`, true);
      if (callbacks.onDisconnected) callbacks.onDisconnected();
      leaveRoom();
    });
  }

  function listAvailableGames(onProgress) {
    return new Promise((resolve) => {
      const found = new Map();

      const notifyProgress = () => {
        if (onProgress) onProgress(Array.from(found.values()));
      };

      if (role === 'host' && roomCode) {
        found.set(roomCode, getRoomSummary());
        notifyProgress();
      }

      const onBcMsg = (e) => {
        if (e.data?.type === 'roomInfo' && e.data.roomCode) {
          found.set(e.data.roomCode, e.data);
          notifyProgress();
        }
      };
      if (bc) {
        bc.addEventListener('message', onBcMsg);
        bc.postMessage({ type: 'who' });
      }

      const probePeer = new Peer(undefined, PEER_OPTIONS);
      let finished = false;

      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        if (bc) bc.removeEventListener('message', onBcMsg);
        try {
          probePeer.destroy();
        } catch {}
        resolve(Array.from(found.values()));
      };

      const timeout = setTimeout(finish, 6000);

      probePeer.on('open', () => {
        PUBLIC_SLOTS.forEach((slotCode) => {
          if (slotCode === roomCode) return;
          try {
            const conn = probePeer.connect(PEER_PREFIX + slotCode, { reliable: true });
            conn.on('open', () => {
              conn.send({ type: 'probe' });
            });
            conn.on('data', (data) => {
              if (data?.type === 'roomInfo' && data.roomCode) {
                found.set(data.roomCode, data);
                notifyProgress();
              }
              try {
                conn.close();
              } catch {}
            });
            conn.on('error', () => {});
          } catch {}
        });
      });

      probePeer.on('error', () => {
        // Ignore peer-unavailable errors during public slot probing
      });
    });
  }

  function setFillWithAI(val) {
    if (role !== 'host') return;
    fillWithAI = Boolean(val);
    broadcastToGuests({ type: 'lobby', players: [...players], fillWithAI });
    emitLobby();
  }

  function returnToLobby() {
    if (role !== 'host') return;
    inMatch = false;
    broadcastToGuests({ type: 'returnToLobby', players: [...players], fillWithAI });
    emitStatus(`Room ${roomCode} back in lobby — more players can join!`);
    emitLobby();
    if (callbacks.onReturnToLobby) callbacks.onReturnToLobby();
  }

  function startMatch() {
    if (role !== 'host') return;
    inMatch = true;
    broadcastToGuests({ type: 'start', players: [...players], fillWithAI });
    if (callbacks.onMatchStart) callbacks.onMatchStart({ players: [...players], fillWithAI });
  }

  function broadcastState(snapshot) {
    if (role !== 'host' || hostConnections.size === 0) return;
    broadcastToGuests({ type: 'state', snapshot });
  }

  function broadcastEvent(event) {
    if (role !== 'host' || hostConnections.size === 0) return;
    broadcastToGuests({ type: 'event', event });
  }

  function sendInput(input) {
    if (role !== 'client' || !hostConn || !hostConn.open) return;
    hostConn.send({ type: 'input', input });
  }

  function getRemoteInput(slotId) {
    return remoteInputs.get(slotId) || emptyInput();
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
    getRemoteInput,
    isHumanSlot,
    getRole: () => role,
    getRoomCode: () => roomCode,
    getLocalSlotId: () => localSlotId,
    getPlayers: () => [...players],
  };
}
