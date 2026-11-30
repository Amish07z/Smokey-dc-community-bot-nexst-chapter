// /antinuke ... : instellingen van de anti-nuke. Alleen de server-eigenaar (of ID's in config.antinukeAdminIds).
const { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const db = require('../db');
const { E, embed, dm } = require('../utils');
const { cfg, ACTIONS, PRESETS, PUNISHMENTS, dmAdmins } = require('../security');

const commands = [];
const actieChoices = Object.entries(ACTIONS).map(([value, a]) => ({ name: a.label, value }));
const straffChoices = Object.entries(PUNISHMENTS).map(([value, name]) => ({ name, value }));

const allowed = (i) => i.user.id === i.guild.ownerId || (config.antinukeAdminIds || []).includes(i.user.id) || (config.managementRoleIds || []).some((id) => i.member?.roles?.cache?.has(id)) || (config.adminRoleIds || []).some((id) => i.member?.roles?.cache?.has(id));

const STRAF_LABELS = { ban: 'Ban', kick: 'Kick', timeout: 'Timeout', strip: 'Rollen afgepakt' };

async function punishmentOptions(client, c) {
  const entries = Object.entries(c.punishments || {});
  const options = await Promise.all(entries.map(async ([id, record]) => {
    const user = await client.users.fetch(id).catch(() => null);
    const name = user?.tag || user?.username || `Onbekende gebruiker`;
    const date = record.t ? new Date(record.t).toLocaleDateString('nl-NL') : 'datum onbekend';
    return {
      label: `${name}`.slice(0, 100),
      value: id,
      description: `${STRAF_LABELS[record.type] || record.type} • ${date} • ID ${id}`.slice(0, 100),
    };
  }));
  return options.sort((a, b) => a.label.localeCompare(b.label, 'nl'));
}

async function punishmentMenu(client, c, actor, page = 0) {
  const options = await punishmentOptions(client, c);
  const pages = Math.max(1, Math.ceil(options.length / 25));
  const current = Math.max(0, Math.min(pages - 1, page));
  const select = new StringSelectMenuBuilder()
    .setCustomId(`antinuke-punish-restore:${actor}:${current}`)
    .setPlaceholder(`Kies een gestrafte gebruiker • ${current + 1}/${pages}`)
    .setMinValues(1).setMaxValues(1)
    .addOptions(options.slice(current * 25, (current + 1) * 25));
  const rows = [new ActionRowBuilder().addComponents(select)];
  const buttons = [];
  if (current > 0) buttons.push(new ButtonBuilder().setCustomId(`antinuke-punish-page:${actor}:${current - 1}`).setLabel('← Vorige').setStyle(ButtonStyle.Secondary));
  if (current < pages - 1) buttons.push(new ButtonBuilder().setCustomId(`antinuke-punish-page:${actor}:${current + 1}`).setLabel('Volgende →').setStyle(ButtonStyle.Secondary));
  if (buttons.length) rows.push(new ActionRowBuilder().addComponents(buttons));
  return { options, rows, page: current, pages };
}

async function restorePunishment(i, userId) {
  const c = cfg();
  const record = c.punishments?.[userId] || (c.stripped?.[userId]?.length
    ? { type: 'strip', roles: c.stripped[userId], reason: 'Legacy Anti-Nuke strip' }
    : null);
  if (!record) return i.update({ content: `⛔ Voor gebruiker \`${userId}\` is geen geregistreerde Anti-Nuke-straf meer gevonden.`, components: [] });

  const u = await i.client.users.fetch(userId).catch(() => null);
  if (!u) return i.update({ content: `⛔ Discord-gebruiker \`${userId}\` kon niet worden opgehaald. De strafregistratie is behouden.`, components: [] });

  let actionText = '';
  let invite = null;
  try {
    if (record.type === 'ban') {
      const ban = await i.guild.bans.fetch(userId).catch(() => null);
      if (!ban) throw new Error('De geregistreerde ban is niet meer actief.');
      await i.guild.members.unban(userId, `Anti-Nuke herstel door ${i.user.tag}`);
      actionText = 'Ban opgeheven';
      invite = await require('../security').getInvite(i.client, i.guild).catch(() => null);
    } else if (record.type === 'kick') {
      invite = await require('../security').getInvite(i.client, i.guild);
      if (!invite) throw new Error('Geen uitnodiging beschikbaar. Controleer de permissie Uitnodiging maken of stel /antinuke invite in.');
      actionText = 'Kick hersteld door een nieuwe serveruitnodiging';
    } else if (record.type === 'timeout') {
      const member = await i.guild.members.fetch(userId).catch(() => null);
      if (!member) throw new Error('Gebruiker zit niet in de server; de timeout kan niet worden opgeheven.');
      await member.timeout(null, `Anti-Nuke herstel door ${i.user.tag}`);
      actionText = 'Timeout opgeheven';
    } else if (record.type === 'strip') {
      const member = await i.guild.members.fetch(userId).catch(() => null);
      if (!member) throw new Error('Gebruiker zit niet in de server; rollen kunnen niet worden teruggegeven.');
      const top = i.guild.members.me.roles.highest.position;
      const roleIds = record.roles || c.stripped?.[userId] || [];
      const restored = roleIds.filter((id) => {
        const role = i.guild.roles.cache.get(id);
        return role && !role.managed && role.position < top && !member.roles.cache.has(id);
      });
      if (restored.length) await member.roles.add(restored, `Anti-Nuke herstel door ${i.user.tag}`);
      actionText = `${restored.length} rol(len) teruggegeven`;
    } else {
      throw new Error(`Onbekend type Anti-Nuke-straf: ${record.type}`);
    }
  } catch (err) {
    return i.update({ content: `⛔ Herstel niet uitgevoerd: ${err.message}\n\nDe registratie is behouden; je kunt het later opnieuw proberen.`, components: [] });
  }

  delete c.punishments[userId];
  if (c.stripped) delete c.stripped[userId];
  db.save();

  const inviteLine = invite ? `\n\n🔗 **Serveruitnodiging:** ${invite}` : '';
  const victimEmbed = embed('🛡️ Je Anti-Nuke-straf is hersteld',
    `De Anti-Nuke-straf op **${config.serverName}** is teruggedraaid door de serverleiding.\n\n**Herstelactie:** ${actionText}\n**Uitgevoerd door:** ${i.user.tag}${inviteLine}\n\n${invite ? 'Je kunt via de uitnodiging opnieuw deelnemen aan de server.' : 'Je kunt de server weer gebruiken.'}`,
    config.logColor);
  const victimDm = await dm(u, victimEmbed);
  const ownerEmbed = embed('🛡️ Anti-Nuke: straf teruggedraaid',
    `Een geregistreerde Anti-Nuke-straf is hersteld.\n\n**Gebruiker:** ${u.tag || u.username} (\`${userId}\`)\n**Straf:** ${record.type}\n**Herstelactie:** ${actionText}\n**Uitgevoerd door:** ${i.user.tag} (\`${i.user.id}\`)\n**DM aan gebruiker:** ${victimDm ? 'Verstuurd' : 'Mislukt (DM’s gesloten)'}`,
    config.logColor);
  const ownerResults = await dmAdmins(i.client, i.guild, { embeds: [ownerEmbed] }, true);
  const ownerSent = ownerResults.filter((x) => x.ok).length;
  const ownerFailed = ownerResults.length - ownerSent;
  return i.update({
    content: `✅ Anti-Nuke-herstel uitgevoerd voor **${u.tag || u.username}** (\`${userId}\`): **${actionText}**. ${victimDm ? 'DM naar gebruiker verstuurd.' : '⚠️ DM naar gebruiker mislukt.'}${invite ? ' Serveruitnodiging opgenomen in de DM.' : ''}\n📩 Owner/admin-DM's: **${ownerSent} verstuurd**, **${ownerFailed} mislukt**.`,
    components: [],
  });
}

function statusEmbed() {
  const c = cfg();
  const limits = Object.entries(ACTIONS).map(([k, a]) => `• ${a.label}: **${c.limits[k]}**`).join('\n');
  const wl = c.whitelist.length ? c.whitelist.map((id) => `<@${id}> (\`${id}\`)`).join('\n') : '*niemand*';
  const roleWl = (c.whitelistRoles || []).length ? c.whitelistRoles.map((id) => `<@&${id}> (\`${id}\`)`).join('\n') : '*geen rollen*';
  return embed('🛡️ Anti-Nuke', null, config.logColor).addFields(
    { name: 'Status', value: c.enabled ? '🟢 Aan' : '🔴 Uit', inline: true },
    { name: 'Straf', value: PUNISHMENTS[c.punishment], inline: true },
    { name: 'Tijdvenster', value: `${c.window} seconden`, inline: true },
    { name: 'Langzame aanval (slowburn)', value: `max **${c.slowburn}** destructieve acties per uur (bans, kicks, verwijderde kanalen/rollen, prunes)`, inline: true },
    { name: 'Uitnodiging voor slachtoffers', value: c.inviteUrl || config.inviteUrl || '*automatisch (de bot maakt zelf een link van 7 dagen)*' },
    { name: 'Limieten (max acties per tijdvenster)', value: limits },
    { name: 'Whitelist • Gebruikers', value: wl.slice(0,1024) },
    { name: 'Whitelist • Rollen', value: roleWl.slice(0,1024) },
    { name: 'Bekende nuke-bots', value: Object.keys(c.badBots).length ? Object.keys(c.badBots).map((id) => `\`${id}\``).join(', ').slice(0, 1024) : '*geen*', inline: true },
    { name: 'Openstaande Anti-Nuke-straffen', value: `${Object.keys(c.punishments || {}).length} persoon/personen (herstel via /antinuke herstel)`, inline: true },
  );
}

commands.push({
  level: 'management',
  data: new SlashCommandBuilder().setName('antinuke').setDescription('Anti-nuke beveiliging instellen (alleen server-eigenaar)')
    .addSubcommand((s) => s.setName('status').setDescription('Toon alle anti-nuke instellingen'))
    .addSubcommand((s) => s.setName('aan').setDescription('Zet de anti-nuke aan'))
    .addSubcommand((s) => s.setName('uit').setDescription('Zet de anti-nuke uit'))
    .addSubcommand((s) => s.setName('setlimit').setDescription('Stel in hoeveel acties iemand binnen het tijdvenster mag doen')
      .addStringOption((o) => o.setName('actie').setDescription('Welke actie').setRequired(true).addChoices(...actieChoices))
      .addIntegerOption((o) => o.setName('aantal').setDescription('Max aantal (0 = meteen straf)').setRequired(true).setMinValue(0).setMaxValue(50)))
    .addSubcommand((s) => s.setName('punishment').setDescription('Kies de straf bij een overtreding')
      .addStringOption((o) => o.setName('straf').setDescription('Straf').setRequired(true).addChoices(...straffChoices)))
    .addSubcommand((s) => s.setName('window').setDescription('Tijdvenster waarin de acties geteld worden')
      .addIntegerOption((o) => o.setName('seconden').setDescription('Seconden (5 t/m 600)').setRequired(true).setMinValue(5).setMaxValue(600)))
    .addSubcommand((s) => s.setName('preset').setDescription('Zet alle limieten, tijdvenster en slowburn in één keer')
      .addStringOption((o) => o.setName('niveau').setDescription('strikt = standaard voor nieuwe installaties, normaal = ruimer').setRequired(true).addChoices(...Object.keys(PRESETS).map((k) => ({ name: k, value: k })))))
    .addSubcommand((s) => s.setName('slowburn').setDescription('Max destructieve acties per uur (vangt aanvallen die over een uur verspreid worden)')
      .addIntegerOption((o) => o.setName('aantal').setDescription('Aantal per uur (3 t/m 500)').setRequired(true).setMinValue(3).setMaxValue(500)))
    .addSubcommand((s) => s.setName('herstel').setDescription('Kies een geregistreerde Anti-Nuke-straf om terug te draaien'))
    .addSubcommand((s) => s.setName('bot-vrijgeven').setDescription('Haal een bot van de lijst met bekende nuke-bots af en unban hem')
      .addStringOption((o) => o.setName('bot_id').setDescription('ID van de bot').setRequired(true)))
    .addSubcommand((s) => s.setName('invite').setDescription('Vaste serverlink die slachtoffers van een nuke per DM krijgen (leeg = automatisch)')
      .addStringOption((o) => o.setName('link').setDescription('Bijv. https://discord.gg/jouwlink — leeg laten om terug te gaan naar automatisch')))
    .addSubcommand((s) => s.setName('whitelist-add').setDescription('Geef iemand vrijstelling van de anti-nuke (ook voor andere bots)')
      .addUserOption((o) => o.setName('user').setDescription('Gebruiker of bot').setRequired(true)))
    .addSubcommand((s) => s.setName('whitelist-remove').setDescription('Haal iemand van de whitelist')
      .addUserOption((o) => o.setName('user').setDescription('Gebruiker of bot').setRequired(true))),
  async execute(i) {
    if (!allowed(i)) return i.reply({ content: '⛔ Alleen de server-eigenaar of bevoegde managementrol kan de anti-nuke aanpassen.', flags: E });
    const c = cfg();
    const sub = i.options.getSubcommand();
    // Elke wijziging via /antinuke gaat ook als DM naar config.antinukeAdminIds
    const done = (msg) => {
      db.save();
      dmAdmins(i.client, i.guild, { embeds: [embed('🛡️ Anti-Nuke: instelling gewijzigd', `${i.user} (\`${i.user.username}\`) gebruikte \`/antinuke ${sub}\`\n\n${msg}`, config.logColor)] });
      return i.reply({ content: msg, embeds: [statusEmbed()], flags: E });
    };

    if (sub === 'status') return i.reply({ embeds: [statusEmbed()], flags: E });
    if (sub === 'aan') { c.enabled = true; return done('✅ Anti-nuke staat **aan**.'); }
    if (sub === 'uit') { c.enabled = false; return done('⚠️ Anti-nuke staat **uit**.'); }
    if (sub === 'setlimit') {
      const k = i.options.getString('actie'); const n = i.options.getInteger('aantal');
      c.limits[k] = n; return done(`✅ Limiet voor **${ACTIONS[k].label}** is nu **${n}**.`);
    }
    if (sub === 'punishment') { c.punishment = i.options.getString('straf'); return done(`✅ Straf is nu **${PUNISHMENTS[c.punishment]}**.`); }
    if (sub === 'window') { c.window = i.options.getInteger('seconden'); return done(`✅ Tijdvenster is nu **${c.window} seconden**.`); }
    if (sub === 'preset') {
      const p = PRESETS[i.options.getString('niveau')];
      c.window = p.window; c.slowburn = p.slowburn; Object.assign(c.limits, p.limits);
      return done(`✅ Preset **${i.options.getString('niveau')}** toegepast (tijdvenster ${p.window}s, slowburn ${p.slowburn}/uur).`);
    }
    if (sub === 'slowburn') { c.slowburn = i.options.getInteger('aantal'); return done(`✅ Slowburn staat op **${c.slowburn}** destructieve acties per uur.`); }
    if (sub === 'herstel') {
      const menu = await punishmentMenu(i.client, c, i.user.id);
      if (!menu.options.length) return i.reply({ content: 'Er zijn geen openstaande, geregistreerde Anti-Nuke-straffen om te herstellen.', flags: E });
      return i.reply({
        content: `Kies hieronder welke gestrafte gebruiker je wilt herstellen. Dit overzicht komt uit de opgeslagen Anti-Nuke-straffen en bevat dus ook gebruikers die momenteel verbannen zijn of niet meer in de server zitten.\n**${menu.options.length}** openstaande straf(fen).`,
        components: menu.rows,
        flags: E,
      });
    }
    if (sub === 'bot-vrijgeven') {
      const id = i.options.getString('bot_id').trim();
      if (!/^\d{15,25}$/.test(id)) return i.reply({ content: '⛔ Dat is geen geldig ID.', flags: E });
      const was = !!c.badBots[id]; delete c.badBots[id];
      const unbanned = await i.guild.members.unban(id, `Anti-nuke: vrijgegeven door ${i.user.tag}`).then(() => true).catch(() => false);
      return done(`✅ \`${id}\` ${was ? 'staat niet meer op de lijst met nuke-bots' : 'stond niet op de lijst'}${unbanned ? ' en is geunbanned' : ''}.`);
    }
    if (sub === 'invite') {
      const link = (i.options.getString('link') || '').trim();
      if (!link) { c.inviteUrl = null; return done('✅ Uitnodiging staat op **automatisch**.'); }
      if (!/^https?:\/\/(www\.)?(discord\.gg|discord(app)?\.com\/invite)\/[\w-]+\/?$/i.test(link)) return i.reply({ content: '⛔ Dat is geen geldige Discord-uitnodiging (bijv. `https://discord.gg/jouwlink`).', flags: E });
      c.inviteUrl = link; return done('✅ Uitnodiging voor slachtoffers is ingesteld.');
    }
    if (sub === 'whitelist-add') {
      const u = i.options.getUser('user');
      if (!c.whitelist.includes(u.id)) c.whitelist.push(u.id);
      return done(`✅ ${u} staat op de whitelist.`);
    }
    if (sub === 'whitelist-remove') {
      const u = i.options.getUser('user');
      c.whitelist = c.whitelist.filter((id) => id !== u.id);
      return done(`✅ ${u} staat niet meer op de whitelist.`);
    }
  },
});


const components = [
  {
    match: (id) => id.startsWith('antinuke-punish-restore:'),
    async execute(i) {
      const [, actor] = i.customId.split(':');
      if (i.user.id !== actor) return i.reply({ content: 'Alleen degene die dit herstelmenu heeft geopend kan het gebruiken.', flags: E });
      if (!allowed(i)) return i.reply({ content: '⛔ Je bent niet bevoegd om Anti-Nuke-straffen te herstellen.', flags: E });
      return restorePunishment(i, i.values[0]);
    },
  },
  {
    match: (id) => id.startsWith('antinuke-punish-page:'),
    async execute(i) {
      const [, actor, pageText] = i.customId.split(':');
      if (i.user.id !== actor) return i.reply({ content: 'Alleen degene die dit herstelmenu heeft geopend kan het gebruiken.', flags: E });
      if (!allowed(i)) return i.reply({ content: '⛔ Je bent niet bevoegd om Anti-Nuke-straffen te herstellen.', flags: E });
      const menu = await punishmentMenu(i.client, cfg(), actor, Number(pageText) || 0);
      if (!menu.options.length) return i.update({ content: 'Er zijn geen openstaande Anti-Nuke-straffen meer.', components: [] });
      return i.update({ content: `Kies hieronder welke gestrafte gebruiker je wilt herstellen. **${menu.options.length}** openstaande straf(fen).`, components: menu.rows });
    },
  },
];

module.exports = { commands, components };
