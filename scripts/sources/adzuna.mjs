import { PART_TIME_PRIORITY_QUERIES, SEARCH_QUERIES } from "../config.mjs";

export const adzunaSource = {
  id: "adzuna",
  name: "Adzuna Ireland",
  requiresKey: true,
  isConfigured() {
    return Boolean(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);
  },
  async fetchJobs() {
    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;
    if (!appId || !appKey) return [];

    const results = [];
    const seenIds = new Set();
    const queries = [
      ...SEARCH_QUERIES.map((q) => ({ q, partTime: false })),
      ...PART_TIME_PRIORITY_QUERIES.map((q) => ({ q, partTime: true })),
    ];

    for (const { q, partTime } of queries) {
      const params = new URLSearchParams({
        app_id: appId,
        app_key: appKey,
        where: "Cork",
        what: q,
        results_per_page: "25",
        sort_by: "date",
        max_days_old: "14",
      });
      if (partTime) params.set("part_time", "1");

      const url = `https://api.adzuna.com/v1/api/jobs/ie/search/1?${params.toString()}`;
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        for (const item of data.results || []) {
          if (!item.id || seenIds.has(String(item.id))) continue;
          seenIds.add(String(item.id));
          let salary = "";
          if (item.salary_min || item.salary_max) {
            const min = item.salary_min ? `€${Math.round(item.salary_min)}` : "";
            const max = item.salary_max ? `€${Math.round(item.salary_max)}` : "";
            salary = min && max && min !== max ? `${min}–${max}` : min || max;
          }
          results.push({
            source: "Adzuna Ireland",
            title: item.title || "",
            company: item.company?.display_name || "",
            location: item.location?.display_name || "Cork",
            url: item.redirect_url || "",
            postedAt: item.created || "",
            salary,
            contractType: item.contract_time || (partTime ? "part_time" : ""),
            description: item.description || "",
          });
        }
      } catch {
        // Ignore single-query error and continue
      }
    }

    return results;
  },
};
