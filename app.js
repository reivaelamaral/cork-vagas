const USER_STATE_KEY = "cork_vagas_user_state_v1";
const TRANSLATIONS_KEY = "cork_vagas_translations_v2";

const SCHEDULE_LABELS = {
  "part-time": "Part-time",
  flexible: "Flexível",
  "full-time": "Full-time",
  unknown: "Horário a confirmar",
};

const STATUS_OPTIONS = [
  { value: "new", label: "Nova" },
  { value: "saved", label: "Salva" },
  { value: "applied", label: "Já me candidatei" },
  { value: "interview", label: "Entrevista" },
  { value: "discarded", label: "Descartar" },
];

const state = {
  jobs: [],
  news: [],
  meta: null,
  userState: loadUserState(),
  translations: loadTranslations(),
  newsTranslations: {},
  translatedCardIds: new Set(),
  translatedNewsIds: new Set(),
  dialogTranslated: false,
  activeTab: "jobs",
  filters: {
    cv: "all",
    search: "",
    schedule: "all",
    zone: "all",
    status: "active",
    sort: "fit",
    hideHeavyAlerts: false,
  },
  activeKpi: null,
  activeDialogJobId: null,
};

const isLocalhost =
  window.location.hostname === "127.0.0.1" ||
  window.location.hostname === "localhost";

function loadUserState() {
  try {
    const raw = localStorage.getItem(USER_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveUserState() {
  try {
    localStorage.setItem(USER_STATE_KEY, JSON.stringify(state.userState));
  } catch {
    // Ignore storage quota errors
  }
}

function loadTranslations() {
  try {
    const raw = localStorage.getItem(TRANSLATIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveTranslations() {
  try {
    localStorage.setItem(TRANSLATIONS_KEY, JSON.stringify(state.translations));
  } catch {
    // Ignore storage quota errors
  }
}

function buildGoogleTranslateUrl(text = "") {
  const snippet = String(text || "").slice(0, 1800);
  return `https://translate.google.com/?sl=en&tl=pt&text=${encodeURIComponent(snippet)}&op=translate`;
}

function splitParagraphIntoChunks(paragraph, maxLen = 420) {
  const clean = String(paragraph || "").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const lines = clean.split("\n");
  const chunks = [];
  let current = "";

  for (const line of lines) {
    if (line.length > maxLen) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      const sentences = line.match(/[^.!?]+[.!?]*/g) || [line];
      let sub = "";
      for (const s of sentences) {
        if ((sub + " " + s).trim().length > maxLen) {
          if (sub) chunks.push(sub.trim());
          sub = s.slice(0, maxLen);
        } else {
          sub = (sub + " " + s).trim();
        }
      }
      if (sub) chunks.push(sub.trim());
      continue;
    }
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      if (current) chunks.push(current.trim());
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}

async function translateSegment(segment) {
  const hasBullet = /^\s*•\s+/.test(segment);
  const body = hasBullet ? segment.replace(/^\s*•\s+/, "") : segment;
  const res = await fetch(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(body)}&langpair=en|pt-BR`
  );
  if (!res.ok) throw new Error("Serviço de tradução indisponível agora.");
  const data = await res.json();
  const out = data?.responseData?.translatedText;
  if (!out || /MYMEMORY WARNING/i.test(out)) {
    throw new Error("Limite diário de tradução rápida atingido.");
  }
  return hasBullet ? `• ${out.trim()}` : out.trim();
}

async function translateTextToPt(text, jobId) {
  if (state.translations[jobId]?.descriptionPt) {
    return state.translations[jobId].descriptionPt;
  }

  const paragraphs = String(text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    throw new Error("Sem texto para traduzir.");
  }

  const translatedParagraphs = [];
  let chunkCount = 0;
  const maxChunks = 10;

  for (const para of paragraphs) {
    if (chunkCount >= maxChunks) break;

    const lines = para.split("\n").map((l) => l.trim()).filter(Boolean);
    const hasBullets = lines.some((l) => /^•\s+/.test(l));

    if (hasBullets) {
      const translatedLines = [];
      for (const line of lines) {
        if (chunkCount >= maxChunks) break;
        const parts = splitParagraphIntoChunks(line, 420);
        const ptParts = [];
        for (const p of parts) {
          if (chunkCount >= maxChunks) break;
          ptParts.push(await translateSegment(p));
          chunkCount++;
        }
        translatedLines.push(ptParts.join(" "));
      }
      translatedParagraphs.push(translatedLines.join("\n"));
    } else {
      const parts = splitParagraphIntoChunks(para, 420);
      const ptParts = [];
      for (const p of parts) {
        if (chunkCount >= maxChunks) break;
        ptParts.push(await translateSegment(p));
        chunkCount++;
      }
      translatedParagraphs.push(ptParts.join(" "));
    }
  }

  const fullPt = translatedParagraphs.join("\n\n").trim();
  state.translations[jobId] = {
    ...(state.translations[jobId] || {}),
    descriptionPt: fullPt,
  };
  saveTranslations();
  return fullPt;
}

function renderFormattedDescription(container, text) {
  container.textContent = "";
  const clean = String(text || "").trim();
  if (!clean) return;

  const blocks = clean
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    let proseBuffer = [];
    let bulletBuffer = [];

    const flushProse = () => {
      if (proseBuffer.length === 0) return;
      if (
        proseBuffer.length === 1 &&
        proseBuffer[0].length <= 64 &&
        proseBuffer[0].endsWith(":")
      ) {
        container.appendChild(el("h4", "desc-heading", proseBuffer[0]));
      } else {
        container.appendChild(el("p", "desc-paragraph", proseBuffer.join("\n")));
      }
      proseBuffer = [];
    };

    const flushBullets = () => {
      if (bulletBuffer.length === 0) return;
      const ul = el("ul", "desc-list");
      for (const item of bulletBuffer) {
        ul.appendChild(el("li", "", item));
      }
      container.appendChild(ul);
      bulletBuffer = [];
    };

    for (const line of lines) {
      if (/^[•\-]\s+/.test(line)) {
        flushProse();
        bulletBuffer.push(line.replace(/^[•\-]\s+/, "").trim());
      } else {
        flushBullets();
        if (line.length <= 64 && line.endsWith(":")) {
          flushProse();
          container.appendChild(el("h4", "desc-heading", line));
        } else {
          proseBuffer.push(line);
        }
      }
    }

    flushBullets();
    flushProse();
  }
}

function getJobState(jobId) {
  return state.userState[jobId] || { status: "new", note: "", updatedAt: "" };
}

function setJobStatus(jobId, status) {
  const prev = getJobState(jobId);
  state.userState[jobId] = {
    ...prev,
    status,
    updatedAt: new Date().toISOString(),
  };
  saveUserState();
  renderAll();
}

function setJobNote(jobId, note) {
  const prev = getJobState(jobId);
  state.userState[jobId] = {
    ...prev,
    note,
    updatedAt: new Date().toISOString(),
  };
  saveUserState();
}

function safeExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function formatRelativeTime(isoDate) {
  if (!isoDate) return "data não informada";
  const timeMs = Date.parse(isoDate);
  if (Number.isNaN(timeMs)) return "data não informada";
  const diffMinutes = Math.round((Date.now() - timeMs) / 60000);
  if (diffMinutes < 1) return "agora mesmo";
  if (diffMinutes < 60) return `há ${diffMinutes} min`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `há ${diffHours} h`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays === 1) return "há 1 dia";
  return `há ${diffDays} dias`;
}

function showBanner(message, isError = false) {
  const banner = document.getElementById("status-banner");
  banner.textContent = message;
  banner.classList.toggle("is-error", isError);
  banner.hidden = false;
}

function hideBanner() {
  const banner = document.getElementById("status-banner");
  banner.hidden = true;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function hasHeavyAlert(job) {
  return (job.alerts || []).some((a) => a.level === "high");
}

function getFilteredJobs() {
  const q = state.filters.search.trim().toLowerCase();

  const filtered = state.jobs.filter((job) => {
    const userJob = getJobState(job.id);
    const status = userJob.status || "new";

    if (state.filters.cv !== "all" && job.recommendedCv?.id !== state.filters.cv) {
      return false;
    }

    if (state.filters.schedule === "pt-flex") {
      if (job.schedule !== "part-time" && job.schedule !== "flexible") return false;
    } else if (state.filters.schedule !== "all") {
      if (job.schedule !== state.filters.schedule) return false;
    }

    if (state.filters.zone !== "all" && job.zone !== state.filters.zone) {
      return false;
    }

    if (state.filters.status === "active") {
      if (status === "discarded") return false;
    } else if (state.filters.status === "only-new") {
      if (!job.isNewToday || status === "discarded") return false;
    } else if (state.filters.status !== "all") {
      if (status !== state.filters.status) return false;
    }

    if (state.filters.hideHeavyAlerts && hasHeavyAlert(job)) {
      return false;
    }

    if (q) {
      const haystack = [
        job.title,
        job.company,
        job.locationLabel,
        job.description,
        job.recommendedCv?.label,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    if (state.filters.sort === "recent") {
      return Date.parse(b.postedAt || 0) - Date.parse(a.postedAt || 0);
    }
    if (state.filters.sort === "new-first") {
      if (a.isNewToday !== b.isNewToday) return a.isNewToday ? -1 : 1;
      return b.fitScore - a.fitScore;
    }
    if (b.fitScore !== a.fitScore) return b.fitScore - a.fitScore;
    return Date.parse(b.postedAt || 0) - Date.parse(a.postedAt || 0);
  });

  return filtered;
}

function renderHeaderAndKpis() {
  const headerMeta = document.getElementById("header-meta");
  const cloudHint = !isLocalhost ? " · Atualiza sozinho às 07h30 e 15h30" : "";
  if (state.meta?.updatedAt) {
    const updatedText = formatRelativeTime(state.meta.updatedAt);
    const dedupPart =
      state.meta.duplicatesRemoved > 0
        ? ` · ${state.meta.duplicatesRemoved} repetidas juntadas`
        : "";
    headerMeta.textContent = `Atualizado ${updatedText} · ${state.jobs.length} vagas em Cork${dedupPart}${cloudHint}`;
  } else {
    headerMeta.textContent = `${state.jobs.length} vagas encontradas em Cork${cloudHint}`;
  }

  const activeJobs = state.jobs.filter((j) => getJobState(j.id).status !== "discarded");
  const newTodayCount = activeJobs.filter((j) => j.isNewToday).length;
  const partTimeCount = activeJobs.filter(
    (j) => j.schedule === "part-time" || j.schedule === "flexible"
  ).length;
  const highChanceCount = activeJobs.filter((j) => j.fitTier === "high").length;
  const appliedCount = state.jobs.filter((j) => {
    const st = getJobState(j.id).status;
    return st === "applied" || st === "interview";
  }).length;

  document.getElementById("kpi-new").textContent = String(newTodayCount);
  document.getElementById("kpi-parttime").textContent = String(partTimeCount);
  document.getElementById("kpi-high").textContent = String(highChanceCount);
  document.getElementById("kpi-applied").textContent = String(appliedCount);

  document.querySelectorAll(".kpi-card").forEach((card) => {
    card.classList.toggle("is-active", card.dataset.kpi === state.activeKpi);
  });
}

function buildJobCard(job) {
  const userJob = getJobState(job.id);
  const card = el("article", "job-card");
  if (userJob.status === "discarded") {
    card.classList.add("is-discarded");
  }

  // Top badges
  const topRow = el("div", "job-card-top");

  const fitClass =
    job.fitTier === "high"
      ? "badge-fit-high"
      : job.fitTier === "medium"
        ? "badge-fit-medium"
        : "badge-fit-low";
  topRow.appendChild(el("span", `badge ${fitClass}`, `${job.fitScore}% · ${job.fitLabel}`));

  const scheduleClass =
    job.schedule === "part-time" || job.schedule === "flexible"
      ? "badge-schedule-good"
      : "badge-schedule-neutral";
  topRow.appendChild(
    el("span", `badge ${scheduleClass}`, SCHEDULE_LABELS[job.schedule] || "Horário a confirmar")
  );

  if (job.isNewToday) {
    topRow.appendChild(el("span", "badge badge-new", "Nova hoje"));
  }

  if (job.recommendedCv) {
    topRow.appendChild(
      el("span", "badge badge-cv", `Usar ${job.recommendedCv.cvCode} · ${job.recommendedCv.label}`)
    );
  }

  if (Array.isArray(job.sources) && job.sources.length > 1) {
    topRow.appendChild(
      el("span", "badge badge-dedupe", `Achada em ${job.sources.length} sites (juntada aqui)`)
    );
  }

  card.appendChild(topRow);

  // Title & meta
  const titleRow = el("div", "job-title-row");
  titleRow.appendChild(el("h2", "job-title", job.title));

  const metaRow = el("div", "job-meta-row");
  metaRow.appendChild(el("span", "job-company", job.company));
  metaRow.appendChild(el("span", "meta-sep", "•"));
  metaRow.appendChild(el("span", "", job.locationLabel || "Cork"));
  metaRow.appendChild(el("span", "meta-sep", "•"));
  const postedLabel = job.postedAt
    ? `Publicada ${formatRelativeTime(job.postedAt)}`
    : "Data não informada pelo site";
  metaRow.appendChild(el("span", "", postedLabel));

  if (job.salary) {
    metaRow.appendChild(el("span", "meta-sep", "•"));
    metaRow.appendChild(el("span", "job-salary", job.salary));
  }
  titleRow.appendChild(metaRow);
  card.appendChild(titleRow);

  // Signals (warnings & positives)
  const signalsRow = el("div", "job-signals");
  const alerts = job.alerts || [];
  if (alerts.length === 0) {
    signalsRow.appendChild(
      el("span", "signal-chip signal-good", "Sem alertas pesados · Boa para se candidatar")
    );
  } else {
    for (const alert of alerts) {
      const cls =
        alert.level === "high"
          ? "signal-warn-high"
          : alert.level === "medium"
            ? "signal-warn-medium"
            : "signal-info";
      signalsRow.appendChild(el("span", `signal-chip ${cls}`, alert.label));
    }
  }
  for (const pos of (job.positives || []).slice(0, 2)) {
    if (pos === "Part-time / Flexível") continue;
    signalsRow.appendChild(el("span", "signal-chip signal-good", pos));
  }
  card.appendChild(signalsRow);

  // Description preview + inline translation support
  const compactSnippet = (raw) => String(raw || "").replace(/\s+/g, " ").trim();
  let snippetEl = null;
  let translatedBadge = null;
  if (job.description) {
    const isTranslated =
      state.translatedCardIds.has(job.id) && Boolean(state.translations[job.id]?.descriptionPt);
    translatedBadge = el("span", "job-translated-badge", "Traduzido para português");
    translatedBadge.hidden = !isTranslated;
    card.appendChild(translatedBadge);

    snippetEl = el(
      "p",
      "job-snippet",
      compactSnippet(isTranslated ? state.translations[job.id].descriptionPt : job.description)
    );
    card.appendChild(snippetEl);
  }

  // Footer actions
  const footer = el("div", "job-card-footer");
  const ctaGroup = el("div", "job-cta-group");

  const validUrl = safeExternalUrl(job.url);
  if (validUrl) {
    const applyLink = el("a", "btn btn-primary btn-compact", "Ver anúncio no site ↗");
    applyLink.href = validUrl;
    applyLink.target = "_blank";
    applyLink.rel = "noopener noreferrer";
    ctaGroup.appendChild(applyLink);
  }

  const detailsBtn = el("button", "btn btn-secondary btn-compact", "Ver detalhes");
  detailsBtn.type = "button";
  detailsBtn.addEventListener("click", () => openJobDialog(job.id));
  ctaGroup.appendChild(detailsBtn);

  if (job.description && snippetEl) {
    const isTranslated =
      state.translatedCardIds.has(job.id) && Boolean(state.translations[job.id]?.descriptionPt);
    const translateBtn = el(
      "button",
      "btn btn-secondary btn-compact",
      isTranslated ? "Ver em inglês" : "Traduzir"
    );
    translateBtn.type = "button";
    translateBtn.addEventListener("click", async () => {
      if (state.translatedCardIds.has(job.id)) {
        state.translatedCardIds.delete(job.id);
        snippetEl.textContent = compactSnippet(job.description);
        translatedBadge.hidden = true;
        translateBtn.textContent = "Traduzir";
        return;
      }

      translateBtn.disabled = true;
      translateBtn.textContent = "Traduzindo...";
      try {
        const pt = await translateTextToPt(job.description, job.id);
        state.translatedCardIds.add(job.id);
        snippetEl.textContent = compactSnippet(pt);
        translatedBadge.hidden = false;
        translateBtn.textContent = "Ver em inglês";
      } catch {
        translateBtn.textContent = "Traduzir";
        showBanner(
          "A tradução rápida falhou agora. Clique em 'Ver detalhes' e use o botão 'Google Tradutor'.",
          true
        );
      } finally {
        translateBtn.disabled = false;
      }
    });
    ctaGroup.appendChild(translateBtn);
  }

  footer.appendChild(ctaGroup);

  const statusGroup = el("div", "job-status-group");
  const select = el("select", "control-select job-status-select");
  select.setAttribute("aria-label", `Status da vaga ${job.title}`);
  for (const opt of STATUS_OPTIONS) {
    const optionEl = el("option", "", opt.label);
    optionEl.value = opt.value;
    select.appendChild(optionEl);
  }
  select.value = userJob.status || "new";
  select.addEventListener("change", (e) => {
    setJobStatus(job.id, e.target.value);
  });
  statusGroup.appendChild(select);
  footer.appendChild(statusGroup);

  card.appendChild(footer);
  return card;
}

function renderJobsList() {
  const container = document.getElementById("jobs-container");
  const emptyState = document.getElementById("empty-state");
  const counter = document.getElementById("results-counter");
  const filtered = getFilteredJobs();

  counter.textContent =
    filtered.length === 1 ? "Mostrando 1 vaga" : `Mostrando ${filtered.length} vagas`;

  container.textContent = "";

  if (filtered.length === 0) {
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const job of filtered) {
    fragment.appendChild(buildJobCard(job));
  }
  container.appendChild(fragment);
}

function renderAll() {
  renderHeaderAndKpis();
  renderJobsList();
  renderNewsList();
  document.getElementById("tab-jobs-count").textContent = String(state.jobs.length);
  document.getElementById("tab-radar-count").textContent = String(state.news.length);
}

function renderNewsList() {
  const container = document.getElementById("news-list");
  if (!container) return;
  container.textContent = "";

  if (!Array.isArray(state.news) || state.news.length === 0) {
    container.appendChild(
      el(
        "p",
        "radar-copy",
        "Nenhuma notícia nova de contratação encontrada hoje. Use os botões do Google acima para pesquisar direto na semana!"
      )
    );
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of state.news) {
    const card = el("article", "job-card");
    const topRow = el("div", "job-card-top");

    const badgeClass =
      item.category === "feira"
        ? "badge-new"
        : item.category === "contratando"
          ? "badge-fit-high"
          : "badge-cv";
    topRow.appendChild(el("span", `badge ${badgeClass}`, item.badge || "Notícia de Cork"));
    if (item.source) {
      topRow.appendChild(el("span", "badge badge-schedule-neutral", item.source));
    }
    if (item.publishedAt) {
      topRow.appendChild(
        el("span", "badge badge-schedule-neutral", formatRelativeTime(item.publishedAt))
      );
    }
    card.appendChild(topRow);

    const isTranslated =
      state.translatedNewsIds.has(item.id) && Boolean(state.newsTranslations[item.id]);
    const titleEl = el(
      "h3",
      "job-title",
      isTranslated ? state.newsTranslations[item.id] : item.headline
    );
    card.appendChild(titleEl);

    if (item.tip) {
      card.appendChild(el("p", "radar-copy", item.tip));
    }

    const footer = el("div", "job-card-footer");
    const ctaGroup = el("div", "job-cta-group");

    const validUrl = safeExternalUrl(item.url);
    if (validUrl) {
      const link = el("a", "btn btn-primary btn-compact", "Ler notícia ↗");
      link.href = validUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      ctaGroup.appendChild(link);
    }

    const translateBtn = el(
      "button",
      "btn btn-secondary btn-compact",
      isTranslated ? "Ver em inglês" : "Traduzir"
    );
    translateBtn.type = "button";
    translateBtn.addEventListener("click", async () => {
      if (state.translatedNewsIds.has(item.id)) {
        state.translatedNewsIds.delete(item.id);
        titleEl.textContent = item.headline;
        translateBtn.textContent = "Traduzir";
        return;
      }
      translateBtn.disabled = true;
      translateBtn.textContent = "Traduzindo...";
      try {
        if (!state.newsTranslations[item.id]) {
          state.newsTranslations[item.id] = await translateSegment(item.headline);
        }
        state.translatedNewsIds.add(item.id);
        titleEl.textContent = state.newsTranslations[item.id];
        translateBtn.textContent = "Ver em inglês";
      } catch {
        translateBtn.textContent = "Traduzir";
        showBanner("Não deu para traduzir o título agora. Tente novamente em instantes.", true);
      } finally {
        translateBtn.disabled = false;
      }
    });
    ctaGroup.appendChild(translateBtn);

    footer.appendChild(ctaGroup);
    card.appendChild(footer);
    fragment.appendChild(card);
  }
  container.appendChild(fragment);
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const isJobs = tabName === "jobs";

  document.getElementById("tab-jobs").classList.toggle("is-active", isJobs);
  document.getElementById("tab-jobs").setAttribute("aria-selected", String(isJobs));
  document.getElementById("tab-radar").classList.toggle("is-active", !isJobs);
  document.getElementById("tab-radar").setAttribute("aria-selected", String(!isJobs));

  document.getElementById("view-jobs").hidden = !isJobs;
  document.getElementById("view-radar").hidden = isJobs;
}

function openJobDialog(jobId) {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return;
  state.activeDialogJobId = jobId;
  const userJob = getJobState(jobId);

  document.getElementById("dialog-job-cv").textContent = job.recommendedCv
    ? `Currículo indicado: ${job.recommendedCv.cvCode} · ${job.recommendedCv.label}`
    : "Vaga em Cork";
  document.getElementById("dialog-job-title").textContent = job.title;
  document.getElementById("dialog-job-company").textContent = `${job.company} · ${job.locationLabel}${
    job.salary ? ` · ${job.salary}` : ""
  }`;

  const badgesWrap = document.getElementById("dialog-job-badges");
  badgesWrap.textContent = "";
  badgesWrap.appendChild(
    el("span", "badge badge-schedule-good", `${job.fitScore}% · ${job.fitLabel}`)
  );
  badgesWrap.appendChild(
    el(
      "span",
      "badge badge-schedule-neutral",
      SCHEDULE_LABELS[job.schedule] || "Horário a confirmar"
    )
  );
  const modalPostedLabel = job.postedAt
    ? `Publicada ${formatRelativeTime(job.postedAt)}`
    : "Data não informada";
  badgesWrap.appendChild(el("span", "badge badge-schedule-neutral", modalPostedLabel));

  const alertsBox = document.getElementById("dialog-alerts-box");
  const alertsList = document.getElementById("dialog-alerts-list");
  alertsList.textContent = "";
  if (job.alerts && job.alerts.length > 0) {
    alertsBox.hidden = false;
    for (const a of job.alerts) {
      alertsList.appendChild(el("li", "", `${a.label}: ${a.detail}`));
    }
  } else {
    alertsBox.hidden = true;
  }

  const matched = job.recommendedCv?.matchedKeywords?.length
    ? `Palavras encontradas na vaga: ${job.recommendedCv.matchedKeywords.join(", ")}.`
    : "O título e a descrição batem com essa área.";
  const secondaryText = job.secondaryCv
    ? ` Se preferir, o ${job.secondaryCv.cvCode} (${job.secondaryCv.label}) também combina.`
    : "";
  document.getElementById("dialog-cv-reason").textContent =
    `Use o arquivo ${job.recommendedCv?.cvFile || "do seu currículo"}. ${matched}${secondaryText}`;

  const benefitsBox = document.getElementById("dialog-benefits-box");
  const benefitsList = document.getElementById("dialog-benefits-list");
  benefitsList.textContent = "";
  if (Array.isArray(job.benefits) && job.benefits.length > 0) {
    benefitsBox.hidden = false;
    for (const b of job.benefits) {
      benefitsList.appendChild(el("span", "signal-chip signal-good", b));
    }
  } else {
    benefitsBox.hidden = true;
  }

  const qualsBox = document.getElementById("dialog-quals-box");
  const qualsList = document.getElementById("dialog-quals-list");
  qualsList.textContent = "";
  if (Array.isArray(job.qualifications) && job.qualifications.length > 0) {
    qualsBox.hidden = false;
    for (const q of job.qualifications.slice(0, 12)) {
      qualsList.appendChild(el("span", "signal-chip signal-info", q));
    }
  } else {
    qualsBox.hidden = true;
  }

  const descEl = document.getElementById("dialog-job-description");
  const translateBtn = document.getElementById("dialog-btn-translate");
  const gTranslateBtn = document.getElementById("dialog-btn-gtranslate");

  const hasDescription = Boolean(job.description);
  const alreadyTranslated =
    hasDescription &&
    state.translatedCardIds.has(job.id) &&
    Boolean(state.translations[job.id]?.descriptionPt);

  state.dialogTranslated = alreadyTranslated;
  renderFormattedDescription(
    descEl,
    alreadyTranslated
      ? state.translations[job.id].descriptionPt
      : job.description ||
          "Este site mostrou apenas o título e local. Clique no botão abaixo para ler o anúncio completo."
  );

  translateBtn.hidden = !hasDescription;
  translateBtn.disabled = false;
  translateBtn.textContent = alreadyTranslated
    ? "Ver original em inglês"
    : "Traduzir para português";

  const textForGoogle = `${job.title}\n\n${job.description || ""}`.trim();
  gTranslateBtn.href = buildGoogleTranslateUrl(textForGoogle);

  const noteInput = document.getElementById("dialog-note-input");
  noteInput.value = userJob.note || "";

  const sourcesWrap = document.getElementById("dialog-sources-links");
  sourcesWrap.textContent = "";
  for (const src of job.sources || []) {
    const valid = safeExternalUrl(src.url);
    if (!valid) continue;
    const link = el("a", "btn btn-primary btn-compact", `Abrir no ${src.name}`);
    link.href = valid;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    sourcesWrap.appendChild(link);
  }

  const statusSelect = document.getElementById("dialog-status-select");
  statusSelect.value = userJob.status || "new";

  document.getElementById("job-dialog").showModal();
}

function renderSourcesDialog() {
  const list = document.getElementById("sources-status-list");
  list.textContent = "";
  const sources = state.meta?.sources || [];
  if (sources.length === 0) {
    list.appendChild(el("li", "", "Nenhuma busca executada ainda."));
    return;
  }
  for (const s of sources) {
    const icon =
      s.status === "ok"
        ? "Ativo"
        : s.status === "unconfigured"
          ? "Opcional (sem chave)"
          : "Indisponível agora";
    list.appendChild(el("li", "", `${s.name} [${icon}] — ${s.message}`));
  }
}

function setupLightDismissFallback(dialog) {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) dialog.close();
  });
}

async function loadData() {
  try {
    const [jobsRes, metaRes, newsRes] = await Promise.all([
      fetch(`data/jobs.json?t=${Date.now()}`),
      fetch(`data/meta.json?t=${Date.now()}`),
      fetch(`data/news.json?t=${Date.now()}`),
    ]);
    if (!jobsRes.ok) throw new Error("Não foi possível carregar data/jobs.json");
    state.jobs = await jobsRes.json();
    state.meta = metaRes.ok ? await metaRes.json() : null;
    state.news = newsRes.ok ? await newsRes.json() : [];
    hideBanner();
  } catch (err) {
    showBanner(
      "Ainda não há vagas salvas ou não foi possível ler os dados. Clique em 'Buscar vagas agora'.",
      true
    );
  }
  renderAll();
}

async function refreshNow() {
  const btn = document.getElementById("btn-refresh");
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = "Buscando vagas em Cork...";
  showBanner("Procurando novas vagas nos sites da Irlanda. Isso leva uns segundos...");

  try {
    const res = await fetch("/api/refresh", { method: "POST" });
    if (!res.ok) throw new Error("Erro ao atualizar");
    await loadData();
    showBanner("Pronto! Painel atualizado com as vagas mais recentes de Cork.");
  } catch {
    showBanner("Não deu para buscar agora. Tente novamente em alguns segundos.", true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

function clearAllFilters() {
  state.filters = {
    cv: "all",
    search: "",
    schedule: "all",
    zone: "all",
    status: "active",
    sort: "fit",
    hideHeavyAlerts: false,
  };
  state.activeKpi = null;

  document.getElementById("search-input").value = "";
  document.getElementById("schedule-select").value = "all";
  document.getElementById("zone-select").value = "all";
  document.getElementById("status-select").value = "active";
  document.getElementById("sort-select").value = "fit";
  document.getElementById("hide-heavy-alerts").checked = false;

  document.querySelectorAll(".pill").forEach((pill) => {
    pill.classList.toggle("is-active", pill.dataset.cv === "all");
  });

  renderAll();
}

function wireEvents() {
  const refreshBtn = document.getElementById("btn-refresh");
  const cloudRefreshBtn = document.getElementById("btn-cloud-refresh");
  if (!isLocalhost) {
    refreshBtn.hidden = true;
    cloudRefreshBtn.hidden = false;
  } else {
    refreshBtn.addEventListener("click", refreshNow);
  }

  document.getElementById("tab-jobs").addEventListener("click", () => switchTab("jobs"));
  document.getElementById("tab-radar").addEventListener("click", () => switchTab("radar"));

  document.getElementById("btn-social").addEventListener("click", () => {
    switchTab("radar");
  });

  document.getElementById("btn-sources").addEventListener("click", () => {
    renderSourcesDialog();
    document.getElementById("sources-dialog").showModal();
  });

  document.getElementById("dialog-btn-translate").addEventListener("click", async () => {
    const job = state.jobs.find((j) => j.id === state.activeDialogJobId);
    if (!job || !job.description) return;
    const descEl = document.getElementById("dialog-job-description");
    const btn = document.getElementById("dialog-btn-translate");

    if (state.dialogTranslated) {
      state.dialogTranslated = false;
      state.translatedCardIds.delete(job.id);
      renderFormattedDescription(descEl, job.description);
      btn.textContent = "Traduzir para português";
      renderJobsList();
      return;
    }

    btn.disabled = true;
    btn.textContent = "Traduzindo...";
    try {
      const pt = await translateTextToPt(job.description, job.id);
      state.dialogTranslated = true;
      state.translatedCardIds.add(job.id);
      renderFormattedDescription(descEl, pt);
      btn.textContent = "Ver original em inglês";
      renderJobsList();
    } catch {
      btn.textContent = "Traduzir para português";
      renderFormattedDescription(
        descEl,
        "Não foi possível traduzir automaticamente agora. Use o botão 'Google Tradutor ↗' ao lado.\n\n" +
          job.description
      );
    } finally {
      btn.disabled = false;
    }
  });

  document.querySelectorAll(".pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.filters.cv = pill.dataset.cv || "all";
      document.querySelectorAll(".pill").forEach((p) => {
        p.classList.toggle("is-active", p === pill);
      });
      renderAll();
    });
  });

  document.getElementById("search-input").addEventListener("input", (e) => {
    state.filters.search = e.target.value;
    renderJobsList();
  });

  document.getElementById("schedule-select").addEventListener("change", (e) => {
    state.filters.schedule = e.target.value;
    state.activeKpi = null;
    renderAll();
  });

  document.getElementById("zone-select").addEventListener("change", (e) => {
    state.filters.zone = e.target.value;
    renderAll();
  });

  document.getElementById("status-select").addEventListener("change", (e) => {
    state.filters.status = e.target.value;
    state.activeKpi = null;
    renderAll();
  });

  document.getElementById("sort-select").addEventListener("change", (e) => {
    state.filters.sort = e.target.value;
    renderJobsList();
  });

  document.getElementById("hide-heavy-alerts").addEventListener("change", (e) => {
    state.filters.hideHeavyAlerts = e.target.checked;
    state.activeKpi = null;
    renderAll();
  });

  document.querySelectorAll(".kpi-card").forEach((card) => {
    card.addEventListener("click", () => {
      const kpi = card.dataset.kpi;
      if (state.activeKpi === kpi) {
        clearAllFilters();
        return;
      }
      clearAllFilters();
      state.activeKpi = kpi;
      if (kpi === "new") {
        state.filters.status = "only-new";
        document.getElementById("status-select").value = "only-new";
      } else if (kpi === "part-time") {
        state.filters.schedule = "pt-flex";
        document.getElementById("schedule-select").value = "pt-flex";
      } else if (kpi === "high") {
        state.filters.hideHeavyAlerts = true;
        document.getElementById("hide-heavy-alerts").checked = true;
      } else if (kpi === "applied") {
        state.filters.status = "applied";
        document.getElementById("status-select").value = "applied";
      }
      renderAll();
    });
  });

  document.getElementById("btn-clear-filters").addEventListener("click", clearAllFilters);

  document.getElementById("dialog-note-input").addEventListener("input", (e) => {
    if (state.activeDialogJobId) {
      setJobNote(state.activeDialogJobId, e.target.value);
    }
  });

  document.getElementById("dialog-status-select").addEventListener("change", (e) => {
    if (state.activeDialogJobId) {
      setJobStatus(state.activeDialogJobId, e.target.value);
    }
  });

  document.getElementById("btn-export-state").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state.userState, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "minhas-vagas-cork-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("input-import-state").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        state.userState = parsed;
        saveUserState();
        renderAll();
        document.getElementById("sources-dialog").close();
        showBanner("Backup restaurado com sucesso!");
      }
    } catch {
      showBanner("Esse arquivo não é um backup válido.", true);
    }
    e.target.value = "";
  });

  setupLightDismissFallback(document.getElementById("job-dialog"));
  setupLightDismissFallback(document.getElementById("sources-dialog"));
}

wireEvents();
loadData();
