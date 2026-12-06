require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials, ChannelType } = require('discord.js');
const path = require('path');
const axios = require('axios'); // Понадобится для запросов к Discord API

const app = express();
const PORT = process.env.PORT || 8080;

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
  users: {}, // { discordId: { coins: 100, lastBonus: 0, roles: [] } }
  shop: [
    { id: 'vampire', name: '🧛 Вампир', price: 100, roleId: 'ID_РОЛИ_ВАМПИР' },
    { id: 'dark_lord', name: '🖤 Повелитель тьмы', price: 500, roleId: 'ID_РОЛИ_ПОВЕЛИТЕЛЬ' },
    { id: 'blood_moon', name: '🌑 Кровавая луна', price: 1000, roleId: 'ID_РОЛИ_ЛУНА' }
  ]
};

let stats = { online: 0, total: 0, visibleChannels: 0, messages: 0, voiceHours: 0, monthMessages: 0, newMembers: 0, topChannel: '—', updatedAt: 0 };
let channelMessageCounts = {};
let voiceJoinTimes = new Map();

// === АВТОРИЗАЦИЯ DISCORD ===
app.get('/api/auth/login', (req, res) => {
  const url = `https://discord.com/api/oauth2/authorize?client_id=${process.env.CLIENT_ID}&redirect_uri=${encodeURIComponent(process.env.BASE_URL + '/api/auth/callback')}&response_type=code&scope=identify`;
  res.redirect(url);
});

app.get('/api/auth/callback', async (req, res) => {
  const code = req.query.code;
  if (!code) return res.redirect('/');

  try {
    // Меняем код на токен
    const tokenRes = await axios.post('https://discord.com/api/oauth2/token', new URLSearchParams({
      client_id: process.env.CLIENT_ID,
      client_secret: process.env.CLIENT_SECRET,
      grant_type: 'authorization_code',
      code: code,
      redirect_uri: process.env.BASE_URL + '/api/auth/callback'
    }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });

    // Получаем данные пользователя
    const userRes = await axios.get('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${tokenRes.data.access_token}` }
    });

    const user = userRes.data;
    
    // Создаем пользователя в базе, если его нет
    if (!db.users[user.id]) {
      db.users[user.id] = { coins: 100, lastBonus: 0, roles: [], username: user.username };
    }

    // Возвращаем на главную страницу, передавая ID в ссылке
    res.redirect(`/?userId=${user.id}`);
  } catch (err) {
    console.error('Auth Error:', err);
    res.redirect('/');
  }
});

// === API МАГАЗИНА ===
app.get('/api/shop', (req, res) => res.json(db.shop));

app.get('/api/user/:id', (req, res) => {
  const user = db.users[req.params.id] || { coins: 0, roles: [] };
  res.json(user);
});

app.post('/api/bonus/:id', (req, res) => {
  const user = db.users[req.params.id];
  if (!user) return res.status(404).json({ error: 'User not found' });
  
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
    // Выдаем роль в Discord
    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    const member = await guild.members.fetch(req.params.id);
    await member.roles.add(item.roleId);

    user.coins -= item.price;
    user.roles.push(item.roleId);
    res.json({ success: true, coins: user.coins });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка выдачи роли' });
  }
});

// === ОСТАЛЬНОЙ КОД (СТАТИСТИКА И БОТ) ===
client.once('ready', async () => { console.log(`✅ Бот в сети: ${client.user.tag}`); await updateStats(); setInterval(updateStats, 60000); });
client.on('messageCreate', message => { if (message.author.bot || !message.guild) return; stats.messages++; monthsMessages++; let ch = message.channel.name; channelMessageCounts[ch] = (channelMessageCounts[ch] || 0) + 1; let max=0, top='—'; for(const[n,c] of Object.entries(channelMessageCounts)){ if(c>max){max=c;top='#'+n;} } stats.topChannel=top; });
client.on('voiceStateUpdate', (o,n) => { if(!o.channelId && n.channelId) voiceJoinTimes.set(n.id,Date.now()); else if(o.channelId && !n.channelId){ const t=voiceJoinTimes.get(n.id); if(t){ stats.voiceHours=Math.round((stats.voiceHours+(Date.now()-t)/3600000)*10)/10; voiceJoinTimes.delete(n.id); } } });
client.on('guildMemberAdd', m => { if(m.guild.id===process.env.GUILD_ID){ stats.newMembers=(stats.newMembers||0)+1; } });

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await guild.members.fetch();
    const visible = guild.channels.cache.filter(c => (c.type === ChannelType.GuildText || c.type === ChannelType.GuildVoice) && c.viewable).size;
    stats.total = guild.memberCount; stats.online = guild.presences.cache.filter(p => ['online','idle','dnd'].includes(p.status)).size;
    stats.visibleChannels = visible; stats.updatedAt = Date.now();
  } catch(e){}
}

app.get('/api/stats', (req, res) => { res.set('Access-Control-Allow-Origin','*'); res.json(stats); });
app.use(express.static(path.join(__dirname)));
app.use(express.json());

app.listen(PORT, () => console.log(`🌐 Порт: ${PORT}`));
if (!process.env.DISCORD_TOKEN) {
  console.warn('DISCORD_TOKEN не задан: Discord-бот отключён, сайт работает.');
} else {
  client.login(process.env.DISCORD_TOKEN).catch(err => {
    console.error('Ошибка входа в Discord:', err.message);
  });
}
