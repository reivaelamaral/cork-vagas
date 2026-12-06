import { SEARCH_QUERIES } from "../config.mjs";

export const joobleSource = {
  id: "jooble",
  name: "Jooble Ireland",
  requiresKey: true,
  isConfigured() {
    return Boolean(process.env.JOOBLE_API_KEY);
  },
  async fetchJobs() {
    const apiKey = process.env.JOOBLE_API_KEY;
    if (!apiKey) return [];

    const results = [];
    const seenLinks = new Set();

    for (const q of SEARCH_QUERIES) {
      try {
        const res = await fetch(`https://jooble.org/api/${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            keywords: q,
            location: "Cork, Ireland",
            page: 1,
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        for (const item of data.jobs || []) {
          if (!item.link || seenLinks.has(item.link)) continue;
          seenLinks.add(item.link);
          results.push({
            source: "Jooble Ireland",
            title: item.title || "",
            company: item.company || "",
            location: item.location || "Cork",
            url: item.link,
            postedAt: item.updated || "",
            salary: item.salary || "",
            contractType: item.type || "",
            description: (item.snippet || "").replace(/<[^>]+>/g, " "),
          });
        }
      } catch {
        // Ignore single-query error
      }
    }

    return results;
  },
};
