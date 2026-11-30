// /huisstijl: zet de Nexst Chapter-afbeeldingen als bot-avatar, server-icoon en/of server-banner.
// Alleen voor de server-eigenaar (level 'admin'). Bot-avatar wijzigen mag door Discord maar een paar keer per uur.
const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder } = require('discord.js');
const { E, embed } = require('../utils');
const theme = require('../theme');

const commands = [];
const read = (k) => fs.readFileSync(path.join(theme.ASSETS, theme.FILES[k]));

commands.push({
  level: 'admin',
  data: new SlashCommandBuilder().setName('huisstijl').setDescription('Zet de Nexst Chapter-afbeeldingen als bot-avatar en/of server-icoon')
    .addStringOption((o) => o.setName('onderdeel').setDescription('Wat wil je instellen?').setRequired(true).addChoices(
      { name: 'Alles (bot-avatar + server-icoon + server-banner)', value: 'alles' },
      { name: 'Bot-avatar', value: 'bot' },
      { name: 'Server-icoon', value: 'icoon' },
      { name: 'Server-banner (vereist Boost-niveau 2)', value: 'banner' },
    )),
  async execute(i, client) {
    await i.deferReply({ flags: E });
    const what = i.options.getString('onderdeel');
    const out = [];
    const run = async (label, fn) => {
      try { await fn(); out.push(`✅ ${label}`); }
      catch (err) { out.push(`⚠️ ${label}: ${err.message}`); }
    };
    if (what === 'alles' || what === 'bot') await run('Bot-avatar ingesteld', () => client.user.setAvatar(read('logo')));
    if (what === 'alles' || what === 'icoon') await run('Server-icoon ingesteld', () => i.guild.setIcon(read('logo'), `Huisstijl door ${i.user.tag}`));
    if (what === 'alles' || what === 'banner') {
      if (!i.guild.features.includes('BANNER')) out.push('ℹ️ Server-banner overgeslagen: de server heeft Boost-niveau 2 nodig. Upload `assets/nc-banner.png` handmatig zodra dat kan.');
      else await run('Server-banner ingesteld', () => i.guild.setBanner(read('banner'), `Huisstijl door ${i.user.tag}`));
    }
    return i.editReply({ embeds: [embed(theme.title(theme.E.crown, 'Huisstijl'), out.join('\n'), theme.COLORS.primary)] });
  },
});

module.exports = { commands, components: [] };
