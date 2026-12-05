require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials, ChannelType } = require('discord.js');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [Partials.GuildMember, Partials.User, Partials.Channel, Partials.Message]
});

// База данных в оперативной памяти
let stats = {
  online: 0, total: 0, visibleChannels: 0, messages: 0,
  voiceHours: 0, monthMessages: 0, newMembers: 0,
  topChannel: '—', updatedAt: 0
};

let channelMessageCounts = {}; // Счетчик сообщений по каналам
let voiceJoinTimes = new Map(); // Время захода в голосовой канал
let sessionStartTime = Date.now(); // Время запуска бота
let monthsMessages = 0;
let newMembersCounter = 0;

client.once('ready', async () => {
  console.log(`✅ Бот запущен как ${client.user.tag}`);
  await updateStats();
  setInterval(updateStats, 60000);
});

// Слушаем сообщения (для топа каналов и подсчета)
client.on('messageCreate', message => {
  if (message.author.bot || !message.guild) return;
  
  stats.messages++;
  monthsMessages++;
  
  // Запоминаем активность канала
  const chName = message.channel.name || 'unknown';
  channelMessageCounts[chName] = (channelMessageCounts[chName] || 0) + 1;
  
  // Ищем самый популярный канал
  let max = 0, topCh = '—';
  for (const [name, count] of Object.entries(channelMessageCounts)) {
    if (count > max) { max = count; topCh = `#${name}`; }
  }
  stats.topChannel = topCh;
});

// Слушаем голосовые каналы (для подсчета часов)
client.on('voiceStateUpdate', (oldState, newState) => {
  const memberId = newState.id;
  
  // Зашел в канал
  if (!oldState.channelId && newState.channelId) {
    voiceJoinTimes.set(memberId, Date.now());
  }
  // Вышел из канала
  else if (oldState.channelId && !newState.channelId) {
    const joinTime = voiceJoinTimes.get(memberId);
    if (joinTime) {
      const hours = (Date.now() - joinTime) / 1000 / 60 / 60;
      stats.voiceHours = Math.round((stats.voiceHours + hours) * 10) / 10;
      voiceJoinTimes.delete(memberId);
    }
  }
});

// Слушаем новых участников
client.on('guildMemberAdd', member => {
  if (member.guild.id === process.env.GUILD_ID) {
    newMembersCounter++;
    stats.newMembers = newMembersCounter;
  }
});

async function updateStats() {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await guild.members.fetch(); 
    
    // Считаем только видимые текстовые и голосовые каналы (без категорий и тредов)
    const visibleChannels = guild.channels.cache.filter(c => 
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildAnnouncement) &&
      c.viewable === true // Только те, которые видит бот/участники
    ).size;

    stats.total = guild.memberCount;
    stats.online = guild.presences.cache.filter(p =>
      ['online', 'idle', 'dnd'].includes(p.status)
    ).size;
    stats.visibleChannels = visibleChannels;
    stats.monthMessages = monthsMessages;
    stats.updatedAt = Date.now();

    // Считаем среднюю длину сессии (просто для красоты, время работы бота)
    const hoursSinceStart = Math.floor((Date.now() - sessionStartTime) / 1000 / 60 / 60);
    stats.avgSession = hoursSinceStart > 0 ? `${hoursSinceStart}ч` : '0ч';

    console.log(`📊 Обновлено: ${stats.online}/${stats.total}, Видимых каналов: ${visibleChannels}`);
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
