import * as cheerio from "cheerio";
import { PART_TIME_PRIORITY_QUERIES, SEARCH_QUERIES } from "../config.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function extractLinkedInId(url = "", urn = "") {
  const urnMatch = String(urn).match(/jobPosting:(\d+)/);
  if (urnMatch) return urnMatch[1];
  const urlMatch = String(url).match(/-(\d+)(?:\?|$)/);
  return urlMatch ? urlMatch[1] : "";
}

async function fetchLinkedInDetail(jobId) {
  try {
    const res = await fetch(
      `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${encodeURIComponent(jobId)}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          "Accept-Language": "en-IE,en;q=0.9",
        },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (res.status === 429) return { rateLimited: true };
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const description = $(".show-more-less-html__markup")
      .text()
      .replace(/\s+/g, " ")
      .trim();
    let employmentType = "";
    $(".description__job-criteria-item").each((_, el) => {
      const heading = $(el).find(".description__job-criteria-subheader").text().trim().toLowerCase();
      if (heading.includes("employment type")) {
        employmentType = $(el).find(".description__job-criteria-text").text().trim();
      }
    });
    return { description, employmentType };
  } catch {
    return null;
  }
}

export const linkedinSource = {
  id: "linkedin",
  name: "LinkedIn Jobs (Público)",
  requiresKey: false,
  isConfigured() {
    return true;
  },
  async fetchJobs() {
    const results = [];
    const seenIds = new Set();
    let rateLimited = false;

    const requests = [
      ...SEARCH_QUERIES.map((q) => ({ q, partTime: false })),
      ...PART_TIME_PRIORITY_QUERIES.map((q) => ({ q, partTime: true })),
    ];

    for (const req of requests) {
      if (rateLimited) break;
      const params = new URLSearchParams({
        keywords: req.q,
        location: "Cork, Ireland",
        f_TPR: "r1209600",
        start: "0",
      });
      if (req.partTime) params.set("f_JT", "P");

      try {
        const res = await fetch(
          `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`,
          {
            headers: {
              "User-Agent": USER_AGENT,
              "Accept-Language": "en-IE,en;q=0.9",
            },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (res.status === 429) {
          rateLimited = true;
          break;
        }
        if (!res.ok) continue;
        const html = await res.text();
        const $ = cheerio.load(html);
        $(".base-card").each((_, el) => {
          const card = $(el);
          const link = card.find("a.base-card__full-link").attr("href") || "";
          const jobId = extractLinkedInId(link, card.attr("data-entity-urn"));
          if (!jobId || seenIds.has(jobId)) return;
          seenIds.add(jobId);

          const title = card.find(".base-search-card__title").text().replace(/\s+/g, " ").trim();
          const company = card.find(".base-search-card__subtitle").text().replace(/\s+/g, " ").trim();
          const location = card.find(".job-search-card__location").text().replace(/\s+/g, " ").trim();
          const postedAt = card.find("time").attr("datetime") || "";

          if (!title || !link) return;
          results.push({
            _jobId: jobId,
            source: "LinkedIn",
            title,
            company,
            location,
            url: link.split("?")[0],
            postedAt,
            salary: "",
            contractType: req.partTime ? "Part-time" : "",
            description: "",
          });
        });
      } catch {
        // Ignore single-query error
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    if (!rateLimited) {
      let enriched = 0;
      for (const job of results) {
        if (enriched >= 20) break;
        const detail = await fetchLinkedInDetail(job._jobId);
        if (detail?.rateLimited) break;
        if (detail) {
          job.description = detail.description || "";
          if (detail.employmentType && !job.contractType) {
            job.contractType = detail.employmentType;
          }
        }
        enriched++;
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    return results;
  },
};
