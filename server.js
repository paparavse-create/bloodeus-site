require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences
  ],
  partials: [Partials.GuildMember, Partials.User]
});

// Хранилище актуальной статистики
const stats = { online: 0, total: 0, updatedAt: 0 };

client.once('ready', async () => {
  console.log(`✅ Бот запущен как ${client.user.tag}`);
  await updateStats();
  // Обновляем каждые 60 секунд, чтобы не спамить API
  setInterval(updateStats, 60_000);
});

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await guild.members.fetch(); // подгружаем всех участников
    const total = guild.memberCount;
    const online = guild.presences.cache.filter(p =>
      ['online', 'idle', 'dnd'].includes(p.status)
    ).size;
    stats.online = online;
    stats.total = total;
    stats.updatedAt = Date.now();
    console.log(`📊 Обновлено: ${online}/${total}`);
  } catch (err) {
    console.error('Ошибка обновления статистики:', err.message);
  }
}

// API-эндпоинт для сайта
app.get('/api/stats', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.json(stats);
});

// Раздаём статику (наш сайт)
app.use(express.static(path.join(__dirname)));

app.listen(PORT, () => {
  console.log(`🌐 Сайт: http://localhost:${PORT}`);
});

if (!process.env.DISCORD_TOKEN || !process.env.GUILD_ID) {
  console.warn('DISCORD_TOKEN или GUILD_ID не заданы: статистика Discord отключена, сайт работает.');
} else {
  client.login(process.env.DISCORD_TOKEN).catch(err => {
    console.error('Ошибка входа в Discord:', err.message);
  });
}