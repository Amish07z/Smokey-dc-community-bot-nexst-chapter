const { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const db = require('../db');
const { sendToChannel, E, embed, logAction, dm, outranks, canManageRole, addZicht, addZichtPrive, vis, getTimedOut, fmtLeft, idFromInput } = require('../utils');
const { doWarn, doRemoveWarn } = require('../modactions');

const commands = [];
const components = [];
const ts = (d) => `<t:${Math.floor(d / 1000)}:d>`;
// Warn/intrekken duurt even (DM): eerst "deferren" zodat Discord niet op time-out gaat.
// Bevestiging is publiek; fouten zijn alleen voor de uitvoerder zichtbaar.
async function replyResult(i, work) {
  await i.deferReply();
  const res = await work();
  if (res.error) {
    await i.deleteReply().catch(() => {});
    return i.followUp({ content: res.error, flags: E });
  }
  return i.editReply({ embeds: [res.embed] });
}

// ---------- /warn <user> <reden> (het warn-nummer telt automatisch door) ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('warn').setDescription('Geef een lid een waarschuwing')
    .addUserOption((o) => o.setName('user').setDescription('Wie krijgt de warn?').setRequired(true))
    .addStringOption((o) => o.setName('reden').setDescription('Reden van de warn').setRequired(true)),
  async execute(i, client) {
    return replyResult(i, () => doWarn(i, client, { user: i.options.getUser('user'), reden: i.options.getString('reden') }));
  },
});

// ---------- /warns ----------
commands.push({
  level: 'everyone',
  data: new SlashCommandBuilder().setName('warns').setDescription('Bekijk de warns van een lid')
    .addUserOption((o) => o.setName('user').setDescription('Lid (leeg = jezelf)'))
    .addStringOption(addZicht),
  async execute(i) {
    const selected = i.options.getUser('user');
    if (selected) {
      const list = db.getWarns(selected.id);
      const text = list.length
        ? list.map((w) => `**Warn ${w.nummer}** • ${ts(w.date)} • <@${w.modId}>\n${w.reason}`).join('\n\n')
        : 'Dit lid heeft geen warns. 🎉';
      return i.reply({ embeds: [embed(`Warns van ${selected.tag} (${list.length})`, text)], ...vis(i) });
    }

    const warned = db.getWarnedUsers().sort((a, b) => b.count - a.count);
    if (!warned.length) return i.reply({ content: 'Er zijn momenteel geen actieve waarschuwingen geregistreerd.', ...vis(i) });
    const page = 0;
    const options = warned.slice(0, 25).map((w) => ({
      label: `${i.client.users.cache.get(w.userId)?.tag || w.tag || w.userId}`.slice(0, 100),
      description: `${w.count} waarschuwing(en) • ID ${w.userId}`.slice(0, 100),
      value: w.userId,
    }));
    const menu = new StringSelectMenuBuilder().setCustomId(`warns-pick:${i.user.id}:${page}`)
      .setPlaceholder(`Selecteer een lid • ${warned.length} leden`).addOptions(options);
    const rows = [new ActionRowBuilder().addComponents(menu)];
    if (warned.length > 25) rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`warns-page:${i.user.id}:1`).setLabel('Volgende →').setStyle(ButtonStyle.Secondary),
    ));
    return i.reply({ content: 'Kies hieronder een lid om diens waarschuwingen te bekijken.', components: rows, ...vis(i) });
  },
});

function warnsMenu(userId, actor, page, client) {
  const warned = db.getWarnedUsers().sort((a, b) => b.count - a.count);
  const pages = Math.ceil(warned.length / 25);
  const current = Math.max(0, Math.min(Math.max(0, pages - 1), page));
  const options = warned.slice(current * 25, (current + 1) * 25).map((w) => ({
    label: `${client.users.cache.get(w.userId)?.tag || w.tag || w.userId}`.slice(0, 100),
    description: `${w.count} waarschuwing(en) • ID ${w.userId}`.slice(0, 100),
    value: w.userId,
  }));
  const rows = [];
  if (options.length) rows.push(new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(`warns-pick:${actor}:${current}`).setPlaceholder(`Selecteer een lid • pagina ${current + 1}/${Math.max(1, pages)}`).addOptions(options),
  ));
  const buttons = [];
  if (current > 0) buttons.push(new ButtonBuilder().setCustomId(`warns-page:${actor}:${current - 1}`).setLabel('← Vorige').setStyle(ButtonStyle.Secondary));
  if (current < pages - 1) buttons.push(new ButtonBuilder().setCustomId(`warns-page:${actor}:${current + 1}`).setLabel('Volgende →').setStyle(ButtonStyle.Secondary));
  if (buttons.length) rows.push(new ActionRowBuilder().addComponents(buttons));
  return { rows, count: warned.length };
}

components.push({
  match: (id) => id.startsWith('warns-pick:'),
  async execute(i) {
    const [, actor] = i.customId.split(':');
    if (i.user.id !== actor) return i.reply({ content: 'Alleen degene die dit menu heeft geopend kan dit gebruiken.', flags: E });
    const userId = i.values[0];
    const user = await i.client.users.fetch(userId).catch(() => null);
    if (!user) return i.update({ content: 'Dit Discord-lid kon niet meer worden gevonden.', components: [] });
    const list = db.getWarns(userId);
    const text = list.length ? list.map((w) => `**Warn ${w.nummer}** • ${ts(w.date)} • <@${w.modId}>\n${w.reason}`).join('\n\n') : 'Dit lid heeft geen warns meer.';
    return i.update({ content: '', embeds: [embed(`Warns van ${user.tag} (${list.length})`, text)], components: [] });
  },
});
components.push({
  match: (id) => id.startsWith('warns-page:'),
  async execute(i) {
    const [, actor, pageText] = i.customId.split(':');
    if (i.user.id !== actor) return i.reply({ content: 'Alleen degene die dit menu heeft geopend kan dit gebruiken.', flags: E });
    const { rows, count } = warnsMenu(null, actor, Number(pageText) || 0, i.client);
    if (!count) return i.update({ content: 'Er zijn geen waarschuwingen meer geregistreerd.', components: [] });
    return i.update({ content: 'Kies hieronder een lid om diens waarschuwingen te bekijken.', components: rows });
  },
});

// ---------- /removewarn <lid> <nummer> <reden> (dropdowns: leden met warns, daarna hun warns) ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('removewarn').setDescription('Trek een waarschuwing in (kies uit de lijst)')
    .addStringOption((o) => o.setName('lid').setDescription('Kies een lid met warns').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('nummer').setDescription('Welke warn? (verschijnt na het kiezen van een lid)').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('reden').setDescription('Reden van intrekken').setRequired(true)),
  async autocomplete(i) {
    const focused = i.options.getFocused(true);
    const q = String(focused.value).toLowerCase();
    if (focused.name === 'lid') {
      const list = db.getWarnedUsers()
        .map((w) => {
          const tag = i.client.users.cache.get(w.userId)?.tag || w.tag || w.userId;
          return { name: `${tag} • ${w.count} warn${w.count === 1 ? '' : 's'}`.slice(0, 100), value: w.userId, search: `${tag} ${w.userId}`.toLowerCase() };
        })
        .filter((c) => c.search.includes(q))
        .slice(0, 25)
        .map(({ name, value }) => ({ name, value }));
      return i.respond(list).catch(() => {});
    }
    // nummer: alleen de warns van het gekozen lid
    const id = idFromInput(i.options.getString('lid'));
    const list = id
      ? db.getWarns(id)
        .filter((w) => String(w.nummer).includes(q))
        .slice(0, 25)
        .map((w) => ({ name: `Warn ${w.nummer} • ${w.reason}`.slice(0, 100), value: w.nummer }))
      : [];
    return i.respond(list).catch(() => {});
  },
  async execute(i, client) {
    const id = idFromInput(i.options.getString('lid'));
    const nummer = i.options.getInteger('nummer');
    const reden = i.options.getString('reden');
    if (!id) return i.reply({ content: 'Kies een lid uit de lijst.', flags: E });
    return replyResult(i, () => doRemoveWarn(i, client, { userId: id, nummer, reden }));
  },
});

// ---------- /mute <user> <minuten> [reden] ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('mute').setDescription('Mute (timeout) een lid')
    .addUserOption((o) => o.setName('user').setDescription('Lid').setRequired(true))
    .addIntegerOption((o) => o.setName('minuten').setDescription('Hoeveel minuten? (max 40320 = 28 dagen)').setRequired(true).setMinValue(1).setMaxValue(40320))
    .addStringOption((o) => o.setName('reden').setDescription('Reden')),
  async execute(i, client) {
    const user = i.options.getUser('user');
    const minutes = i.options.getInteger('minuten');
    const reden = i.options.getString('reden') || 'Geen reden opgegeven';
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) return i.reply({ content: 'Lid niet gevonden in de server.', flags: E });
    if (!outranks(i, member) || !member.moderatable) return i.reply({ content: 'Ik of jij kan dit lid niet muten (rolhiërarchie).', flags: E });
    await member.timeout(minutes * 60 * 1000, `${i.user.tag}: ${reden}`);
    await dm(user, embed('🔇 Je bent gemuted', `**Server:** ${config.serverName}\n**Duur:** ${minutes} min\n**Reden:** ${reden}`));
    const e = embed('🔇 Lid gemuted', `**Lid:** ${user}\n**Door:** ${i.user}\n**Duur:** ${minutes} minuten\n**Reden:** ${reden}`);
    await i.reply({ embeds: [e] });
    logAction(client, i, '🔇 Mute', `${user} gemuted voor **${minutes} min**.\nReden: ${reden}`);
  },
});

// ---------- /untimeout & /unmute <lid> [reden] (dropdown met wie er nu getimeout/gemuted is) ----------
const timeoutAutocomplete = async (i) => {
  const q = String(i.options.getFocused()).toLowerCase();
  let list = [];
  try {
    list = (await getTimedOut(i.guild))
      .filter((m) => `${m.user.tag} ${m.displayName} ${m.id}`.toLowerCase().includes(q))
      .slice(0, 25)
      .map((m) => ({ name: `${m.user.tag} • nog ${fmtLeft(m.communicationDisabledUntilTimestamp - Date.now())}`.slice(0, 100), value: m.id }));
  } catch { /* lege lijst */ }
  return i.respond(list).catch(() => {});
};

function untimeoutCommand(name, description, titel) {
  return {
    level: 'staff',
    data: new SlashCommandBuilder().setName(name).setDescription(description)
      .addStringOption((o) => o.setName('lid').setDescription('Kies een lid dat nu getimeout is').setRequired(true).setAutocomplete(true))
      .addStringOption((o) => o.setName('reden').setDescription('Reden')),
    autocomplete: timeoutAutocomplete,
    async execute(i, client) {
      const id = idFromInput(i.options.getString('lid'));
      const reden = i.options.getString('reden') || 'Geen reden opgegeven';
      if (!id) return i.reply({ content: 'Kies een lid uit de lijst.', flags: E });
      const member = await i.guild.members.fetch({ user: id, force: true }).catch(() => null);
      if (!member) return i.reply({ content: 'Lid niet gevonden in de server.', flags: E });
      if (!member.isCommunicationDisabled()) return i.reply({ content: 'Dit lid heeft geen timeout.', flags: E });
      if (!member.moderatable) return i.reply({ content: 'Ik kan de timeout van dit lid niet weghalen (rolhiërarchie).', flags: E });
      await member.timeout(null, `${titel} door ${i.user.tag}: ${reden}`);
      const e = embed('🔊 Timeout opgeheven', `**Lid:** ${member.user}\n**Door:** ${i.user}\n**Reden:** ${reden}`, require('../theme').COLORS.success);
      await i.reply({ embeds: [e] });
      logAction(client, i, '🔊 Timeout opgeheven', `${member.user}: timeout opgeheven.\nReden: ${reden}`);
    },
  };
}
commands.push(untimeoutCommand('untimeout', 'Haal een timeout weg (kies uit de lijst)', 'Untimeout'));
commands.push(untimeoutCommand('unmute', 'Haal een mute weg (kies uit de lijst)', 'Unmute'));

// ---------- /clear ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('clear').setDescription('Verwijder berichten in dit kanaal')
    .addIntegerOption((o) => o.setName('aantal').setDescription('Aantal berichten (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)),
  async execute(i, client) {
    const n = i.options.getInteger('aantal');
    const user = i.options.getUser('user');
    await i.deferReply({ flags: E });
    let deleted;
    if (user) {
      const fetched = await i.channel.messages.fetch({ limit: 100 });
      const filtered = [...fetched.filter((m) => m.author.id === user.id).values()].slice(0, n);
      deleted = await i.channel.bulkDelete(filtered, true);
    } else {
      deleted = await i.channel.bulkDelete(n, true);
    }
    await i.editReply(`🧹 ${deleted.size} bericht(en) verwijderd. (Berichten ouder dan 14 dagen kunnen niet bulk-verwijderd worden.)`);
    logAction(client, i, '🧹 Clear', `**${deleted.size}** berichten verwijderd in ${i.channel}${user ? ` van ${user}` : ''}.`);
  },
});

// ---------- /clearuser (zelfde als /clear, maar alleen berichten van één lid) ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('clearuser').setDescription('Verwijder berichten van één lid in dit kanaal')
    .addUserOption((o) => o.setName('user').setDescription('Van wie?').setRequired(true))
    .addIntegerOption((o) => o.setName('aantal').setDescription('Aantal berichten (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)),
  execute: commands.find((c) => c.data.name === 'clear').execute,
});

module.exports = { commands, components };
