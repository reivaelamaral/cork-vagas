import {
  CORK_CITY_AREAS,
  CORK_COUNTY_TOWNS,
  CV_PROFILES,
  HARD_EXCLUDE_TITLE_REGEX,
  NON_CORK_LOCATIONS,
} from "./config.mjs";
import { cleanPlainText } from "./format-text.mjs";

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsKeyword(haystack, keyword) {
  const escaped = escapeRegExp(keyword.toLowerCase());
  const re = new RegExp(`\\b${escaped}\\b`, "i");
  return re.test(haystack);
}

function findMatchedArea(text, areas) {
  const lower = text.toLowerCase();
  for (const area of areas) {
    if (containsKeyword(lower, area)) {
      return area;
    }
  }
  return null;
}

function toTitleCase(str) {
  return str.replace(/\b\w+/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

export function detectCorkLocation(rawLocation = "", rawTitle = "") {
  const combined = `${rawLocation} ${rawTitle}`.toLowerCase();
  const locLower = rawLocation.toLowerCase();

  const hasCorkWord = /\bcork\b/i.test(combined);
  const cityMatch = findMatchedArea(combined, CORK_CITY_AREAS);
  const countyMatch = findMatchedArea(combined, CORK_COUNTY_TOWNS);
  const nonCorkMatch = findMatchedArea(locLower, NON_CORK_LOCATIONS);

  if (nonCorkMatch && !hasCorkWord && !cityMatch && !countyMatch) {
    return null;
  }
  if (!hasCorkWord && !cityMatch && !countyMatch) {
    return null;
  }

  // Prefer county towns if explicitly named (and not Cork City itself)
  if (countyMatch && !["county cork", "co. cork", "co cork"].includes(countyMatch)) {
    return {
      zone: "county",
      town: countyMatch,
      locationLabel: `${toTitleCase(countyMatch)} · Região de Cork`,
    };
  }

  if (cityMatch) {
    const label =
      cityMatch === "cork city" || cityMatch === "city centre" || cityMatch === "city center"
        ? "Cork City"
        : `${toTitleCase(cityMatch)} · Cork City`;
    return {
      zone: "city",
      town: cityMatch,
      locationLabel: label,
    };
  }

  if (countyMatch) {
    return {
      zone: "county",
      town: "cork",
      locationLabel: "Região de Cork",
    };
  }

  return {
    zone: "city",
    town: "cork",
    locationLabel: "Cork",
  };
}

function scoreCvProfiles(title, description) {
  const scores = CV_PROFILES.map((profile) => {
    let titleHits = 0;
    let descHits = 0;
    const matchedKeywords = [];
    for (const kw of profile.keywords) {
      if (containsKeyword(title, kw)) {
        titleHits += 3;
        matchedKeywords.push(kw);
      } else if (containsKeyword(description, kw)) {
        descHits += 1;
        matchedKeywords.push(kw);
      }
    }
    return { profile, titleHits, score: titleHits + descHits, matchedKeywords };
  }).filter((item) => item.titleHits > 0);

  scores.sort((a, b) => b.score - a.score);
  return scores;
}

export function detectSchedule(contractType = "", title = "", description = "") {
  const titleLower = String(title).toLowerCase();
  const hasPartOrFlexInTitle = /\b(part[-\s]?time|flexible|flexi|temporary|casual|seasonal)\b/i.test(
    titleLower
  );
  if (/\bfull[-\s]?time\b/i.test(titleLower) && !hasPartOrFlexInTitle) {
    return "full-time";
  }

  const combined = `${contractType} ${title} ${description}`.toLowerCase();

  const isPartTime =
    /\b(part[-\s]?time|p\/t|1[5-9]\s*(hrs?|hours?)|20\s*(hrs?|hours?)|20h|weekend|weekends|saturday|sunday|evening|early morning)\b/i.test(
      combined
    );
  const isFlexible =
    /\b(flexible|flexi|casual|relief|bank|zero hour|part[-\s]?time or full[-\s]?time|full or part[-\s]?time|part[-\s]?time\s*\/\s*full[-\s]?time|student|temporary|seasonal|festive|matchday|ad hoc|on-call|event staff)\b/i.test(
      combined
    );
  const isFullTime =
    /\b(full[-\s]?time|f\/t|37\.5\s*(hrs?|hours?)|39\s*(hrs?|hours?)|40\s*(hrs?|hours?))\b/i.test(
      combined
    );

  if (isPartTime && !isFullTime) return "part-time";
  if (isPartTime && isFullTime) return "flexible";
  if (isFlexible) return "flexible";
  if (isFullTime) return "full-time";
  return "unknown";
}

function detectSpecificRequirements(combined) {
  const hard = [];
  const medium = [];

  if (/\bsafe\s*pass\b/i.test(combined)) {
    hard.push("Safe Pass (cartão de obra)");
  }
  if (
    /\b(forklift|reach\s*truck|counterbalance|power pallet truck|ppt licen[cs]e)\b/i.test(
      combined
    )
  ) {
    hard.push("Empilhadeira (Forklift)");
  }
  if (/\b(psa licen[cs]e|security licen[cs]e|door security)\b/i.test(combined)) {
    hard.push("Licença PSA (Segurança)");
  }
  if (/\b(cscs|mewp|ipaf|working at heights|abrasive wheels)\b/i.test(combined)) {
    hard.push("Certificado técnico de obra (CSCS / Altura)");
  }
  if (/\b(qqi|fetac)\b/i.test(combined)) {
    hard.push("Curso QQI / FETAC");
  }
  if (
    hard.length === 0 &&
    /\b(licen[cs]es?\s*\/\s*certif|certif(?:icate|ication)\s+required|must hold\s+(?:a\s+)?(?:valid\s+)?(?:licen[cs]e|certif)|valid\s+(?:licen[cs]e|certif)|required\s+licen[cs]e)\b/i.test(
      combined
    )
  ) {
    hard.push("Licença ou Certificado específico");
  }

  if (/\bgarda\s*vetting\b/i.test(combined)) {
    medium.push("Garda Vetting (antecedentes)");
  }
  if (
    /\b(haccp|food safety\s+(?:cert|certificate|level|training|and hygiene)|food hygiene\s+(?:cert|certificate|level))\b/i.test(
      combined
    )
  ) {
    medium.push("HACCP / Higiene Alimentar");
  }
  if (/\b(first aid|far cert|occupational first aid)\b/i.test(combined)) {
    medium.push("Primeiros Socorros (First Aid)");
  }
  if (/\b(gmp|cleanroom|clean room)\b/i.test(combined)) {
    medium.push("Regras GMP / Cleanroom");
  }

  return { hard, medium };
}

function detectAlerts(title, description, schedule) {
  const combined = `${title} ${description}`;
  const alerts = [];

  if (
    /\b(full clean driving|driving licen[cs]e|driver'?s licen[cs]e|own transport|own car|must have a car|access to own vehicle|access to vehicle|own vehicle|b licen[cs]e|full b|category b|cat b|valid driving)\b/i.test(
      combined
    )
  ) {
    alerts.push({
      id: "driving",
      level: "high",
      label: "Exige carro / CNH",
      detail: "A vaga cita carteira de motorista ou carro próprio.",
    });
  }

  if (
    /\b(fluent english|native english|excellent command of english|high level of english|strong written and verbal english|c1 english|c2 english)\b/i.test(
      combined
    )
  ) {
    alerts.push({
      id: "english",
      level: "high",
      label: "Inglês avançado",
      detail: "A vaga pede inglês fluente ou avançado.",
    });
  }

  if (
    /\b([3-9]|10)\+?\s*years?\b|\bminimum\s+(of\s+)?[2-9]\s+years\b|\bat least\s+[2-9]\s+years\b|\b(extensive experience|proven track record|supervisor|team lead|team leader)\b/i.test(
      combined
    )
  ) {
    alerts.push({
      id: "experience",
      level: "medium",
      label: "Pede muita experiência",
      detail: "Pede vários anos de experiência ou função de liderança.",
    });
  }

  if (schedule === "full-time") {
    alerts.push({
      id: "full-time-only",
      level: "medium",
      label: "Aparece como Full-time",
      detail: "Verifique se aceitam estudante ou se o horário bate com o seu.",
    });
  }

  const { hard, medium } = detectSpecificRequirements(combined);

  if (hard.length > 0) {
    alerts.push({
      id: "certificate-hard",
      level: "high",
      label: `Exige licença/certificado: ${hard.join(", ")}`,
      detail: `Esta vaga pede um documento ou licença específica que precisa ter antes de trabalhar: ${hard.join(", ")}.`,
    });
  }

  if (medium.length > 0) {
    alerts.push({
      id: "certificate",
      level: "medium",
      label: `Requisito específico: ${medium.join(", ")}`,
      detail: `A vaga menciona um requisito ou curso específico: ${medium.join(", ")}.`,
    });
  }

  if (/\bmanual handling\b/i.test(combined)) {
    alerts.push({
      id: "manual-handling",
      level: "info",
      label: "Pede Manual Handling (curso rápido)",
      detail: "É um curso curto e comum na Irlanda que dá para fazer online em poucas horas.",
    });
  }

  return { alerts, specificRequirements: [...hard, ...medium] };
}

function detectPositives(title, description, schedule) {
  const combined = `${title} ${description}`;
  const positives = [];

  if (schedule === "part-time" || schedule === "flexible") {
    positives.push("Part-time / Flexível");
  }
  if (
    /\b(training provided|full training|no experience required|no experience necessary|no experience needed|on the job training)\b/i.test(
      combined
    )
  ) {
    positives.push("Treinamento incluso");
  }
  if (/\b(immediate start|start immediately|urgent)\b/i.test(combined)) {
    positives.push("Início imediato");
  }
  if (/\b(weekend|weekends|morning|mornings|evening|evenings|shift|shifts)\b/i.test(combined)) {
    positives.push("Fins de semana / Turnos");
  }
  if (
    /\b(temporary|seasonal|christmas temp|festive|event staff|events staff|festival|matchday|casual)\b/i.test(
      combined
    )
  ) {
    positives.push("Temporária / Evento");
  }

  return positives;
}

export function computeFitScore({ schedule, zone, positives, salary, alerts }) {
  let score = 70;
  if (schedule === "part-time" || schedule === "flexible") score += 15;
  if (zone === "city") score += 8;
  if (
    positives.includes("Treinamento incluso") ||
    positives.includes("Início imediato")
  ) {
    score += 7;
  }
  if (salary && String(salary).trim()) score += 4;

  const penalties = {
    driving: 28,
    english: 22,
    experience: 18,
    "full-time-only": 14,
    "certificate-hard": 18,
    certificate: 10,
    "manual-handling": 4,
  };

  for (const alert of alerts) {
    score -= penalties[alert.id] ?? 0;
  }

  score = Math.max(10, Math.min(99, score));
  const fitTier = score >= 75 ? "high" : score >= 50 ? "medium" : "low";
  const fitLabel =
    fitTier === "high" ? "Alta chance" : fitTier === "medium" ? "Boa chance" : "Ver requisitos";

  return { fitScore: score, fitTier, fitLabel };
}

function sanitizeHttpUrl(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

export function classifyJob(rawJob) {
  if (!rawJob || !rawJob.title) return null;
  const title = String(rawJob.title).trim();
  const company = String(rawJob.company || "").trim() || "Empresa não informada";
  const rawLocation = String(rawJob.location || "").trim();
  const description = cleanPlainText(rawJob.description || "");
  const qualifications = Array.isArray(rawJob.qualifications)
    ? rawJob.qualifications.map((q) => String(q).trim()).filter(Boolean)
    : [];
  const benefits = Array.isArray(rawJob.benefits)
    ? rawJob.benefits.map((b) => String(b).trim()).filter(Boolean)
    : [];
  const salary = String(rawJob.salary || "").trim();
  const contractType = String(rawJob.contractType || "").trim();
  const url = sanitizeHttpUrl(rawJob.url);

  if (!url) return null;

  // Hard exclude senior / unrelated job titles
  if (HARD_EXCLUDE_TITLE_REGEX.test(title)) {
    return null;
  }

  // Must be in Cork
  const geo = detectCorkLocation(rawLocation, title);
  if (!geo) return null;

  // Must match at least one of the 5 target CV profiles
  const combinedTextForScan = [description, qualifications.join(", ")].filter(Boolean).join("\n");
  const cvMatches = scoreCvProfiles(title, combinedTextForScan);
  if (cvMatches.length === 0) return null;

  const primary = cvMatches[0];
  const secondary = cvMatches.length > 1 && cvMatches[1].score >= 2 ? cvMatches[1] : null;

  const schedule = detectSchedule(contractType, title, combinedTextForScan);
  const { alerts, specificRequirements } = detectAlerts(title, combinedTextForScan, schedule);
  const positives = detectPositives(title, combinedTextForScan, schedule);
  const { fitScore, fitTier, fitLabel } = computeFitScore({
    schedule,
    zone: geo.zone,
    positives,
    salary,
    alerts,
  });

  const nowIso = new Date().toISOString();
  const postedAt =
    rawJob.postedAt && !Number.isNaN(Date.parse(rawJob.postedAt))
      ? new Date(rawJob.postedAt).toISOString()
      : "";

  const sources = Array.isArray(rawJob.sources) && rawJob.sources.length > 0
    ? rawJob.sources
    : [{ name: rawJob.source || "Fonte aberta", url }];

  return {
    id: rawJob.id || "",
    title,
    company,
    rawLocation,
    locationLabel: geo.locationLabel,
    town: geo.town,
    zone: geo.zone,
    salary,
    contractType,
    schedule,
    description,
    qualifications,
    benefits,
    isEnriched: Boolean(rawJob.isEnriched),
    url,
    sources,
    postedAt,
    firstSeenAt: rawJob.firstSeenAt || nowIso,
    recommendedCv: {
      id: primary.profile.id,
      cvCode: primary.profile.cvCode,
      label: primary.profile.label,
      cvFile: primary.profile.cvFile,
      matchedKeywords: primary.matchedKeywords.slice(0, 5),
    },
    secondaryCv: secondary
      ? {
          id: secondary.profile.id,
          cvCode: secondary.profile.cvCode,
          label: secondary.profile.label,
        }
      : null,
    alerts,
    specificRequirements,
    positives,
    fitScore,
    fitTier,
    fitLabel,
    isNewToday: false,
  };
}
