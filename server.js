require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials, ChannelType } = require('discord.js');
const axios = require('axios');
const path = require('path');

const app = express();
app.use(express.json()); // ВАЖНО: для парсинга JSON в запросах магазина
app.use(express.static(path.join(__dirname))); // Раздача HTML/CSS файлов

const PORT = process.env.PORT || 3000; // Railway обычно использует 3000 или динамический PORT

// Подключение к Discord
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, GatewayIntentBits.GuildVoiceStates
  ],
  partials: [Partials.GuildMember, Partials.User]
});

// === БАЗА ДАННЫХ (В ПАМЯТИ) ===
const db = {
  users: {}, // { discordId: { coins: 100, lastBonus: 0, roles: [], username: '' } }
  shop: [
    { id: 'vampire', name: '🧛 Вампир', price: 100, roleId: 'ВСТАВЬ_ID_РОЛИ_1' },
    { id: 'dark_lord', name: '🖤 Повелитель тьмы', price: 500, roleId: 'ВСТАВЬ_ID_РОЛИ_2' },
    { id: 'blood_moon', name: '🌑 Кровавая луна', price: 1000, roleId: 'ВСТАВЬ_ID_РОЛИ_3' }
  ]
};

// Статистика для сайта
let stats = { online: 0, total: 0, visibleChannels: 0, messages: 0, voiceHours: 0, monthMessages: 0, newMembers: 0, topChannel: '—', updatedAt: 0 };
let channelMessageCounts = {};
let voiceJoinTimes = new Map();

// === АВТОРИЗАЦИЯ DISCORD ===
app.get('/api/auth/login', (req, res) => {
  if (!process.env.CLIENT_ID || !process.env.BASE_URL) {
    return res.send('Ошибка: В Railway не заданы переменные CLIENT_ID или BASE_URL');
  }
  const url = `https://discord.com/api/oauth2/authorize?client_id=${process.env.CLIENT_ID}&redirect_uri=${encodeURIComponent(process.env.BASE_URL + '/api/auth/callback')}&response_type=code&scope=identify`;
  res.redirect(url);
});

app.get('/api/auth/callback', async (req, res) => {
  const code = req.query.code;
  if (!code) return res.redirect('/');

  try {
    // 1. Меняем код на токен
    const tokenRes = await axios.post('https://discord.com/api/oauth2/token', new URLSearchParams({
      client_id: process.env.CLIENT_ID,
      client_secret: process.env.CLIENT_SECRET,
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: process.env.BASE_URL + '/api/auth/callback'
    }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });

    // 2. Получаем данные пользователя
    const userRes = await axios.get('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenRes.data.access_token}` }
    });

    const user = userRes.data;
    
    // 3. Создаем пользователя в базе, если его нет
    if (!db.users[user.id]) {
      db.users[user.id] = { coins: 100, lastBonus: 0, roles: [], username: user.username };
    }

    // 4. Возвращаем на главную с ID
    res.redirect(`/?userId=${user.id}`);
  } catch (err) {
    console.error('❌ ОШИБКА АВТОРИЗАЦИИ:', err.response ? err.response.data : err.message);
    res.redirect('/?error=auth');
  }
});

// === API МАГАЗИНА ===
app.get('/api/shop', (req, res) => res.json(db.shop));

app.get('/api/user/:id', (req, res) => {
  const user = db.users[req.params.id];
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  res.json(user);
});

app.post('/api/bonus/:id', (req, res) => {
  const user = db.users[req.params.id];
  if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
  
  const now = Date.now();
  if (now - user.lastBonus < 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: 'Бонус уже собран сегодня' });
  }
  
  user.coins += 10;
  user.lastBonus = now;
  res.json({ success: true, coins: user.coins });
});

app.post('/api/buy/:id', async (req, res) => {
  const { itemId } = req.body;
  const user = db.users[req.params.id];
  const item = db.shop.find(i => i.id === itemId);

  if (!user || !item) return res.status(404).json({ error: 'Не найдено' });
  if (user.coins < item.price) return res.status(400).json({ error: 'Недостаточно монет' });
  if (user.roles.includes(item.roleId)) return res.status(400).json({ error: 'Уже куплено' });

  try {
    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    const member = await guild.members.fetch(req.params.id);
    await member.roles.add(item.roleId);

    user.coins -= item.price;
    user.roles.push(item.roleId);
    res.json({ success: true, coins: user.coins });
  } catch (err) {
    console.error('Ошибка выдачи роли:', err);
    res.status(500).json({ error: 'Ошибка выдачи роли (проверь права бота)' });
  }
});

// === СОБЫТИЯ БОТА ===
client.once('ready', async () => {
  console.log(`✅ Бот в сети: ${client.user.tag}`);
  await updateStats();
  setInterval(updateStats, 60000);
});

client.on('messageCreate', message => {
  if (message.author.bot || !message.guild) return;
  stats.messages++;
  stats.monthMessages++;
  let ch = message.channel.name || 'unknown';
  channelMessageCounts[ch] = (channelMessageCounts[ch] || 0) + 1;
  let max = 0, top = '—';
  for (const [n, c] of Object.entries(channelMessageCounts)) {
    if (c > max) { max = c; top = '#' + n; }
  }
  stats.topChannel = top;
});

client.on('voiceStateUpdate', (o, n) => {
  if (!o.channelId && n.channelId) voiceJoinTimes.set(n.id, Date.now());
  else if (o.channelId && !n.channelId) {
    const t = voiceJoinTimes.get(n.id);
    if (t) {
      stats.voiceHours = Math.round((stats.voiceHours + (Date.now() - t) / 3600000) * 10) / 10;
      voiceJoinTimes.delete(n.id);
    }
  }
});

client.on('guildMemberAdd', m => {
  if (m.guild.id === process.env.GUILD_ID) stats.newMembers = (stats.newMembers || 0) + 1;
});

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await guild.members.fetch();
    const visible = guild.channels.cache.filter(c => 
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildVoice) && c.viewable
    ).size;
    
    stats.total = guild.memberCount;
    stats.online = guild.presences.cache.filter(p => ['online','idle','dnd'].includes(p.status)).size;
    stats.visibleChannels = visible;
    stats.updatedAt = Date.now();
  } catch(e) { console.error('Ошибка обновления статистики:', e.message); }
}

app.get('/api/stats', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.json(stats);
});

// Запуск сервера
app.listen(PORT, '0.0.0.0', () => console.log(`🌐 Сайт доступен на порту: ${PORT}`));
client.login(process.env.DISCORD_TOKEN);
