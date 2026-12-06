import * as cheerio from "cheerio";
import { classifyJob } from "./classify.mjs";
import { htmlToStructuredText } from "./format-text.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SOURCE_PRIORITY = ["SimplyHired.ie", "Jobs.ie", "Talent.com", "LinkedIn"];

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en-IE,en;q=0.9",
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  return res.text();
}

async function fetchSimplyHiredDetail(url) {
  const html = await fetchText(url);
  if (!html) return null;
  const $ = cheerio.load(html);
  const raw = $("#__NEXT_DATA__").text();
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const pp = data?.props?.pageProps || {};
    const descHtml = pp.jobDescriptionHtml || pp.viewJobData?.jobDescriptionHtml || "";
    const description = htmlToStructuredText(descHtml);
    const qualifications = Array.isArray(pp.qualifications)
      ? pp.qualifications
      : Array.isArray(pp.viewJobData?.qualifications)
        ? pp.viewJobData.qualifications
        : [];
    const benefits = Array.isArray(pp.benefits)
      ? pp.benefits
      : Array.isArray(pp.viewJobData?.benefits)
        ? pp.viewJobData.benefits
        : [];
    const jobTypes = Array.isArray(pp.jobTypes) ? pp.jobTypes : [];
    return {
      description,
      qualifications,
      benefits,
      contractType: jobTypes.join(", "),
    };
  } catch {
    return null;
  }
}

async function fetchJobsIeDetail(url) {
  const html = await fetchText(url);
  if (!html) return null;
  const $ = cheerio.load(html);
  let description = "";
  let contractType = "";
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).text());
      const entries = Array.isArray(data) ? data : [data];
      for (const entry of entries) {
        if (entry?.["@type"] === "JobPosting") {
          if (entry.description) {
            const parsed = htmlToStructuredText(String(entry.description));
            if (parsed.length > description.length) description = parsed;
          }
          if (entry.employmentType) {
            contractType = Array.isArray(entry.employmentType)
              ? entry.employmentType.join(", ")
              : String(entry.employmentType);
          }
        }
      }
    } catch {
      // Ignore JSON-LD parse errors
    }
  });
  return description ? { description, contractType } : null;
}

async function fetchTalentDetail(url) {
  const html = await fetchText(url);
  if (!html) return null;
  const $ = cheerio.load(html);
  const container = $(
    '[class*="jobDescriptionContainer"], [class*="jobDescriptionWrapper"]'
  ).first();
  if (!container.length) return null;
  const description = htmlToStructuredText(container.html() || "");
  return description ? { description } : null;
}

async function fetchLinkedInDetail(url) {
  const match = String(url).match(/-(\d+)(?:\?|$)/);
  if (!match) return null;
  const html = await fetchText(
    `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${encodeURIComponent(match[1])}`
  );
  if (!html) return null;
  const $ = cheerio.load(html);
  const markup = $(".show-more-less-html__markup").first();
  if (!markup.length) return null;
  const description = htmlToStructuredText(markup.html() || "");
  let contractType = "";
  $(".description__job-criteria-item").each((_, el) => {
    const heading = $(el).find(".description__job-criteria-subheader").text().trim().toLowerCase();
    if (heading.includes("employment type")) {
      contractType = $(el).find(".description__job-criteria-text").text().trim();
    }
  });
  return description ? { description, contractType } : null;
}

async function enrichSingleJob(job) {
  if (job.isEnriched && (job.description || "").length >= 350) {
    return job;
  }

  const orderedSources = [...(job.sources || [])].sort((a, b) => {
    const ia = SOURCE_PRIORITY.indexOf(a.name);
    const ib = SOURCE_PRIORITY.indexOf(b.name);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  let bestDetail = null;
  for (const src of orderedSources) {
    if (!src?.url) continue;
    try {
      let detail = null;
      if (src.name === "SimplyHired.ie") detail = await fetchSimplyHiredDetail(src.url);
      else if (src.name === "Jobs.ie") detail = await fetchJobsIeDetail(src.url);
      else if (src.name === "Talent.com") detail = await fetchTalentDetail(src.url);
      else if (src.name === "LinkedIn") detail = await fetchLinkedInDetail(src.url);

      if (detail?.description && detail.description.length >= 180) {
        bestDetail = detail;
        break;
      }
      if (detail?.description && (!bestDetail || detail.description.length > bestDetail.description.length)) {
        bestDetail = detail;
      }
    } catch {
      // Try next source
    }
  }

  if (!bestDetail) return job;

  const mergedDescription =
    bestDetail.description && bestDetail.description.length > (job.description || "").length
      ? bestDetail.description
      : job.description;

  const mergedBenefits =
    Array.isArray(bestDetail.benefits) && bestDetail.benefits.length > 0
      ? bestDetail.benefits
      : job.benefits || [];

  const mergedQuals =
    Array.isArray(bestDetail.qualifications) && bestDetail.qualifications.length > 0
      ? bestDetail.qualifications
      : job.qualifications || [];

  const mergedContract = bestDetail.contractType || job.contractType || "";

  const reclassified = classifyJob({
    ...job,
    source: job.sources?.[0]?.name || "Fonte aberta",
    location: job.rawLocation || job.locationLabel,
    description: mergedDescription,
    benefits: mergedBenefits,
    qualifications: mergedQuals,
    contractType: mergedContract,
    isEnriched: true,
  });

  if (!reclassified) return null;

  return {
    ...reclassified,
    id: job.id,
    firstSeenAt: job.firstSeenAt,
    postedAt: job.postedAt,
    isNewToday: job.isNewToday,
    sources: job.sources,
    isEnriched: true,
  };
}

export async function enrichJobs(jobs = []) {
  const enriched = [];
  const batchSize = 3;

  for (let i = 0; i < jobs.length; i += batchSize) {
    const batch = jobs.slice(i, i + batchSize);
    const settled = await Promise.all(batch.map((job) => enrichSingleJob(job)));
    for (const item of settled) {
      if (item) enriched.push(item);
    }
    if (i + batchSize < jobs.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  return enriched;
}
