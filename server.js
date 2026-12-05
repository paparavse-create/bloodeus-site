require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080; // Railway использует 8080

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages,     // Для чтения сообщений
    GatewayIntentBits.MessageContent,    // Для чтения текста сообщений
    GatewayIntentBits.GuildVoiceStates   // Для голосовых каналов
  ],
  partials: [Partials.GuildMember, Partials.User]
});

// Переменные для статистики
let stats = { 
  online: 0, total: 0, channels: 0, messages: 0, 
  voiceHours: 0, monthMessages: 0, updatedAt: 0 
};

let monthMessagesCounter = 0;
let voiceTimeTracker = new Map();

client.once('ready', async () => {
  console.log(`✅ Бот запущен как ${client.user.tag}`);
  await updateStats();
  setInterval(updateStats, 60000); // Обновляем базу раз в минуту
});

// Слушаем каждое сообщение
client.on('messageCreate', message => {
  if (message.author.bot) return; // Игнорируем ботов
  stats.messages++;
  monthMessagesCounter++;
  stats.monthMessages = monthMessagesCounter;
});

// Слушаем голосовые каналы (считаем часы)
client.on('voiceStateUpdate', (oldState, newState) => {
  const memberId = newState.id;
  if (!oldState.channelId && newState.channelId) {
    voiceTimeTracker.set(memberId, Date.now()); // Зашел в канал
  } else if (oldState.channelId && !newState.channelId) {
    const joinTime = voiceTimeTracker.get(memberId);
    if (joinTime) {
      const timeSpent = (Date.now() - joinTime) / 1000 / 60 / 60; // В часах
      stats.voiceHours = Math.round((stats.voiceHours + timeSpent) * 10) / 10;
      voiceTimeTracker.delete(memberId);
    }
  }
});

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await guild.members.fetch(); 
    
    stats.total = guild.memberCount;
    stats.online = guild.presences.cache.filter(p =>
      ['online', 'idle', 'dnd'].includes(p.status)
    ).size;
    stats.channels = guild.channels.cache.size;
    stats.updatedAt = Date.now();

    console.log(`📊 Обновлено: ${stats.online}/${stats.total}, Сообщений: ${stats.messages}`);
  } catch (err) {
    console.error('Ошибка обновления:', err.message);
  }
}

app.get('/api/stats', (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.json(stats);
});

app.use(express.static(path.join(__dirname)));

app.listen(PORT, () => {
  console.log(`🌐 Сайт доступен на порту: ${PORT}`);
});

client.login(process.env.DISCORD_TOKEN);
