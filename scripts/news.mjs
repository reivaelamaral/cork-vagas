import crypto from "node:crypto";
import * as cheerio from "cheerio";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const NEWS_QUERIES = [
  'Cork ("is hiring" OR "are hiring" OR "now hiring" OR "jobs fair" OR "open day" OR "recruitment day" OR "seasonal staff") when:21d',
  'Cork ("new restaurant" OR "new hotel" OR "new cafe" OR "new bakery" OR "new store" OR "new shop" OR "christmas market" OR "fast-food chain") when:21d',
  'Cork ("creating jobs" OR "new jobs" OR "recruiting staff" OR "hiring staff") (hotel OR restaurant OR retail OR hospitality OR supermarket OR aldi OR lidl OR dunnes OR tesco OR applegreen) when:21d',
];

const CORK_MENTION_REGEX =
  /\b(cork|douglas|ballincollig|midleton|carrigaline|kinsale|cobh|mallow|fermoy|blackpool|mahon|little island|ballymaloe|north ring road|bishop lucey|wilton|togher|glanmire|blackrock|youghal|bandon|macroom|clonakilty|blarney)\b/i;

const NEWS_EXCLUDE_REGEX =
  /\b(jobs at risk|sacking|sacked|layoff|layoffs|redundanc|closes|closing|shutting|ceases operations|murder|crash|court|garda|dog|minister|hospital chief|paramedic|death|dead|killed|technical architecture|software|biotech|pharma|ceo|chief executive|football|gaa|rugby|transfer|angus|cattle|beef|livestock)\b/i;

const NEWS_INCLUDE_REGEX =
  /\b(hiring|recruiting|jobs fair|open day|recruitment|new jobs|creating \d+ jobs|seasonal staff|new restaurant|new hotel|new cafe|new bakery|micro-bakery|new store|new shop|christmas market|fast-food chain|opens on|opening in cork|coming to cork|food festival)\b/i;

function sanitizeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const u = new URL(raw.trim());
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    return "";
  }
  return "";
}

function splitHeadlineAndSource(rawTitle = "") {
  const str = String(rawTitle).trim();
  const idx = str.lastIndexOf(" - ");
  if (idx > 0) {
    return {
      headline: str.slice(0, idx).trim(),
      source: str.slice(idx + 3).trim(),
    };
  }
  return { headline: str, source: "Notícia local" };
}

export function filterCorkNewsItem(raw) {
  if (!raw || !raw.title || !raw.url) return null;
  const url = sanitizeUrl(raw.url);
  if (!url) return null;

  const { headline, source } = splitHeadlineAndSource(raw.title);
  if (!headline) return null;

  if (!CORK_MENTION_REGEX.test(headline)) return null;
  if (NEWS_EXCLUDE_REGEX.test(headline)) return null;
  if (!NEWS_INCLUDE_REGEX.test(headline)) return null;

  let category = "inauguracao";
  let badge = "Novo lugar abrindo";
  let tip =
    "Lugar novo abrindo em Cork — ótima chance de levar currículo antes da concorrência!";

  if (/\b(jobs fair|open day|recruitment day)\b/i.test(headline)) {
    category = "feira";
    badge = "Feira / Dia aberto";
    tip =
      "Evento presencial ou dia aberto de contratação em Cork — ótimo para levar currículo impresso!";
  } else if (/\b(hiring|recruiting|new jobs|creating \d+ jobs|seasonal staff)\b/i.test(headline)) {
    category = "contratando";
    badge = "Contratando em Cork";
    tip = "Empresa anunciando contratação na mídia local de Cork.";
  }

  const publishedAt =
    raw.pubDate && !Number.isNaN(Date.parse(raw.pubDate))
      ? new Date(raw.pubDate).toISOString()
      : "";

  const normKey = headline
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const id = crypto.createHash("sha1").update(normKey).digest("hex").slice(0, 12);

  return {
    id,
    headline,
    normKey,
    source: raw.source || source,
    url,
    publishedAt,
    category,
    badge,
    tip,
  };
}

export async function collectCorkNews() {
  const byKey = new Map();
  const cutoffMs = Date.now() - 21 * 24 * 60 * 60 * 1000;

  for (const query of NEWS_QUERIES) {
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
      query
    )}&hl=en-IE&gl=IE&ceid=IE:en`;

    try {
      const res = await fetch(rssUrl, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const $ = cheerio.load(xml, { xmlMode: true });

      $("item").each((_, el) => {
        const title = $(el).find("title").text().trim();
        const url = $(el).find("link").text().trim();
        const pubDate = $(el).find("pubDate").text().trim();

        const item = filterCorkNewsItem({ title, url, pubDate });
        if (!item) return;

        const pubMs = Date.parse(item.publishedAt || "");
        if (!Number.isNaN(pubMs) && pubMs < cutoffMs) return;

        if (!byKey.has(item.normKey)) {
          const { normKey, ...cleanItem } = item;
          byKey.set(item.normKey, cleanItem);
        }
      });
    } catch {
      // Ignore single-query network errors
    }
  }

  const items = [...byKey.values()];
  items.sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0));
  return items.slice(0, 20);
}
