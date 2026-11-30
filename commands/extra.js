const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { sendUnbanDm } = require('../notify');
const { appealLine, E, embed, logAction, dm, outranks, addZicht, addZichtPrive, vis, getBans, invalidateBans, idFromInput } = require('../utils');
const { postOverzicht } = require('../panels');

const commands = [];

// ---------- /commands (commands-overzicht plaatsen of bijwerken) ----------
commands.push({
  level: 'management',
  data: new SlashCommandBuilder().setName('commands').setDescription('Plaats of werk het commands-overzicht bij'),
  async execute(i, client) {
    await i.deferReply({ flags: E });
    try {
      const res = await postOverzicht(client, i.channel);
      return i.editReply(res.created ? `✅ Overzicht geplaatst in <#${res.msg.channelId}>.` : '✅ Overzicht bijgewerkt.');
    } catch (err) { return i.editReply(`⚠️ Mislukt: ${err.message}`); }
  },
});

// ---------- /kick ----------
commands.push({
  level: 'staff',
  data: new SlashCommandBuilder().setName('kick').setDescription('Kick een lid')
    .addUserOption((o) => o.setName('user').setDescription('Lid').setRequired(true))
    .addStringOption((o) => o.setName('reden').setDescription('Reden').setRequired(true)),
  async execute(i, client) {
    const user = i.options.getUser('user'); const reden = i.options.getString('reden');
    const m = await i.guild.members.fetch(user.id).catch(() => null);
    if (!m) return i.reply({ content: 'Lid niet gevonden.', flags: E });
    if (!outranks(i, m) || !m.kickable) return i.reply({ content: 'Je of ik kan dit lid niet kicken (rolhiërarchie).', flags: E });
    await dm(user, embed('👢 Je bent gekickt', `**Server:** ${config.serverName}\n**Reden:** ${reden}${appealLine()}`));
    await m.kick(`${i.user.tag}: ${reden}`);
    const e = embed('👢 Lid gekickt', `**Lid:** ${user.tag}\n**Door:** ${i.user}\n**Reden:** ${reden}`);
    await i.reply({ embeds: [e] });
    logAction(client, i, '👢 Kick', `${user} gekickt.\nReden: ${reden}`);
  },
});

// ---------- /ban ----------
commands.push({
  level: 'management',
  data: new SlashCommandBuilder().setName('ban').setDescription('Ban een lid')
    .addUserOption((o) => o.setName('user').setDescription('Lid').setRequired(true))
    .addStringOption((o) => o.setName('reden').setDescription('Reden').setRequired(true))
    .addIntegerOption((o) => o.setName('verwijder_dagen').setDescription('Berichten van het lid verwijderen?').setRequired(true).addChoices({ name: 'Niet verwijderen', value: 0 }, { name: 'Laatste 24 uur', value: 1 }, { name: 'Laatste 7 dagen', value: 7 })),
  async execute(i, client) {
    const user = i.options.getUser('user'); const reden = i.options.getString('reden');
    const m = await i.guild.members.fetch(user.id).catch(() => null);
    if (m && (!outranks(i, m) || !m.bannable)) return i.reply({ content: 'Je of ik kan dit lid niet bannen (rolhiërarchie).', flags: E });
    await dm(user, embed('🔨 Je bent gebanned', `**Server:** ${config.serverName}\n**Reden:** ${reden}${appealLine()}`));
    await i.guild.members.ban(user.id, { reason: `${i.user.tag}: ${reden}`, deleteMessageSeconds: (i.options.getInteger('verwijder_dagen') || 0) * 86400 });
    invalidateBans(i.guild);
    const e = embed('🔨 Lid gebanned', `**Lid:** ${user.tag} (${user.id})\n**Door:** ${i.user}\n**Reden:** ${reden}`);
    await i.reply({ embeds: [e] });
    logAction(client, i, '🔨 Ban', `${user} gebanned.\nReden: ${reden}`);
  },
});

// ---------- /unban <lid> <reden> (dropdown met wie er nu gebanned is) ----------
commands.push({
  level: 'management',
  data: new SlashCommandBuilder().setName('unban').setDescription('Unban een lid (kies uit de lijst met gebande leden)')
    .addStringOption((o) => o.setName('lid').setDescription('Kies een gebande gebruiker').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('reden').setDescription('Reden').setRequired(true)),
  async autocomplete(i) {
    const q = String(i.options.getFocused()).toLowerCase();
    let list = [];
    try {
      list = (await getBans(i.guild))
        .filter((b) => `${b.tag} ${b.userId} ${b.reason || ''}`.toLowerCase().includes(q))
        .slice(0, 25)
        .map((b) => ({ name: `${b.tag} • ${b.reason || 'geen reden'}`.slice(0, 100), value: b.userId }));
      // Geplakt ID dat niet in de lijst staat: toch aanbieden
      const typed = idFromInput(q);
      if (typed && !list.some((c) => c.value === typed)) list.unshift({ name: `ID ${typed}`, value: typed });
    } catch { /* te traag of geen rechten: lege lijst */ }
    return i.respond(list).catch(() => {});
  },
  async execute(i, client) {
    const id = idFromInput(i.options.getString('lid'));
    const reden = i.options.getString('reden') || 'Geen reden opgegeven';
    if (!id) return i.reply({ content: 'Kies een gebruiker uit de lijst (of plak een geldig gebruikers-ID).', flags: E });
    const known = (await getBans(i.guild).catch(() => [])).find((b) => b.userId === id);
    try { await i.guild.members.unban(id, `${i.user.tag}: ${reden}`); }
    catch { return i.reply({ content: 'Deze gebruiker is niet gebanned of het ID klopt niet.', flags: E }); }
    invalidateBans(i.guild);
    await i.deferReply();
    const wie = known ? `${known.tag} (${id})` : id;
    // DM met serverlink rechtstreeks vanuit het commando (niet afhankelijk van het audit log)
    const target = await client.users.fetch(id).catch(() => null);
    if (target && !target.bot) await sendUnbanDm(client, i.guild, target, reden, i.user.id);
    const e = embed('✅ Gebruiker geunbanned', `**Lid:** ${wie}\n**Door:** ${i.user}\n**Reden:** ${reden}${known?.reason ? `\n**Originele ban-reden:** ${known.reason}` : ''}`, require('../theme').COLORS.success);
    await i.editReply({ embeds: [e] });
    logAction(client, i, '✅ Unban', `<@${id}> (\`${id}\`) geunbanned.\nReden: ${reden}`);
  },
});

// ---------- /lock & /unlock ----------
for (const [name, lock] of [['lock', true], ['unlock', false]]) {
  commands.push({
    level: 'staff',
    data: new SlashCommandBuilder().setName(name).setDescription(lock ? 'Vergrendel dit kanaal' : 'Ontgrendel dit kanaal'),
    async execute(i) {
      await i.channel.permissionOverwrites.edit(i.guild.roles.everyone, { SendMessages: lock ? false : null });
      return i.reply({ embeds: [embed(lock ? '🔒 Kanaal vergrendeld' : '🔓 Kanaal ontgrendeld', `Door ${i.user}.`)] });
    },
  });
}

module.exports = { commands };
