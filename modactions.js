// Gedeelde warn-acties (gebruikt door /warn en /removewarn in commands/moderation.js).
const config = require('./config');
const db = require('./db');
const { embed, dm, outranks, logAction } = require('./utils');

// Automatische timeout bij een bepaald aantal actieve warns (config.warnTimeouts: { aantal: minuten })
async function autoPunish(i, member, total) {
  const minutes = (config.warnTimeouts || {})[total];
  if (!minutes || !member?.moderatable) return null;
  try {
    await member.timeout(minutes * 60 * 1000, `Automatisch: ${total} warns`);
    await dm(member.user, embed('🔇 Automatische timeout', `**Server:** ${config.serverName}\nJe hebt **${total} warns** en kreeg daarom automatisch een timeout van **${minutes} minuten**.`));
    return minutes;
  } catch { return null; }
}

// Geeft { error } of { embed, w, total }. i = interaction van de uitvoerder.
async function doWarn(i, client, { user, reden }) {
  if (user.bot) return { error: 'Je kunt geen bots warnen.' };
  const member = await i.guild.members.fetch(user.id).catch(() => null);
  if (!member) return { error: 'Dit lid zit niet in de server.' };
  if (!outranks(i, member)) return { error: 'Je kunt iemand met een gelijke of hogere rol niet warnen.' };

  const w = db.addWarn({ userId: user.id, modId: i.user.id, reason: reden, tag: user.username });
  const total = db.getWarns(user.id).length;
  const dmOk = await dm(user, embed('⚠️ Je hebt een waarschuwing ontvangen', `**Server:** ${config.serverName}\n**Reden:** ${reden}\n**Warn ${w.nummer}** • Totaal: **${total}**`));
  const auto = await autoPunish(i, member, total);
  const e = embed('⚠️ Waarschuwing gegeven', `**Lid:** ${user} (${user.tag})\n**Door:** ${i.user}\n**Reden:** ${reden}\n**Warn:** ${w.nummer}\n**Totaal warns:** ${total}${auto ? `\n🔇 Automatische timeout: **${auto} min**` : ''}${dmOk ? '' : '\n*(DM kon niet worden verstuurd)*'}`);
  logAction(client, i, '⚠️ Waarschuwing', `${user} kreeg **warn ${w.nummer}**.\nReden: ${reden}`);
  return { embed: e, w, total };
}

async function doRemoveWarn(i, client, { userId, nummer, reden }) {
  const w = db.removeWarn(userId, nummer);
  if (!w) return { error: `<@${userId}> heeft geen **warn ${nummer}**.` };
  const e = embed('🗑️ Warn ingetrokken', `**Warn ${w.nummer}** van <@${userId}> is ingetrokken door ${i.user}.\n**Originele reden:** ${w.reason}\n**Reden intrekken:** ${reden}`);
  logAction(client, i, '🗑️ Waarschuwing ingetrokken', `**Warn ${w.nummer}** van <@${userId}> ingetrokken.\nReden: ${reden}`);
  return { embed: e, w };
}

module.exports = { doWarn, doRemoveWarn };
