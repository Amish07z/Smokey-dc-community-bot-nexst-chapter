// ============================================================================
//  THEMA – Nexst Chapter huisstijl (neon-paars, kasteel, kroon, open boek)
//  Alles wat met uiterlijk te maken heeft staat hier, zodat je op één plek kunt bijsturen.
//  LET OP: de kleuren van de serverrollen (Owner, Co-Owner, Admin, ...) staan NIET in dit bestand
//  en worden door de bot nergens aangepast.
// ============================================================================
const path = require('path');
const { AttachmentBuilder } = require('discord.js');
const config = require('./config');

// ---- Kleuren (uit het logo/de banner) ----
const COLORS = {
  primary: 0x9333ea,   // neon paars: standaard voor embeds, panelen en logs
  accent: 0xc084fc,    // licht paars: highlights, pins, extra info
  deep: 0x6d28d9,      // diep paars: rustige logs
  midnight: 0x1e1b4b,  // nachtblauw/paars
  // Betekeniskleuren blijven herkenbaar (anders zie je niet meer wat goed/fout is)
  success: 0x22c55e,
  warn: 0xf59e0b,
  danger: 0xef4444,
  muted: 0x6b7280,
};

// ---- Teksten ----
const NAME = 'Nexst Chapter';
const TAGLINE = 'Together for the next chapter.';
const MOTTO = 'Talk • Play • Connect • Grow';
const LINE = '✦ ━━━━━━━━━━━━━━━━━━━━━━ ✦';   // scheidingslijn in omschrijvingen
const E = {                                   // vaste emoji's
  crown: '👑', castle: '🏰', moon: '🌙', book: '📖', spark: '✨', magic: '🔮', scroll: '📜',
  ticket: '🎫', shield: '🛡️', bell: '🔔', star: '⭐', sword: '⚔️',
};

// Titel in huisstijl: "👑 ・ Titel"
const title = (emoji, text) => `${emoji} ・ ${text}`;

// ---- Afbeeldingen ----
// Standaard worden logo en banner als bijlage meegestuurd (assets/). Wil je liever vaste links
// (bijv. nadat je ze in een Discord-kanaal hebt geüpload), zet dan brand.logoUrl / brand.bannerUrl in config.js.
const ASSETS = path.join(__dirname, 'assets');
const FILES = { logo: 'nc-logo.png', banner: 'nc-banner.png' };
const brandCfg = () => config.brand || {};
const hasUrl = (k) => !!brandCfg()[`${k}Url`];
const urlOf = (k) => brandCfg()[`${k}Url`] || `attachment://${FILES[k]}`;
const logoUrl = () => brandCfg().logoUrl || null; // alleen een echte link (voor footer-icoontjes)
const attach = (keys) => keys.filter((k) => !hasUrl(k)).map((k) => new AttachmentBuilder(path.join(ASSETS, FILES[k]), { name: FILES[k] }));

// Zet logo (thumbnail) en/of banner (grote afbeelding) op de eerste embed en voegt de bestanden toe.
// payload = { embeds: [EmbedBuilder, ...], components?, content? }
function brandify(payload, { logo = false, banner = false } = {}) {
  const first = payload.embeds?.[0];
  if (!first) return payload;
  if (logo) first.setThumbnail(urlOf('logo'));
  if (banner) first.setImage(urlOf('banner'));
  const keys = [logo && 'logo', banner && 'banner'].filter(Boolean);
  const files = attach(keys);
  return files.length ? { ...payload, files: [...(payload.files || []), ...files] } : payload;
}

module.exports = { COLORS, NAME, TAGLINE, MOTTO, LINE, E, title, brandify, urlOf, logoUrl, attach, FILES, ASSETS };
