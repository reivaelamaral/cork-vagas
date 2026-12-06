import crypto from "node:crypto";
import { classifyJob } from "./classify.mjs";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "refid",
  "trackingid",
  "trk",
  "trkinfo",
  "position",
  "pageNum",
  "currentjobid",
]);

export function canonicalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    parsed.hostname = parsed.hostname.toLowerCase();
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith("utm_")) {
        parsed.searchParams.delete(key);
      }
    }
    // Strip trailing slash from pathname unless root
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

export function normalizeText(str = "") {
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTitle(title = "") {
  let text = normalizeText(title);
  text = text
    .replace(
      /\b(cork|county cork|co cork|ireland|part time|full time|parttime|fulltime|flexible|urgent|immediate start|wanted|needed|required|vacancy|job)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
  return text;
}

export function normalizeCompany(company = "") {
  let text = normalizeText(company);
  if (text === "empresa nao informada" || text === "confidential") return "";
  text = text
    .replace(
      /\b(ltd|limited|ireland|group|plc|inc|services|service|recruitment|hotel|hotels|ie|dac|unlimited)\b/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
  return text;
}

function tokenJaccard(a, b) {
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b.split(" ").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function daysBetween(dateA, dateB) {
  const tA = Date.parse(dateA);
  const tB = Date.parse(dateB);
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 0;
  return Math.abs(tA - tB) / (1000 * 60 * 60 * 24);
}

function stableJobId(job) {
  const normComp = normalizeCompany(job.company);
  const normTitle = normalizeTitle(job.title);
  const key = normComp && normTitle
    ? `${normComp}|${normTitle}`
    : canonicalizeUrl(job.url) || `${normalizeText(job.title)}|${normalizeText(job.locationLabel)}`;
  return crypto.createHash("sha1").update(key).digest("hex").slice(0, 12);
}

function isDuplicate(a, b) {
  const urlA = canonicalizeUrl(a.url);
  const urlB = canonicalizeUrl(b.url);
  if (urlA && urlB && urlA === urlB) return true;

  const titleA = normalizeTitle(a.title);
  const titleB = normalizeTitle(b.title);
  const compA = normalizeCompany(a.company);
  const compB = normalizeCompany(b.company);

  if (compA && compB && compA === compB) {
    if (titleA && titleB && (titleA === titleB || tokenJaccard(titleA, titleB) >= 0.72)) {
      return true;
    }
  }

  const tokensA = titleA.split(" ").filter(Boolean);
  if (
    titleA &&
    titleB &&
    tokensA.length >= 2 &&
    titleA === titleB &&
    a.town &&
    b.town &&
    a.town === b.town &&
    daysBetween(a.postedAt, b.postedAt) <= 10
  ) {
    return true;
  }

  return false;
}

function mergeSources(sourcesA = [], sourcesB = []) {
  const seenUrls = new Set();
  const seenNames = new Set();
  const merged = [];
  for (const s of [...sourcesA, ...sourcesB]) {
    const cleanUrl = canonicalizeUrl(s?.url);
    const sourceName = (s?.name || "Fonte aberta").trim();
    const normName = sourceName.toLowerCase();
    if (!cleanUrl || seenUrls.has(cleanUrl) || seenNames.has(normName)) continue;
    seenUrls.add(cleanUrl);
    seenNames.add(normName);
    merged.push({
      name: sourceName,
      url: s.url,
    });
  }
  return merged;
}

function mergeTwoJobs(existing, incoming) {
  const bestDescription =
    (incoming.description || "").length > (existing.description || "").length
      ? incoming.description
      : existing.description;

  const bestSalary = existing.salary || incoming.salary || "";
  const bestContract =
    existing.schedule === "part-time" || existing.schedule === "flexible"
      ? existing.contractType || existing.schedule
      : incoming.contractType || existing.contractType;

  const earliestFirstSeen =
    Date.parse(existing.firstSeenAt) <= Date.parse(incoming.firstSeenAt)
      ? existing.firstSeenAt
      : incoming.firstSeenAt;

  const tExisting = Date.parse(existing.postedAt || "");
  const tIncoming = Date.parse(incoming.postedAt || "");
  let latestPosted = "";
  if (!Number.isNaN(tExisting) && !Number.isNaN(tIncoming)) {
    latestPosted = tExisting >= tIncoming ? existing.postedAt : incoming.postedAt;
  } else if (!Number.isNaN(tExisting)) {
    latestPosted = existing.postedAt;
  } else if (!Number.isNaN(tIncoming)) {
    latestPosted = incoming.postedAt;
  }

  const mergedSources = mergeSources(existing.sources, incoming.sources);
  const primaryUrl = mergedSources[0]?.url || existing.url || incoming.url;

  const mergedQualifications = [
    ...new Set([...(existing.qualifications || []), ...(incoming.qualifications || [])]),
  ];
  const mergedBenefits = [
    ...new Set([...(existing.benefits || []), ...(incoming.benefits || [])]),
  ];

  const mergedRaw = {
    source: mergedSources[0]?.name || "Fonte aberta",
    sources: mergedSources,
    title:
      (existing.title || "").length >= (incoming.title || "").length
        ? existing.title
        : incoming.title,
    company:
      normalizeCompany(existing.company) !== ""
        ? existing.company
        : incoming.company,
    location: existing.rawLocation || existing.locationLabel || incoming.rawLocation,
    url: primaryUrl,
    postedAt: latestPosted,
    firstSeenAt: earliestFirstSeen,
    salary: bestSalary,
    contractType: bestContract,
    description: bestDescription,
    qualifications: mergedQualifications,
    benefits: mergedBenefits,
    isEnriched: Boolean(existing.isEnriched || incoming.isEnriched),
  };

  const reclassified = classifyJob(mergedRaw);
  const result = reclassified || existing;
  result.sources = mergedSources;
  result.firstSeenAt = earliestFirstSeen;
  result.postedAt = latestPosted;
  result.id = stableJobId(result);
  return result;
}

export function dedupeJobs(jobs = []) {
  const merged = [];
  let duplicatesRemoved = 0;

  for (const job of jobs) {
    if (!job) continue;
    const matchIndex = merged.findIndex((existing) => isDuplicate(existing, job));
    if (matchIndex === -1) {
      const copy = { ...job };
      copy.sources = mergeSources(copy.sources, [{ name: copy.sources?.[0]?.name || "Fonte aberta", url: copy.url }]);
      copy.id = stableJobId(copy);
      merged.push(copy);
    } else {
      merged[matchIndex] = mergeTwoJobs(merged[matchIndex], job);
      duplicatesRemoved++;
    }
  }

  return { jobs: merged, duplicatesRemoved };
}
