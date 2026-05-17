const express = require('express');
const { WebSocketServer } = require('ws');
const http = require('http');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, 'public')));
app.use('/img', express.static(path.join(__dirname, 'img')));
app.use(express.json());

// بيانات الدخول — عيّنها في متغيرات البيئة على Railway
const USERS = {};
(process.env.DRAW_USERS || 'admin:admin123,director:draw2024')
  .split(',')
  .forEach(pair => {
    const [u, p] = pair.split(':');
    if (u && p) USERS[u.trim()] = p.trim();
  });

const sessions = new Map();

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (USERS[username] === password) {
    const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessions.set(token, { username, createdAt: Date.now() });
    res.json({ success: true, token, username });
  } else {
    res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }
});

app.get('/api/verify', (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (token && sessions.has(token)) {
    res.json({ valid: true });
  } else {
    res.status(401).json({ valid: false });
  }
});

// حالة اللعبة
let gameState = {
  phase: 'idle',       // idle | drawing | winner
  currentDigits: [],
  winner: null,
  settings: {
    digits: 4,
    duration: 20,
    template: 'neon-vegas',
    direction: 'landscape',
    background: 'transparent',
    digitWidth: 120,
    digitHeight: 180,
    topText: '',
    bottomText: '',
    showProgress: true,
    easing: true,
  },
  history: []
};

function broadcastAll(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(ws => {
    if (ws.readyState === 1) ws.send(msg);
  });
}

function broadcastToBroadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(ws => {
    if (ws.readyState === 1 && ws.clientType === 'broadcast') ws.send(msg);
  });
}

wss.on('connection', (ws) => {
  ws.clientType = 'unknown';
  ws.isAlive = true;

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      case 'identify':
        ws.clientType = msg.role;
        // أرسل الحالة الحالية لشاشة البث عند الاتصال
        if (msg.role === 'broadcast') {
          ws.send(JSON.stringify({ type: 'state', state: gameState }));
        }
        break;

      case 'update_settings':
        gameState.settings = { ...gameState.settings, ...msg.settings };
        broadcastToBroadcast({ type: 'settings_updated', settings: gameState.settings });
        break;

      case 'start_draw':
        gameState.phase = 'drawing';
        gameState.winner = null;
        if (msg.settings) {
          gameState.settings = { ...gameState.settings, ...msg.settings };
        }
        broadcastAll({ type: 'start_draw', settings: gameState.settings });
        break;

      case 'set_winner':
        gameState.phase = 'winner';
        gameState.winner = msg.winner;
        gameState.history.unshift({
          id: gameState.history.length + 1,
          winner: msg.winner,
          timestamp: new Date().toLocaleString('ar-SA'),
          settings: { ...gameState.settings }
        });
        broadcastAll({ type: 'winner', winner: msg.winner });
        break;

      case 'reset':
        gameState.phase = 'idle';
        gameState.winner = null;
        gameState.currentDigits = [];
        broadcastAll({ type: 'reset' });
        break;

      case 'get_history':
        ws.send(JSON.stringify({ type: 'history', history: gameState.history }));
        break;

      case 'clear_history':
        gameState.history = [];
        ws.send(JSON.stringify({ type: 'history', history: [] }));
        break;
    }
  });

  ws.on('close', () => {});
  ws.on('error', () => {});
});

// فحص اتصالات WS كل 30 ثانية
setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) { ws.terminate(); return; }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('\n===========================================');
  console.log('  نظام سحب الأرقام — يعمل الآن');
  console.log('===========================================');
  console.log(`  صفحة الدخول:    http://localhost:${PORT}`);
  console.log(`  لوحة التحكم:   http://localhost:${PORT}/control.html`);
  console.log(`  شاشة البث:     http://localhost:${PORT}/broadcast.html`);
  console.log('===========================================\n');
});
