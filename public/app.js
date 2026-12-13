(() => {
  'use strict';

  const WORD_LENGTH = 5;
  const MAX_GUESSES = 6;
  const KEYBOARD_ROWS = [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
  ];

  // --------------------------------------------------------------------------
  // Identity & Session Helpers
  // --------------------------------------------------------------------------
  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  let tabSessionId = sessionStorage.getItem('wordle_tab_session_id');
  if (!tabSessionId) {
    tabSessionId = generateId();
    sessionStorage.setItem('wordle_tab_session_id', tabSessionId);
  }

  let playerId = sessionStorage.getItem('wordle_player_id') || localStorage.getItem('wordle_player_id');
  if (!playerId) {
    playerId = generateId();
    localStorage.setItem('wordle_player_id', playerId);
  }
  sessionStorage.setItem('wordle_player_id', playerId);

  // --------------------------------------------------------------------------
  // DOM References
  // --------------------------------------------------------------------------
  const views = {
    home: document.getElementById('view-home'),
    lobby: document.getElementById('view-lobby'),
    game: document.getElementById('view-game'),
    gameover: document.getElementById('view-gameover'),
  };

  const toastContainer = document.getElementById('toast-container');
  const btnTheme = document.getElementById('btn-theme');
  const themeIcon = document.getElementById('theme-icon');
  const btnRules = document.getElementById('btn-rules');
  const rulesOverlay = document.getElementById('rules-overlay');
  const btnCloseRules = document.getElementById('btn-close-rules');
  const btnLeaveRoom = document.getElementById('btn-leave-room');
  const btnChatToggle = document.getElementById('btn-chat-toggle');
  const chatUnreadBadge = document.getElementById('chat-unread-badge');
  const chatPanel = document.getElementById('chat-panel');
  const btnChatClose = document.getElementById('btn-chat-close');
  const chatMessagesEl = document.getElementById('chat-messages');
  const chatQuickRow = document.getElementById('chat-quick-row');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  // Home
  const homeForm = document.getElementById('home-form');
  const inputNickname = document.getElementById('input-nickname');
  const inputRoomCode = document.getElementById('input-room-code');
  const btnJoinCode = document.getElementById('btn-join-code');
  const homeError = document.getElementById('home-error');
  const inviteBanner = document.getElementById('invite-banner');
  const inviteRoomCodeEl = document.getElementById('invite-room-code');
  const btnCancelInvite = document.getElementById('btn-cancel-invite');
  const homeDefaultActions = document.getElementById('home-default-actions');
  const homeInviteActions = document.getElementById('home-invite-actions');

  // Lobby
  const lobbyRoomCode = document.getElementById('lobby-room-code');
  const lobbyPlayerCount = document.getElementById('lobby-player-count');
  const inviteLinkInput = document.getElementById('invite-link-input');
  const btnCopyLink = document.getElementById('btn-copy-link');
  const btnShareLink = document.getElementById('btn-share-link');
  const slot1El = document.getElementById('lobby-slot-1');
  const slot1Name = document.getElementById('slot-1-name');
  const slot1Meta = document.getElementById('slot-1-meta');
  const slot1Badge = document.getElementById('slot-1-badge');
  const slot2El = document.getElementById('lobby-slot-2');
  const slot2Name = document.getElementById('slot-2-name');
  const slot2Meta = document.getElementById('slot-2-meta');
  const slot2Badge = document.getElementById('slot-2-badge');
  const roundsOptions = document.getElementById('rounds-options');
  const roundsHelper = document.getElementById('rounds-helper');
  const btnStartGame = document.getElementById('btn-start-game');
  const lobbyWaitNote = document.getElementById('lobby-wait-note');

  // Game
  const scoreMyName = document.getElementById('score-my-name');
  const scoreMyValue = document.getElementById('score-my-value');
  const myConnDot = document.getElementById('my-conn-dot');
  const scoreOppName = document.getElementById('score-opp-name');
  const scoreOppValue = document.getElementById('score-opp-value');
  const oppConnDot = document.getElementById('opp-conn-dot');
  const roundIndicator = document.getElementById('round-indicator');
  const opponentStatusText = document.getElementById('opponent-status-text');
  const myBoardEl = document.getElementById('my-board');
  const oppBoardEl = document.getElementById('opp-board');
  const oppPanelTitle = document.getElementById('opp-panel-title');
  const oppGuessBadge = document.getElementById('opp-guess-badge');
  const keyboardEl = document.getElementById('keyboard');

  // Round Overlay
  const roundOverlay = document.getElementById('round-overlay');
  const roundOverlayBadge = document.getElementById('round-overlay-badge');
  const revealWordTiles = document.getElementById('reveal-word-tiles');
  const roundResultsList = document.getElementById('round-results-list');
  const roundCountdownText = document.getElementById('round-countdown-text');
  const btnNextRound = document.getElementById('btn-next-round');

  // Game Over
  const gameoverTrophy = document.getElementById('gameover-trophy');
  const gameoverTitle = document.getElementById('gameover-title');
  const gameoverSubtitle = document.getElementById('gameover-subtitle');
  const gameoverScores = document.getElementById('gameover-scores');
  const btnRematch = document.getElementById('btn-rematch');
  const btnGameoverHome = document.getElementById('btn-gameover-home');

  const confettiCanvas = document.getElementById('confetti-canvas');

  // --------------------------------------------------------------------------
  // Client State
  // --------------------------------------------------------------------------
  let gameState = null;
  let currentGuess = '';
  let isSubmitting = false;
  let inviteRoomCode = null;

  // Track board rendering / animations across rounds
  let trackedRound = 0;
  let trackedPhase = null;
  let revealedMyRows = 0;
  let revealedOppRows = 0;
  let displayedMyScore = null;
  let displayedOppScore = null;
  let countdownInterval = null;
  let overlayDelayTimer = null;
  let tileAnimTimers = [];
  let confettiAnimId = null;
  let chatMessages = [];
  let chatUnreadCount = 0;

  // --------------------------------------------------------------------------
  // Theme Initialization
  // --------------------------------------------------------------------------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('wordle_theme', theme);
    themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
  }

  applyTheme(localStorage.getItem('wordle_theme') || 'dark');

  btnTheme.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
    btnTheme.blur();
  });

  // --------------------------------------------------------------------------
  // Rules Modal
  // --------------------------------------------------------------------------
  btnRules.addEventListener('click', () => {
    rulesOverlay.classList.remove('hidden');
    btnRules.blur();
  });
  btnCloseRules.addEventListener('click', () => rulesOverlay.classList.add('hidden'));
  rulesOverlay.addEventListener('click', (e) => {
    if (e.target === rulesOverlay) rulesOverlay.classList.add('hidden');
  });

  // --------------------------------------------------------------------------
  // Toasts & Errors
  // --------------------------------------------------------------------------
  function showToast(message, type = 'info', duration = 2600) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    toastContainer.appendChild(el);

    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  function showHomeError(msg) {
    if (!msg) {
      homeError.classList.add('hidden');
      homeError.textContent = '';
      return;
    }
    homeError.textContent = msg;
    homeError.classList.remove('hidden');
  }

  // --------------------------------------------------------------------------
  // Invite Query Param Handling
  // --------------------------------------------------------------------------
  function readInviteParam() {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    return /^[A-Z0-9]{5}$/.test(code) ? code : null;
  }

  function setInviteMode(code) {
    inviteRoomCode = code;
    if (code) {
      inviteRoomCodeEl.textContent = code;
      inviteBanner.classList.remove('hidden');
      homeDefaultActions.classList.add('hidden');
      homeInviteActions.classList.remove('hidden');
    } else {
      inviteBanner.classList.add('hidden');
      homeDefaultActions.classList.remove('hidden');
      homeInviteActions.classList.add('hidden');
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    }
  }

  inviteRoomCode = readInviteParam();
  setInviteMode(inviteRoomCode);

  const savedNickname = sessionStorage.getItem('wordle_nickname');
  if (savedNickname) {
    inputNickname.value = savedNickname;
  }

  btnCancelInvite.addEventListener('click', () => {
    setInviteMode(null);
    showHomeError('');
  });

  if (navigator.share) {
    btnShareLink.classList.remove('hidden');
  }

  // --------------------------------------------------------------------------
  // Build Static Boards & Keyboard Once
  // --------------------------------------------------------------------------
  function createGrid(container) {
    container.innerHTML = '';
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = document.createElement('div');
      row.className = 'board-row';
      row.dataset.row = String(r);
      for (let c = 0; c < WORD_LENGTH; c++) {
        const tile = document.createElement('div');
        tile.className = 'tile';
        tile.dataset.col = String(c);
        row.appendChild(tile);
      }
      container.appendChild(row);
    }
  }

  function createKeyboard() {
    keyboardEl.innerHTML = '';
    for (const rowKeys of KEYBOARD_ROWS) {
      const rowEl = document.createElement('div');
      rowEl.className = 'kb-row';
      for (const key of rowKeys) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'kb-key' + (key === 'ENTER' || key === 'BACK' ? ' wide' : '');
        btn.dataset.key = key;
        btn.textContent = key === 'BACK' ? '⌫' : key;
        btn.addEventListener('click', () => {
          btn.blur();
          handleVirtualKey(key);
        });
        rowEl.appendChild(btn);
      }
      keyboardEl.appendChild(rowEl);
    }
  }

  createGrid(myBoardEl);
  createGrid(oppBoardEl);
  createKeyboard();

  // --------------------------------------------------------------------------
  // View Switching
  // --------------------------------------------------------------------------
  function switchView(name) {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    Object.entries(views).forEach(([key, el]) => {
      const active = key === name;
      el.classList.toggle('active', active);
      el.inert = !active;
    });
    const inRoom = name !== 'home';
    btnLeaveRoom.classList.toggle('hidden', !inRoom);
    btnChatToggle.classList.toggle('hidden', !inRoom);
    if (!inRoom) {
      chatPanel.classList.add('hidden');
    }
  }

  // --------------------------------------------------------------------------
  // Animated Score Counter
  // --------------------------------------------------------------------------
  function animateScoreValue(el, prevVal, nextVal) {
    if (prevVal === null || prevVal === nextVal) {
      el.textContent = String(nextVal);
      return;
    }

    const diff = nextVal - prevVal;
    const flashClass = diff > 0 ? 'flash-up' : 'flash-down';
    el.classList.remove('flash-up', 'flash-down');
    void el.offsetWidth;
    el.classList.add(flashClass);

    const start = performance.now();
    const duration = 480;

    function tick(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = Math.round(prevVal + diff * eased);
      el.textContent = String(val);
      if (progress < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = String(nextVal);
        setTimeout(() => el.classList.remove(flashClass), 450);
      }
    }

    requestAnimationFrame(tick);
  }

  // --------------------------------------------------------------------------
  // Keyboard Color Priority
  // --------------------------------------------------------------------------
  const COLOR_PRIORITY = { grey: 1, yellow: 2, green: 3 };

  function updateKeyboardColors(guesses) {
    const keyMap = Object.create(null);
    for (const g of guesses) {
      for (let i = 0; i < WORD_LENGTH; i++) {
        const letter = g.word[i].toUpperCase();
        const color = g.colors[i];
        const prev = keyMap[letter];
        if (!prev || COLOR_PRIORITY[color] > COLOR_PRIORITY[prev]) {
          keyMap[letter] = color;
        }
      }
    }

    const keys = keyboardEl.querySelectorAll('.kb-key');
    keys.forEach((btn) => {
      const k = btn.dataset.key;
      btn.classList.remove('green', 'yellow', 'grey');
      if (keyMap[k]) {
        btn.classList.add(keyMap[k]);
      }
    });
  }

  // --------------------------------------------------------------------------
  // Board Rendering
  // --------------------------------------------------------------------------
  function clearTileAnimTimers() {
    while (tileAnimTimers.length > 0) {
      clearTimeout(tileAnimTimers.pop());
    }
  }

  function resetBoardsForNewRound() {
    clearTileAnimTimers();
    currentGuess = '';
    isSubmitting = false;
    revealedMyRows = 0;
    revealedOppRows = 0;

    myBoardEl.querySelectorAll('.board-row').forEach((row) => {
      row.classList.remove('shake');
      row.querySelectorAll('.tile').forEach((tile) => {
        tile.textContent = '';
        tile.className = 'tile';
        tile.style.animationDelay = '';
      });
    });

    oppBoardEl.querySelectorAll('.board-row').forEach((row) => {
      row.querySelectorAll('.tile').forEach((tile) => {
        tile.style.transition = 'none';
        tile.className = 'tile';
        tile.style.animationDelay = '';
        void tile.offsetWidth;
        tile.style.transition = '';
      });
    });

    updateKeyboardColors([]);
  }

  function renderActiveInputRow() {
    if (!gameState || !gameState.me || gameState.phase !== 'playing' || gameState.me.finished) {
      return;
    }
    const activeRowIdx = gameState.me.guesses.length;
    if (activeRowIdx >= MAX_GUESSES) return;

    const row = myBoardEl.children[activeRowIdx];
    for (let c = 0; c < WORD_LENGTH; c++) {
      const tile = row.children[c];
      const ch = currentGuess[c] || '';
      const wasEmpty = !tile.textContent;
      tile.textContent = ch.toUpperCase();
      tile.classList.toggle('filled', Boolean(ch));
      if (ch && wasEmpty) {
        tile.classList.remove('pop');
        void tile.offsetWidth;
        tile.classList.add('pop');
      }
    }
  }

  function renderMyBoard(me, animateNewRows) {
    const guesses = me.guesses || [];

    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = myBoardEl.children[r];
      const guess = guesses[r];

      if (guess) {
        const isNewRow = animateNewRows && r >= revealedMyRows;
        for (let c = 0; c < WORD_LENGTH; c++) {
          const tile = row.children[c];
          tile.textContent = guess.word[c].toUpperCase();

          if (isNewRow) {
            tile.className = 'tile filled flip';
            tile.style.animationDelay = `${c * 140}ms`;
            const color = guess.colors[c];
            tileAnimTimers.push(
              setTimeout(() => {
                tile.classList.add(color);
              }, c * 140 + 220)
            );
          } else {
            tile.className = `tile filled ${guess.colors[c]}`;
            tile.style.animationDelay = '';
          }
        }

        if (isNewRow && me.solved && r === guesses.length - 1) {
          const bounceStart = WORD_LENGTH * 140 + 360;
          tileAnimTimers.push(
            setTimeout(() => {
              for (let c = 0; c < WORD_LENGTH; c++) {
                const tile = row.children[c];
                tile.classList.remove('flip');
                tile.classList.add('bounce');
                tile.style.animationDelay = `${c * 75}ms`;
              }
            }, bounceStart)
          );
        }
      } else if (r === guesses.length && gameState.phase === 'playing' && !me.finished) {
        // Active input row
        for (let c = 0; c < WORD_LENGTH; c++) {
          const tile = row.children[c];
          const ch = currentGuess[c] || '';
          tile.textContent = ch.toUpperCase();
          tile.className = ch ? 'tile filled' : 'tile';
          tile.style.animationDelay = '';
        }
      } else {
        for (let c = 0; c < WORD_LENGTH; c++) {
          const tile = row.children[c];
          tile.textContent = '';
          tile.className = 'tile';
          tile.style.animationDelay = '';
        }
      }
    }

    if (animateNewRows && guesses.length > revealedMyRows) {
      const kbDelay = WORD_LENGTH * 140 + 240;
      const snapshot = guesses.slice();
      tileAnimTimers.push(setTimeout(() => updateKeyboardColors(snapshot), kbDelay));
    } else {
      updateKeyboardColors(guesses);
    }

    revealedMyRows = guesses.length;
  }

  function renderOpponentBoard(opponent, animateNewRows) {
    if (!opponent) {
      oppPanelTitle.textContent = 'Opponent';
      oppGuessBadge.textContent = '0 / 6';
      return;
    }

    oppPanelTitle.textContent = `${opponent.nickname}'s Board`;
    oppGuessBadge.textContent = `${opponent.guessesCount} / 6`;

    const rows = opponent.guessesColors || [];
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = oppBoardEl.children[r];
      const colors = rows[r];
      const isNew = animateNewRows && r >= revealedOppRows;

      for (let c = 0; c < WORD_LENGTH; c++) {
        const tile = row.children[c];
        if (colors) {
          tile.className = `tile ${colors[c]}` + (isNew ? ' flip-opp' : '');
          tile.style.animationDelay = isNew ? `${c * 70}ms` : '';
        } else {
          tile.className = 'tile';
          tile.style.animationDelay = '';
        }
      }
    }

    revealedOppRows = rows.length;
  }

  // --------------------------------------------------------------------------
  // Confetti Animation (Winner Celebration)
  // --------------------------------------------------------------------------
  function stopConfetti() {
    if (confettiAnimId) {
      cancelAnimationFrame(confettiAnimId);
      confettiAnimId = null;
    }
    const ctx = confettiCanvas.getContext('2d');
    ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  }

  function launchConfetti() {
    stopConfetti();
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;
    const ctx = confettiCanvas.getContext('2d');
    const colors = ['#538d4e', '#b59f3b', '#6aa964', '#f3f5f8', '#5cc8ff', '#ff7b7b'];
    const particles = Array.from({ length: 120 }, () => ({
      x: Math.random() * confettiCanvas.width,
      y: Math.random() * -confettiCanvas.height * 0.6,
      w: 7 + Math.random() * 6,
      h: 4 + Math.random() * 5,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.5 + Math.random() * 4.5,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      alpha: 1,
    }));

    const startTime = performance.now();

    function frame(now) {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);

      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        p.vy += 0.04;
        if (elapsed > 3200) {
          p.alpha = Math.max(0, p.alpha - 0.02);
        }
        if (p.alpha > 0 && p.y < confettiCanvas.height + 40) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      if (alive && elapsed < 5000) {
        confettiAnimId = requestAnimationFrame(frame);
      } else {
        stopConfetti();
      }
    }

    confettiAnimId = requestAnimationFrame(frame);
  }

  // --------------------------------------------------------------------------
  // Render Full Room State
  // --------------------------------------------------------------------------
  function renderLobby(state) {
    switchView('lobby');
    roundOverlay.classList.add('hidden');
    stopConfetti();

    lobbyRoomCode.textContent = state.roomCode;
    const inviteUrl = `${window.location.origin}/?room=${state.roomCode}`;
    inviteLinkInput.value = inviteUrl;

    const count = state.players.length;
    lobbyPlayerCount.textContent = `${count} / 2 Players`;

    const p1 = state.players[0] || null;
    const p2 = state.players[1] || null;

    if (p1) {
      slot1El.classList.add('joined');
      slot1Name.textContent = p1.nickname + (p1.id === state.me?.id ? ' (You)' : '');
      slot1Meta.textContent = p1.isHost ? 'Host' : 'Player';
      slot1Badge.textContent = p1.connected ? 'Joined' : 'Reconnecting';
      slot1Badge.className = 'status-badge' + (p1.connected ? '' : ' disconnected');
    }

    if (p2) {
      slot2El.classList.add('joined');
      slot2Name.textContent = p2.nickname + (p2.id === state.me?.id ? ' (You)' : '');
      slot2Meta.textContent = p2.isHost ? 'Host' : 'Player';
      slot2Badge.textContent = p2.connected ? 'Joined' : 'Reconnecting';
      slot2Badge.className = 'status-badge' + (p2.connected ? '' : ' disconnected');
    } else {
      slot2El.classList.remove('joined');
      slot2Name.textContent = 'Waiting for opponent...';
      slot2Meta.textContent = 'Share the invite link above';
      slot2Badge.textContent = 'Empty';
      slot2Badge.className = 'status-badge waiting';
    }

    const roundButtons = roundsOptions.querySelectorAll('.round-btn');
    roundButtons.forEach((btn) => {
      const val = Number(btn.dataset.rounds);
      btn.classList.toggle('active', val === state.totalRounds);
      btn.disabled = !state.isHost;
    });

    roundsHelper.textContent = state.isHost
      ? 'Select total rounds'
      : `Host selected ${state.totalRounds} rounds`;

    const bothReady = state.players.length === 2 && state.players.every((p) => p.connected);

    if (state.isHost) {
      btnStartGame.classList.remove('hidden');
      btnStartGame.disabled = !bothReady;
      lobbyWaitNote.textContent = bothReady
        ? 'Both players joined! Ready to start.'
        : 'Waiting for second player to join...';
    } else {
      btnStartGame.classList.add('hidden');
      lobbyWaitNote.textContent = bothReady
        ? 'Waiting for host to start the game...'
        : 'Waiting for players...';
    }
  }

  function renderCountdown(state) {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    const isFinalRound = state.currentRound >= state.totalRounds;
    const prefix = isFinalRound ? 'Final results in' : 'Next round in';

    const update = () => {
      if (!state.roundCountdownEndsAt) return;
      const secs = Math.max(0, Math.ceil((state.roundCountdownEndsAt - Date.now()) / 1000));
      roundCountdownText.textContent = `${prefix} ${secs}s...`;
    };

    update();
    countdownInterval = setInterval(update, 250);
  }

  function renderRoundOverlay(state) {
    roundOverlay.classList.remove('hidden');
    roundOverlayBadge.textContent = `Round ${state.currentRound} of ${state.totalRounds}`;

    revealWordTiles.innerHTML = '';
    const secret = (state.secretWord || '?????').toUpperCase();
    for (const ch of secret) {
      const tile = document.createElement('div');
      tile.className = 'reveal-tile green';
      tile.textContent = ch;
      revealWordTiles.appendChild(tile);
    }

    roundResultsList.innerHTML = '';
    const sorted = state.players.slice().sort((a, b) => b.score - a.score);
    for (const p of sorted) {
      const row = document.createElement('div');
      row.className = 'round-result-row';

      const isMe = p.id === state.me?.id;
      const guessLabel = p.solved
        ? `Solved in ${p.guessCount} ${p.guessCount === 1 ? 'guess' : 'guesses'}`
        : 'Failed (X / 6)';
      const deltaSign = p.roundDelta > 0 ? `+${p.roundDelta}` : String(p.roundDelta);
      const deltaClass = p.roundDelta >= 0 ? 'pos' : 'neg';

      row.innerHTML = `
        <div class="round-result-left">
          <strong>${escapeHtml(p.nickname)}${isMe ? ' (You)' : ''}</strong>
          <span class="muted small">${guessLabel}</span>
        </div>
        <div class="round-result-right">
          <span class="delta-badge ${deltaClass}">${deltaSign}</span>
          <span class="total-score-mini">${p.score}</span>
        </div>
      `;
      roundResultsList.appendChild(row);
    }

    if (state.isHost) {
      btnNextRound.classList.remove('hidden');
      btnNextRound.textContent =
        state.currentRound >= state.totalRounds ? 'See Final Results' : 'Next round';
    } else {
      btnNextRound.classList.add('hidden');
    }

    renderCountdown(state);
  }

  function renderGame(state) {
    switchView('game');
    stopConfetti();

    if (overlayDelayTimer) {
      clearTimeout(overlayDelayTimer);
      overlayDelayTimer = null;
    }

    const roundChanged = state.currentRound !== trackedRound;
    const restartedFromGameOver = trackedPhase === 'game_over' && state.phase === 'playing';
    const isInitialSync = trackedPhase === null;

    if (roundChanged || restartedFromGameOver) {
      resetBoardsForNewRound();
      trackedRound = state.currentRound;
    }

    const me = state.me;
    const opp = state.opponent;
    const meJustSubmitted = Boolean(
      me && !isInitialSync && !roundChanged && !restartedFromGameOver && me.guesses.length > revealedMyRows
    );

    if (meJustSubmitted) {
      currentGuess = '';
    }

    if (me) {
      scoreMyName.textContent = `${me.nickname} (You)`;
      myConnDot.className = 'conn-dot ' + (me.connected ? 'online' : 'offline');
      animateScoreValue(scoreMyValue, displayedMyScore, me.score);
      displayedMyScore = me.score;
      renderMyBoard(me, !isInitialSync && !roundChanged && !restartedFromGameOver);
    }

    if (opp) {
      scoreOppName.textContent = opp.nickname;
      oppConnDot.className = 'conn-dot ' + (opp.connected ? 'online' : 'offline');
      animateScoreValue(scoreOppValue, displayedOppScore, opp.score);
      displayedOppScore = opp.score;
      opponentStatusText.textContent = opp.statusText;
      renderOpponentBoard(opp, !isInitialSync && !roundChanged && !restartedFromGameOver);
    } else {
      scoreOppName.textContent = 'Opponent left';
      oppConnDot.className = 'conn-dot offline';
      opponentStatusText.textContent = 'Opponent disconnected';
    }

    roundIndicator.textContent = `Round ${state.currentRound} / ${state.totalRounds}`;

    if (state.phase === 'round_end') {
      if (meJustSubmitted) {
        overlayDelayTimer = setTimeout(() => {
          overlayDelayTimer = null;
          if (gameState && gameState.phase === 'round_end' && gameState.currentRound === state.currentRound) {
            renderRoundOverlay(gameState);
          }
        }, 900);
      } else {
        renderRoundOverlay(state);
      }
    } else {
      roundOverlay.classList.add('hidden');
      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
      }
    }
  }

  function renderGameOver(state) {
    switchView('gameover');
    roundOverlay.classList.add('hidden');
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }

    const players = state.players.slice().sort((a, b) => b.score - a.score);
    const me = state.me;
    const opp = state.opponent;

    let titleText = 'Game Over';
    let subtitleText = '';
    let shouldConfetti = false;

    if (state.endReason && state.endReason !== 'completed') {
      titleText = 'Match Ended Early';
      subtitleText = state.endReason;
      if (state.secretWord) {
        subtitleText += ` Secret word was ${state.secretWord.toUpperCase()}.`;
      }
      if (players.length === 1 && me && players[0].id === me.id) {
        shouldConfetti = true;
      }
    } else if (players.length >= 2) {
      if (players[0].score === players[1].score) {
        titleText = "It's a Tie!";
        subtitleText = `Both players finished with ${players[0].score} points.`;
        gameoverTrophy.textContent = '🤝';
        shouldConfetti = true;
      } else {
        const winner = players[0];
        const iWon = me && winner.id === me.id;
        titleText = iWon ? 'You Win!' : `${winner.nickname} Wins!`;
        subtitleText = `Final score after ${state.totalRounds} rounds`;
        gameoverTrophy.textContent = iWon ? '🏆' : '🥈';
        shouldConfetti = true;
      }
    }

    gameoverTitle.textContent = titleText;
    gameoverSubtitle.textContent = subtitleText;

    gameoverScores.innerHTML = '';
    const topScore = players.length > 0 ? players[0].score : 0;
    for (const p of players) {
      const isWinner = players.length >= 2
        ? p.score === topScore && players[0].score !== players[1].score
        : true;
      const isMe = me && p.id === me.id;
      const row = document.createElement('div');
      row.className = 'gameover-row' + (isWinner ? ' winner' : '');
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(p.nickname)}${isMe ? ' (You)' : ''}</strong>
          ${isWinner ? '<span class="pill-badge" style="margin-left:8px;">Winner</span>' : ''}
        </div>
        <strong style="font-size:1.3rem;">${p.score} pts</strong>
      `;
      gameoverScores.appendChild(row);
    }

    const canRematch = Boolean(opp && opp.connected);
    btnRematch.disabled = !canRematch;
    btnRematch.textContent = canRematch ? 'Rematch' : 'Opponent Left';

    if (shouldConfetti && trackedPhase !== 'game_over') {
      launchConfetti();
    }
  }

  function renderState(state) {
    gameState = state;

    if (Array.isArray(state.messages)) {
      syncChatMessages(state.messages);
    }

    if (state.phase === 'lobby') {
      trackedRound = 0;
      displayedMyScore = 0;
      displayedOppScore = 0;
      renderLobby(state);
    } else if (state.phase === 'playing' || state.phase === 'round_end') {
      renderGame(state);
    } else if (state.phase === 'game_over') {
      renderGameOver(state);
    }

    trackedPhase = state.phase;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --------------------------------------------------------------------------
  // Socket.IO Connection & Events
  // --------------------------------------------------------------------------
  const socket = io();

  socket.on('connect', () => {
    socket.emit(
      'reconnect_session',
      { playerId, tabSessionId, targetRoomCode: inviteRoomCode },
      (res) => {
        if (!res) return;
        if (res.status === 'active_in_other_tab') {
          // Another open tab in the same browser holds the localStorage playerId.
          // Generate a tab-specific playerId so two-tab play works seamlessly.
          playerId = generateId();
          sessionStorage.setItem('wordle_player_id', playerId);
          return;
        }
        if (res.ok && res.state) {
          renderState(res.state);
        }
      }
    );
  });

  socket.on('room_state', (state) => {
    renderState(state);
  });

  socket.on('toast', ({ type, message }) => {
    if (message) showToast(message, type || 'info');
  });

  socket.on('chat_message', (msg) => {
    if (!msg) return;
    if (!chatMessages.some((m) => m.id === msg.id)) {
      chatMessages.push(msg);
      renderChatMessages();
    }
    const panelClosed = chatPanel.classList.contains('hidden');
    if (panelClosed && msg.senderId !== playerId) {
      chatUnreadCount += 1;
      updateChatBadge();
      showToast(`${msg.senderName}: ${msg.text}`, 'info', 2600);
    }
  });

  socket.on('disconnect', () => {
    if (gameState) {
      showToast('Connection lost. Reconnecting...', 'warning');
    }
  });

  // --------------------------------------------------------------------------
  // Home Actions
  // --------------------------------------------------------------------------
  function getValidatedNickname() {
    const name = inputNickname.value.trim();
    if (!name) {
      showHomeError('Please enter a nickname first.');
      inputNickname.focus();
      return null;
    }
    sessionStorage.setItem('wordle_nickname', name);
    showHomeError('');
    return name;
  }

  function joinRoomByCode(code) {
    if (gameState || !views.home.classList.contains('active')) return;
    const nickname = getValidatedNickname();
    if (!nickname) return;

    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) {
      showHomeError('Please enter a 5-character room code.');
      inputRoomCode.focus();
      return;
    }

    socket.emit(
      'join_room',
      { playerId, tabSessionId, nickname, roomCode: cleanCode },
      (res) => {
        if (!res || !res.ok) {
          const errMsg = (res && res.error) || 'Could not join room.';
          showHomeError(errMsg);
          showToast(errMsg, 'error');
          return;
        }
        showHomeError('');
        renderState(res.state);
      }
    );
  }

  homeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (gameState || !views.home.classList.contains('active')) return;
    if (inviteRoomCode) {
      joinRoomByCode(inviteRoomCode);
      return;
    }

    const nickname = getValidatedNickname();
    if (!nickname) return;

    socket.emit('create_room', { playerId, tabSessionId, nickname }, (res) => {
      if (!res || !res.ok) {
        const errMsg = (res && res.error) || 'Could not create room.';
        showHomeError(errMsg);
        showToast(errMsg, 'error');
        return;
      }
      showHomeError('');
      renderState(res.state);
    });
  });

  btnJoinCode.addEventListener('click', () => {
    joinRoomByCode(inputRoomCode.value);
  });

  inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      joinRoomByCode(inputRoomCode.value);
    }
  });

  // --------------------------------------------------------------------------
  // Lobby Actions
  // --------------------------------------------------------------------------
  btnCopyLink.addEventListener('click', async () => {
    const text = inviteLinkInput.value;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Invite link copied!', 'success');
    } catch {
      inviteLinkInput.select();
      document.execCommand('copy');
      showToast('Invite link copied!', 'success');
    }
  });

  btnShareLink.addEventListener('click', async () => {
    if (!navigator.share || !gameState) return;
    try {
      await navigator.share({
        title: 'Wordle Duel — 1v1',
        text: `Join my 1v1 Wordle Duel room (${gameState.roomCode})!`,
        url: inviteLinkInput.value,
      });
    } catch {
      // User cancelled native share sheet
    }
  });

  roundsOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('.round-btn');
    if (!btn || !gameState || !gameState.isHost) return;
    const rounds = Number(btn.dataset.rounds);
    socket.emit('set_rounds', { rounds }, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 'error');
    });
  });

  btnStartGame.addEventListener('click', () => {
    btnStartGame.blur();
    socket.emit('start_game', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 'error');
    });
  });

  // --------------------------------------------------------------------------
  // Gameplay Input (Physical + On-Screen Keyboard)
  // --------------------------------------------------------------------------
  function shakeActiveRow() {
    if (!gameState || !gameState.me) return;
    const rowIdx = gameState.me.guesses.length;
    const row = myBoardEl.children[rowIdx];
    if (!row) return;
    row.classList.remove('shake');
    void row.offsetWidth;
    row.classList.add('shake');
  }

  function submitCurrentGuess() {
    if (!gameState || gameState.phase !== 'playing' || !gameState.me || gameState.me.finished) {
      return;
    }
    if (isSubmitting) return;

    if (currentGuess.length < WORD_LENGTH) {
      shakeActiveRow();
      showToast('Not enough letters', 'error', 1800);
      return;
    }

    const rowIndex = gameState.me.guesses.length;
    const guessToSubmit = currentGuess.toLowerCase();
    isSubmitting = true;

    socket.emit('submit_guess', { guess: guessToSubmit, rowIndex }, (res) => {
      isSubmitting = false;
      if (!res) return;
      if (res.ignored) return;

      if (!res.ok) {
        if (res.invalid) {
          shakeActiveRow();
          showToast(res.error || 'No such word', 'error', 2000);
        } else if (res.error) {
          showToast(res.error, 'error');
        }
        return;
      }

      currentGuess = '';
      renderActiveInputRow();
    });
  }

  function handleVirtualKey(key) {
    if (!gameState || gameState.phase !== 'playing' || !gameState.me || gameState.me.finished) {
      return;
    }
    if (isSubmitting) return;

    if (key === 'ENTER') {
      submitCurrentGuess();
    } else if (key === 'BACK') {
      if (currentGuess.length > 0) {
        currentGuess = currentGuess.slice(0, -1);
        renderActiveInputRow();
      }
    } else if (/^[A-Z]$/.test(key)) {
      if (currentGuess.length < WORD_LENGTH) {
        currentGuess += key;
        renderActiveInputRow();
      }
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!rulesOverlay.classList.contains('hidden')) {
      if (e.key === 'Escape') rulesOverlay.classList.add('hidden');
      return;
    }

    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
      if (e.key === 'Escape' && document.activeElement === chatInput) {
        chatInput.blur();
        chatPanel.classList.add('hidden');
      }
      return;
    }

    if (e.key === 'Escape' && !chatPanel.classList.contains('hidden')) {
      chatPanel.classList.add('hidden');
      return;
    }

    if (!gameState || gameState.phase !== 'playing') return;

    if (e.key === 'Enter') {
      e.preventDefault();
      handleVirtualKey('ENTER');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleVirtualKey('BACK');
    } else if (/^[a-zA-Z]$/.test(e.key)) {
      handleVirtualKey(e.key.toUpperCase());
    }
  });

  // --------------------------------------------------------------------------
  // Round Advance, Rematch & Leave Room
  // --------------------------------------------------------------------------
  btnNextRound.addEventListener('click', () => {
    btnNextRound.blur();
    socket.emit('next_round', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 'error');
    });
  });

  btnRematch.addEventListener('click', () => {
    btnRematch.blur();
    socket.emit('rematch', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 'error');
    });
  });

  function leaveToHome() {
    clearTileAnimTimers();
    socket.emit('leave_room', {});
    gameState = null;
    trackedPhase = null;
    trackedRound = 0;
    displayedMyScore = null;
    displayedOppScore = null;
    if (overlayDelayTimer) {
      clearTimeout(overlayDelayTimer);
      overlayDelayTimer = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    roundOverlay.classList.add('hidden');
    stopConfetti();
    chatMessages = [];
    chatUnreadCount = 0;
    updateChatBadge();
    renderChatMessages();
    setInviteMode(null);
    switchView('home');
  }

  // --------------------------------------------------------------------------
  // In-Game Chat
  // --------------------------------------------------------------------------
  function updateChatBadge() {
    if (chatUnreadCount > 0) {
      chatUnreadBadge.textContent = chatUnreadCount > 9 ? '9+' : String(chatUnreadCount);
      chatUnreadBadge.classList.remove('hidden');
    } else {
      chatUnreadBadge.classList.add('hidden');
    }
  }

  function renderChatMessages() {
    if (chatMessages.length === 0) {
      chatMessagesEl.innerHTML = '<div class="chat-empty muted small">No messages yet. Say hi!</div>';
      return;
    }

    chatMessagesEl.innerHTML = '';
    for (const msg of chatMessages) {
      const item = document.createElement('div');
      const isMine = msg.senderId === playerId;
      item.className = 'chat-msg' + (isMine ? ' mine' : '');
      const senderLabel = isMine ? 'You' : msg.senderName;
      item.innerHTML = `
        <div class="chat-msg-meta">${escapeHtml(senderLabel)}</div>
        <div>${escapeHtml(msg.text)}</div>
      `;
      chatMessagesEl.appendChild(item);
    }
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function syncChatMessages(serverMessages) {
    const existingIds = new Set(chatMessages.map((m) => m.id));
    let changed = false;
    for (const m of serverMessages) {
      if (!existingIds.has(m.id)) {
        chatMessages.push(m);
        changed = true;
      }
    }
    if (changed || chatMessages.length === 0) {
      renderChatMessages();
    }
  }

  function sendChatMessage(text) {
    const clean = String(text || '').trim();
    if (!clean || !gameState) return;
    socket.emit('send_chat', { text: clean }, (res) => {
      if (res && !res.ok && res.error) {
        showToast(res.error, 'error', 1800);
      }
    });
  }

  btnChatToggle.addEventListener('click', () => {
    btnChatToggle.blur();
    const willOpen = chatPanel.classList.contains('hidden');
    chatPanel.classList.toggle('hidden', !willOpen);
    if (willOpen) {
      chatUnreadCount = 0;
      updateChatBadge();
      renderChatMessages();
      if (window.innerWidth > 720) {
        chatInput.focus();
      }
    }
  });

  btnChatClose.addEventListener('click', () => {
    btnChatClose.blur();
    chatPanel.classList.add('hidden');
  });

  chatQuickRow.addEventListener('click', (e) => {
    const chip = e.target.closest('.quick-chip');
    if (!chip) return;
    chip.blur();
    sendChatMessage(chip.dataset.msg || '');
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = '';
    sendChatMessage(text);
  });

  btnLeaveRoom.addEventListener('click', leaveToHome);
  btnGameoverHome.addEventListener('click', leaveToHome);

  switchView('home');
})();
