// Fails the build on a link, image or #heading of the built site that does not exist.
import fs from "fs";
import path from "path";

const dist = path.resolve(".vitepress/dist");
const base = "/stile/";
const files = fs.readdirSync(dist, { recursive: true }).filter((f) => f.endsWith(".html"));
const html = new Map(files.map((f) => [f, fs.readFileSync(path.join(dist, f), "utf8")]));
const problems = [];
let checked = 0;

for (const [file, text] of html) {
  for (const [, raw] of text.matchAll(/<(?:a|img|link|script|iframe)\b[^>]*?\s(?:href|src)="([^"]*)"/g)) {
    const url = new URL(raw.replaceAll("&amp;", "&"), `https://site${base}${file.replace(/(index)?\.html$/, "")}`);
    if (url.host !== "site") continue;
    checked++;
    const target = decodeURIComponent(url.pathname);
    if (!target.startsWith(base)) { problems.push(`${file}: ${raw} is outside ${base}`); continue; }
    const name = target.slice(base.length);
    const found = [name, `${name}.html`, path.join(name, "index.html")].find((f) => f && fs.statSync(path.join(dist, f), { throwIfNoEntry: false })?.isFile());
    if (!found) problems.push(`${file}: ${raw} does not exist`);
    else if (url.hash && html.has(found) && !html.get(found).includes(`id="${decodeURIComponent(url.hash.slice(1))}"`)) problems.push(`${file}: ${raw} has no such heading`);
  }
}

if (!checked) problems.push("no links found: is the site built?");
if (problems.length) { console.error([...new Set(problems)].join("\n")); process.exit(1); }
console.log(`${checked} links checked in ${files.length} pages`);
