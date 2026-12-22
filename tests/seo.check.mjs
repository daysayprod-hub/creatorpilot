import fs from "node:fs";
let bad = 0; const fail = (m) => { console.log("FAIL", m); bad++; };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + "/" + e.name) : [d + "/" + e.name]));
const pages = [...walk("public/en"), ...walk("public/ru"), "public/index.html"].filter((f) => f.endsWith(".html"));
const exists = (p) => { p = p.split("#")[0].split("?")[0]; if (!p.startsWith("/")) return true; if (p.startsWith("/app")) return true; const f = "public" + p; return fs.existsSync(f) && (fs.statSync(f).isFile() || fs.existsSync(f + "/index.html")) || fs.existsSync(f + "index.html") || fs.existsSync(f.replace(/\/$/, "") + "/index.html"); };
const titles = new Set();
for (const f of pages) {
  const s = fs.readFileSync(f, "utf8");
  for (const [re, name] of [[/<title>[^<]{5,}/, "title"], [/<meta name="description" content="[^"]{30,}/, "description"], [/<link rel="canonical" href="https:\/\/[^"]+"/, "canonical"], [/hreflang="en"/, "hreflang en"], [/hreflang="ru"/, "hreflang ru"], [/hreflang="x-default"/, "x-default"], [/og:title/, "og:title"], [/og:description/, "og:description"], [/og:image/, "og:image"], [/<html lang="(en|ru)"/, "html lang"]]) if (!re.test(s)) fail(`${f}: missing ${name}`);
  if ((s.match(/<h1[ >]/g) || []).length !== 1) fail(`${f}: h1 count`);
  const t = /<title>([^<]*)/.exec(s)[1]; if (titles.has(t) && f !== "public/index.html") fail(`${f}: duplicate title`); titles.add(t);
  for (const m of s.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)) { try { const j = JSON.parse(m[1]); if (!j["@context"]) fail(`${f}: ld+json context`); } catch { fail(`${f}: invalid JSON-LD`); } }
  for (const m of s.matchAll(/href="(\/[^"]*)"/g)) if (!exists(m[1])) fail(`${f}: broken link ${m[1]}`);
  if (/<script(?![^>]*(ld\+json|src=))[^>]*>/.test(s) || /\sstyle="/.test(s) || /\son\w+=/.test(s)) fail(`${f}: inline script/style violates CSP`);
}
const sm = fs.readFileSync("public/sitemap.xml", "utf8"); const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
for (const l of locs) { const p = new URL(l).pathname; if (!exists(p)) fail("sitemap URL has no file: " + p); }
if (new Set(locs).size !== locs.length) fail("sitemap duplicates");
if (!/Sitemap: https:/.test(fs.readFileSync("public/robots.txt", "utf8"))) fail("robots sitemap line");
if (!fs.existsSync("public/og.png")) fail("og.png missing");
console.log(bad ? `FAIL (${bad})` : `OK: ${pages.length} pages, ${locs.length} sitemap URLs, no broken links, JSON-LD valid, no inline code`);
process.exit(bad ? 1 : 0);
