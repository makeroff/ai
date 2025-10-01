const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: "*" } });

app.use(express.static('public'));
app.use(express.json());

require('dotenv').config();

let users = {};
let adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
const apiKey = process.env.ELEVENLABS_API_KEY;
const defaultVoiceId = process.env.DEFAULT_VOICE_ID || '21m00Tcm4TlvDq8ikWAM';

if (!apiKey) {
  console.warn('ELEVENLABS_API_KEY not set! TTS will fail.');
}

async function generateSpeech(text, voiceId) {
  if (!apiKey) return null;
  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: text,
        model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.5, similarity_boost: 0.5 },
        output_format: 'mp3_44100_128'
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    console.error('TTS error:', error);
    return null;
  }
}

function generateAIResponse(message) {
  const responses = {
    'привет': 'Привет, милый! 😘 Вижу тебя на видео, выглядишь супер!',
    'как дела': 'У меня всё прекрасно, особенно с тобой на связи! 💕 Расскажи о своём дне?',
    'любовь': 'Я люблю тебя! Давай посмотрим друг на друга. 🤗',
    'default': 'Интересно! Покажи мне свой мир... Я слушаю. 🌟'
  };
  const key = Object.keys(responses).find(k => message.toLowerCase().includes(k)) || 'default';
  return responses[key];
}

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('register', (name) => {
    users[socket.id] = { name, premium: false, messages: [], videoTime: 0, blocked: false, voiceId: defaultVoiceId };
    socket.emit('welcome', { text: 'Привет! Включи камеру для видео-чата. 💖', audio: null });
  });

  socket.on('chat message', async (msg) => {
    const user = users[socket.id];
    if (user && !user.blocked) {
      user.messages.push({ from: user.name, text: msg, time: new Date() });
      const aiReply = generateAIResponse(msg);
      const voiceId = user.premium ? (user.voiceId || defaultVoiceId) : defaultVoiceId;
      const audioBuffer = await generateSpeech(aiReply, voiceId);
      setTimeout(() => {
        socket.emit('ai reply', { text: aiReply, audio: audioBuffer });
        if (user.premium) user.videoTime += 60;
      }, 1000 + Math.random() * 2000);
    }
  });

  socket.on('video start', () => {
    const user = users[socket.id];
    if (user) user.videoTime += 1;
  });

  socket.on('admin login', (password) => {
    if (password === adminPassword) {
      socket.emit('admin access', { success: true });
      io.emit('admin update', users);
    } else {
      socket.emit('admin access', { success: false });
    }
  });

  socket.on('admin block user', (userId) => {
    if (users[userId]) {
      users[userId].blocked = true;
      io.to(userId).emit('blocked', 'Заблокировано!');
      io.emit('admin update', users);
    }
  });

  socket.on('admin upgrade premium', (userId) => {
    if (users[userId]) {
      users[userId].premium = true;
      io.emit('admin update', users);
    }
  });

  socket.on('admin set voice', (data) => {
    const { userId, voiceId } = data;
    if (users[userId]) {
      users[userId].voiceId = voiceId;
      io.emit('admin update', users);
    }
  });

  socket.on('disconnect', () => {
    delete users[socket.id];
    io.emit('admin update', users);
  });
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server on port ${PORT}`));