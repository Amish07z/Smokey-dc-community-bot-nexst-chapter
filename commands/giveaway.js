const { SlashCommandBuilder, ChannelType, PermissionFlagsBits: P, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const config = require('../config');
const theme = require('../theme');
const gw = require('../giveaway');
const { E, embed, hasLevel } = require('../utils');
const db = require('../db');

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

// Vast beheerpaneel in het giveaway-kanaal. De verwijzing wordt in data.json bewaard.
const PANEL_KEY = 'giveawayManager';
function panelPayload() {
  const e = embed('🎉 Giveaway Manager • Nexst Chapter',
    'Beheer hier de giveaways van de server. Kies een actie via de knoppen hieronder.\n\n' +
    '🟢 **Starten** — maak een nieuwe giveaway aan\n' +
    '✏️ **Wijzigen** — pas prijs, looptijd of aantal winnaars aan\n' +
    '⏹️ **Beëindigen** — trek direct de winnaars\n' +
    '🚫 **Annuleren** — stop zonder winnaars te trekken\n' +
    '🔁 **Herloten** — trek nieuwe winnaars voor een afgelopen giveaway\n\n' +
    '*Alleen leden met de ingestelde giveaway-beheerrechten kunnen deze knoppen gebruiken.*', theme.COLORS.primary);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('gwpanel:start').setLabel('Starten').setEmoji('🎉').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('gwpanel:edit').setLabel('Wijzigen').setEmoji('✏️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('gwpanel:end').setLabel('Beëindigen').setEmoji('⏹️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('gwpanel:cancel').setLabel('Annuleren').setEmoji('🚫').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('gwpanel:reroll').setLabel('Herloten').setEmoji('🔁').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [e], components: [row] };
}
async function ensurePanel(client) {
  if (!config.channels.giveaway || !gw.CFG().enabled) return;
  const ch = await client.channels.fetch(config.channels.giveaway).catch(() => null);
  if (!ch?.isTextBased?.() || !ch.messages) return;
  const saved = db.data.panels?.[PANEL_KEY];
  if (saved?.channelId === ch.id) {
    const old = await ch.messages.fetch(saved.messageId).catch(() => null);
    if (old) { await old.edit(panelPayload()).catch(() => {}); return old; }
  }
  const msg = await ch.send(panelPayload());
  db.setPanel(PANEL_KEY, { channelId: ch.id, messageId: msg.id });
  return msg;
}
const activeFor = (i) => Object.values(gw.store()).filter((g) => g.guildId === i.guildId && g.messageId && !g.ended && !g.cancelled).sort((a,b) => b.createdAt-a.createdAt);
const endedFor = (i) => Object.values(gw.store()).filter((g) => g.guildId === i.guildId && g.messageId && g.ended && !g.cancelled).sort((a,b) => b.endedAt-a.endedAt);
const panelReply = (i, title, text, color = theme.COLORS.primary) => i.reply({ embeds: [embed(title, text, color).setTimestamp(null)], flags: E });
function pickRow(list, action) {
  const opts = list.slice(0,25).map((g) => ({ label: g.prize.slice(0,100), description: `${gw.count(g)} deelnemers • ${g.ended ? 'afgelopen' : `eindigt ${gw.ts(g.endsAt,'R')}`}`.slice(0,100), value: g.id }));
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`gwpanel:pick:${action}`).setPlaceholder('Selecteer de giveaway').addOptions(opts));
}
function startModal() {
  return new ModalBuilder().setCustomId('gwpanel:modal:start').setTitle('Nieuwe giveaway').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('prize').setLabel('Wat kunnen leden winnen?').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('Looptijd (bijv. 30m, 2h, 1d)').setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(true)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('winners').setLabel('Aantal winnaars (standaard 1)').setStyle(TextInputStyle.Short).setMaxLength(2).setRequired(false).setPlaceholder('1')),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Omschrijving (optioneel)').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(false)),
  );
}
function editModal(g) {
  return new ModalBuilder().setCustomId(`gwpanel:modal:edit:${g.id}`).setTitle('Giveaway wijzigen').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('prize').setLabel('Nieuwe prijs').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false).setValue(g.prize)),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('duration').setLabel('Nieuwe looptijd vanaf nu (bijv. 2h)').setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(false).setPlaceholder('Leeg laten = ongewijzigd')),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('winners').setLabel('Aantal winnaars').setStyle(TextInputStyle.Short).setMaxLength(2).setRequired(false).setValue(String(g.winners))),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('Nieuwe omschrijving').setStyle(TextInputStyle.Paragraph).setMaxLength(300).setRequired(false).setValue(g.description || '')),
  );
}
async function panelHandler(i, client) {
  if (!i.inGuild() || !hasLevel(i.member, gw.CFG().level)) return panelReply(i, '⛔ Geen toegang', 'Je hebt geen rechten om giveaways te beheren.', theme.COLORS.danger);
  const id = i.customId;
  if (id === 'gwpanel:start') return i.showModal(startModal());
  if (['gwpanel:edit','gwpanel:end','gwpanel:cancel'].includes(id)) {
    const list = activeFor(i);
    if (!list.length) return panelReply(i, 'Geen actieve giveaways', 'Er zijn op dit moment geen giveaways om te beheren.', theme.COLORS.muted);
    const action = id.split(':')[1];
    return i.reply({ content: 'Kies de giveaway die je wilt beheren:', components: [pickRow(list, action)], flags: E });
  }
  if (id === 'gwpanel:reroll') {
    const list = endedFor(i);
    if (!list.length) return panelReply(i, 'Geen afgelopen giveaways', 'Er zijn geen afgelopen giveaways die opnieuw geloot kunnen worden.', theme.COLORS.muted);
    return i.reply({ content: 'Kies de giveaway waarvoor je opnieuw wilt loten:', components: [pickRow(list, 'reroll')], flags: E });
  }
  if (id.startsWith('gwpanel:pick:')) {
    const action = id.split(':')[2]; const g = gw.store()[i.values[0]];
    if (!g || g.guildId !== i.guildId) return panelReply(i, 'Niet gevonden', 'Deze giveaway bestaat niet meer.', theme.COLORS.warn);
    if (action === 'edit') {
      if (g.ended || g.cancelled) return panelReply(i, 'Niet mogelijk', 'Alleen lopende giveaways kunnen worden gewijzigd.', theme.COLORS.warn);
      return i.showModal(editModal(g));
    }
    await i.deferReply({ flags: E });
    if (action === 'end') {
      const winners = await gw.finish(client, g);
      return i.editReply({ embeds: [embed('🎊 Giveaway beëindigd', `**${g.prize}** is beëindigd. ${winners?.length ? `Winnaars: ${gw.mentions(winners)}` : 'Er waren geen deelnemers.'}`, theme.COLORS.primary)] });
    }
    if (action === 'cancel') {
      await gw.cancel(client, g);
      return i.editReply({ embeds: [embed('🚫 Giveaway geannuleerd', `**${g.prize}** is gestopt zonder winnaars te trekken.`, theme.COLORS.muted)] });
    }
    if (action === 'reroll') {
      const winners = await gw.reroll(client, g);
      return i.editReply({ embeds: [embed('🔁 Giveaway herloot', winners.length ? `Nieuwe winnaar(s): ${gw.mentions(winners)}` : 'Er zijn geen andere deelnemers beschikbaar.', theme.COLORS.primary)] });
    }
  }
  if (id === 'gwpanel:modal:start') {
    const durationMs = gw.parseDuration(i.fields.getTextInputValue('duration'));
    const c = gw.CFG();
    if (!durationMs || durationMs < c.minDuration || durationMs > c.maxDuration) return panelReply(i, 'Ongeldige looptijd', `Gebruik bijvoorbeeld 30m, 2h of 1d. De toegestane duur is ${gw.fmtDuration(c.minDuration)} t/m ${gw.fmtDuration(c.maxDuration)}.`, theme.COLORS.warn);
    const prize = i.fields.getTextInputValue('prize').trim();
    const n = Number(i.fields.getTextInputValue('winners') || 1);
    if (!Number.isInteger(n) || n < 1 || n > c.maxWinners) return panelReply(i, 'Ongeldig aantal winnaars', `Kies een getal tussen 1 en ${c.maxWinners}.`, theme.COLORS.warn);
    await i.deferReply({ flags: E });
    const ch = await client.channels.fetch(config.channels.giveaway).catch(() => null);
    if (!ch) return i.editReply('Het ingestelde giveaway-kanaal is niet bereikbaar.');
    const g = await gw.start(client, ch, { prize, description: i.fields.getTextInputValue('description').trim(), winners: n, durationMs, hostId: i.user.id });
    return i.editReply({ embeds: [embed('🎉 Giveaway gestart', `**${g.prize}** staat in ${ch}.\nEindigt ${gw.ts(g.endsAt,'R')} • [Naar giveaway](${gw.link(g)})`, theme.COLORS.primary)] });
  }
  if (id.startsWith('gwpanel:modal:edit:')) {
    const g = gw.store()[id.split(':')[3]];
    if (!g || g.ended || g.cancelled) return panelReply(i, 'Niet meer beschikbaar', 'Deze giveaway kan niet meer worden gewijzigd.', theme.COLORS.warn);
    const prize = i.fields.getTextInputValue('prize').trim();
    const duration = i.fields.getTextInputValue('duration').trim();
    const winnersRaw = i.fields.getTextInputValue('winners').trim();
    const desc = i.fields.getTextInputValue('description').trim();
    if (duration) {
      const ms = gw.parseDuration(duration); const c = gw.CFG();
      if (!ms || ms < c.minDuration || ms > c.maxDuration) return panelReply(i, 'Ongeldige looptijd', `Gebruik een duur tussen ${gw.fmtDuration(c.minDuration)} en ${gw.fmtDuration(c.maxDuration)}.`, theme.COLORS.warn);
      g.endsAt = Date.now() + ms;
    }
    if (winnersRaw) { const n = Number(winnersRaw); if (!Number.isInteger(n) || n < 1 || n > gw.CFG().maxWinners) return panelReply(i, 'Ongeldig aantal winnaars', `Kies 1 t/m ${gw.CFG().maxWinners}.`, theme.COLORS.warn); g.winners = n; }
    if (prize) g.prize = prize;
    g.description = desc; db.save();
    await (async () => { const ch = await client.channels.fetch(g.channelId).catch(() => null); const msg = ch && await ch.messages.fetch(g.messageId).catch(() => null); if (msg) await msg.edit(gw.view(g)); })();
    return panelReply(i, '✅ Giveaway gewijzigd', `**${g.prize}** is bijgewerkt. Eindigt ${gw.ts(g.endsAt,'R')} • ${g.winners} winnaar(s).`);
  }
}
components.push({ match: (id) => id.startsWith('gwpanel:'), execute: panelHandler });

module.exports = { commands, components, ensurePanel };
