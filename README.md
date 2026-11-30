# Nexst Chapter • Discord Bot

> *Together for the next chapter.* — Talk • Play • Connect • Grow

Een Discord-bot (discord.js v14) voor een gewone community-server: moderatie, tickets, logs, welkom, regels accepteren en beveiliging.

## Starten
1. `npm install`
2. Kopieer `.env.example` naar `.env` en vul `TOKEN`, `CLIENT_ID` en `GUILD_ID` in.
3. Vul in `config.js` je servernaam, rollen en kanalen in (alles wat leeg blijft staat uit).
4. `npm start` (controleer vooraf met `npm run check`).

**Developer Portal > Bot > Privileged Gateway Intents:** zet **Server Members Intent** en **Message Content Intent** aan.
**Bot-rechten:** Ban Members, Kick Members, Moderate Members, Manage Messages, Manage Channels, Manage Roles, View Audit Log, Create Invite, Send Messages, Embed Links, Attach Files. De bot-rol moet in de rollenlijst **boven** de rollen staan die hij beheert.

## Wie mag wat? (`config.js`)
| Niveau | Wie | Voorbeelden |
|---|---|---|
| everyone | iedereen | `/memberinfo`, `/warns`, `/serverinfo`, `/avatar`, `/roles`, `/uptime` |
| staff | `staffRoleIds`, of Discord-recht *Leden timeouten* | `/warn`, `/kick`, `/mute`, `/timeout`, `/clear`, `/purge`, `/slowmode`, `/lock`, tickets beheren |
| management | `managementRoleIds`, of Discord-recht *Beheerder* | `/ban`, `/unban`, `/role`, `/ticketpanel`, `/commands`, `/regelspaneel`, `/auditlog` |
| admin | server-eigenaar + `ownerIds` | `/antinuke`, `/changelog`, `/sync`, `/reload` |

## Functies
- **Moderatie:** `/warn` (nummer telt automatisch door, optioneel automatische timeout via `warnTimeouts`), `/warns`, `/removewarn`, `/kick`, `/ban`, `/unban`, `/timeout`, `/mute`, `/untimeout`, `/unmute`, `/clear`, `/clearuser`, `/purge`, `/slowmode`, `/lock`, `/unlock`, `/role`, `/auditlog`. Ook als prefix-commando met `!` of `?` (ban, unban, kick, timeout, untimeout, purge, slowmode). Bij ban/kick/timeout krijgt het lid een DM.
- **Tickets:** `/ticketpanel <kanaal>` plaatst een dropdown met de categorieën uit `config.ticketTypes`. In een ticket: `/claim`, `/add`, `/remove`, `/rename`, `/close` (transcript naar `channels.ticketLogs`; zonder dat kanaal blijft de ticket open).
- **Welkom:** welkom-embed in `channels.welkom`; met `memberRoleId` krijgt een nieuw lid meteen de lid-rol.
- **Regels accepteren:** zet `verify.enabled: true`, vul `verify.channelId` en `memberRoleId` in. Nieuwe leden zien alleen het regels-kanaal en krijgen de lid-rol pas na de knop. `/regelspaneel` plaatst het paneel opnieuw en controleert welke kanalen nieuwe leden nog zien. De regels pas je aan in `config.verify.rules`.
- **Message logs:** verwijderde/bewerkte berichten (met wie het verwijderde), bulk-deletes, pins, reacties, voice, joins/leaves, rol- en bijnaamwijzigingen, bans → `channels.messageLogs`.
- **Anti-nuke:** `/antinuke` (aan/uit, limieten, straf, whitelist). Stopt en draait massale kanaal-/rol-/ban-acties terug.
- **Changelog:** nieuwe entries uit `changelog.json` komen bij het opstarten automatisch in `channels.changelog`; of handmatig met `/changelog`.
- **Honeypot:** wie typt in het honeypot-kanaal (`config.honeypot`) krijgt direct 7 dagen timeout, het bericht wordt verwijderd en er komt een melding in de logs. Staff is vrijgesteld.
- **Overig:** `/commands` plaatst een commands-overzicht in `channels.commands`.

## Hosting
`Dockerfile` is meegeleverd (data in `/data`, zet `DATA_DIR=/data` en koppel een volume). Zonder Docker: `npm install --omit=dev && node index.js`, of met pm2: `pm2 start index.js --name community-bot`.
`data.json` (warns, tickets) staat alleen op de server: maak er af en toe een backup van. Houd `.env` buiten Git.

## Huisstijl (Nexst Chapter)
Alles wat met uiterlijk te maken heeft staat in `theme.js` (kleuren, emoji's, titels) en `assets/` (logo en banner).
- **Kleuren:** neon paars `#9333EA` (hoofdkleur), licht paars `#C084FC`, diep paars `#6D28D9`. Betekeniskleuren (succes groen, waarschuwing oranje, gevaar rood) blijven zodat je meteen ziet wat goed of fout is.
- **Rolkleuren:** worden door de bot niet aangeraakt (Owner `#FFD700`, Co-Owner `#A855F7`, Admin `#EF4444`, Moderator `#22C55E`, VIP `#F0ABFC`, Member `#008CFF`, New Member `#94A3B8`).
- **Panelen met banner en logo:** welkom, regels, tickets, commands-overzicht. Tickets, transcripts (HTML in paarse stijl), logs, DM's en foutmeldingen gebruiken dezelfde kleuren, titels en footer.
- **`/huisstijl`** (server-eigenaar): zet het logo als bot-avatar, server-icoon en (bij Boost-niveau 2) de server-banner.
- **Vaste links:** upload `assets/nc-logo.png` en `assets/nc-banner.png` één keer in een privé-kanaal, kopieer de links en zet ze in `config.brand.logoUrl` en `config.brand.bannerUrl`. Dan krijgen ook alle gewone embeds het logo in de footer.
- **Tickets:** alle tickets komen in categorie `1577026787752280187`.

## Giveaways
Alles werkt via `/giveaway` (standaard voor **management**, instelbaar in `config.giveaway.level`). Standaardkanaal: `config.channels.giveaway`.
- **`/giveaway start`** `prijs` `duur` (bijv. `30m`, `2h`, `1d12h`, `1w`) en optioneel `winnaars`, `kanaal`, `rol` (vereiste rol), `dagen` (minimaal lid van de server), `ping`, `omschrijving`.
- **Meedoen** via de knop. Wie opnieuw klikt krijgt een knop om zich uit te schrijven. Het aantal deelnemers op het bericht werkt vanzelf bij.
- **Automatisch afsluiten:** de bot beëindigt giveaways op tijd (ook na een herstart), trekt de winnaars, pingt ze in het kanaal en stuurt een DM. Leden die de server hebben verlaten worden overgeslagen.
- **`/giveaway end`, `reroll`, `cancel`, `list`:** kies de giveaway uit de dropdown, of plak het bericht-ID of de link. Een reroll kan tot `keepDays` dagen na afloop.
- **Bonus-entries:** vul in `config.giveaway.bonusRoles` rol-ID's in met extra kansen (bijv. VIP).
- De bot heeft in het giveaway-kanaal **Berichten sturen**, **Embeds insluiten** en **Bestanden bijvoegen** nodig.
