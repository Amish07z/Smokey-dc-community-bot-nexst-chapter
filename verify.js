// Regels accepteren: nieuwe leden zien alleen het regels-kanaal met een knop. Pas na het klikken krijgen ze de lid-rol
// (config.memberRoleId), waardoor alle kanalen opengaan die bij die rol horen. Alleen actief als config.verify.enabled = true.
// De bot plaatst/bewerkt het bericht zelf bij het opstarten (alleen als de tekst gewijzigd is) en onthoudt het in data.json.
const { Events, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P } = require('discord.js');
const crypto = require('crypto');
const config = require('./config');
const db = require('./db');
const { embed, E, sendToChannel } = require('./utils');
const theme = require('./theme');

// ===== Instellingen (config.verify in config.js) =====
const CFG = {
  channelId: '',
  categoryId: '',
  buttonLabel: 'Ik ga akkoord met de regels',
  intro: 'Door deel te nemen ga je akkoord met deze regels.',
  rules: [],
  ...(config.verify || {}),
};
const BRAND = config.serverName;
const COLOR = theme.COLORS.primary; // kleur van de embed (neon paars)
const STYLE = ButtonStyle.Primary;  // dichtst bij paars wat Discord-knoppen toestaan
const BUTTON_ID = 'rules_accept';
const KEY = 'verify';
const INTRO = CFG.intro;
const RULES = CFG.rules;

// ===== Embed + knop =====
function buildPanel(guild) {
  const e = embed(theme.title(theme.E.scroll, `${BRAND} • De Regels`), `${theme.LINE}\n${INTRO}\n${theme.LINE}`, COLOR).setTimestamp(null);
  RULES.forEach(([name, text], n) => e.addFields({ name: `${theme.E.star} ${n + 1}. ${name}`, value: text }));
  e.addFields({ name: '​', value: `${theme.E.crown} **Klik op de knop hieronder om de regels te accepteren.** Daarna gaan alle kanalen voor je open en begint jouw volgende hoofdstuk.` });
  e.setFooter({ text: `${config.footerText} • ${theme.TAGLINE}`, ...(theme.logoUrl() ? { iconURL: theme.logoUrl() } : {}) });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(BUTTON_ID).setLabel(CFG.buttonLabel).setEmoji('👑').setStyle(STYLE));
  return theme.brandify({ embeds: [e], components: [row] }, { logo: true, banner: true });
}

// Plaatst het paneel of bewerkt het bestaande (alleen als de inhoud veranderd is, zodat er geen "(bewerkt)" bij elke start komt)
async function ensurePanel(client, { force = false } = {}) {
  const ch = await client.channels.fetch(CFG.channelId).catch(() => null);
  if (!ch?.isTextBased?.()) throw new Error(`Kanaal ${CFG.channelId || '(leeg)'} niet gevonden of geen tekstkanaal (check config.verify.channelId; heeft de bot toegang?)`);
  const payload = buildPanel(ch.guild);
  const hash = crypto.createHash('sha1').update(JSON.stringify(payload.embeds[0].toJSON()) + CFG.buttonLabel + STYLE).digest('hex').slice(0, 12);
  const ref = db.data.panels?.[KEY];

  let msg = ref && ref.channelId === ch.id ? await ch.messages.fetch({ message: ref.messageId, force: true }).catch(() => null) : null;
  if (!msg) { // na verlies van data.json: eigen bericht met de knop terugvinden
    const recent = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = recent?.find((m) => m.author.id === client.user.id && m.components?.some((r) => r.components?.some((c) => c.customId === BUTTON_ID))) || null;
  }
  if (msg) {
    if (!force && ref?.messageId === msg.id && ref.hash === hash) return { msg, created: false, changed: false };
    await msg.edit({ ...payload, attachments: [] });
    db.setPanel(KEY, { channelId: ch.id, messageId: msg.id, hash });
    return { msg, created: false, changed: true };
  }
  msg = await ch.send(payload);
  db.setPanel(KEY, { channelId: ch.id, messageId: msg.id, hash });
  return { msg, created: true, changed: true };
}

// ===== Knop afhandelen =====
const memberRole = (guild) => (config.memberRoleId ? guild.roles.cache.get(config.memberRoleId) : null) || null;

async function onInteraction(i) {
  if (!i.isButton() || i.customId !== BUTTON_ID || i.guildId !== config.guildId) return;
  try {
    const role = memberRole(i.guild);
    if (!role) return await i.reply({ embeds: [embed('⚠️ Rol niet gevonden', 'De lid-rol bestaat niet (meer) of is niet ingesteld (config.memberRoleId). Meld dit bij de staff.', COLOR)], flags: E });
    const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id);
    if (member.roles.cache.has(role.id)) {
      return await i.reply({ embeds: [embed(theme.title(theme.E.crown, 'Je bent al lid van het koninkrijk'), 'Je hebt de regels al geaccepteerd en hebt toegang tot de server. Veel plezier!', COLOR)], flags: E });
    }
    await member.roles.add(role, 'Regels geaccepteerd');
    if (config.newMemberRoleId && member.roles.cache.has(config.newMemberRoleId)) await member.roles.remove(config.newMemberRoleId, 'Regels geaccepteerd').catch(() => {});
    await i.reply({ embeds: [embed(theme.title(theme.E.crown, 'Regels geaccepteerd'), `Welkom bij **${BRAND}**! ${theme.E.spark}\nJe hebt de rol <@&${role.id}> gekregen; alle kanalen voor jouw rol zijn nu zichtbaar.\n\n*${theme.TAGLINE}*`, COLOR)], flags: E });
    sendToChannel(i.client, 'logs', { embeds: [embed(theme.title(theme.E.scroll, 'Regels geaccepteerd'), `${member} heeft de regels geaccepteerd en de rol <@&${role.id}> gekregen.`, theme.COLORS.accent)], allowedMentions: { parse: [] } });
  } catch (err) {
    console.error('Regels accepteren mislukt (staat de bot-rol boven de lid-rol en heeft hij "Rollen beheren"?):', err.message);
    const msg = { content: '❌ Het geven van de rol is mislukt. Meld dit bij de staff.', flags: E };
    if (i.replied || i.deferred) i.followUp(msg).catch(() => {}); else i.reply(msg).catch(() => {});
  }
}

// ===== Controle: wat zien nieuwe leden (zonder lid-rol) nu nog? =====
const CH_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildForum, ChannelType.GuildCategory];
async function audit(guild) {
  const everyone = guild.roles.everyone;
  const role = memberRole(guild);
  const me = guild.members.me;
  const problems = [];
  if (!me?.permissions.has(P.ManageRoles)) problems.push('De bot mist de permissie **Rollen beheren**.');
  else if (role && me.roles.highest.comparePositionTo(role) <= 0) problems.push(`De bot-rol staat niet **boven** ${role}. Sleep de bot-rol hoger in Serverinstellingen > Rollen.`);
  if (!role) problems.push('De lid-rol is niet gevonden (config.memberRoleId).');

  const chans = await guild.channels.fetch();
  const landing = chans.get(CFG.channelId);
  if (landing) {
    const p = landing.permissionsFor(everyone);
    if (!p.has(P.ViewChannel)) problems.push(`${landing} is niet zichtbaar voor @everyone: nieuwe leden zien de regels niet.`);
    if (p.has(P.SendMessages)) problems.push(`@everyone kan in ${landing} typen (gebruik de optie rechten:Ja).`);
  }
  const visible = [...chans.values()].filter((c) => c && CH_TYPES.includes(c.type) && c.id !== CFG.channelId && c.parentId !== CFG.categoryId && c.id !== CFG.categoryId
    && c.type !== ChannelType.GuildCategory && c.permissionsFor(everyone)?.has(P.ViewChannel));
  return { problems, visible };
}

// Zet het regels-kanaal goed: @everyone mag lezen maar niet typen, leden zien het niet meer, kanaal in de gekozen categorie
async function applyPermissions(guild) {
  const ch = await guild.channels.fetch(CFG.channelId);
  const role = memberRole(guild);
  if (CFG.categoryId && ch.parentId !== CFG.categoryId) await ch.setParent(CFG.categoryId, { lockPermissions: false, reason: 'Regels-accepteren: kanaal verplaatst' }).catch(() => {});
  await ch.permissionOverwrites.edit(guild.roles.everyone, {
    ViewChannel: true, ReadMessageHistory: true, SendMessages: false, AddReactions: false,
    CreatePublicThreads: false, CreatePrivateThreads: false, SendMessagesInThreads: false,
  }, { reason: 'Regels-accepteren: alleen lezen' });
  if (role) await ch.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: 'Regels-accepteren: verborgen na accepteren' });
}

let handler = null;
let timer = null;
let onReady = null;
function init(client) {
  destroy(client);
  if (!config.verify?.enabled) return; // regels-accepteren staat uit
  handler = onInteraction;
  client.on(Events.InteractionCreate, handler);
  const run = () => {
    timer = setTimeout(() => ensurePanel(client)
      .then((r) => { if (r.changed) console.log(`✅ Regels-accepteren ${r.created ? 'geplaatst' : 'bijgewerkt'} in <#${CFG.channelId}>.`); })
      .catch((e) => console.error('❌ Regels-accepteren plaatsen mislukt:', e.message)), 6000);
  };
  if (client.isReady()) run(); else { onReady = run; client.once(Events.ClientReady, onReady); }
}
function destroy(client) {
  if (handler) client.removeListener(Events.InteractionCreate, handler);
  if (onReady) client.removeListener(Events.ClientReady, onReady);
  if (timer) clearTimeout(timer);
  handler = onReady = timer = null;
}

module.exports = { init, destroy, ensurePanel, buildPanel, audit, applyPermissions, onInteraction, CFG };
