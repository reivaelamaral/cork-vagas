import * as cheerio from "cheerio";
import { SEARCH_QUERIES } from "../config.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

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
            postedAt: "",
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
