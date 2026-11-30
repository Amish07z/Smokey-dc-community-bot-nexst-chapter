// Honeypot: wie in het honeypot-kanaal typt (spambots, gehackte accounts, trollen) krijgt direct een timeout
// (standaard 7 dagen) en zijn bericht wordt verwijderd. Staff en vrijgestelde rollen worden genegeerd.
const { Events } = require('discord.js');
const config = require('./config');
const { embed, sendToChannel, dm, hasLevel } = require('./utils');
const { upsertPanel } = require('./panels');
const theme = require('./theme');

const CFG = { enabled: false, channelId: '', timeoutMinutes: 7 * 24 * 60, exemptRoleIds: [], ...(config.honeypot || {}) };
const MAX_MIN = 40320; // Discord-limiet: 28 dagen

const fmt = (min) => (min % 1440 === 0 ? `${min / 1440} dag(en)` : min % 60 === 0 ? `${min / 60} uur` : `${min} minuten`);

const warningPayload = () => ({
  embeds: [embed(theme.title('🍯', 'Honeypot — NIET TYPEN'), `**Stuur hier geen berichten!**\nDit kanaal is een val voor spambots en gehackte accounts. Wie hier typt krijgt automatisch **${fmt(Math.min(CFG.timeoutMinutes, MAX_MIN))} timeout** en zijn bericht wordt verwijderd.\n\nGewoon een lid? Negeer dit kanaal, dan gebeurt er niets.`, theme.COLORS.warn).setTimestamp(null)],
});

async function onMessage(message, client) {
  if (!CFG.enabled || !message.guild || message.guild.id !== config.guildId) return;
  if (message.channelId !== CFG.channelId) return;
  if (message.author.id === client.user.id) return;

  // Altijd het bericht weghalen (ook van bots/webhooks), maar alleen echte leden krijgen een timeout
  await message.delete().catch(() => {});
  if (message.webhookId || message.author.bot) return;

  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return;
  if (hasLevel(member, 'staff') || (CFG.exemptRoleIds || []).some((id) => member.roles.cache.has(id))) return;

  const minutes = Math.min(CFG.timeoutMinutes, MAX_MIN);
  const excerpt = String(message.content || '').slice(0, 300) || (message.attachments.size ? '*(alleen bijlage)*' : '*(leeg)*');
  if (!member.moderatable) {
    return sendToChannel(client, 'logs', { embeds: [embed('🍯 Honeypot: geen timeout mogelijk', `${member} typte in <#${CFG.channelId}>, maar ik kan dit lid niet timeouten (rolhiërarchie of beheerder).\n**Bericht:** ${excerpt}`, theme.COLORS.danger)], allowedMentions: { parse: [] } });
  }
  try {
    await member.timeout(minutes * 60 * 1000, 'Honeypot: getypt in het honeypot-kanaal');
    await dm(member.user, embed('🍯 Je kreeg een timeout', `**Server:** ${config.serverName}\nJe typte in het honeypot-kanaal en kreeg daarom **${fmt(minutes)} timeout**.\nGebeurde dit per ongeluk? Neem na afloop contact op met de staff.`, theme.COLORS.warn));
    sendToChannel(client, 'logs', {
      embeds: [embed('🍯 Honeypot geraakt', `${member} (\`${member.user.tag}\`) typte in <#${CFG.channelId}>.\n**Straf:** timeout van ${fmt(minutes)}\n**Account aangemaakt:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>\n**Bericht:** ${excerpt}`, theme.COLORS.warn)],
      allowedMentions: { parse: [] },
    });
  } catch (err) { console.error('Honeypot-timeout mislukt:', err.message); }
}

let handler = null, onReady = null, timer = null;
function init(client) {
  destroy(client);
  if (!CFG.enabled || !CFG.channelId) return;
  handler = (m) => onMessage(m, client);
  client.on(Events.MessageCreate, handler);
  const run = () => { timer = setTimeout(async () => {
    try {
      const ch = await client.channels.fetch(CFG.channelId).catch(() => null);
      if (!ch?.isTextBased?.()) return console.error('❌ Honeypot-kanaal niet gevonden (check config.honeypot.channelId).');
      await upsertPanel(client, 'honeypot', { want: ch, adopt: (m) => m.embeds.some((e) => /Honeypot/i.test(e.title || '')) }, warningPayload());
    } catch (e) { console.error('Honeypot-waarschuwing plaatsen mislukt:', e.message); }
  }, 7000); };
  if (client.isReady()) run(); else { onReady = run; client.once(Events.ClientReady, onReady); }
}
function destroy(client) {
  if (handler) client.removeListener(Events.MessageCreate, handler);
  if (onReady) client.removeListener(Events.ClientReady, onReady);
  if (timer) clearTimeout(timer);
  handler = onReady = timer = null;
}
module.exports = { init, destroy };
