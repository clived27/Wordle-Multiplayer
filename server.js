const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

// ============================================================================
// Game Configuration (easily adjustable)
// ============================================================================
const CONFIG = {
  PORT: process.env.PORT || 3000,
  WORD_LENGTH: 5,
  MAX_GUESSES: 6,
  ROOM_CODE_LENGTH: 5,
  MAX_PLAYERS: 2,
  DISCONNECT_TIMEOUT_MS: 60000,
  ROUND_COUNTDOWN_SECONDS: 6,
  VALID_ROUNDS: [3, 5, 10, 15],
  DEFAULT_ROUNDS: 5,
  SCORING: {
    1: 100,
    2: 80,
    3: 60,
    4: 40,
    5: 20,
    6: 10,
    FAIL: -30,
  },
};

// ============================================================================
// Word Lists
// ============================================================================
function loadWordLists() {
  const answersPath = path.join(__dirname, 'data', 'answers.json');
  const validPath = path.join(__dirname, 'data', 'valid.json');

  const rawAnswers = JSON.parse(fs.readFileSync(answersPath, 'utf8'));
  const rawValid = JSON.parse(fs.readFileSync(validPath, 'utf8'));

  const answers = Array.from(
    new Set(
      rawAnswers
        .map((w) => String(w).trim().toLowerCase())
        .filter((w) => /^[a-z]{5}$/.test(w))
    )
  );

  const validSet = new Set(
    rawValid
      .map((w) => String(w).trim().toLowerCase())
      .filter((w) => /^[a-z]{5}$/.test(w))
  );

  for (const word of answers) {
    validSet.add(word);
  }

  return { answers, validSet };
}

const { answers: ANSWER_WORDS, validSet: VALID_WORDS } = loadWordLists();
console.log(`Loaded ${ANSWER_WORDS.length} answer words and ${VALID_WORDS.size} valid guess words.`);

// ============================================================================
// Express & Socket.IO Setup
// ============================================================================
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 20000,
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    rooms: rooms.size,
  });
});

// ============================================================================
// In-Memory State
// ============================================================================
/** @type {Map<string, object>} */
const rooms = new Map();
/** @type {Map<string, { roomCode: string, playerId: string }>} */
const socketToSession = new Map();

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < CONFIG.ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new Error('Unable to generate unique room code');
}

function sanitizeNickname(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 18);
  return cleaned;
}

function normalizeRoomCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

/**
 * Authoritative Wordle coloring with duplicate-letter handling:
 * 1) Mark exact matches green and decrement remaining counts.
 * 2) Mark misplaced matches yellow only up to remaining count of that letter.
 * 3) Remaining positions are grey.
 */
function evaluateGuess(guess, secret) {
  const colors = new Array(CONFIG.WORD_LENGTH).fill('grey');
  const remaining = Object.create(null);

  for (let i = 0; i < CONFIG.WORD_LENGTH; i++) {
    const ch = secret[i];
    remaining[ch] = (remaining[ch] || 0) + 1;
  }

  for (let i = 0; i < CONFIG.WORD_LENGTH; i++) {
    if (guess[i] === secret[i]) {
      colors[i] = 'green';
      remaining[guess[i]] -= 1;
    }
  }

  for (let i = 0; i < CONFIG.WORD_LENGTH; i++) {
    if (colors[i] === 'green') continue;
    const ch = guess[i];
    if ((remaining[ch] || 0) > 0) {
      colors[i] = 'yellow';
      remaining[ch] -= 1;
    }
  }

  return colors;
}

function pickSecretWord(room) {
  let available = ANSWER_WORDS.filter((w) => !room.usedWords.has(w));
  if (available.length === 0) {
    room.usedWords.clear();
    available = ANSWER_WORDS;
  }
  const word = available[Math.floor(Math.random() * available.length)];
  room.usedWords.add(word);
  return word;
}

function createPlayer({ id, tabSessionId, nickname, socketId }) {
  return {
    id,
    tabSessionId: tabSessionId || '',
    nickname,
    score: 0,
    socketId,
    connected: true,
    disconnectTimer: null,
    disconnectDeadline: null,
    guesses: [],
    finished: false,
    solved: false,
    guessCount: null,
    roundDelta: 0,
    isSubmitting: false,
  };
}

function resetPlayerForRound(player) {
  player.guesses = [];
  player.finished = false;
  player.solved = false;
  player.guessCount = null;
  player.roundDelta = 0;
  player.isSubmitting = false;
}

function clearRoomTimers(room) {
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
  if (room.destroyTimer) {
    clearTimeout(room.destroyTimer);
    room.destroyTimer = null;
  }
  room.roundCountdownEndsAt = null;
}

function clearPlayerDisconnectTimer(player) {
  if (player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
  player.disconnectDeadline = null;
}

function destroyRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;
  clearRoomTimers(room);
  for (const player of room.players.values()) {
    clearPlayerDisconnectTimer(player);
    if (player.socketId) {
      socketToSession.delete(player.socketId);
    }
  }
  rooms.delete(roomCode);
}

function findPlayerSession(playerId) {
  if (!playerId) return null;
  for (const room of rooms.values()) {
    const player = room.players.get(playerId);
    if (player) {
      return { room, player };
    }
  }
  return null;
}

function getOpponent(room, viewerId) {
  for (const player of room.players.values()) {
    if (player.id !== viewerId) return player;
  }
  return null;
}

function getOpponentStatusText(opponent, phase) {
  if (!opponent) return 'Waiting for opponent';
  if (!opponent.connected) {
    return `${opponent.nickname} disconnected`;
  }
  if (phase === 'lobby') {
    return `${opponent.nickname} joined`;
  }
  if (opponent.solved) {
    return `${opponent.nickname} solved it!`;
  }
  if (opponent.finished) {
    return `${opponent.nickname} ran out of guesses`;
  }
  const currentGuess = Math.min(opponent.guesses.length + 1, CONFIG.MAX_GUESSES);
  return `${opponent.nickname} is on guess ${currentGuess}`;
}

/**
 * Produces a client-safe view of room state.
 * Secret word is NEVER included while a round is active.
 * Opponent letters are NEVER included.
 */
function serializeRoomForPlayer(room, viewerId) {
  const me = room.players.get(viewerId);
  const opponent = getOpponent(room, viewerId);
  const revealSecret = room.phase === 'round_end' || room.phase === 'game_over';

  const playersSummary = Array.from(room.players.values()).map((p) => ({
    id: p.id,
    nickname: p.nickname,
    score: p.score,
    connected: p.connected,
    isHost: p.id === room.hostId,
    finished: p.finished,
    solved: p.solved,
    guessCount: p.guessCount,
    roundDelta: p.roundDelta,
    guessesCount: p.guesses.length,
    disconnectDeadline: p.disconnectDeadline,
  }));

  return {
    roomCode: room.code,
    phase: room.phase,
    totalRounds: room.totalRounds,
    currentRound: room.currentRound,
    hostId: room.hostId,
    isHost: me ? me.id === room.hostId : false,
    roundCountdownEndsAt: room.roundCountdownEndsAt,
    secretWord: revealSecret ? room.secretWord : null,
    endReason: room.endReason || null,
    messages: room.messages.slice(-50),
    players: playersSummary,
    me: me
      ? {
          id: me.id,
          nickname: me.nickname,
          score: me.score,
          connected: me.connected,
          isHost: me.id === room.hostId,
          guesses: me.guesses.map((g) => ({
            word: g.word,
            colors: g.colors,
          })),
          finished: me.finished,
          solved: me.solved,
          guessCount: me.guessCount,
          roundDelta: me.roundDelta,
        }
      : null,
    opponent: opponent
      ? {
          id: opponent.id,
          nickname: opponent.nickname,
          score: opponent.score,
          connected: opponent.connected,
          isHost: opponent.id === room.hostId,
          // Opponent board shows ONLY colours, never letters
          guessesColors: opponent.guesses.map((g) => g.colors),
          guessesCount: opponent.guesses.length,
          finished: opponent.finished,
          solved: opponent.solved,
          guessCount: opponent.guessCount,
          roundDelta: opponent.roundDelta,
          disconnectDeadline: opponent.disconnectDeadline,
          statusText: getOpponentStatusText(opponent, room.phase),
        }
      : null,
    scoringConfig: CONFIG.SCORING,
  };
}

function broadcastRoomState(room) {
  for (const player of room.players.values()) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit('room_state', serializeRoomForPlayer(room, player.id));
    }
  }
}

function emitToRoom(room, event, payload) {
  for (const player of room.players.values()) {
    if (player.connected && player.socketId) {
      io.to(player.socketId).emit(event, payload);
    }
  }
}

function startNextRound(room) {
  clearRoomTimers(room);

  if (room.currentRound >= room.totalRounds) {
    room.phase = 'game_over';
    room.endReason = 'completed';
    broadcastRoomState(room);
    return;
  }

  room.currentRound += 1;
  room.phase = 'playing';
  room.endReason = null;
  room.secretWord = pickSecretWord(room);

  for (const player of room.players.values()) {
    resetPlayerForRound(player);
  }

  broadcastRoomState(room);
}

function finishRound(room) {
  clearRoomTimers(room);
  room.phase = 'round_end';

  for (const player of room.players.values()) {
    const delta = player.solved
      ? CONFIG.SCORING[player.guessCount]
      : CONFIG.SCORING.FAIL;
    player.roundDelta = delta;
    player.score += delta;
  }

  room.roundCountdownEndsAt = Date.now() + CONFIG.ROUND_COUNTDOWN_SECONDS * 1000;
  broadcastRoomState(room);

  room.roundTimer = setTimeout(() => {
    if (!rooms.has(room.code)) return;
    if (room.phase !== 'round_end') return;
    if (room.currentRound >= room.totalRounds) {
      room.phase = 'game_over';
      room.endReason = 'completed';
      room.roundCountdownEndsAt = null;
      room.roundTimer = null;
      broadcastRoomState(room);
    } else {
      startNextRound(room);
    }
  }, CONFIG.ROUND_COUNTDOWN_SECONDS * 1000);
}

function attachSocketToPlayer(socket, room, player, tabSessionId) {
  const prevSocketId = player.socketId;
  if (prevSocketId && prevSocketId !== socket.id) {
    socketToSession.delete(prevSocketId);
    const oldSocket = io.sockets.sockets.get(prevSocketId);
    if (oldSocket) {
      oldSocket.leave(room.code);
    }
  }

  player.socketId = socket.id;
  player.connected = true;
  if (tabSessionId) {
    player.tabSessionId = tabSessionId;
  }
  clearPlayerDisconnectTimer(player);

  if (room.destroyTimer) {
    clearTimeout(room.destroyTimer);
    room.destroyTimer = null;
  }

  socket.join(room.code);
  socketToSession.set(socket.id, { roomCode: room.code, playerId: player.id });
}

function removePlayerFromRoom(room, playerId, reason = 'left') {
  const player = room.players.get(playerId);
  if (!player) return;

  clearPlayerDisconnectTimer(player);
  if (player.socketId) {
    socketToSession.delete(player.socketId);
    const sock = io.sockets.sockets.get(player.socketId);
    if (sock) sock.leave(room.code);
  }

  room.players.delete(playerId);

  if (room.players.size === 0) {
    destroyRoom(room.code);
    return;
  }

  // Reassign host if host left
  if (room.hostId === playerId) {
    const remaining = Array.from(room.players.values())[0];
    room.hostId = remaining.id;
  }

  if (room.phase === 'playing' || room.phase === 'round_end') {
    clearRoomTimers(room);
    room.phase = 'game_over';
    room.endReason = `${player.nickname} left the game.`;
  } else if (room.phase === 'lobby') {
    emitToRoom(room, 'toast', {
      type: 'info',
      message: `${player.nickname} ${reason === 'timeout' ? 'timed out' : 'left the room'}.`,
    });
  }

  broadcastRoomState(room);
}

// ============================================================================
// Socket.IO Event Handlers
// ============================================================================
io.on('connection', (socket) => {
  socket.on('reconnect_session', ({ playerId, tabSessionId, targetRoomCode }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!playerId) {
      return reply({ ok: false, status: 'no_session' });
    }

    const found = findPlayerSession(playerId);
    if (!found) {
      return reply({ ok: false, status: 'not_found' });
    }

    const { room, player } = found;

    // If another live tab in the same browser is actively holding this playerId,
    // signal this new tab to generate its own playerId so two-tab play works cleanly.
    if (
      player.connected &&
      player.socketId &&
      player.socketId !== socket.id &&
      player.tabSessionId &&
      tabSessionId &&
      player.tabSessionId !== tabSessionId
    ) {
      const existingSock = io.sockets.sockets.get(player.socketId);
      if (existingSock && existingSock.connected) {
        return reply({ ok: false, status: 'active_in_other_tab' });
      }
    }

    // If the user explicitly opened an invite link for a DIFFERENT room while
    // their previous game already ended, let them join the new room instead.
    const normalizedTarget = normalizeRoomCode(targetRoomCode);
    if (normalizedTarget && normalizedTarget !== room.code && room.phase === 'game_over') {
      removePlayerFromRoom(room, player.id, 'left');
      return reply({ ok: false, status: 'cleared_finished_room' });
    }

    const wasDisconnected = !player.connected;
    attachSocketToPlayer(socket, room, player, tabSessionId);

    if (wasDisconnected) {
      const opp = getOpponent(room, player.id);
      if (opp && opp.connected && opp.socketId) {
        io.to(opp.socketId).emit('toast', {
          type: 'success',
          message: `${player.nickname} reconnected!`,
        });
      }
    }

    broadcastRoomState(room);
    return reply({ ok: true, status: 'reconnected', state: serializeRoomForPlayer(room, player.id) });
  });

  socket.on('create_room', ({ playerId, tabSessionId, nickname }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const cleanName = sanitizeNickname(nickname);
    if (!cleanName) {
      return reply({ ok: false, error: 'Please enter a nickname.' });
    }
    if (!playerId) {
      return reply({ ok: false, error: 'Missing player ID.' });
    }

    // Clean up any stale previous room this player belonged to
    const existing = findPlayerSession(playerId);
    if (existing) {
      removePlayerFromRoom(existing.room, playerId, 'left');
    }

    const code = generateRoomCode();
    const player = createPlayer({
      id: playerId,
      tabSessionId,
      nickname: cleanName,
      socketId: socket.id,
    });

    const room = {
      code,
      hostId: playerId,
      totalRounds: CONFIG.DEFAULT_ROUNDS,
      phase: 'lobby',
      currentRound: 0,
      usedWords: new Set(),
      secretWord: null,
      endReason: null,
      messages: [],
      players: new Map([[playerId, player]]),
      roundTimer: null,
      roundCountdownEndsAt: null,
      destroyTimer: null,
      createdAt: Date.now(),
    };

    rooms.set(code, room);
    attachSocketToPlayer(socket, room, player, tabSessionId);
    broadcastRoomState(room);

    return reply({ ok: true, state: serializeRoomForPlayer(room, playerId) });
  });

  socket.on('join_room', ({ playerId, tabSessionId, nickname, roomCode }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const cleanCode = normalizeRoomCode(roomCode);
    const cleanName = sanitizeNickname(nickname);

    if (!cleanCode) {
      return reply({ ok: false, error: 'Please enter a room code.' });
    }
    const room = rooms.get(cleanCode);
    if (!room) {
      return reply({ ok: false, error: 'Room not found' });
    }

    // If this player is already in this room, reconnect them
    if (room.players.has(playerId)) {
      const existingPlayer = room.players.get(playerId);
      if (cleanName) existingPlayer.nickname = cleanName;
      attachSocketToPlayer(socket, room, existingPlayer, tabSessionId);
      broadcastRoomState(room);
      return reply({ ok: true, state: serializeRoomForPlayer(room, playerId) });
    }

    if (room.players.size >= CONFIG.MAX_PLAYERS) {
      return reply({ ok: false, error: 'Room is full' });
    }

    if (room.phase !== 'lobby') {
      return reply({ ok: false, error: 'Game has already started in this room.' });
    }

    if (!cleanName) {
      return reply({ ok: false, error: 'Please enter a nickname.' });
    }

    // Remove from any other room first
    const prev = findPlayerSession(playerId);
    if (prev && prev.room.code !== cleanCode) {
      removePlayerFromRoom(prev.room, playerId, 'left');
    }

    const player = createPlayer({
      id: playerId,
      tabSessionId,
      nickname: cleanName,
      socketId: socket.id,
    });

    room.players.set(playerId, player);
    attachSocketToPlayer(socket, room, player, tabSessionId);

    const opp = getOpponent(room, playerId);
    if (opp && opp.connected && opp.socketId) {
      io.to(opp.socketId).emit('toast', {
        type: 'success',
        message: `${player.nickname} joined the room!`,
      });
    }

    broadcastRoomState(room);
    return reply({ ok: true, state: serializeRoomForPlayer(room, playerId) });
  });

  socket.on('set_rounds', ({ rounds }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room || room.phase !== 'lobby') return reply({ ok: false, error: 'Cannot change rounds now.' });
    if (room.hostId !== session.playerId) return reply({ ok: false, error: 'Only the host can change rounds.' });

    const num = Number(rounds);
    if (!CONFIG.VALID_ROUNDS.includes(num)) {
      return reply({ ok: false, error: 'Invalid round count.' });
    }

    room.totalRounds = num;
    broadcastRoomState(room);
    return reply({ ok: true });
  });

  socket.on('start_game', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room) return reply({ ok: false, error: 'Room not found.' });
    if (room.hostId !== session.playerId) {
      return reply({ ok: false, error: 'Only the host can start the game.' });
    }
    if (room.phase !== 'lobby') {
      return reply({ ok: false, error: 'Game already in progress.' });
    }

    const players = Array.from(room.players.values());
    if (players.length < CONFIG.MAX_PLAYERS || players.some((p) => !p.connected)) {
      return reply({ ok: false, error: 'Both players must be joined and connected.' });
    }

    room.currentRound = 0;
    for (const p of players) {
      p.score = 0;
      resetPlayerForRound(p);
    }

    startNextRound(room);
    return reply({ ok: true });
  });

  socket.on('submit_guess', ({ guess, rowIndex }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room || room.phase !== 'playing') {
      return reply({ ok: false, error: 'Round is not active.' });
    }

    const player = room.players.get(session.playerId);
    if (!player || player.finished) {
      return reply({ ok: false, error: 'You have already finished this round.' });
    }

    if (player.isSubmitting) {
      return reply({ ok: false, ignored: true });
    }

    // Prevent rapid double-submit race across rows
    if (typeof rowIndex === 'number' && rowIndex !== player.guesses.length) {
      return reply({ ok: false, ignored: true });
    }

    player.isSubmitting = true;
    try {
      const normalized = String(guess || '').trim().toLowerCase();
      if (normalized.length !== CONFIG.WORD_LENGTH || !/^[a-z]{5}$/.test(normalized)) {
        return reply({ ok: false, invalid: true, error: 'Not enough letters' });
      }

      if (!VALID_WORDS.has(normalized)) {
        return reply({ ok: false, invalid: true, error: 'No such word' });
      }

      const colors = evaluateGuess(normalized, room.secretWord);
      player.guesses.push({ word: normalized, colors });

      const solved = normalized === room.secretWord;
      const outOfGuesses = player.guesses.length >= CONFIG.MAX_GUESSES;

      if (solved) {
        player.finished = true;
        player.solved = true;
        player.guessCount = player.guesses.length;
      } else if (outOfGuesses) {
        player.finished = true;
        player.solved = false;
        player.guessCount = null;
      }

      const allFinished =
        room.players.size === CONFIG.MAX_PLAYERS &&
        Array.from(room.players.values()).every((p) => p.finished);

      if (allFinished) {
        finishRound(room);
      } else {
        broadcastRoomState(room);
      }

      return reply({
        ok: true,
        colors,
        solved,
        finished: player.finished,
      });
    } finally {
      player.isSubmitting = false;
    }
  });

  socket.on('next_round', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room || room.phase !== 'round_end') {
      return reply({ ok: false, error: 'Not between rounds.' });
    }
    if (room.hostId !== session.playerId) {
      return reply({ ok: false, error: 'Only the host can advance.' });
    }

    if (room.currentRound >= room.totalRounds) {
      clearRoomTimers(room);
      room.phase = 'game_over';
      room.endReason = 'completed';
      broadcastRoomState(room);
    } else {
      startNextRound(room);
    }
    return reply({ ok: true });
  });

  socket.on('rematch', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room || room.phase !== 'game_over') {
      return reply({ ok: false, error: 'Game is not over.' });
    }

    const players = Array.from(room.players.values());
    if (players.length < CONFIG.MAX_PLAYERS || players.some((p) => !p.connected)) {
      return reply({ ok: false, error: 'Both players must be connected for a rematch.' });
    }

    clearRoomTimers(room);
    room.currentRound = 0;
    room.endReason = null;
    for (const p of players) {
      p.score = 0;
      resetPlayerForRound(p);
    }

    emitToRoom(room, 'toast', {
      type: 'success',
      message: 'Rematch started! Scores reset.',
    });

    startNextRound(room);
    return reply({ ok: true });
  });

  socket.on('leave_room', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: true });

    const room = rooms.get(session.roomCode);
    if (room) {
      removePlayerFromRoom(room, session.playerId, 'left');
    }
    return reply({ ok: true });
  });

  socket.on('send_chat', ({ text }, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const session = socketToSession.get(socket.id);
    if (!session) return reply({ ok: false, error: 'Not in a room.' });

    const room = rooms.get(session.roomCode);
    if (!room) return reply({ ok: false, error: 'Room not found.' });

    const player = room.players.get(session.playerId);
    if (!player) return reply({ ok: false, error: 'Player not found.' });

    const cleanText = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    if (!cleanText) {
      return reply({ ok: false, error: 'Message cannot be empty.' });
    }

    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: player.id,
      senderName: player.nickname,
      text: cleanText,
      timestamp: Date.now(),
    };

    room.messages.push(msg);
    if (room.messages.length > 50) {
      room.messages = room.messages.slice(-50);
    }

    emitToRoom(room, 'chat_message', msg);
    return reply({ ok: true, message: msg });
  });

  socket.on('disconnect', () => {
    const session = socketToSession.get(socket.id);
    if (!session) return;
    socketToSession.delete(socket.id);

    const room = rooms.get(session.roomCode);
    if (!room) return;

    const player = room.players.get(session.playerId);
    if (!player || player.socketId !== socket.id) return;

    player.connected = false;
    player.socketId = null;

    const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);

    // Always start 60s disconnect timer for this player
    clearPlayerDisconnectTimer(player);
    player.disconnectDeadline = Date.now() + CONFIG.DISCONNECT_TIMEOUT_MS;

    player.disconnectTimer = setTimeout(() => {
      const currentRoom = rooms.get(room.code);
      if (!currentRoom) return;
      const currentPlayer = currentRoom.players.get(player.id);
      if (!currentPlayer || currentPlayer.connected) return;

      if (currentRoom.phase === 'playing' || currentRoom.phase === 'round_end') {
        clearRoomTimers(currentRoom);
        currentRoom.phase = 'game_over';
        currentRoom.endReason = `${currentPlayer.nickname} was disconnected for more than 60 seconds.`;
        const remaining = getOpponent(currentRoom, currentPlayer.id);
        if (remaining && remaining.connected && remaining.socketId) {
          io.to(remaining.socketId).emit('toast', {
            type: 'error',
            message: `${currentPlayer.nickname} disconnected for over 60s. Game ended.`,
          });
        }
        currentRoom.players.delete(currentPlayer.id);
        if (currentRoom.players.size === 0) {
          destroyRoom(currentRoom.code);
        } else {
          broadcastRoomState(currentRoom);
        }
      } else {
        removePlayerFromRoom(currentRoom, currentPlayer.id, 'timeout');
      }
    }, CONFIG.DISCONNECT_TIMEOUT_MS);

    if (connectedPlayers.length === 0) {
      // Both players are disconnected: destroy room after grace period if nobody returns
      if (room.destroyTimer) clearTimeout(room.destroyTimer);
      room.destroyTimer = setTimeout(() => {
        const currentRoom = rooms.get(room.code);
        if (!currentRoom) return;
        const stillConnected = Array.from(currentRoom.players.values()).some((p) => p.connected);
        if (!stillConnected) {
          console.log(`Destroying empty room ${room.code} after inactivity.`);
          destroyRoom(currentRoom.code);
        }
      }, CONFIG.DISCONNECT_TIMEOUT_MS);
      return;
    }

    const opp = getOpponent(room, player.id);
    if (opp && opp.connected && opp.socketId) {
      io.to(opp.socketId).emit('toast', {
        type: 'warning',
        message: `${player.nickname} disconnected. Waiting 60s for reconnect...`,
      });
    }

    broadcastRoomState(room);
  });
});

// ============================================================================
// Start Server
// ============================================================================
server.listen(CONFIG.PORT, () => {
  console.log(`Wordle 1v1 server listening on http://localhost:${CONFIG.PORT}`);
});
