const { SlashCommandBuilder, ChannelType, PermissionFlagsBits: P } = require('discord.js');
const config = require('../config');
const theme = require('../theme');
const gw = require('../giveaway');
const { E, embed } = require('../utils');

const commands = [];
const components = [];

const reply = (i, title, text, color = theme.COLORS.primary) => i.reply({ embeds: [embed(title, text, color).setTimestamp(null)], flags: E });
const needMsg = (sub) => (o) => o.setName('giveaway').setDescription(sub).setRequired(true).setAutocomplete(true);

commands.push({
  level: gw.CFG().level,
  data: new SlashCommandBuilder().setName('giveaway').setDescription('Beheer giveaways')
    .addSubcommand((s) => s.setName('start').setDescription('Start een giveaway')
      .addStringOption((o) => o.setName('prijs').setDescription('Wat kunnen mensen winnen?').setRequired(true).setMaxLength(100))
      .addStringOption((o) => o.setName('duur').setDescription('Hoe lang? Bijv. 30m, 2h, 1d of 1d12h').setRequired(true).setMaxLength(20))
      .addIntegerOption((o) => o.setName('winnaars').setDescription('Aantal winnaars (standaard 1)').setMinValue(1).setMaxValue(20))
      .addChannelOption((o) => o.setName('kanaal').setDescription('Kanaal (standaard het giveaway-kanaal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addRoleOption((o) => o.setName('rol').setDescription('Alleen leden met deze rol mogen meedoen'))
      .addIntegerOption((o) => o.setName('dagen').setDescription('Minimaal aantal dagen lid van de server').setMinValue(1).setMaxValue(3650))
      .addRoleOption((o) => o.setName('ping').setDescription('Rol die bij de start gepind wordt'))
      .addStringOption((o) => o.setName('omschrijving').setDescription('Extra tekst onder de prijs').setMaxLength(300)))
    .addSubcommand((s) => s.setName('end').setDescription('Beëindig een lopende giveaway nu en trek de winnaars').addStringOption(needMsg('Kies de giveaway (of plak het bericht-ID/de link)')))
    .addSubcommand((s) => s.setName('reroll').setDescription('Trek nieuwe winnaars voor een beëindigde giveaway')
      .addStringOption(needMsg('Kies de giveaway (of plak het bericht-ID/de link)'))
      .addIntegerOption((o) => o.setName('aantal').setDescription('Aantal nieuwe winnaars (standaard zoals de giveaway)').setMinValue(1).setMaxValue(20)))
    .addSubcommand((s) => s.setName('cancel').setDescription('Annuleer een lopende giveaway zonder winnaars').addStringOption(needMsg('Kies de giveaway (of plak het bericht-ID/de link)')))
    .addSubcommand((s) => s.setName('list').setDescription('Toon de lopende giveaways')),

  // Dropdown met giveaways: end/cancel = lopend, reroll = beëindigd
  async autocomplete(i) {
    const sub = i.options.getSubcommand();
    const q = String(i.options.getFocused() || '').toLowerCase();
    const list = Object.values(gw.store()).filter((g) => g.guildId === i.guildId && g.messageId && !g.cancelled
      && (sub === 'reroll' ? g.ended : !g.ended))
      .filter((g) => !q || g.prize.toLowerCase().includes(q) || g.messageId.includes(q))
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 25);
    return i.respond(list.map((g) => ({ name: `🎉 ${g.prize} • ${g.ended ? 'beëindigd' : `eindigt over ${gw.fmtDuration(Math.max(0, g.endsAt - Date.now()))}`} • ${gw.count(g)} deelnemers`.slice(0, 100), value: g.messageId })));
  },

  async execute(i, client) {
    const sub = i.options.getSubcommand();
    const c = gw.CFG();

    // ---------- START ----------
    if (sub === 'start') {
      const durationMs = gw.parseDuration(i.options.getString('duur'));
      if (!durationMs) return reply(i, '⚠️ Ongeldige duur', 'Gebruik bijvoorbeeld `30m`, `2h`, `1d` of `1d12h` (s = seconden, m = minuten, h/u = uren, d = dagen, w = weken).', theme.COLORS.warn);
      if (durationMs < c.minDuration || durationMs > c.maxDuration) return reply(i, '⚠️ Ongeldige duur', `De duur moet tussen **${gw.fmtDuration(c.minDuration)}** en **${gw.fmtDuration(c.maxDuration)}** liggen.`, theme.COLORS.warn);

      const channel = i.options.getChannel('kanaal')
        || (config.channels.giveaway && await client.channels.fetch(config.channels.giveaway).catch(() => null))
        || i.channel;
      const need = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.AttachFiles];
      if (!channel?.permissionsFor(i.guild.members.me)?.has(need)) {
        return reply(i, '⚠️ Geen rechten in dat kanaal', `Ik heb in ${channel} de rechten **Kanaal bekijken**, **Berichten sturen**, **Embeds insluiten** en **Bestanden bijvoegen** nodig.`, theme.COLORS.warn);
      }
      await i.deferReply({ flags: E });
      try {
        const g = await gw.start(client, channel, {
          prize: i.options.getString('prijs').trim(), description: i.options.getString('omschrijving')?.trim(),
          winners: Math.min(c.maxWinners, i.options.getInteger('winnaars') || 1), durationMs, hostId: i.user.id,
          requiredRoleId: i.options.getRole('rol')?.id, minDays: i.options.getInteger('dagen') || 0, pingRoleId: i.options.getRole('ping')?.id,
        });
        return i.editReply({ embeds: [embed(theme.title('🎉', 'Giveaway gestart'), `**${g.prize}** staat in ${channel}.\nEindigt ${gw.ts(g.endsAt, 'R')} • [Naar het bericht](${gw.link(g)})`, theme.COLORS.primary).setTimestamp(null)] });
      } catch (err) { return i.editReply(`⚠️ Starten mislukt: ${err.message}`); }
    }

    // ---------- LIST ----------
    if (sub === 'list') {
      const list = Object.values(gw.store()).filter((g) => g.guildId === i.guildId && g.messageId && !g.ended && !g.cancelled).sort((a, b) => a.endsAt - b.endsAt);
      const e = embed(theme.title('🎉', 'Lopende giveaways'), list.length ? `${theme.LINE}\nEr ${list.length === 1 ? 'loopt' : 'lopen'} **${list.length}** giveaway${list.length === 1 ? '' : 's'}.` : 'Er lopen op dit moment geen giveaways.', theme.COLORS.primary);
      for (const g of list.slice(0, 10)) e.addFields({ name: `🏆 ${g.prize}`.slice(0, 256), value: `${gw.ts(g.endsAt, 'R')} • **${gw.count(g)}** deelnemers • **${g.winners}** winnaar${g.winners === 1 ? '' : 's'}\n<#${g.channelId}> • [Naar het bericht](${gw.link(g)})` });
      return i.reply({ embeds: [e], flags: E });
    }

    // ---------- END / REROLL / CANCEL ----------
    const g = gw.find(i.options.getString('giveaway'));
    if (!g || g.guildId !== i.guildId) return reply(i, '🔍 Niet gevonden', 'Ik vind geen giveaway bij dat bericht. Kies er een uit de lijst, of plak het bericht-ID of de link.', theme.COLORS.warn);

    if (sub === 'end') {
      if (g.cancelled || g.ended) return reply(i, '✅ Al afgelopen', 'Deze giveaway is al afgelopen. Gebruik `/giveaway reroll` voor een nieuwe trekking.', theme.COLORS.warn);
      await i.deferReply({ flags: E });
      const winners = await gw.finish(client, g);
      return i.editReply({ embeds: [embed(theme.title('🎊', 'Giveaway beëindigd'), `**${g.prize}** is afgerond.\n${winners?.length ? `**Winnaars:** ${gw.mentions(winners)}` : 'Er deed niemand mee, dus er is geen winnaar.'}`, theme.COLORS.primary).setTimestamp(null)] });
    }

    if (sub === 'cancel') {
      if (g.cancelled || g.ended) return reply(i, '✅ Al afgelopen', 'Deze giveaway is al afgelopen en kan niet meer geannuleerd worden.', theme.COLORS.warn);
      await i.deferReply({ flags: E });
      await gw.cancel(client, g);
      return i.editReply({ embeds: [embed(theme.title('🚫', 'Giveaway geannuleerd'), `**${g.prize}** is geannuleerd. Er zijn geen winnaars getrokken.`, theme.COLORS.muted).setTimestamp(null)] });
    }

    if (sub === 'reroll') {
      if (g.cancelled) return reply(i, '🚫 Geannuleerd', 'Deze giveaway is geannuleerd, daar valt niets te herlootten.', theme.COLORS.warn);
      if (!g.ended) return reply(i, '⏳ Nog bezig', 'Deze giveaway loopt nog. Beëindig hem eerst met `/giveaway end`.', theme.COLORS.warn);
      await i.deferReply({ flags: E });
      const winners = await gw.reroll(client, g, i.options.getInteger('aantal'));
      if (!winners.length) return i.editReply({ embeds: [embed(theme.title('🌙', 'Niemand om te trekken'), 'Er zijn geen andere deelnemers meer over om te trekken.', theme.COLORS.warn).setTimestamp(null)] });
      return i.editReply({ embeds: [embed(theme.title('🔁', 'Herloot'), `**Nieuwe winnaars:** ${gw.mentions(winners)}`, theme.COLORS.primary).setTimestamp(null)] });
    }
  },
});

components.push({ match: (id) => id.startsWith('gw_join:'), execute: (i) => gw.onJoin(i) });
components.push({ match: (id) => id.startsWith('gw_leave:'), execute: (i) => gw.onLeave(i) });

module.exports = { commands, components };
