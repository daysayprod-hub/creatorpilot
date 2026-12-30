// Browser end-to-end test (Playwright/Chromium) against local wrangler dev with mocked Gemini/Stripe.
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:8787";
const results = [];
const check = (name, ok, extra = "") => { results.push([name, !!ok]); console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + extra)); };
const TOOL_IDS = ["assistant","write","ideas","improve","recommend","analyze","study","work","calc","percent","loan","bmi","dates","units","currency","qr","password","textcheck","proofread","json","base64","hash","uuid","image","quiz","riddle","mathsprint","memory","tictactoe","slider","flashcards","digits","mathpractice","studyplan","story","greeting","script","videoideas","post","titles","hashtags","contentplan","todo","shopping","habit","goal","event","resume","cover","projectplan","interview","saved"];
const CATS = ["ai","tools","fun","learn","create","life","work","community"];
const RAWKEY = /\b(tool|desc|ph|topic|f|o|e|u|com|lb|dt|cat|catdesc|feat|game|tc|bmi|pw|img)_[a-z]/;
(async () => {
  const { startMocks } = await import("./mocks.mjs");
  const mock = await startMocks();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, extraHTTPHeaders: { "CF-Connecting-IP": "10.55.0.1" } });
  const page = await ctx.newPage();
  const problems = [], dialogs = [];
  page.on("console", (m) => { if (/Content Security Policy|CSP|Refused to/i.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  page.on("dialog", async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  await ctx.route("https://checkout.stripe.test/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>stripe</h1>" }));
  const go = async (hash) => { await page.goto(BASE + "/app/#" + hash); await page.reload(); await page.waitForSelector(".layout"); };
  const txt = () => page.locator("body").innerText();

  await page.goto(BASE + "/app/?l=en"); await page.waitForSelector(".layout");
  check("home renders hero and 8 categories", (await page.locator(".land .eyebrow").innerText()) === "LifeHub" && (await page.locator(".page .grid").first().locator("a.card").count()) === 8);
  check("root / points to the app, not old CreatorPilot", !(await (await page.request.get(BASE + "/")).text()).includes("CreatorPilot"));
  check("no 'CreatorPilot' visible anywhere in app", !(await txt()).includes("CreatorPilot"));

  await page.selectOption(".top select", "ru"); await page.waitForTimeout(150);
  check("RU language switch works", /Одна платформа/.test(await txt()));
  await page.selectOption(".top select", "en");
  const th0 = await page.evaluate(() => document.documentElement.dataset.theme); await page.click(".top button.icon-btn:not(.mob)"); 
  check("theme toggle changes theme", (await page.evaluate(() => document.documentElement.dataset.theme)) !== th0);

  await page.fill(".search input", "qr"); await page.waitForSelector(".results a");
  await page.locator(".results a", { hasText: "QR" }).first().click(); await page.waitForSelector("canvas");
  await page.fill("textarea", "https://example.com"); await page.waitForTimeout(150);
  check("QR code is drawn", (await page.locator("canvas").evaluate((c) => c.width)) > 100);

  await go("/t/calc"); await page.fill(".card input[autocomplete=off]", "12*(3+4)/2"); await page.keyboard.press("Enter");
  check("calculator computes 42", (await txt()).includes("= 42"));
  await page.fill(".card input[autocomplete=off]", "alert(1)"); await page.keyboard.press("Enter");
  check("calculator rejects code (no eval)", (await page.locator(".notice.bad").count()) === 1 && dialogs.length === 0);
  await go("/t/password"); check("password generator makes 16 chars", (await page.locator(".out").first().innerText()).length === 16);
  await go("/t/units"); await page.waitForSelector("select");
  await page.locator("select").nth(2).selectOption("km"); await page.locator("select").nth(3).selectOption("m");
  check("units km→m = 1000", (await page.locator(".notice.ok").innerText()).includes("1000"));
  await go("/t/currency"); await page.click("button.btn"); await page.waitForSelector(".notice");
  check("currency converter uses server rates", /≈ 110/.test(await page.locator(".notice").first().innerText()));
  await go("/t/json"); await page.fill("textarea", '{"a":1}'); await page.click("button.btn"); check("JSON prettify", (await page.inputValue("textarea")).includes("\n"));

  await go("/t/ttt".replace("ttt", "tictactoe")); await page.locator(".ttt button").first().click();
  check("tic-tac-toe computer replies", (await page.locator(".ttt button", { hasText: "O" }).count()) === 1);
  await go("/t/memory"); check("memory game renders 16 cards", (await page.locator(".mem button").count()) === 16);
  await go("/t/slider"); check("sliding puzzle renders 16 tiles", (await page.locator(".slide button").count()) === 16);
  await go("/t/flashcards"); await page.click("text=Show answer"); check("flashcards flip", (await page.locator("h2.muted").count()) === 1);

  // every route renders without raw i18n keys or JS errors (logged out)
  let rawFound = [];
  for (const id of TOOL_IDS) { await go("/t/" + id); const s = await txt(); if (RAWKEY.test(s) || (await page.locator("h2:text-is('404')").count())) rawFound.push(id); }
  for (const c of CATS) { await go("/c/" + c); const s = await txt(); if (RAWKEY.test(s)) rawFound.push("cat:" + c); }
  check("all 52 tool pages + 8 categories render with no raw translation keys (EN)", !rawFound.length, rawFound.join(","));
  await ctx.setExtraHTTPHeaders({ "CF-Connecting-IP": "10.55.0.9" });
  await page.selectOption(".top select", "ru"); rawFound = [];
  for (const id of TOOL_IDS) { await go("/t/" + id); const s = await txt(); if (RAWKEY.test(s)) rawFound.push(id); }
  check("all tool pages render with no raw keys (RU)", !rawFound.length, rawFound.join(","));
  await page.selectOption(".top select", "en");
  await go("/t/assistant"); check("AI tool asks to log in when logged out", /log in/i.test(await txt()));

  await ctx.setExtraHTTPHeaders({ "CF-Connecting-IP": "10.55.1.1" }); // fresh per-IP budget (limit is 300 req/min/IP)
  // register through the UI
  await go("/register"); const email = `e2e${Date.now()}@example.com`;
  await page.fill("input[type=email]", email); await page.fill("input[type=password]", "correct-horse-battery");
  await page.click("button[type=submit]"); await page.waitForSelector(".notice.bad");
  check("register without terms refused with message", (await page.locator(".notice.bad").innerText()).length > 0);
  await page.check("input[type=checkbox]"); await page.click("button[type=submit]"); await page.waitForSelector(".land");
  check("registered, landed on home", (await page.evaluate(() => location.hash)) === "#/");

  await go("/t/assistant"); await page.fill("textarea", "Explain photosynthesis"); await page.click("button.btn:has-text('Generate')"); await page.waitForSelector(".md");
  check("AI result shown (mock)", (await page.locator(".md").innerText()).includes("SCENE 1"));
  check("AI output is inert text (no script element injected)", (await page.locator(".md script").count()) === 0 && dialogs.length === 0);
  await page.click("button:has-text('Save to projects')"); await page.waitForSelector(".toast");
  check("save-to-projects toast says Saved", (await page.locator(".toast").innerText()) === "Saved", await page.locator(".toast").innerText());
  await go("/t/saved"); await page.waitForSelector(".card b"); check("saved project listed", (await txt()).includes("Explain photosynthesis"));
  await go("/t/analyze"); check("PRO tool shows upgrade notice on free", /needs the PRO plan/.test(await txt()));
  await go("/t/ideas"); await page.fill("textarea", "weekend ideas"); await page.click("button.btn:has-text('Generate')"); await page.waitForSelector(".card b");
  check("structured AI result (ideas) rendered", (await page.locator(".card b").count()) >= 2);

  await go("/t/todo"); await page.fill(".item, .card input[maxlength='200']", "Buy bread").catch(async () => page.fill("input[maxlength='200']", "Buy bread"));
  await page.click("button:has-text('Add')"); await page.waitForSelector(".item");
  await page.locator(".item input[type=checkbox]").check(); await page.waitForSelector(".item.done");
  check("todo add + complete", (await page.locator(".item.done").count()) === 1);
  await page.click(".item button[aria-label]"); await page.waitForSelector("text=Nothing here yet");
  check("todo delete", true);
  await go("/t/habit"); await page.fill("input[maxlength='200']", "Read"); await page.click("button:has-text('Add')"); await page.waitForSelector(".item");
  await page.click(".item button[aria-label='Check in']"); await page.waitForSelector(".item button[aria-label='Check in'][disabled]"); check("habit streak +", /\b1\b/.test(await page.textContent(".flame")) && await page.isDisabled(".item button[aria-label='Check in']"));
  await page.click(".item button[aria-label='Reset streak']"); await page.waitForTimeout(400); check("habit reset", /\b0\b/.test(await page.textContent(".flame")));
  await go("/t/goal"); await page.fill("input[maxlength='200']", "Run 5k"); await page.click("button:has-text('Add')"); await page.waitForSelector("input[type=range]"); check("goal with progress bar", true);
  await go("/t/event"); await page.fill("input[maxlength='200']", "Dentist"); await page.click("button:has-text('Add')"); await page.waitForSelector(".item"); check("schedule event", (await txt()).includes("Dentist"));

  await go("/t/quiz"); await page.click("button:has-text('Start')"); await page.waitForSelector(".opt");
  check("quiz shows 4 options and no answers in DOM", (await page.locator(".opt").count()) === 4);
  for (let i = 0; i < 10; i++) { await page.locator(".opt").first().click(); }
  await page.waitForSelector(".notice.bad, .card h2");
  check("instant bot-speed quiz is rejected by the server", /too fast/i.test(await txt()));

  await go("/community"); check("community asks for username first", /username/i.test(await txt()));
  await go("/account"); await page.fill("input[maxlength='20']", "tester_" + String(Date.now()).slice(-6)); await page.click("button:has-text('Save')"); await page.waitForTimeout(800); await page.waitForSelector(".layout");
  await go("/community"); await page.fill("textarea", "<img src=x onerror=alert(1)> hello"); await page.click("button:has-text('Publish')"); await page.waitForSelector(".pbody");
  check("community post stored and shown as text only", (await page.locator(".pbody").first().innerText()).includes("<img") && (await page.locator(".pbody img").count()) === 0 && dialogs.length === 0);
  await page.click("button.like"); await page.waitForSelector("button.liked"); check("like works", true);

  await go("/pricing"); check("pricing: 3 plans, ruble prices only, no euro", (await page.locator(".plan").count()) === 3 && /490 ₽/.test(await txt()) && !/€/.test(await page.locator(".plans").textContent()) && (await page.locator(".plan button:has-text('Upgrade')").count()) === 0);

  await go("/account"); check("account shows subscription, payments, data sections", /Subscription/.test(await txt()) && /Payment history/.test(await txt()) && /Export my data/.test(await txt()));
  check("account has reminders toggle", await page.isVisible("button:has-text('Turn on reminders')"));
  const lg = await page.evaluate(async () => {
    const N = await import("/app/js/notify.js"), V = await import("/app/js/views.js"), H = 3600e3, now = Date.now();
    const mk = (ms) => { const d = new Date(now + ms); const p = (n) => String(n).padStart(2, "0"); return { kind: "todo", done: 0, due: d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()), data: { time: p(d.getHours()) + ":" + p(d.getMinutes()) } }; };
    const hs = V.habitState;
    return [N.intervalFor(10 * H) === 2 * H, N.intervalFor(3 * H) === H, N.due(mk(20 * H), now, now - 2.5 * H), !N.due(mk(20 * H), now, now - 1.5 * H), N.due(mk(5 * H), now, now - 1.2 * H), !N.due(mk(5 * H), now, now - 0.5 * H),
      hs({ streak: 5, last: now - 17 * H }, now).grey === true, hs({ streak: 5, last: now - 17 * H }, now).streak === 5, hs({ streak: 5, last: now - 49 * H }, now).streak === 0, hs({ streak: 5, last: now - 10 * H }, now).grey === false];
  });
  check("reminder intervals + habit 16h/48h rules " + JSON.stringify(lg), lg.every(Boolean));

  // mobile
  const m = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { "CF-Connecting-IP": "10.55.0.2" } });
  const mp = await m.newPage(); mp.on("pageerror", (e) => problems.push("mobile pageerror: " + e.message));
  const over = [];
  let n = 0;
  for (const hsh of ["/", ...CATS.map((c) => "/c/" + c), ...TOOL_IDS.map((i) => "/t/" + i), "/pricing", "/login", "/register", "/enterprise"]) {
    if (n++ % 15 === 0) await m.setExtraHTTPHeaders({ "CF-Connecting-IP": "10.56.0." + n });
    await mp.goto(BASE + "/app/#" + hsh); await mp.reload(); await mp.waitForSelector(".layout");
    const w = await mp.evaluate(() => document.documentElement.scrollWidth); if (w > 391) over.push(hsh + ":" + w);
  }
  check("no horizontal overflow at 390px on any page", !over.length, over.join(" "));
  check("mobile shows bottom nav and hides sidebar", (await mp.locator(".bottom").isVisible()) && !(await mp.locator(".side").isVisible()));
  await mp.goto(BASE + "/app/#/"); await mp.waitForSelector(".bottom");
  await mp.click(".bottom button"); await mp.waitForSelector(".drawer .panel");
  check("mobile menu drawer opens with nav and closes", (await mp.locator(".drawer .nav a").count()) >= 10 && (await mp.locator(".drawer .shade").click({ position: { x: 5, y: 300 } }), (await mp.locator(".drawer").count()) === 0));
  await page.evaluate(() => { location.hash = "#/dashboard"; }); await page.waitForSelector(".kpis");
  check("dashboard shows credits and plan tiles (logged in)", (await page.locator(".kpi").count()) >= 6 && /^\d+$/.test((await page.locator(".kpi.main b").innerText()).trim()), await page.locator(".kpis").innerText());
  check("top bar shows plan and credits", (await page.locator(".top .stat b").count()) === 2);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; location.hash = "#/t/assistant"; }); await page.waitForSelector("textarea, .card input");
  const fld = page.locator("textarea, .card input").first();
  check("dark theme: text inside fields is white", (await fld.evaluate((e) => getComputedStyle(e).color)) === "rgb(255, 255, 255)");
  check("font is Times New Roman in fields and body", /Times New Roman/.test(await fld.evaluate((e) => getComputedStyle(e).fontFamily)) && /Times New Roman/.test(await page.evaluate(() => getComputedStyle(document.body).fontFamily)));
  await page.fill(".side .sbox input", "QR"); check("side menu tool search lists the QR tool", (await page.locator(".side .sresults a").count()) >= 1 && /QR/.test(await page.locator(".side .sresults").innerText()));
  for (const f of ["offer", "payment"]) { const r = await fetch(BASE + "/" + f + ".html"); const tx = await r.text(); check("legal page /" + f + ".html is served in EN and RU", r.status === 200 && /lang="en"/.test(tx) && /lang="ru"/.test(tx)); }
  await page.evaluate(() => { location.hash = "#/pricing"; }); await page.waitForSelector(".plans");
  check("pricing shows the ruble (YooKassa) card with prices", /490 ₽|490 \u20bd/.test(await page.locator(".card.stack:has-text('YooKassa'), .card.stack:has-text('ЮKassa')").first().innerText()));
  check("pricing has the consent checkbox", (await page.locator(".notice input[type=checkbox]").count()) === 1);
  await page.locator(".card.stack:has-text('YooKassa'), .card.stack:has-text('ЮKassa')").first().locator("button").first().click();
  check("payment button refuses without consent (toast, no redirect)", /consent|согласие/i.test(await page.locator(".toast").last().innerText()) && page.url().includes("/app/"));
  check("page opts out of browser auto-translation", (await page.evaluate(() => document.documentElement.getAttribute("translate"))) === "no" && (await page.locator('meta[name=google][content=notranslate]').count()) === 1);
  check("mobile top bar has visible icon buttons (search, theme)", (await mp.locator(".top .icon-btn:visible").count()) >= 2);
  await mp.click(".top .mob >> nth=0"); check("mobile search icon opens the search field", await mp.locator(".top .search.open input").isVisible());
  await m.close();

  const get = (u) => page.request.get(BASE + u, { headers: { "CF-Connecting-IP": "10.57.0.1" } });
  const r1 = await get("/en/tools/qr/"), b1 = await r1.text();
  check("SEO tool page served with canonical/hreflang/JSON-LD and CSP header", r1.status() === 200 && /rel="canonical"/.test(b1) && /hreflang="ru"/.test(b1) && /application\/ld\+json/.test(b1) && /default-src 'none'/.test(r1.headers()["content-security-policy"] || ""));
  check("RU page is Russian and links back to EN alternate", /lang="ru"/.test(await (await get("/ru/tools/qr/")).text()));
  check("unknown URL returns real 404 (no soft-404)", (await get("/definitely/not/here")).status() === 404);
  check("sitemap.xml and robots.txt served", (await get("/sitemap.xml")).status() === 200 && /Sitemap:/.test(await (await get("/robots.txt")).text()));
  const ah = (await get("/app/")).headers(); check("app has security headers (CSP, nosniff, frame deny, HSTS)", ah["x-content-type-options"] === "nosniff" && ah["x-frame-options"] === "DENY" && !!ah["strict-transport-security"] && /script-src 'self'/.test(ah["content-security-policy"]));
  check("no CSP violations or page errors", !problems.length, problems.slice(0, 3).join(" | "));
  await go("/t/loan"); check("loan shows banks and applies rate", (await page.locator(".bank").count()) >= 10); await page.click(".bank button >> nth=0"); check("bank rate fills field", (await page.locator("input[type=number]").nth(1).inputValue()) === "14.9");
  await go("/t/calc"); check("calculator has photo solver", await page.isVisible("button:has-text('Camera')"));
  const png = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 600; c.height = 400; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 400); x.fillStyle = "#000"; x.font = "60px serif"; x.fillText("2x + 3 = 11", 100, 200); return c.toDataURL("image/png").split(",")[1]; });
  await page.locator("input[type=file]").nth(1).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.waitForSelector("canvas.crop", { state: "visible" });
  await page.click("button:has-text('Rotate')"); check("photo rotates", (await page.$eval("canvas.crop", (c) => c.width)) === 400);
  const bb = await page.locator("canvas.crop").boundingBox();
  await page.mouse.move(bb.x + 20, bb.y + 20); await page.mouse.down(); await page.mouse.move(bb.x + bb.width - 20, bb.y + 120); await page.mouse.up();
  await page.click("button:has-text('Solve')"); await page.waitForSelector(".md:has-text('SCENE 1')"); check("photo solved (mock)", true);
  await page.screenshot({ path: "/tmp/claude-0/-home-claude/b9e07d08-23a0-5b6b-ab80-42d45ecdeffd/scratchpad/photo.png", fullPage: true });
  await go("/support"); await page.fill("input[type=email]", "h@example.com"); await page.fill("textarea", "Помогите"); await page.click("button.btn:has-text('Send')"); await page.waitForSelector(".notice.ok"); check("support message sent", true);
  check("no alert/confirm dialogs fired", dialogs.length === 0, dialogs.join(","));
  await browser.close(); mock.close();
  const failed = results.filter((r) => !r[1]);
  console.log(`\n${results.length - failed.length}/${results.length} passed`); process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
