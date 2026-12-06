import * as cheerio from "cheerio";
import { PART_TIME_PRIORITY_QUERIES, SEARCH_QUERIES } from "../config.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function toSlug(query) {
  return query.toLowerCase().trim().replace(/\s+/g, "-");
}

function extractResultListJson(html) {
  const $ = cheerio.load(html);
  let items = [];
  $("script").each((_, el) => {
    const text = $(el).text();
    if (!text.includes('window.__PRELOADED_STATE__["app-unifiedResultlist"]')) return;
    const match = text.match(
      /window\.__PRELOADED_STATE__\["app-unifiedResultlist"\]\s*=\s*(\{[\s\S]*?\});\s*(?:window\.|<\/script>|$)/
    );
    if (!match) return;
    try {
      const parsed = JSON.parse(match[1]);
      if (Array.isArray(parsed?.searchResults?.items)) {
        items = parsed.searchResults.items;
      }
    } catch {
      // Ignore malformed JSON script block
    }
  });
  return items;
}

async function fetchJobDetail(url) {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-IE,en;q=0.9",
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    let description = "";
    let employmentType = "";

    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const data = JSON.parse($(el).text());
        const entries = Array.isArray(data) ? data : [data];
        for (const entry of entries) {
          if (entry?.["@type"] === "JobPosting") {
            if (entry.description) {
              description = cheerio.load(String(entry.description)).text().replace(/\s+/g, " ").trim();
            }
            if (entry.employmentType) {
              employmentType = Array.isArray(entry.employmentType)
                ? entry.employmentType.join(", ")
                : String(entry.employmentType);
            }
          }
        }
      } catch {
        // Ignore JSON-LD parse errors
      }
    });

    return { description, employmentType };
  } catch {
    return null;
  }
}

export const jobsieSource = {
  id: "jobsie",
  name: "Jobs.ie",
  requiresKey: false,
  isConfigured() {
    return true;
  },
  async fetchJobs() {
    const results = [];
    const seenIds = new Set();

    // General Cork searches + part-time filtered URLs (?wt=2 on Jobs.ie is Part-time)
    const requests = [
      ...SEARCH_QUERIES.map((q) => ({
        url: `https://www.jobs.ie/jobs/${encodeURIComponent(toSlug(q))}/in-cork`,
        partTimeHint: false,
      })),
      ...PART_TIME_PRIORITY_QUERIES.map((q) => ({
        url: `https://www.jobs.ie/jobs/${encodeURIComponent(toSlug(q))}/in-cork?wt=2`,
        partTimeHint: true,
      })),
    ];

    for (const req of requests) {
      try {
        const res = await fetch(req.url, {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html,application/xhtml+xml",
            "Accept-Language": "en-IE,en;q=0.9",
          },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const html = await res.text();
        const items = extractResultListJson(html);
        for (const item of items) {
          if (!item?.id || !item?.url) continue;
          const idKey = String(item.id);
          if (seenIds.has(idKey)) continue;
          seenIds.add(idKey);

          const fullUrl = item.url.startsWith("http")
            ? item.url
            : `https://www.jobs.ie${item.url.startsWith("/") ? "" : "/"}${item.url}`;

          results.push({
            _rawId: idKey,
            source: "Jobs.ie",
            title: item.title || "",
            company: item.companyName || "",
            location: item.location || "",
            url: fullUrl,
            postedAt: item.datePosted || item.publishFromDate || "",
            salary: item.salary || "",
            contractType: req.partTimeHint ? "part-time" : "",
            description: (item.textSnippet || "").replace(/\s+/g, " ").trim(),
          });
        }
      } catch {
        // Ignore single-query error
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    // Enrich Cork jobs (up to 25) with full description + employmentType from JSON-LD
    let enriched = 0;
    for (const job of results) {
      if (enriched >= 25) break;
      if (!/cork/i.test(`${job.location} ${job.title}`)) continue;
      const detail = await fetchJobDetail(job.url);
      if (detail) {
        if (detail.description && detail.description.length > job.description.length) {
          job.description = detail.description;
        }
        if (detail.employmentType && !job.contractType) {
          job.contractType = detail.employmentType;
        }
      }
      enriched++;
      await new Promise((r) => setTimeout(r, 200));
    }

    return results;
  },
};
