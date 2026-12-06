import * as cheerio from "cheerio";

export function cleanPlainText(text = "") {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .map((line) => line.replace(/^([•\-\*]\s*){2,}/, "• "))
    .filter((line) => line !== "•" && line !== "-")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/(^• [^\n]+)\n+(?=• )/gm, "$1\n")
    .trim()
    .replace(/^Job description\s*\n+/i, "")
    .trim();
}

export function htmlToStructuredText(html = "") {
  if (!html || typeof html !== "string") return "";
  const $ = cheerio.load(`<div id="__root">${html}</div>`);
  const root = $("#__root");

  root.find("script, style, noscript, svg").remove();
  root.find("br").replaceWith("\n");

  root.find("li").each((_, el) => {
    const node = $(el);
    node.prepend("\n• ");
    node.append("\n");
  });

  root
    .find("p, div, h1, h2, h3, h4, h5, h6, ul, ol, section, article, tr, blockquote")
    .each((_, el) => {
      const node = $(el);
      node.prepend("\n\n");
      node.append("\n\n");
    });

  return cleanPlainText(root.text());
}
