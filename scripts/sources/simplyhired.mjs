import * as cheerio from "cheerio";
import { PART_TIME_PRIORITY_QUERIES, SEARCH_QUERIES } from "../config.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function extractNextJobs(html) {
  const $ = cheerio.load(html);
  const raw = $("#__NEXT_DATA__").text();
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    return data?.props?.pageProps?.jobs || [];
  } catch {
    return [];
  }
}

export const simplyhiredSource = {
  id: "simplyhired",
  name: "SimplyHired.ie",
  requiresKey: false,
  isConfigured() {
    return true;
  },
  async fetchJobs() {
    const results = [];
    const seenKeys = new Set();

    const requests = [
      ...SEARCH_QUERIES.map((q) => ({
        url: `https://www.simplyhired.ie/search?q=${encodeURIComponent(q)}&l=Cork&t=14`,
        partTimeHint: false,
      })),
      ...PART_TIME_PRIORITY_QUERIES.map((q) => ({
        url: `https://www.simplyhired.ie/search?q=${encodeURIComponent(q)}&l=Cork&t=14&jobType=75GKK`,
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
        const jobs = extractNextJobs(html);
        for (const item of jobs) {
          const key = item.jobKey;
          if (!key || seenKeys.has(key)) continue;
          seenKeys.add(key);

          const jobUrl = item.botUrl
            ? `https://www.simplyhired.ie${item.botUrl}`
            : `https://www.simplyhired.ie/job/${encodeURIComponent(key)}`;

          const tags = [
            ...(Array.isArray(item.jobTypes) ? item.jobTypes : []),
            ...(Array.isArray(item.requirements) ? item.requirements : []),
            ...(Array.isArray(item.uncategorized) ? item.uncategorized : []),
          ].filter(Boolean);

          const descriptionParts = [item.snippet || ""];
          if (tags.length > 0) {
            descriptionParts.push(`Tags: ${tags.join(", ")}`);
          }

          const postedAt = item.dateOnIndeed
            ? new Date(Number(item.dateOnIndeed)).toISOString()
            : "";

          const contractType = [
            ...(Array.isArray(item.jobTypes) ? item.jobTypes : []),
            req.partTimeHint ? "Part-time" : "",
          ]
            .filter(Boolean)
            .join(", ");

          results.push({
            source: "SimplyHired.ie",
            title: item.title || "",
            company: item.company || "",
            location: item.location || "",
            url: jobUrl,
            postedAt,
            salary: item.salaryInfo || "",
            contractType,
            description: descriptionParts.join(" ").replace(/\s+/g, " ").trim(),
          });
        }
      } catch {
        // Ignore single-query error
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    return results;
  },
};
