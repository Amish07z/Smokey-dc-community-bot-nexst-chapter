require('dotenv').config();

// ============================================================================
//  CONFIG – Community Discord Bot
//  Vul hier je eigen rol- en kanaal-ID's in (Discord: Instellingen > Geavanceerd > Ontwikkelaarsmodus,
//  daarna rechtsklikken op een rol/kanaal > "ID kopiëren"). Leeg laten = die functie staat uit.
// ============================================================================
module.exports = {
  token: process.env.TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID,

  serverName: 'Nexst Chapter',           // naam van je server (komt in DM's en embeds)
  footerText: 'Nexst Chapter',           // footer onder alle embeds
  tagline: 'Together for the next chapter.',
  color: 0x9333ea,                       // standaardkleur van embeds (neon paars, zie theme.js)
  logColor: 0x9333ea,                    // kleur van logs en panelen

  // ===== HUISSTIJL (zie theme.js) =====
  // Logo en banner staan in /assets en worden automatisch als bijlage meegestuurd.
  // Liever vaste links? Upload ze één keer in een (privé) Discord-kanaal, kopieer de link en plak die hier.
  // Met logoUrl krijgen ook alle gewone embeds een logo-icoontje in de footer.
  brand: {
    logoUrl: '',
    bannerUrl: '',
  },

  // ===== TOEGANG =====
  // Wie mag wat? Server-eigenaar en ownerIds mogen alles.
  //  - admin      = server-eigenaar + ownerIds (anti-nuke, /sync, /reload, /changelog, ...)
  //  - management = managementRoleIds, of iedereen met Discord-recht "Beheerder" (ban, unban, /role, /ticketpanel, ...)
  //  - staff      = staffRoleIds (+ management), of iedereen met Discord-recht "Leden timeouten" (warn, mute, kick, clear, tickets, ...)
  ownerIds: [
    // 'JOUW_DISCORD_USER_ID',
  ],
  adminRoleIds: [
    '1577026786246795407', // DEV — hoogste botrechten (admin-niveau)
  ],
  managementRoleIds: [
    '1577026786246795407', // DEV — managementrechten voor botcommando's
  ],
  staffRoleIds: [
    // 'ROL_ID_MODERATOR',
  ],
  // Rollen die tickets mogen zien en beheren (/claim, /close, /add, /remove, /rename). Geen moderatierechten.
  ticketRoleIds: [
    '1577026786221498532', // ticket support
  ],

  // ===== ANTI-NUKE =====
  antinukeAdminIds: [],        // extra mensen die /antinuke mogen beheren (naast eigenaar en ownerIds)
  antinukeDmIds: [],           // extra gebruikers die ALLE anti-nuke-meldingen in de DM krijgen
  antinukeOwnerRoleId: '1577026786246795412', // iedereen met de Owner-rol ontvangt iedere anti-nuke-beslissing in DM
  antinukeWhitelistRoleIds: ['1577026786246795407'], // DEV: vrijgesteld van anti-nuke

  // Permanente uitnodiging naar een backup-/bezwaarserver (optioneel). Alleen als de bot daar ook in zit
  // kan hij mensen na een ban/kick/unban nog DM'en.
  appealInviteUrl: '',
  // Vaste serverlink voor slachtoffers van een nuke (leeg = bot maakt zelf een tijdelijke link)
  inviteUrl: '',

  // ===== WELKOM & REGELS =====
  // memberRoleId = de rol die een nieuw lid krijgt.
  //  - verify.enabled = true:  pas na het klikken op "Ik ga akkoord" in het regels-kanaal (ledenkanalen blijven zo verborgen tot dan)
  //  - verify.enabled = false: meteen bij het joinen (als memberRoleId is ingevuld)
  memberRoleId: '1577026786221498529',      // member
  newMemberRoleId: '1577033433413193838',   // new member: krijgt een nieuw lid bij het joinen, verdwijnt na het accepteren van de regels
  verify: {
    enabled: true,
    channelId: '1577026787198898279', // 📜 regels               // kanaal waarin het regels-paneel met de knop komt
    categoryId: '',              // optioneel: categorie van dat kanaal (voor /regelspaneel rechten:Ja)
    buttonLabel: 'Ik ga akkoord met de regels',
    intro: 'Welkom in **Nexst Chapter**, waar elk lid het volgende hoofdstuk schrijft. Door deel te nemen ga je akkoord met deze regels. Overtreding kan leiden tot een waarschuwing, mute, kick of ban.',
    // [titel, uitleg] – pas gerust aan
    rules: [
      ['Respect', 'Behandel iedereen met respect. Beledigen, uitschelden, provoceren of toxic gedrag is niet toegestaan.'],
      ['Geen discriminatie', 'Racisme, discriminatie en haatdragende opmerkingen worden niet getolereerd.'],
      ['Geen pesterijen of dreigingen', 'Pesten, intimideren, bedreigen of lastigvallen van leden is verboden.'],
      ['Geen spam of reclame', 'Geen spam, zelfpromotie, ongewenste links of misbruik van serverfuncties.'],
      ['Houd het gezellig', 'Voorkom onnodig drama, respecteer de staff en luister naar waarschuwingen.'],
      ['Gebruik gezond verstand', 'Niet alles staat letterlijk in de regels. Staff mag ingrijpen als gedrag de community schaadt.'],
      ['Sancties', 'Staff bepaalt de straf per overtreding: waarschuwing, mute, kick of permanente ban.'],
    ],
  },

  // ===== HONEYPOT =====
  // Wie in dit kanaal typt (spambots, gehackte accounts) krijgt meteen een timeout en het bericht wordt verwijderd.
  // Staff en exemptRoleIds worden genegeerd. Het kanaal moet voor @everyone/new member zichtbaar zijn en waar ze in kunnen typen.
  honeypot: {
    enabled: true,
    channelId: '1577026787198898276', // 🍯 honeypot
    timeoutMinutes: 7 * 24 * 60,      // 7 dagen (max 28 dagen = 40320)
    exemptRoleIds: [],
  },

  // ===== WARNS =====
  // Automatische straf bij een bepaald aantal actieve warns. { aantalWarns: minutenTimeout }
  // Voorbeeld: 3 warns = 60 minuten timeout, 5 warns = 1 dag timeout. Leeg object = geen automatische straf.
  warnTimeouts: { 3: 60, 5: 1440 },

  // Verse start: bij het opstarten worden EENMALIG de oude bericht-cache en changelog-onthoud-bestanden gewist (data.json blijft).
  freshStart: '1',

  // Changelogs: nieuwe entries uit changelog.json worden bij het opstarten automatisch in channels.changelog geplaatst.
  changelog: {
    pingDev: false,
  },

  // Zet EENMALIG op true en herstart de bot als commando's onzichtbaar zijn of dubbel staan. Daarna weer op false.
  resetCommands: false,

  // ===== KANALEN (kanaal-ID's, leeg = die functie staat uit / valt terug op het kanaal waar je het commando typt) =====
  channels: {
    logs: '1577040955427786882',          // 🤖 bot-logs: alle logs
    messageLogs: '1577040955427786882',   // uitgebreide logs (berichten, voice, leden, bans) ook in bot-logs
    commands: '',      // /commands plaatst hier het commands-overzicht
    welkom: '1577026787198898278',        // 👋 welkom
    leave: '1577026787198898280',         // 🏃‍♂️ leave: bericht als iemand de server verlaat
    regels: '1577026787198898279',        // 📜 regels
    giveaway: '1577026787752280185',      // 🎉 giveaway: standaardkanaal voor /giveaway start
    tickets: '1577055443623088329',       // 📬 tickets: hier plaatst de bot zelf het ticketpaneel (bij het opstarten)
    ticketLogs: '1577040955427786882',    // transcripts van gesloten tickets (in bot-logs)
    changelog: '',     // bot-updates
    antinuke: '',      // meldingen van de anti-nuke (leeg = logs)
  },

  // ===== GIVEAWAYS (giveaway.js, /giveaway) =====
  giveaway: {
    enabled: true,
    level: 'management',   // wie giveaways mag beheren: 'staff', 'management' of 'admin'
    dmWinners: true,       // winnaars ook een DM sturen
    keepDays: 30,          // zo lang blijft een afgelopen giveaway bewaard (voor /giveaway reroll)
    maxWinners: 20,
    joinLabel: 'Doe mee',
    joinEmoji: '🎉',
    // Extra kansen per rol: { 'ROL_ID': extraEntries }. Voorbeeld: VIP krijgt 1 extra kans (= 2 in totaal)
    bonusRoles: {
      // 'VIP_ROL_ID': 1,
    },
    claimText: '',         // tekst in het winnaarsbericht; leeg = verwijst naar het ticketkanaal
  },

  // ===== MESSAGE LOGS (messagelog.js) =====
  messageLog: {
    enabled: true,
    contentIntent: true,     // zet op false als "Message Content Intent" NIET aan staat in het Developer Portal
    ignoreBots: false,
    ignoredChannels: [],
    ignoredCategories: [],
    ignoredUsers: [],
    saveAttachments: true,   // bijlagen van verwijderde berichten opnieuw uploaden in de log
    cacheSize: 5000,
    events: {
      create: false,         // elk nieuw bericht loggen (erg druk)
      delete: true, bulkDelete: true, edit: true, pin: true,
      reactions: true, voice: true, members: true, bans: true,
    },
  },

  // ===== TICKETS =====
  ticketCategoryId: '1577026787752280187', // 🎫 tickets-categorie: hier komen alle nieuwe tickets in terecht
  ticketTypes: [
    { key: 'support', label: 'Support', description: 'Hulp nodig? Stel je vraag aan de staff', emoji: '🛠️', categoryId: '1577026787752280187' },
    { key: 'report', label: 'Melding', description: 'Meld een lid of een probleem', emoji: '🚨', categoryId: '1577026787752280187' },
    { key: 'partner', label: 'Partner', description: 'Vraag een partnership aan', emoji: '🤝', categoryId: '1577026787752280187' },
    { key: 'overig', label: 'Overig', description: 'Iets anders', emoji: '💬', categoryId: '1577026787752280187' },
  ],
};
