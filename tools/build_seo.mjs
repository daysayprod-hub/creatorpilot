// Generates static, crawlable EN/RU pages + sitemap.xml + robots.txt. Run: SITE_ORIGIN=https://example.com node tools/build_seo.mjs
import fs from "node:fs";
import { EN } from "../public/app/js/i18n-en.js";
import { RU } from "../public/app/js/i18n-ru.js";
const ORIGIN = (process.env.SITE_ORIGIN || "https://creatorpilot.daysayprod.workers.dev").replace(/\/$/, "");
const L = { en: EN, ru: RU };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CATS = ["ai", "tools", "fun", "learn", "create", "life", "work", "community"];
const CAT_TOOLS = { ai: ["assistant","write","ideas","improve","recommend","analyze","study","work"], tools: ["calc","percent","loan","bmi","dates","units","currency","qr","password","textcheck","proofread","json","base64","hash","uuid","image"], fun: ["quiz","riddle","mathsprint","memory","tictactoe","slider"], learn: ["flashcards","digits","mathpractice","quiz","study","studyplan"], create: ["story","greeting","script","videoideas","post","titles","hashtags","contentplan"], life: ["todo","shopping","habit","goal","event"], work: ["resume","cover","work","projectplan","interview"], community: ["feed"] };
// Pages with real how-to content: tools that work without an account.
const HOW = {
 calc: ["Type an expression such as 12*(3+4)/2 and press Enter. Supported: + − × ÷, parentheses, % and powers (^). The calculator uses its own parser and never runs your input as code.","Введите выражение, например 12*(3+4)/2, и нажмите Enter. Поддерживаются + − × ÷, скобки, % и степень (^). Калькулятор использует собственный разбор и никогда не выполняет ввод как код."],
 percent: ["Enter a percentage and a number to see the percent of the number, the share it represents, and the number increased or decreased by that percent.","Введите процент и число — вы увидите процент от числа, долю, а также число, увеличенное или уменьшенное на этот процент."],
 loan: ["Enter the amount, yearly interest rate and term in years. The tool uses the standard annuity formula to show the monthly payment, total paid and total interest. Results are illustrative; real offers may include fees.","Введите сумму, годовую ставку и срок в годах. Используется стандартная аннуитетная формула: ежемесячный платёж, общая сумма выплат и переплата. Результат ориентировочный: в реальных предложениях могут быть комиссии."],
 bmi: ["Enter weight in kilograms and height in centimetres. BMI is a rough screening value and not a diagnosis; talk to a doctor about health decisions.","Введите вес в килограммах и рост в сантиметрах. ИМТ — ориентировочный показатель, а не диагноз; по вопросам здоровья консультируйтесь с врачом."],
 dates: ["Pick two dates to see the number of days and weeks between them.","Выберите две даты — вы увидите количество дней и недель между ними."],
 units: ["Choose a category (length, weight, volume, speed, area or temperature), enter a value and pick the units. Conversion uses exact standard factors.","Выберите категорию (длина, вес, объём, скорость, площадь или температура), введите значение и единицы. Используются точные стандартные коэффициенты."],
 currency: ["Enter an amount and choose two currencies. Reference rates are fetched through our server and cached for a few hours; they are not bank rates and are not suitable for trading.","Введите сумму и выберите две валюты. Справочные курсы загружаются через наш сервер и кэшируются на несколько часов; это не банковские курсы и не для трейдинга."],
 qr: ["Type a link or text and the QR code appears instantly. Adjust the size and download it as a PNG. Everything is generated in your browser; your text is not uploaded.","Введите ссылку или текст — QR-код появится сразу. Настройте размер и скачайте PNG. Всё создаётся в браузере; текст никуда не отправляется."],
 password: ["Choose a length (8–64) and character types, then generate. Passwords are created in your browser with the secure random generator (crypto.getRandomValues) and are never sent anywhere.","Выберите длину (8–64) и типы символов, затем сгенерируйте. Пароли создаются в браузере защищённым генератором (crypto.getRandomValues) и никуда не отправляются."],
 textcheck: ["Paste text to count characters, words and sentences, estimate reading time and spot double spaces, spacing around punctuation and repeated words. For spelling and grammar use the AI proofreader inside LifeHub.","Вставьте текст — вы увидите число символов, слов и предложений, время чтения, двойные пробелы, пробелы возле знаков препинания и повторы слов. Для орфографии и грамматики используйте ИИ-корректор в LifeHub."],
 json: ["Paste JSON to validate it, then prettify or minify it. Validation happens locally in your browser.","Вставьте JSON, чтобы проверить его, затем отформатируйте или сожмите. Проверка выполняется локально в браузере."],
 base64: ["Paste text and encode it to Base64 or decode Base64 back to text. UTF-8 is supported, so non-English text works.","Вставьте текст и закодируйте его в Base64 или декодируйте обратно. Поддерживается UTF-8, поэтому кириллица работает."],
 hash: ["Enter text or choose a file (up to 50 MB) to compute its SHA-256 hash with the browser's built-in crypto. Nothing is uploaded.","Введите текст или выберите файл (до 50 МБ), чтобы получить SHA-256 встроенной криптографией браузера. Ничего не загружается."],
 uuid: ["Generate random version-4 UUIDs with the browser's secure random generator and copy them.","Создавайте случайные UUID версии 4 защищённым генератором браузера и копируйте их."],
 image: ["Choose a PNG, JPEG or WebP image (up to 10 MB), set the width, format and quality, then download the result. The image never leaves your device.","Выберите изображение PNG, JPEG или WebP (до 10 МБ), задайте ширину, формат и качество и скачайте результат. Изображение не покидает ваше устройство."],
};
const SEO_TOOLS = Object.keys(HOW);
const STYLE_LINK = '<link rel="stylesheet" href="/seo.css">';
const url = (lang, path) => `${ORIGIN}/${lang}/${path}`;
const hreflang = (path) => ["en", "ru"].map((l) => `<link rel="alternate" hreflang="${l}" href="${url(l, path)}">`).join("") + `<link rel="alternate" hreflang="x-default" href="${url("en", path)}">`;
const appLink = (lang, hash = "/") => `/app/?l=${lang}#${hash}`;
function page({ lang, path, title, desc, h1, body, jsonld = [], type = "website" }) {
  const t = L[lang]; const canon = url(lang, path); const other = lang === "en" ? "ru" : "en";
  const ld = jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("");
  return `<!doctype html>\n<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${canon}">${hreflang(path)}<meta name="theme-color" content="#0d0f1a"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="LifeHub"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${canon}"><meta property="og:image" content="${ORIGIN}/og.png"><meta property="og:locale" content="${lang === "ru" ? "ru_RU" : "en_US"}"><meta property="og:locale:alternate" content="${other === "ru" ? "ru_RU" : "en_US"}"><meta name="twitter:card" content="summary_large_image">${STYLE_LINK}${ld}</head>
<body><div class="site"><div class="top"><a class="brand" href="/${lang}/"><span class="logo">L</span>LifeHub</a><span class="langsw"><a href="/${other}/${path}" hreflang="${other}">${other.toUpperCase()}</a><a class="btn" href="${appLink(lang)}">${esc(lang === "ru" ? "Открыть LifeHub" : "Open LifeHub")}</a></span></div>
${body}
<footer class="foot"><a href="/${lang}/">LifeHub</a><a href="/${lang}/pricing/">${esc(t.pricing)}</a><a href="/impressum.html">${esc(t.impressum)}</a><a href="/privacy.html">${esc(t.privacy)}</a><a href="/terms.html">${esc(t.terms)}</a></footer></div></body></html>\n`;
}
const write = (rel, html) => { fs.mkdirSync(rel.split("/").slice(0, -1).join("/") || ".", { recursive: true }); fs.writeFileSync(rel, html); };
const urls = [];
const reg = (path) => { if (!urls.includes(path)) urls.push(path); };
const toolCard = (lang, id, cat) => { const t = L[lang]; const href = SEO_TOOLS.includes(id) ? `/${lang}/tools/${id}/` : appLink(lang, "/t/" + id); return `<a class="card" href="${href}"><h3>${esc(t["tool_" + id])}</h3><p>${esc(t["desc_" + id])}</p></a>`; };

for (const lang of ["en", "ru"]) {
  const t = L[lang];
  // home
  const homeDesc = lang === "ru" ? "LifeHub — ИИ-помощники, умные инструменты, игры, обучение, творчество, планирование, карьера и сообщество в одном месте. Бесплатно: QR-коды, пароли, конвертеры и калькуляторы." : "LifeHub — AI assistants, smart tools, games, learning, creativity, planning, career tools and community in one place. Free QR codes, passwords, converters and calculators.";
  write(`public/${lang}/index.html`, page({ lang, path: "", title: `LifeHub — ${t.slogan}`, desc: homeDesc, jsonld: [{ "@context": "https://schema.org", "@type": "WebSite", name: "LifeHub", url: url(lang, ""), inLanguage: lang, description: homeDesc }],
    body: `<div class="hero"><h1>LifeHub</h1><p>${esc(t.slogan)}</p><p>${esc(t.hero_text)}</p><a class="btn" href="${appLink(lang)}">${esc(t.get_started)}</a></div><h2>${esc(t.categories)}</h2><div class="grid">${CATS.map((c) => `<a class="card" href="/${lang}/${c}/"><h3>${esc(t["cat_" + c])}</h3><p>${esc(t["catdesc_" + c])}</p></a>`).join("")}</div><h2>${esc(lang === "ru" ? "Бесплатные инструменты без регистрации" : "Free tools, no sign-up")}</h2><div class="grid">${SEO_TOOLS.map((id) => toolCard(lang, id)).join("")}</div>` }));
  reg(""); 
  for (const c of CATS) {
    const desc = `${t["cat_" + c]} — ${t["catdesc_" + c]}. LifeHub.`;
    write(`public/${lang}/${c}/index.html`, page({ lang, path: `${c}/`, title: `${t["cat_" + c]} — LifeHub`, desc, jsonld: [{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "LifeHub", item: url(lang, "") }, { "@type": "ListItem", position: 2, name: t["cat_" + c], item: url(lang, c + "/") }] }],
      body: `<div class="crumbs"><a href="/${lang}/">LifeHub</a> › ${esc(t["cat_" + c])}</div><h1>${esc(t["cat_" + c])}</h1><p>${esc(t["catdesc_" + c])}</p><div class="grid">${CAT_TOOLS[c].map((id) => toolCard(lang, id, c)).join("")}</div><p><a class="btn" href="${appLink(lang, "/c/" + c)}">${esc(lang === "ru" ? "Открыть раздел в LifeHub" : "Open this section in LifeHub")}</a></p>` }));
    reg(`${c}/`);
  }
  for (const id of SEO_TOOLS) {
    const name = t["tool_" + id], d = t["desc_" + id], how = HOW[id][lang === "ru" ? 1 : 0];
    const title = `${name} — ${lang === "ru" ? "онлайн, бесплатно" : "free online"} | LifeHub`;
    write(`public/${lang}/tools/${id}/index.html`, page({ lang, path: `tools/${id}/`, title, desc: `${d} ${how}`.slice(0, 300), type: "website",
      jsonld: [{ "@context": "https://schema.org", "@type": "WebApplication", name, description: d, url: url(lang, `tools/${id}/`), applicationCategory: "UtilitiesApplication", operatingSystem: "Any", inLanguage: lang, offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" } },
        { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "LifeHub", item: url(lang, "") }, { "@type": "ListItem", position: 2, name: t.cat_tools, item: url(lang, "tools/") }, { "@type": "ListItem", position: 3, name, item: url(lang, `tools/${id}/`) }] }],
      body: `<div class="crumbs"><a href="/${lang}/">LifeHub</a> › <a href="/${lang}/tools/">${esc(t.cat_tools)}</a> › ${esc(name)}</div><h1>${esc(name)}</h1><p>${esc(d)}</p><p><a class="btn" href="${appLink(lang, "/t/" + id)}">${esc(lang === "ru" ? "Открыть инструмент" : "Open the tool")}</a></p><h2>${esc(lang === "ru" ? "Как пользоваться" : "How to use")}</h2><p>${esc(how)}</p><h2>${esc(lang === "ru" ? "Приватность" : "Privacy")}</h2><p>${esc(lang === "ru" ? "Инструмент работает в вашем браузере и не требует регистрации." : "This tool runs in your browser and needs no account.")}</p>${id === "currency" ? "" : ""}<h2>${esc(lang === "ru" ? "Другие инструменты" : "More tools")}</h2><div class="grid">${SEO_TOOLS.filter((x) => x !== id).slice(0, 6).map((x) => toolCard(lang, x)).join("")}</div>` }));
    reg(`tools/${id}/`);
  }
  const pDesc = lang === "ru" ? "Тарифы LifeHub: Free, Plus 5 €/мес и Pro 15 €/мес, разовые пакеты ИИ-кредитов и корпоративные тарифы." : "LifeHub plans: Free, Plus €5/month and Pro €15/month, one-time AI credit packs and business plans.";
  write(`public/${lang}/pricing/index.html`, page({ lang, path: "pricing/", title: `${t.pricing} — LifeHub`, desc: pDesc,
    body: `<div class="crumbs"><a href="/${lang}/">LifeHub</a> › ${esc(t.pricing)}</div><h1>${esc(t.pricing)}</h1><div class="grid"><div class="card"><h3>Free — €0</h3><p>15 ${esc(t.credits_month)}. ${esc(t.feat_free_tools)}.</p></div><div class="card"><h3>Plus — €5 / ${esc(t.month)}</h3><p>300 ${esc(t.credits_month)}. ${esc(t.feat_tools_plus)}.</p></div><div class="card"><h3>Pro — €15 / ${esc(t.month)}</h3><p>1200 ${esc(t.credits_month)}. ${esc(t.feat_tools_pro)}.</p></div></div><p>${esc(t.credits_pack_desc)}</p><p class="muted">${esc(t.test_mode_note)}</p><p><a class="btn" href="${appLink(lang, "/pricing")}">${esc(t.see_plans)}</a></p>` }));
  reg("pricing/");
}
// language chooser at /
write("public/index.html", `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>LifeHub — One platform. Endless possibilities.</title><meta name="description" content="LifeHub — AI, smart tools, games, learning, planning and community in one place. Choose your language: English or Русский."><link rel="canonical" href="${ORIGIN}/">${hreflang("").replace(/href="([^"]*)\/(en|ru)\/"/g, 'href="$1/$2/"')}<link rel="icon" href="/favicon.svg" type="image/svg+xml"><meta property="og:title" content="LifeHub"><meta property="og:description" content="One platform. Endless possibilities."><meta property="og:image" content="${ORIGIN}/og.png"><meta property="og:url" content="${ORIGIN}/">${STYLE_LINK}</head><body><div class="site"><div class="hero"><h1>LifeHub</h1><p>One platform. Endless possibilities.<br>Одна платформа. Безграничные возможности.</p><p><a class="btn" href="/en/">English</a> &nbsp; <a class="btn" href="/ru/">Русский</a></p></div><p><a href="/app/">Open the app / Открыть приложение</a></p></div></body></html>\n`);
const alt = (p) => ["en", "ru", "x-default"].map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url(l === "x-default" ? "en" : l, p)}"/>`).join("");
const sm = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n<url><loc>${ORIGIN}/</loc></url>\n` + ["en", "ru"].flatMap((l) => urls.map((p) => `<url><loc>${url(l, p)}</loc>${alt(p)}</url>`)).join("\n") + `\n</urlset>\n`;
fs.writeFileSync("public/sitemap.xml", sm);
fs.writeFileSync("public/robots.txt", `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /app/\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log(`built ${urls.length * 2} localized pages + chooser, origin ${ORIGIN}`);
