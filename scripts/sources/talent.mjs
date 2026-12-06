import * as cheerio from "cheerio";
import { SEARCH_QUERIES } from "../config.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function parseRelativeDate(text = "") {
  const lower = String(text).toLowerCase();
  const now = Date.now();
  if (!lower) return "";
  if (/\b(just posted|today|hours? ago|minutes? ago)\b/.test(lower)) {
    const hMatch = lower.match(/(\d+)\s*hours?\s*ago/);
    const hours = hMatch ? Number(hMatch[1]) : 1;
    return new Date(now - hours * 3600000).toISOString();
  }
  if (/\byesterday\b/.test(lower)) {
    return new Date(now - 24 * 3600000).toISOString();
  }
  const daysPlus = lower.match(/(\d+)\+\s*days?\s*ago/);
  if (daysPlus) {
    return new Date(now - (Number(daysPlus[1]) + 5) * 86400000).toISOString();
  }
  const daysMatch = lower.match(/(\d+)\s*days?\s*ago/);
  if (daysMatch) {
    return new Date(now - Number(daysMatch[1]) * 86400000).toISOString();
  }
  if (/\blast week\b/.test(lower)) {
    return new Date(now - 7 * 86400000).toISOString();
  }
  if (/\blast month\b/.test(lower)) {
    return new Date(now - 31 * 86400000).toISOString();
  }
  return "";
}

export const talentSource = {
  id: "talent",
  name: "Talent.com Ireland",
  requiresKey: false,
  isConfigured() {
    return true;
  },
  async fetchJobs() {
    const results = [];
    const seenIds = new Set();

    for (const q of SEARCH_QUERIES) {
      const url = `https://ie.talent.com/jobs?k=${encodeURIComponent(q)}&l=Cork`;
      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html,application/xhtml+xml",
            "Accept-Language": "en-IE,en;q=0.9",
          },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const html = await res.text();
        const $ = cheerio.load(html);

        $("article").each((_, el) => {
          const card = $(el);
          const linkEl = card.find('a[href*="/view?id="]').first();
          const href = linkEl.attr("href");
          if (!href) return;

          const idMatch = href.match(/id=([^&]+)/);
          const jobId = idMatch ? idMatch[1] : href;
          if (seenIds.has(jobId)) return;
          seenIds.add(jobId);

          const title = card.find("h2").first().text().replace(/\s+/g, " ").trim();
          const company = card
            .find('[class*="JobCard_company"], address span')
            .first()
            .text()
            .replace(/\s+/g, " ")
            .trim();
          const location = card
            .find('[class*="JobCard_location"]')
            .first()
            .text()
            .replace(/\s+/g, " ")
            .trim();
          const snippetEl = card.find('[class*="JobCard_snippet"]').first().clone();
          snippetEl.find("a").remove();
          const description = snippetEl.text().replace(/\s+/g, " ").trim();

          const timeEl = card.find("time").first();
          const rawDatetime = timeEl.attr("datetime") || "";
          const timeText = timeEl.text().trim() || card.find("footer").text().trim();
          const postedAt = rawDatetime || parseRelativeDate(timeText);

          const fullUrl = href.startsWith("http")
            ? href
            : `https://ie.talent.com${href.startsWith("/") ? "" : "/"}${href}`;

          if (!title) return;

          results.push({
            source: "Talent.com",
            title,
            company,
            location: location || "Cork",
            url: fullUrl,
            postedAt,
            salary: "",
            contractType: "",
            description,
          });
        });
      } catch {
        // Ignore single-query error
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    return results;
  },
};
