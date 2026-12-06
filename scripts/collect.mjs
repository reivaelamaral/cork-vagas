import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyJob } from "./classify.mjs";
import { dedupeJobs } from "./dedupe.mjs";
import { enrichJobs } from "./enrich.mjs";
import { collectCorkNews } from "./news.mjs";
import { jobsieSource } from "./sources/jobsie.mjs";
import { simplyhiredSource } from "./sources/simplyhired.mjs";
import { talentSource } from "./sources/talent.mjs";
import { linkedinSource } from "./sources/linkedin.mjs";
import { adzunaSource } from "./sources/adzuna.mjs";
import { joobleSource } from "./sources/jooble.mjs";
import { careerjetSource } from "./sources/careerjet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const JOBS_PATH = path.join(DATA_DIR, "jobs.json");
const NEWS_PATH = path.join(DATA_DIR, "news.json");
const META_PATH = path.join(DATA_DIR, "meta.json");

const MAX_AGE_DAYS = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

async function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  try {
    const content = await fs.readFile(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined && val) {
        process.env[key] = val;
      }
    }
  } catch {
    // No .env file — totally fine
  }
}

async function loadExistingJobs() {
  try {
    const raw = await fs.readFile(JOBS_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - MAX_AGE_DAYS * ONE_DAY_MS;
    return parsed.filter((job) => {
      const refTime = Date.parse(job.firstSeenAt || job.postedAt || "");
      return Number.isNaN(refTime) || refTime >= cutoff;
    });
  } catch {
    return [];
  }
}

export async function runCollect() {
  await loadDotEnv();
  await fs.mkdir(DATA_DIR, { recursive: true });

  const previousJobs = await loadExistingJobs();
  const previousFirstSeenById = new Map(
    previousJobs.map((j) => [j.id, j.firstSeenAt || j.postedAt])
  );

  const allSources = [
    jobsieSource,
    simplyhiredSource,
    talentSource,
    linkedinSource,
    adzunaSource,
    joobleSource,
    careerjetSource,
  ];

  const sourceSummaries = [];
  const freshClassified = [];

  for (const source of allSources) {
    if (!source.isConfigured()) {
      sourceSummaries.push({
        id: source.id,
        name: source.name,
        requiresKey: source.requiresKey,
        status: "unconfigured",
        rawCount: 0,
        acceptedCount: 0,
        message: "Chave gratuita ainda não configurada",
      });
      continue;
    }

    try {
      const rawList = await source.fetchJobs();
      let accepted = 0;
      for (const raw of rawList) {
        const classified = classifyJob(raw);
        if (classified) {
          freshClassified.push(classified);
          accepted++;
        }
      }
      const status = rawList.length > 0 ? "ok" : "empty";
      sourceSummaries.push({
        id: source.id,
        name: source.name,
        requiresKey: source.requiresKey,
        status,
        rawCount: rawList.length,
        acceptedCount: accepted,
        message:
          rawList.length > 0
            ? `${accepted} vagas de Cork aproveitadas (de ${rawList.length} lidas)`
            : "Nenhuma vaga retornada agora (site pode estar limitando acessos)",
      });
    } catch (err) {
      sourceSummaries.push({
        id: source.id,
        name: source.name,
        requiresKey: source.requiresKey,
        status: "error",
        rawCount: 0,
        acceptedCount: 0,
        message: err?.message || "Erro ao consultar fonte",
      });
    }
  }

  // Merge fresh classified jobs with existing ones (up to 14 days old)
  const combined = [...freshClassified, ...previousJobs];
  const { jobs: deduped, duplicatesRemoved } = dedupeJobs(combined);

  const nowMs = Date.now();
  const cutoffMs = nowMs - MAX_AGE_DAYS * ONE_DAY_MS;
  const freshPostedWindowMs = 36 * 60 * 60 * 1000;
  const recentJobs = deduped
    .filter((job) => {
      const postedMs = Date.parse(job.postedAt || "");
      if (!Number.isNaN(postedMs)) {
        return postedMs >= cutoffMs;
      }
      const seenMs = Date.parse(job.firstSeenAt || "");
      return Number.isNaN(seenMs) || seenMs >= cutoffMs;
    })
    .map((job) => {
      const originalFirstSeen = previousFirstSeenById.get(job.id) || job.firstSeenAt;
      const postedMs = Date.parse(job.postedAt || "");
      const isNewToday =
        !Number.isNaN(postedMs) &&
        nowMs - postedMs <= freshPostedWindowMs &&
        nowMs - postedMs >= -6 * 60 * 60 * 1000;
      return {
        ...job,
        firstSeenAt: originalFirstSeen,
        isNewToday,
      };
    });

  const finalJobs = await enrichJobs(recentJobs);
  const newsItems = await collectCorkNews();

  finalJobs.sort((a, b) => {
    if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore;
    return Date.parse(b.postedAt || 0) - Date.parse(a.postedAt || 0);
  });

  const meta = {
    updatedAt: new Date().toISOString(),
    totalJobs: finalJobs.length,
    newsCount: newsItems.length,
    newToday: finalJobs.filter((j) => j.isNewToday).length,
    partTimeOrFlexible: finalJobs.filter(
      (j) => j.schedule === "part-time" || j.schedule === "flexible"
    ).length,
    highChanceCount: finalJobs.filter((j) => j.fitTier === "high").length,
    duplicatesRemoved,
    sources: sourceSummaries,
  };

  await fs.writeFile(JOBS_PATH, JSON.stringify(finalJobs, null, 2) + "\n", "utf8");
  await fs.writeFile(NEWS_PATH, JSON.stringify(newsItems, null, 2) + "\n", "utf8");
  await fs.writeFile(META_PATH, JSON.stringify(meta, null, 2) + "\n", "utf8");

  return { jobs: finalJobs, news: newsItems, meta };
}

// Run when invoked directly via CLI
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runCollect()
    .then(({ meta }) => {
      console.log(`Radar de Vagas Cork atualizado em ${meta.updatedAt}`);
      console.log(
        `Total: ${meta.totalJobs} | Novas hoje: ${meta.newToday} | Part-time/Flex: ${meta.partTimeOrFlexible} | Repetidas juntas: ${meta.duplicatesRemoved}`
      );
      for (const s of meta.sources) {
        console.log(`- [${s.status}] ${s.name}: ${s.message}`);
      }
    })
    .catch((err) => {
      console.error("Falha ao coletar vagas:", err);
      process.exitCode = 1;
    });
}
