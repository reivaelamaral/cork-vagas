import { SEARCH_QUERIES } from "../config.mjs";

export const careerjetSource = {
  id: "careerjet",
  name: "Careerjet Ireland",
  requiresKey: true,
  isConfigured() {
    return Boolean(process.env.CAREERJET_AFFID);
  },
  async fetchJobs() {
    const affid = process.env.CAREERJET_AFFID;
    if (!affid) return [];

    const results = [];
    const seenUrls = new Set();

    for (const q of SEARCH_QUERIES) {
      const params = new URLSearchParams({
        affid,
        keywords: q,
        location: "Cork",
        locale_code: "en_IE",
        sort: "date",
        pagesize: "25",
        page: "1",
        user_ip: "127.0.0.1",
        user_agent: "CorkVagasRadar/1.0",
      });
      try {
        const res = await fetch(`https://public.api.careerjet.net/search?${params.toString()}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) continue;
        const data = await res.json();
        for (const item of data.jobs || []) {
          if (!item.url || seenUrls.has(item.url)) continue;
          seenUrls.add(item.url);
          results.push({
            source: "Careerjet Ireland",
            title: item.title || "",
            company: item.company || "",
            location: item.locations || "Cork",
            url: item.url,
            postedAt: item.date || "",
            salary: item.salary || "",
            contractType: "",
            description: (item.description || "").replace(/<[^>]+>/g, " "),
          });
        }
      } catch {
        // Ignore single-query error
      }
    }

    return results;
  },
};
