require('dotenv').config();
const express = require('express');
const { Client, GatewayIntentBits, Partials, ChannelType } = require('discord.js');
const path = require('path');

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

let stats = { online: 0, total: 0, visibleChannels: 0, messages: 0, updatedAt: 0 };

client.once('ready', async () => {
  console.log(`✅ Бот в сети: ${client.user.tag}`);
  updateStats();
  setInterval(updateStats, 60000);
});

client.on('messageCreate', msg => {
  if (!msg.author.bot) stats.messages++;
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
    console.log(`📊 Обновлено: ${stats.online}/${stats.total}`);
  } catch(e) { console.error(e); }
}

app.get('/api/stats', (req, res) => { res.set('Access-Control-Allow-Origin', '*'); res.json(stats); });
app.use(express.static(path.join(__dirname)));

app.listen(PORT, () => console.log(`🌐 Порт: ${PORT}`));
client.login(process.env.DISCORD_TOKEN);
