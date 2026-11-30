const {
  SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType, PermissionFlagsBits, OverwriteType,
} = require('discord.js');
const config = require('../config');
const db = require('../db');
const { E, hasLevel, embed, dm, logAction } = require('../utils');
const theme = require('../theme');
const { collectMessages, summaryEmbed, postTranscript } = require('../transcript');
const crypto = require('crypto');

const commands = [];
const components = [];
const P = PermissionFlagsBits;
const G = theme.COLORS.primary;

const typeOf = (key) => config.ticketTypes.find((t) => t.key === key);
const notTicket = (i) => i.reply({ content: 'Dit commando werkt alleen in een ticketkanaal.', flags: E });

// Geeft de ticket van dit kanaal terug. Tickets die niet door deze bot zijn aangemaakt (bijv. door de oude bot)
// worden herkend aan de ticket-categorie of het kanaal-onderwerp en dan automatisch overgenomen.
function getTicket(ch) {
  if (db.data.tickets[ch.id]) return db.data.tickets[ch.id];
  if (ch.type !== ChannelType.GuildText) return null;
  const cats = [...config.ticketTypes.map((t) => t.categoryId), config.ticketCategoryId].filter(Boolean);
  const inCat = ch.parentId && cats.includes(ch.parentId);
  if (!inCat && !(ch.topic || '').startsWith('Ticket van')) return null;
  const owner = ch.permissionOverwrites.cache.find((o) => o.type === OverwriteType.Member && o.id !== ch.client.user.id);
  const type = config.ticketTypes.find((t) => ch.name.startsWith(t.key)) || config.ticketTypes.find((t) => t.categoryId && t.categoryId === ch.parentId);
  const t = { userId: owner?.id || null, type: type?.key || 'overig', claimedBy: null, createdAt: ch.createdTimestamp };
  db.setTicket(ch.id, t);
  return t;
}

// ================= TICKETPANEL =================
const panelPayload = () => {
  const menu = new StringSelectMenuBuilder().setCustomId('ticket_create').setPlaceholder('Kies een categorie...')
    .addOptions(config.ticketTypes.map((t) => ({ label: t.label, value: t.key, description: t.description, emoji: t.emoji })));
  const list = config.ticketTypes.map((t) => `> ${t.emoji} **${t.label}** — ${t.description}`).join('\n');
  const e = embed(theme.title(theme.E.ticket, 'Tickets • Hulp van de Kroonwachters'),
    `${theme.LINE}\nHulp nodig, een vraag of iets te melden? Open hieronder een ticket en een staff-lid helpt je zo snel mogelijk.\n${theme.LINE}\n\n${list}\n\n${theme.E.moon} *Eén ticket per persoon tegelijk. Misbruik kan leiden tot een sanctie.*`, G)
    .setFooter({ text: `${config.footerText} • ${theme.TAGLINE}`, ...(theme.logoUrl() ? { iconURL: theme.logoUrl() } : {}) });
  return theme.brandify({ embeds: [e], components: [new ActionRowBuilder().addComponents(menu)] }, { logo: true, banner: true });
};

commands.push({
  level: 'management',
  data: new SlashCommandBuilder().setName('ticketpanel').setDescription('Plaats het ticketpanel')
    .addChannelOption((o) => o.setName('kanaal').setDescription('Kanaal waarin het panel geplaatst wordt').setRequired(true).addChannelTypes(ChannelType.GuildText)),
  async execute(i) {
    const target = i.options.getChannel('kanaal') || i.channel;
    await target.send(panelPayload());
    return i.reply({ content: `✅ Ticketpanel geplaatst in ${target}.`, flags: E });
  },
});

// ================= HULPJES =================
const introEmbed = (type, user) => embed(theme.title(type.emoji || theme.E.ticket, `${type.label} ticket`),
  `${theme.LINE}\nWelkom ${user}!\nBeschrijf hieronder zo duidelijk mogelijk je vraag of probleem. Een staff-lid helpt je zo snel mogelijk.\n${theme.LINE}`, G)
  .addFields({ name: `${theme.E.book} Categorie`, value: type.label, inline: true }, { name: `${theme.E.moon} Status`, value: 'Open', inline: true });
const ticketButtons = () => [new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('ticket_close').setLabel('Sluiten').setEmoji('🔒').setStyle(ButtonStyle.Danger))];

// ================= TICKET AANMAKEN =================
components.push({
  match: (id) => id === 'ticket_create',
  async execute(i, client) {
    const type = typeOf(i.values[0]);
    if (!type) return i.reply({ content: 'Onbekende categorie.', flags: E });

    const existing = Object.entries(db.data.tickets).find(([, t]) => t.userId === i.user.id);
    if (existing) {
      if (i.guild.channels.cache.has(existing[0])) return i.reply({ content: `Je hebt al een open ticket: <#${existing[0]}>`, flags: E });
      db.deleteTicket(existing[0]);
    }
    await i.deferReply({ flags: E });

    const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
    const staffIds = [...(config.ticketRoleIds || []), ...(config.staffRoleIds || []), ...(config.managementRoleIds || [])].filter((id) => id && i.guild.roles.cache.has(id));
    const overwrites = [
      { id: i.guild.id, deny: [P.ViewChannel] },
      { id: i.user.id, allow },
      { id: client.user.id, allow: [...allow, P.ManageChannels] },
      ...staffIds.map((id) => ({ id, allow })),
    ];
    const name = `${type.key}-${i.user.username}`.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 90);
    const parent = type.categoryId || config.ticketCategoryId || null;
    const ch = await i.guild.channels.create({
      name, type: ChannelType.GuildText, parent: parent && i.guild.channels.cache.has(parent) ? parent : null,
      permissionOverwrites: overwrites, topic: `Ticket van ${i.user.username} — ${type.label}`,
    });
    const t = { userId: i.user.id, type: type.key, claimedBy: null, createdAt: Date.now() };
    db.setTicket(ch.id, t);

    const pings = (config.ticketRoleIds || []).filter((id) => i.guild.roles.cache.has(id)).map((id) => `<@&${id}>`).join(' ');
    await ch.send({
      ...theme.brandify({ embeds: [introEmbed(type, i.user)] }, { logo: true }),
      content: `${i.user} ${pings}`.trim(), components: ticketButtons(),
      allowedMentions: { parse: ['users', 'roles'] },
    });
    logAction(client, i, theme.title(theme.E.ticket, 'Ticket geopend'), `${i.user} opende ticket ${ch} (${type.label}).`);
    return i.editReply(`✅ Ticket aangemaakt: ${ch}`);
  },
});

// ================= CLAIM =================
commands.push({
  level: 'ticket',
  data: new SlashCommandBuilder().setName('claim').setDescription('Claim deze ticket'),
  async execute(i) {
    const t = getTicket(i.channel);
    if (!t) return notTicket(i);
    if (t.claimedBy) return i.reply({ content: `Deze ticket is al geclaimd door <@${t.claimedBy}>.`, flags: E });
    t.claimedBy = i.user.id; db.setTicket(i.channel.id, t);
    return i.reply({ embeds: [embed(theme.title('🙋', 'Ticket geclaimd'), `${i.user} behandelt deze ticket.`, G)] });
  },
});

// ================= CLOSE (+ transcript) =================
async function closeTicket(i, client, reason = 'Geen reden opgegeven') {
  const t = getTicket(i.channel);
  if (!t) return notTicket(i);
  if (i.user.id !== t.userId && !hasLevel(i.member, 'ticket')) return i.reply({ content: 'Alleen staff of de ticketeigenaar kan dit sluiten.', flags: E });
  if (!config.channels.ticketLogs) return i.reply({ content: '⚠️ Er is geen transcript-kanaal ingesteld (`channels.ticketLogs` in config.js). De ticket blijft open zodat er niets verloren gaat.', flags: E });

  await i.reply({ embeds: [embed(theme.title('🔒', 'Ticket wordt gesloten'), `Gesloten door ${i.user}.\n**Reden:** ${reason}\n\nHet transcript wordt opgeslagen en dit kanaal wordt zo verwijderd.\n\n*${theme.TAGLINE}*`, G)] });

  const msgs = await collectMessages(i.channel);
  const type = typeOf(t.type);
  const summary = summaryEmbed({
    channelName: i.channel.name, ownerId: t.userId || i.user.id, closedBy: i.user,
    categorie: type?.label || t.type, count: msgs.length, reden: reason,
  });
  let sent = null;
  try { sent = await postTranscript(client, summary, msgs, i.channel.name, { categorie: type?.label || t.type, closedByName: i.member?.displayName || i.user.username }); }
  catch (err) { console.error('Transcript mislukt:', err); }
  if (!sent) {
    return i.followUp({ content: '⚠️ Het transcript kon niet worden geplaatst (check `channels.ticketLogs` en de permissies van de bot). De ticket blijft open.', flags: E });
  }
  logAction(client, i, theme.title('🔒', 'Ticket gesloten'), `${i.user} sloot ticket **#${i.channel.name}** van <@${t.userId}>.\nReden: ${reason}`);
  if (t.userId) { const owner = await client.users.fetch(t.userId).catch(() => null); if (owner) dm(owner, summary); }

  db.deleteTicket(i.channel.id);
  setTimeout(() => i.channel.delete().catch(() => {}), 4000);
}
components.push({ match: (id) => id === 'ticket_close', execute: (i, c) => closeTicket(i, c) });
commands.push({
  level: 'ticket',
  data: new SlashCommandBuilder().setName('close').setDescription('Sluit deze ticket')
    .addStringOption((o) => o.setName('reden').setDescription('Reden van sluiten').setRequired(true)),
  execute: (i, c) => closeTicket(i, c, i.options.getString('reden') || undefined),
});

// ================= ADD / REMOVE / RENAME =================
commands.push({
  level: 'ticket',
  data: new SlashCommandBuilder().setName('add').setDescription('Voeg een gebruiker toe aan deze ticket')
    .addUserOption((o) => o.setName('user').setDescription('Wie toevoegen?').setRequired(true)),
  async execute(i) {
    if (!getTicket(i.channel)) return notTicket(i);
    const user = i.options.getUser('user');
    await i.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
    return i.reply({ embeds: [embed(theme.title('➕', 'Toegevoegd'), `${user} is toegevoegd aan de ticket door ${i.user}.`, G)] });
  },
});

commands.push({
  level: 'ticket',
  data: new SlashCommandBuilder().setName('remove').setDescription('Verwijder een gebruiker uit deze ticket')
    .addUserOption((o) => o.setName('user').setDescription('Wie verwijderen?').setRequired(true)),
  async execute(i) {
    const t = getTicket(i.channel);
    if (!t) return notTicket(i);
    const user = i.options.getUser('user');
    if (user.id === t.userId) return i.reply({ content: 'Je kunt de eigenaar van de ticket niet verwijderen. Gebruik /close.', flags: E });
    await i.channel.permissionOverwrites.delete(user.id);
    return i.reply({ embeds: [embed(theme.title('➖', 'Verwijderd'), `${user} is verwijderd uit de ticket door ${i.user}.`, G)] });
  },
});

commands.push({
  level: 'ticket',
  data: new SlashCommandBuilder().setName('rename').setDescription('Hernoem deze ticket')
    .addStringOption((o) => o.setName('naam').setDescription('Nieuwe naam').setRequired(true).setMaxLength(90)),
  async execute(i) {
    if (!getTicket(i.channel)) return notTicket(i);
    const naam = i.options.getString('naam').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 90);
    await i.reply({ content: `✏️ Hernoemen naar **${naam}**... (Discord limiet: 2x per 10 min)`, flags: E });
    await i.channel.setName(naam);
  },
});

// ================= PANEEL AUTOMATISCH PLAATSEN =================
// Zet het ticketpaneel in config.channels.tickets, of werkt het bij als het ontwerp veranderd is.
async function ensurePanel(client) {
  const id = config.channels.tickets;
  if (!id) return;
  const ch = await client.channels.fetch(id).catch(() => null);
  if (!ch?.isTextBased?.()) return console.error('❌ Ticketkanaal niet gevonden (check config.channels.tickets; heeft de bot toegang?).');
  const payload = panelPayload();
  const hash = crypto.createHash('sha1').update(JSON.stringify(payload.embeds[0].toJSON()) + JSON.stringify(payload.components[0].toJSON())).digest('hex').slice(0, 12);
  const ref = db.data.panels?.tickets;
  let msg = ref && ref.channelId === ch.id ? await ch.messages.fetch({ message: ref.messageId, force: true }).catch(() => null) : null;
  if (!msg) { // na verlies van data.json: eigen paneel terugvinden
    const recent = await ch.messages.fetch({ limit: 50 }).catch(() => null);
    msg = recent?.find((m) => m.author.id === client.user.id && m.components?.some((r) => r.components?.some((c) => c.customId === 'ticket_create'))) || null;
  }
  if (msg) {
    if (ref?.messageId === msg.id && ref.hash === hash) return;
    await msg.edit({ ...payload, attachments: [] });
    db.setPanel('tickets', { channelId: ch.id, messageId: msg.id, hash });
    return console.log(`✅ Ticketpaneel bijgewerkt in <#${ch.id}>.`);
  }
  msg = await ch.send(payload);
  db.setPanel('tickets', { channelId: ch.id, messageId: msg.id, hash });
  console.log(`✅ Ticketpaneel geplaatst in <#${ch.id}>.`);
}

module.exports = { commands, components, ensurePanel };
