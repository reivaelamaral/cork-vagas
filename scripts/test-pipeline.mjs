import test from "node:test";
import assert from "node:assert/strict";
import { classifyJob } from "./classify.mjs";
import { dedupeJobs } from "./dedupe.mjs";
import { htmlToStructuredText } from "./format-text.mjs";
import { filterCorkNewsItem } from "./news.mjs";

test("classifyJob recommends CV 01 for part-time cleaner in Cork City with high fit", () => {
  const job = classifyJob({
    source: "Jobs.ie",
    title: "Part-Time Office Cleaner",
    company: "CleanCo Ireland",
    location: "Douglas, Cork City",
    url: "https://example.com/jobs/1",
    postedAt: "2026-12-06T09:00:00Z",
    salary: "€14.50 per hour",
    contractType: "Part-time",
    description: "Morning cleaning duties. Full training provided. Immediate start.",
  });

  assert.ok(job);
  assert.equal(job.recommendedCv.cvCode, "CV 01");
  assert.equal(job.zone, "city");
  assert.equal(job.schedule, "part-time");
  assert.equal(job.fitTier, "high");
  assert.equal(job.alerts.length, 0);
});

test("classifyJob flags driving and fluent English on Kitchen Porter in Kinsale", () => {
  const job = classifyJob({
    source: "SimplyHired.ie",
    title: "Kitchen Porter",
    company: "Harbour Hotel",
    location: "Kinsale, Co. Cork",
    url: "https://example.com/jobs/2",
    description:
      "Must have full clean driving licence and fluent English. Washing pots and dishes.",
  });

  assert.ok(job);
  assert.equal(job.recommendedCv.cvCode, "CV 02");
  assert.equal(job.zone, "county");
  const alertIds = job.alerts.map((a) => a.id);
  assert.ok(alertIds.includes("driving"));
  assert.ok(alertIds.includes("english"));
  assert.ok(job.fitScore < 50);
});

test("classifyJob recommends CV 03 for Housekeeper in Carrigaline", () => {
  const job = classifyJob({
    source: "Talent.com",
    title: "Accommodation Assistant / Housekeeper",
    company: "Carrigaline Court Hotel",
    location: "Carrigaline, Cork",
    url: "https://example.com/jobs/3",
    description: "Bed making, room servicing and bathroom cleaning. Flexible hours.",
  });

  assert.ok(job);
  assert.equal(job.recommendedCv.cvCode, "CV 03");
  assert.equal(job.zone, "county");
  assert.equal(job.schedule, "flexible");
});

test("classifyJob recommends CV 04 for Warehouse Operative in Little Island with manual handling alert", () => {
  const job = classifyJob({
    source: "Jobs.ie",
    title: "Warehouse Operative",
    company: "Cork Logistics Ltd",
    location: "Little Island, Cork",
    url: "https://example.com/jobs/4",
    description: "Order picking and packing. Manual handling certificate required.",
  });

  assert.ok(job);
  assert.equal(job.recommendedCv.cvCode, "CV 04");
  assert.equal(job.zone, "city");
  assert.ok(job.alerts.some((a) => a.id === "manual-handling" && a.level === "info"));
});

test("classifyJob recommends CV 05 for Laundry Operative in Midleton", () => {
  const job = classifyJob({
    source: "Jobs.ie",
    title: "Laundry Operative",
    company: "East Cork Linen",
    location: "Midleton, County Cork",
    url: "https://example.com/jobs/5",
    description: "Sorting linen, loading washing machines, folding towels.",
  });

  assert.ok(job);
  assert.equal(job.recommendedCv.cvCode, "CV 05");
  assert.equal(job.zone, "county");
});

test("classifyJob excludes Software Engineer in Cork and Cleaner in Dublin", () => {
  const devJob = classifyJob({
    source: "Jobs.ie",
    title: "Senior Software Engineer",
    company: "Tech Corp",
    location: "Cork City",
    url: "https://example.com/jobs/6",
    description: "Node.js and React.",
  });
  const dublinJob = classifyJob({
    source: "Jobs.ie",
    title: "Part-Time Cleaner",
    company: "Dublin Clean",
    location: "Dublin 2",
    url: "https://example.com/jobs/7",
    description: "Office cleaning in Dublin.",
  });

  assert.equal(devJob, null);
  assert.equal(dublinJob, null);
});

test("dedupeJobs merges same vacancy across two sites and keeps richer details", () => {
  const a = classifyJob({
    source: "LinkedIn",
    title: "Part-Time Cleaner - Cork",
    company: "Sodexo Ireland Ltd",
    location: "Cork City",
    url: "https://www.linkedin.com/jobs/view/12345?utm_source=test",
    postedAt: "2026-12-05T10:00:00Z",
    description: "Short cleaning description.",
  });
  const b = classifyJob({
    source: "Adzuna Ireland",
    title: "Cleaner (Part Time)",
    company: "Sodexo",
    location: "Cork, County Cork",
    url: "https://www.adzuna.ie/land/ad/99999",
    postedAt: "2026-12-06T08:00:00Z",
    salary: "€15.00 per hour",
    description:
      "Detailed part-time cleaner role in Cork City. Full training provided and immediate start available.",
  });

  const { jobs, duplicatesRemoved } = dedupeJobs([a, b]);
  assert.equal(duplicatesRemoved, 1);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sources.length, 2);
  assert.equal(jobs[0].salary, "€15.00 per hour");
  assert.ok(jobs[0].description.includes("Full training provided"));
});

test("classifyJob keeps full-time title as full-time even if description mentions shifts", () => {
  const job = classifyJob({
    source: "Talent.com",
    title: "Kitchen Porter - Full time",
    company: "Cork International Hotel",
    location: "Cork City",
    url: "https://example.com/jobs/8",
    description: "Various shifts across the week, 39 hours per week.",
  });
  assert.ok(job);
  assert.equal(job.schedule, "full-time");
});

test("classifyJob excludes barista or healthcare assistant that only mention cleaning in description", () => {
  const barista = classifyJob({
    source: "SimplyHired.ie",
    title: "Experienced Barista",
    company: "Cafe Cork",
    location: "Ballincollig, Cork",
    url: "https://example.com/jobs/9",
    description: "Coffee making and end of shift cleaning.",
  });
  const healthcare = classifyJob({
    source: "SimplyHired.ie",
    title: "Fertility Healthcare Assistant",
    company: "Clinic Cork",
    location: "Cork",
    url: "https://example.com/jobs/10",
    description: "Assist patients and maintain cleaning protocols.",
  });
  assert.equal(barista, null);
  assert.equal(healthcare, null);
});

test("dedupeJobs keeps only one entry per source name when merging same-site reposts", () => {
  const t1 = classifyJob({
    source: "Talent.com",
    title: "General Operative",
    company: "FRS Recruitment",
    location: "Cork",
    url: "https://ie.talent.com/view?id=111",
    description: "General warehouse and production operative.",
  });
  const t2 = classifyJob({
    source: "Talent.com",
    title: "General Operative",
    company: "FRS Recruitment",
    location: "Cork",
    url: "https://ie.talent.com/view?id=222",
    description: "General warehouse and production operative in Cork.",
  });

  const { jobs, duplicatesRemoved } = dedupeJobs([t1, t2]);
  assert.equal(duplicatesRemoved, 1);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].sources.length, 1);
  assert.equal(jobs[0].sources[0].name, "Talent.com");
});

test("classifyJob accepts Casual Event Staff / Steward in Cork City as events-temp", () => {
  const job = classifyJob({
    source: "Jobs.ie",
    title: "Casual Event Staff / Steward",
    company: "Cork Events Co",
    location: "Cork City",
    url: "https://example.com/jobs/11",
    description: "Matchday and festival helpers needed. Full training provided.",
  });
  assert.ok(job);
  assert.equal(job.recommendedCv.id, "events-temp");
  assert.equal(job.schedule, "flexible");
  assert.equal(job.fitTier, "high");
  assert.ok(job.positives.includes("Temporária / Evento"));
});

test("classifyJob excludes Temporary Accountant and Temporary Customer Service in Cork", () => {
  const acc = classifyJob({
    source: "Jobs.ie",
    title: "Temporary Accountant",
    company: "Finance Cork",
    location: "Cork City",
    url: "https://example.com/jobs/12",
    description: "Temporary accounting cover.",
  });
  const cs = classifyJob({
    source: "Jobs.ie",
    title: "Temporary Customer Service Representative",
    company: "Call Centre Cork",
    location: "Cork City",
    url: "https://example.com/jobs/13",
    description: "Phone and email support.",
  });
  assert.equal(acc, null);
  assert.equal(cs, null);
});

test("classifyJob leaves postedAt empty when source has no date, and dedupeJobs preserves real date over empty", () => {
  const undated = classifyJob({
    source: "Talent.com",
    title: "Cleaner",
    company: "Aramark",
    location: "Cork",
    url: "https://ie.talent.com/view?id=999",
    postedAt: "",
    description: "General cleaning.",
  });
  assert.ok(undated);
  assert.equal(undated.postedAt, "");

  const dated = classifyJob({
    source: "SimplyHired.ie",
    title: "Cleaner",
    company: "Aramark",
    location: "Cork City",
    url: "https://www.simplyhired.ie/job/999",
    postedAt: "2026-11-24T13:23:27Z",
    description: "General cleaning in Cork.",
  });
  const { jobs } = dedupeJobs([undated, dated]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].postedAt, "2026-11-24T13:23:27.000Z");
});

test("classifyJob names Safe Pass as high-level certificate-hard alert", () => {
  const job = classifyJob({
    source: "SimplyHired.ie",
    title: "Construction Site Office Cleaner",
    company: "MCR Group",
    location: "Kinsale, Co. Cork",
    url: "https://example.com/jobs/14",
    description: "Part-time cleaner. Safepass Card and Manual Handling Certificate required.",
  });
  assert.ok(job);
  const certAlert = job.alerts.find((a) => a.id === "certificate-hard");
  assert.ok(certAlert);
  assert.equal(certAlert.level, "high");
  assert.ok(certAlert.label.includes("Safe Pass"));
});

test("classifyJob flags Access to vehicle required and HACCP cleanly", () => {
  const job = classifyJob({
    source: "SimplyHired.ie",
    title: "Temporary School Meals Cover",
    company: "The Lunch Bag",
    location: "Cork",
    url: "https://example.com/jobs/15",
    description: "Access to vehicle required. Food hygiene and HACCP.",
  });
  assert.ok(job);
  assert.ok(job.alerts.some((a) => a.id === "driving" && a.level === "high"));
  assert.ok(job.alerts.some((a) => a.id === "certificate" && a.label.includes("HACCP")));
});

test("classifyJob avoids false positives for Great Place to Work certified employer", () => {
  const job = classifyJob({
    source: "Jobs.ie",
    title: "Catering Assistant / Hospitality Host",
    company: "CCSL",
    location: "Cork City",
    url: "https://example.com/jobs/16",
    description: "CCSL is proud to be a Great Place to Work certified employer.",
  });
  assert.ok(job);
  assert.ok(!job.alerts.some((a) => a.id === "certificate" || a.id === "certificate-hard"));
});

test("htmlToStructuredText preserves paragraphs and bullet lists while stripping scripts", () => {
  const html = `
    <div>Job description</div>
    <script>alert('xss')</script>
    <p><b>Part-Time Kitchen Porter</b></p>
    <p>Key Responsibilities:</p>
    <ul>
      <li>Washing pots and pans</li>
      <li>Maintaining kitchen hygiene</li>
    </ul>
  `;
  const formatted = htmlToStructuredText(html);
  assert.ok(!formatted.includes("alert("));
  assert.ok(!formatted.startsWith("Job description"));
  assert.ok(formatted.includes("Key Responsibilities:\n\n• Washing pots and pans\n• Maintaining kitchen hygiene"));
});

test("classifyJob detects alerts from structured qualifications array", () => {
  const job = classifyJob({
    source: "SimplyHired.ie",
    title: "Construction Site Cleaner",
    company: "MCR",
    location: "Cork City",
    url: "https://example.com/jobs/17",
    description: "Morning cleaning schedule.",
    qualifications: ["Safepass Card", "Access to vehicle required", "HACCP"],
  });
  assert.ok(job);
  assert.ok(job.alerts.some((a) => a.id === "driving"));
  assert.ok(job.alerts.some((a) => a.id === "certificate-hard" && a.label.includes("Safe Pass")));
  assert.ok(job.alerts.some((a) => a.id === "certificate" && a.label.includes("HACCP")));
});

test("filterCorkNewsItem accepts Cork hiring and opening news and rejects layoffs/tech", () => {
  const hiring = filterCorkNewsItem({
    title: "Applegreen North Ring Road Is Hiring - RedFM.ie",
    url: "https://example.com/news/1",
    pubDate: "Thu, 26 Nov 2026 03:30:00 GMT",
  });
  const opening = filterCorkNewsItem({
    title: "New restaurant for Cork's largest town just in time for Christmas - Cork Beo",
    url: "https://example.com/news/2",
    pubDate: "Wed, 02 Dec 2026 19:19:29 GMT",
  });
  const layoff = filterCorkNewsItem({
    title: "Jobs at risk as Hibernia Line ferry service to France ceases operations - echo live",
    url: "https://example.com/news/3",
    pubDate: "Fri, 27 Nov 2026 07:01:53 GMT",
  });
  const tech = filterCorkNewsItem({
    title: "7 companies in Cork recruiting for technical architecture roles - Silicon Republic",
    url: "https://example.com/news/4",
    pubDate: "Thu, 12 Nov 2026 08:00:00 GMT",
  });

  assert.ok(hiring && hiring.category === "contratando");
  assert.ok(opening && opening.category === "inauguracao");
  assert.equal(layoff, null);
  assert.equal(tech, null);
});

test("classifyJob accepts Cork junior social media and graphic designer, excludes senior/Dublin", () => {
  const social = classifyJob({
    source: "Jobs.ie",
    title: "Junior Social Media & Content Creator",
    company: "Cork Studio",
    location: "Cork City",
    url: "https://example.com/jobs/18",
    description: "Mobile video, Reels, TikTok and graphic design for local brands.",
  });
  const graphic = classifyJob({
    source: "SimplyHired.ie",
    title: "Graphic Designer",
    company: "Print Cork",
    location: "Ballincollig, Cork",
    url: "https://example.com/jobs/19",
    description: "Part-time graphic design and marketing support.",
  });
  const senior = classifyJob({
    source: "Jobs.ie",
    title: "Senior Marketing Manager",
    company: "Corp Cork",
    location: "Cork City",
    url: "https://example.com/jobs/20",
    description: "Lead marketing strategy.",
  });
  const dublin = classifyJob({
    source: "Jobs.ie",
    title: "Graphic Designer",
    company: "Dublin Agency",
    location: "Dublin 2",
    url: "https://example.com/jobs/21",
    description: "Graphic design in Dublin.",
  });

  assert.ok(social && social.recommendedCv.id === "marketing-creative");
  assert.equal(social.zone, "city");
  assert.ok(graphic && graphic.recommendedCv.id === "marketing-creative");
  assert.equal(senior, null);
  assert.equal(dublin, null);
});
