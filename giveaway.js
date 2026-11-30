// ============================================================================
//  GIVEAWAYS – Nexst Chapter
//  - /giveaway start|end|reroll|cancel|list  (commands/giveaway.js)
//  - Deelnemen via een knop onder het bericht (opnieuw klikken = uitschrijven via een knop)
//  - Optionele vereisten: rol en/of minimaal aantal dagen in de server, bonus-entries per rol
//  - Een scheduler beëindigt giveaways vanzelf (ook na een herstart van de bot) en trekt de winnaars
//  - Winnaars worden gepind in het kanaal en krijgen een DM; reroll kan tot `keepDays` dagen later
//  Instellingen: config.giveaway en config.channels.giveaway. Uiterlijk: theme.js.
// ============================================================================
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, Events } = require('discord.js');
const config = require('./config');
const db = require('./db');
const theme = require('./theme');
const { embed, footer, sendToChannel } = require('./utils');

const DAY = 24 * 60 * 60 * 1000;
const CFG = () => ({
  enabled: true,
  level: 'management',        // wie mag giveaways beheren: 'staff' | 'management' | 'admin'
  minDuration: 60 * 1000,     // kortste giveaway: 1 minuut
  maxDuration: 60 * DAY,      // langste giveaway: 60 dagen
  maxWinners: 20,
  keepDays: 30,               // zo lang blijft een afgelopen giveaway bewaard (reroll mogelijk)
  dmWinners: true,
  joinLabel: 'Doe mee',
  joinEmoji: '🎉',
  bonusRoles: {},             // { 'ROL_ID': extraEntries }, bijv. VIP: 1 = 2 kansen in totaal
  claimText: '',              // tekst in de winnaar-DM; leeg = verwijzing naar het ticketkanaal
  ...(config.giveaway || {}),
});

db.data.giveaways = db.data.giveaways || {};
const store = () => db.data.giveaways;
const timers = new Map(); // gedebounced bijwerken van het bericht (aantal deelnemers)

// ============================ HULPJES ============================
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ts = (ms, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const link = (gw) => `https://discord.com/channels/${gw.guildId}/${gw.channelId}/${gw.messageId}`;
const count = (gw) => Object.keys(gw.entries || {}).length;
const mentions = (ids) => ids.map((id) => `<@${id}>`).join(', ');

// "30m", "2h", "1d12h", "1w", ook "2u" (uur). Geeft milliseconden of null.
const UNITS = { s: 1000, m: 60000, h: 3600000, u: 3600000, d: DAY, w: 7 * DAY };
function parseDuration(text) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, '');
  if (!t || !/^(\d+[smhudw])+$/.test(t)) return null;
  let total = 0;
  for (const [, n, u] of t.matchAll(/(\d+)([smhudw])/g)) total += Number(n) * UNITS[u];
  return total > 0 ? total : null;
}
function fmtDuration(ms) {
  const parts = [];
  let r = Math.round(ms / 1000);
  for (const [label, s] of [['w', 604800], ['d', 86400], ['u', 3600], ['m', 60], ['s', 1]]) {
    const n = Math.floor(r / s); if (n) { parts.push(`${n}${label}`); r -= n * s; }
  }
  return parts.join(' ') || '0s';
}

// Zoekt een giveaway op bericht-ID, bericht-link of intern ID
function find(ref) {
  const text = String(ref || '').trim();
  const all = Object.values(store());
  const nums = text.match(/\d{17,20}/g);
  if (nums) { const id = nums[nums.length - 1]; const hit = all.find((g) => g.messageId === id); if (hit) return hit; }
  return store()[text] || null;
}

// Trekt winnaars: gewogen (bonus-entries), niemand wint dubbel, leden die weg zijn worden overgeslagen
async function draw(guild, entries, n, exclude = []) {
  const pool = Object.entries(entries || {}).filter(([u]) => !exclude.includes(u)).map(([u, w]) => ({ u, w: Math.max(1, Number(w) || 1) }));
  const winners = [];
  while (winners.length < n && pool.length) {
    let r = Math.random() * pool.reduce((s, p) => s + p.w, 0);
    let idx = pool.findIndex((p) => (r -= p.w) < 0);
    if (idx < 0) idx = pool.length - 1;
    const [pick] = pool.splice(idx, 1);
    if (guild && !(await guild.members.fetch(pick.u).catch(() => null))) continue; // lid is niet meer in de server
    winners.push(pick.u);
  }
  return winners;
}

// ============================ UITERLIJK ============================
function requirementLines(gw) {
  const out = [];
  if (gw.requiredRoleId) out.push(`${theme.E.shield} Rol: <@&${gw.requiredRoleId}>`);
  if (gw.minDays) out.push(`${theme.E.moon} Minimaal **${gw.minDays}** dag${gw.minDays === 1 ? '' : 'en'} in de server`);
  const bonus = Object.entries(CFG().bonusRoles || {}).filter(([, w]) => Number(w) > 0).map(([r, w]) => `<@&${r}> **+${w}**`);
  if (bonus.length) out.push(`${theme.E.spark} Bonus-entries: ${bonus.join(', ')}`);
  return out;
}

function joinRow(gw, { disabled = false, label } = {}) {
  const c = CFG();
  const b = new ButtonBuilder().setCustomId(`gw_join:${gw.id}`).setStyle(disabled ? ButtonStyle.Secondary : ButtonStyle.Primary)
    .setLabel(label || `${c.joinLabel} • ${count(gw)}`).setDisabled(disabled);
  try { if (c.joinEmoji) b.setEmoji(c.joinEmoji); } catch { /* ongeldige emoji: zonder icoon */ }
  return new ActionRowBuilder().addComponents(b);
}

function runningView(gw) {
  const reqs = requirementLines(gw);
  const e = embed(theme.title('🎉', 'GIVEAWAY'),
    `${theme.LINE}\n# 🏆 ${gw.prize}\n${gw.description ? `${gw.description}\n\n` : ''}Klik op **${CFG().joinLabel}** om kans te maken!\n${theme.LINE}`, theme.COLORS.primary)
    .addFields(
      { name: `${theme.E.crown} Gehost door`, value: `<@${gw.hostId}>`, inline: true },
      { name: `${theme.E.star} Winnaars`, value: `**${gw.winners}**`, inline: true },
      { name: '👥 Deelnemers', value: `**${count(gw)}**`, inline: true },
      { name: '⏳ Eindigt', value: `${ts(gw.endsAt, 'R')}\n${ts(gw.endsAt, 'F')}`, inline: false },
      ...(reqs.length ? [{ name: `${theme.E.scroll} Vereisten`, value: reqs.join('\n'), inline: false }] : []),
    )
    .setImage(theme.urlOf('banner'))
    .setFooter({ ...footer(), text: `${config.footerText} • Eindigt` })
    .setTimestamp(gw.endsAt);
  return { embeds: [e], components: [joinRow(gw)] };
}

function endedView(gw) {
  const winners = gw.winnerIds || [];
  const e = embed(theme.title('🎊', 'GIVEAWAY BEËINDIGD'),
    `${theme.LINE}\n# 🏆 ${gw.prize}\n${theme.LINE}`, theme.COLORS.deep)
    .addFields(
      { name: `${theme.E.crown} Winnaar${winners.length === 1 ? '' : 's'}`, value: winners.length ? mentions(winners) : '*Niemand deed mee, dus er is geen winnaar.*', inline: false },
      { name: `${theme.E.crown} Gehost door`, value: `<@${gw.hostId}>`, inline: true },
      { name: '👥 Deelnemers', value: `**${count(gw)}**`, inline: true },
      { name: '⏳ Geëindigd', value: ts(gw.endedAt || gw.endsAt, 'R'), inline: true },
    )
    .setImage(theme.urlOf('banner'))
    .setFooter({ ...footer(), text: `${config.footerText} • Beëindigd` })
    .setTimestamp(gw.endedAt || gw.endsAt);
  return { embeds: [e], components: [joinRow(gw, { disabled: true, label: `Beëindigd • ${count(gw)}` })] };
}

function cancelledView(gw) {
  const e = embed(theme.title('🚫', 'GIVEAWAY GEANNULEERD'),
    `${theme.LINE}\n# 🏆 ${gw.prize}\n${theme.LINE}\nDeze giveaway is geannuleerd door de staff. Er zijn geen winnaars getrokken.`, theme.COLORS.muted)
    .setImage(theme.urlOf('banner'))
    .setFooter({ ...footer(), text: `${config.footerText} • Geannuleerd` });
  return { embeds: [e], components: [joinRow(gw, { disabled: true, label: 'Geannuleerd' })] };
}

const view = (gw) => (gw.cancelled ? cancelledView(gw) : gw.ended ? endedView(gw) : runningView(gw));

// ============================ BERICHT BIJWERKEN ============================
async function getMessage(client, gw) {
  const ch = await client.channels.fetch(gw.channelId).catch(() => null);
  if (!ch?.messages) return { ch: null, msg: null };
  return { ch, msg: await ch.messages.fetch(gw.messageId).catch(() => null) };
}
async function paint(client, gw) {
  const { msg } = await getMessage(client, gw);
  if (msg) await msg.edit(view(gw)).catch(() => {});
  return msg;
}
// Veel klikken vlak na elkaar = één bewerking (voorkomt rate limits)
function scheduleRepaint(client, id) {
  if (timers.has(id)) return;
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    const gw = store()[id];
    if (gw) paint(client, gw).catch(() => {});
  }, 3000));
}

// ============================ STARTEN ============================
async function start(client, channel, o) {
  const gw = {
    id: newId(), guildId: channel.guild.id, channelId: channel.id, messageId: null,
    prize: o.prize, description: o.description || '', winners: o.winners, hostId: o.hostId,
    createdAt: Date.now(), endsAt: Date.now() + o.durationMs,
    requiredRoleId: o.requiredRoleId || null, minDays: o.minDays || 0,
    entries: {}, ended: false, cancelled: false, winnerIds: [],
  };
  store()[gw.id] = gw; db.save(); // eerst opslaan: een klik direct na het plaatsen moet al werken
  try {
    const payload = { ...view(gw), files: theme.attach(['banner']) };
    if (o.pingRoleId) { payload.content = `<@&${o.pingRoleId}>`; payload.allowedMentions = { roles: [o.pingRoleId] }; }
    const msg = await channel.send(payload);
    gw.messageId = msg.id; db.save();
  } catch (err) { delete store()[gw.id]; db.save(); throw err; }
  sendToChannel(client, 'logs', { embeds: [embed(theme.title('🎉', 'Giveaway gestart'), `<@${gw.hostId}> startte **${gw.prize}** in <#${gw.channelId}>.\n**Winnaars:** ${gw.winners}\n**Eindigt:** ${ts(gw.endsAt, 'F')}\n[Naar de giveaway](${link(gw)})`, theme.COLORS.accent)], allowedMentions: { parse: [] } });
  return gw;
}

// ============================ BEËINDIGEN / REROLL / ANNULEREN ============================
function claimText() {
  const c = CFG();
  if (c.claimText) return c.claimText;
  return config.channels.tickets ? `Open een ticket in <#${config.channels.tickets}> om je prijs te claimen.` : 'Neem contact op met de staff om je prijs te claimen.';
}

async function announce(client, gw, winners, { rerolled = false } = {}) {
  const { ch, msg } = await getMessage(client, gw);
  if (ch && winners.length) {
    const e = embed(theme.title('🎊', rerolled ? 'NIEUWE WINNAAR(S)' : 'WINNAARS BEKEND'),
      `${theme.LINE}\n${rerolled ? '🔁 Er is opnieuw getrokken!\n\n' : ''}Gefeliciteerd ${mentions(winners)}!\nJullie hebben **${gw.prize}** gewonnen. ${theme.E.crown}\n\n${claimText()}\n${theme.LINE}`, theme.COLORS.primary);
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Naar de giveaway').setURL(link(gw)));
    await ch.send({ content: mentions(winners), embeds: [e], components: [row], allowedMentions: { users: winners }, ...(msg ? { reply: { messageReference: msg.id, failIfNotExists: false } } : {}) }).catch(() => {});
  } else if (ch && !rerolled) {
    await ch.send({ embeds: [embed(theme.title('🌙', 'Geen winnaar'), `Er deed niemand mee aan **${gw.prize}**, dus er is geen winnaar getrokken.`, theme.COLORS.deep)] }).catch(() => {});
  }
  if (CFG().dmWinners) {
    for (const id of winners) {
      const u = await client.users.fetch(id).catch(() => null);
      if (!u) continue;
      const e = embed(theme.title('🏆', 'Je hebt gewonnen!'), `${theme.LINE}\nGefeliciteerd! Je hebt **${gw.prize}** gewonnen in **${config.serverName}**. ${theme.E.crown}\n\n${claimText()}\n${theme.LINE}`, theme.COLORS.primary);
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Naar de giveaway').setURL(link(gw)));
      await u.send({ embeds: [e], components: [row] }).catch(() => {}); // DM's dicht? Dan melden we het alleen in het kanaal
    }
  }
}

async function finish(client, gw) {
  if (!gw || gw.ended || gw.cancelled) return null;
  gw.ended = true; gw.endedAt = Date.now(); // meteen markeren: voorkomt dubbel afsluiten
  db.save();
  const guild = await client.guilds.fetch(gw.guildId).catch(() => null);
  gw.winnerIds = await draw(guild, gw.entries, gw.winners);
  db.save();
  await paint(client, gw);
  await announce(client, gw, gw.winnerIds);
  sendToChannel(client, 'logs', { embeds: [embed(theme.title('🎊', 'Giveaway beëindigd'), `**${gw.prize}**\n**Winnaars:** ${gw.winnerIds.length ? mentions(gw.winnerIds) : 'niemand'}\n**Deelnemers:** ${count(gw)}\n[Naar de giveaway](${link(gw)})`, theme.COLORS.accent)], allowedMentions: { parse: [] } });
  return gw.winnerIds;
}

async function reroll(client, gw, n) {
  const guild = await client.guilds.fetch(gw.guildId).catch(() => null);
  const winners = await draw(guild, gw.entries, n || gw.winners, gw.winnerIds || []);
  if (!winners.length) return [];
  gw.history = [...(gw.history || []), gw.winnerIds || []];
  gw.winnerIds = winners; db.save();
  await paint(client, gw);
  await announce(client, gw, winners, { rerolled: true });
  sendToChannel(client, 'logs', { embeds: [embed(theme.title('🔁', 'Giveaway herloot'), `**${gw.prize}**\n**Nieuwe winnaars:** ${mentions(winners)}\n[Naar de giveaway](${link(gw)})`, theme.COLORS.accent)], allowedMentions: { parse: [] } });
  return winners;
}

async function cancel(client, gw) {
  if (!gw || gw.ended || gw.cancelled) return false;
  gw.cancelled = true; gw.endedAt = Date.now(); db.save();
  await paint(client, gw);
  sendToChannel(client, 'logs', { embeds: [embed(theme.title('🚫', 'Giveaway geannuleerd'), `**${gw.prize}** is geannuleerd.\n[Naar de giveaway](${link(gw)})`, theme.COLORS.muted)], allowedMentions: { parse: [] } });
  return true;
}

// ============================ KNOPPEN ============================
const E = require('discord.js').MessageFlags.Ephemeral;
const notice = (title, text, color = theme.COLORS.primary) => ({ embeds: [embed(title, text, color).setTimestamp(null)], flags: E });

async function onJoin(i) {
  const gw = store()[i.customId.split(':')[1]];
  if (!gw || gw.ended || gw.cancelled) return i.reply(notice(theme.title('⏳', 'Te laat'), 'Deze giveaway is al afgelopen, je kunt niet meer meedoen.', theme.COLORS.muted));
  const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id).catch(() => null);
  if (!member) return i.reply(notice('⚠️ Mislukt', 'Ik kon je gegevens niet ophalen. Probeer het zo opnieuw.', theme.COLORS.warn));

  if (gw.entries[i.user.id]) { // al deelnemer: bied uitschrijven aan
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`gw_leave:${gw.id}`).setStyle(ButtonStyle.Danger).setLabel('Uitschrijven').setEmoji('🚪'));
    return i.reply({ ...notice(theme.title('✅', 'Je doet al mee'), `Je staat al in de loting voor **${gw.prize}**.\nWil je toch niet meedoen? Klik dan op **Uitschrijven**.`), components: [row] });
  }
  if (gw.requiredRoleId && !member.roles.cache.has(gw.requiredRoleId)) {
    return i.reply(notice(theme.title('⛔', 'Je voldoet niet aan de vereisten'), `Voor deze giveaway heb je de rol <@&${gw.requiredRoleId}> nodig.`, theme.COLORS.danger));
  }
  if (gw.minDays && (!member.joinedTimestamp || Date.now() - member.joinedTimestamp < gw.minDays * DAY)) {
    return i.reply(notice(theme.title('⛔', 'Je voldoet niet aan de vereisten'), `Je moet minimaal **${gw.minDays}** dag${gw.minDays === 1 ? '' : 'en'} lid van de server zijn om mee te doen.`, theme.COLORS.danger));
  }
  const bonus = Object.entries(CFG().bonusRoles || {}).reduce((s, [r, w]) => s + (member.roles.cache.has(r) ? Number(w) || 0 : 0), 0);
  const weight = 1 + bonus;
  gw.entries[i.user.id] = weight; db.save(); // synchroon: geen kans op dubbele inschrijving
  scheduleRepaint(i.client, gw.id);
  return i.reply(notice(theme.title('🎉', 'Je doet mee!'), `Veel succes met **${gw.prize}**! ${theme.E.crown}\n${weight > 1 ? `${theme.E.spark} Dankzij je rol heb je **${weight}** kansen.\n` : ''}Winnaars worden ${ts(gw.endsAt, 'R')} getrokken.`));
}

async function onLeave(i) {
  const gw = store()[i.customId.split(':')[1]];
  if (!gw || gw.ended || gw.cancelled) return i.update({ embeds: [embed(theme.title('⏳', 'Te laat'), 'Deze giveaway is al afgelopen.', theme.COLORS.muted).setTimestamp(null)], components: [] });
  delete gw.entries[i.user.id]; db.save();
  scheduleRepaint(i.client, gw.id);
  return i.update({ embeds: [embed(theme.title('🚪', 'Uitgeschreven'), `Je doet niet meer mee aan **${gw.prize}**. Je kunt altijd opnieuw op de knop klikken.`, theme.COLORS.muted).setTimestamp(null)], components: [] });
}

// ============================ SCHEDULER ============================
let sweeping = false;
async function sweep(client) {
  if (sweeping) return;
  sweeping = true;
  try {
    const now = Date.now();
    for (const gw of Object.values(store())) {
      if (!gw.ended && !gw.cancelled && gw.endsAt <= now) {
        await finish(client, gw).catch((e) => console.error(`Giveaway ${gw.id} beëindigen mislukt:`, e.message));
      } else if ((gw.ended || gw.cancelled) && (gw.endedAt || gw.endsAt) + CFG().keepDays * DAY <= now) {
        delete store()[gw.id]; db.save();
      } else if (!gw.messageId && gw.createdAt + 5 * 60 * 1000 < now) { // plaatsen mislukt halverwege
        delete store()[gw.id]; db.save();
      }
    }
  } finally { sweeping = false; }
}

let interval = null;
function init(client) {
  if (CFG().enabled === false) return;
  const go = () => { sweep(client); interval = setInterval(() => sweep(client), 5000); };
  if (client.isReady()) go(); else client.once(Events.ClientReady, go);
}

module.exports = { CFG, init, start, finish, reroll, cancel, find, parseDuration, fmtDuration, link, count, mentions, ts, onJoin, onLeave, store, draw, view };
