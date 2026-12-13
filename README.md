# Wordle Duel — Real-Time 1v1 Multiplayer Wordle

A real-time 1v1 multiplayer Wordle game built with **Node.js**, **Express**, **Socket.IO**, and vanilla **HTML/CSS/JS**. The server is authoritative—secret words are never sent to clients until a round finishes, and guess colouring/scoring are computed server-side.

## Features

- **Real-time 1v1 rooms** with 5-character room codes and shareable invite links (`/?room=ABCDE`)
- **Authoritative server** with 2,315 curated answer words (`data/answers.json`) and 4,895 meaningful valid guesses (`data/valid.json`)
- **In-game chat** with live message drawer, unread badge, and quick-reply chips
- **Accurate duplicate-letter colouring** (greens matched first, then yellows up to remaining letter counts, then grey)
- **Live opponent progress board** showing only tile colours (no letters) and live guess status
- **Scoring system** (configurable in `CONFIG.SCORING` at the top of `server.js`):
  - Guess 1: `+100`, Guess 2: `+80`, Guess 3: `+60`, Guess 4: `+40`, Guess 5: `+20`, Guess 6: `+10`, Failed: `-30`
- **Session persistence** via `localStorage` so refreshes reconnect automatically, plus a 60-second disconnect grace period
- **Dark & light theme toggle**, responsive mobile layout, tile animations, animated score counters, and winner confetti

---

## Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the server:
   ```bash
   npm start
   ```
3. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Testing with Two Browser Tabs

1. Open [http://localhost:3000](http://localhost:3000) in **Tab 1**.
2. Enter a nickname (e.g., `Player 1`) and click **Create Room**.
3. Click **Copy invite link** in the lobby.
4. Open a second browser tab (**Tab 2**) and paste the copied invite link (e.g., `http://localhost:3000/?room=ABCDE`).
5. Enter a second nickname (e.g., `Player 2`) and click **Join Room**.
   *(The app automatically detects active sessions in other tabs of the same browser so both tabs can play independently.)*
6. In **Tab 1** (Host), pick the number of rounds (`3`, `5`, `10`, or `15`) and click **Start Game**.
7. Play simultaneously in both tabs! Check `/health` at [http://localhost:3000/health](http://localhost:3000/health) to inspect server uptime and active room count.

---

## Deploy to Render

1. Push this repository to **GitHub** (or GitLab / Bitbucket).
2. Log in to [Render](https://render.com) and click **New + → Web Service**.
3. Connect your repository.
4. Configure the service settings:
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`
5. Choose an instance type (Free or Starter) and click **Create Web Service**.
6. Once deployed, open the `https://<your-app>.onrender.com` URL and share invite links with a friend!

*(Note: The server listens on `process.env.PORT || 3000`, which Render provides automatically.)*
