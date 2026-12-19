// Browser end-to-end test (Playwright/Chromium) against local wrangler dev with mocked Gemini/Stripe.
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:8787";
const results = [];
const check = (name, ok, extra = "") => { results.push([name, !!ok]); console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + extra)); };
(async () => {
  const { startMocks } = await import("./mocks.mjs");
  const mock = await startMocks();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, extraHTTPHeaders: { "CF-Connecting-IP": "10.55.0.1" } });
  const page = await ctx.newPage();
  const problems = [], dialogs = [], posts = [];
  page.on("console", (m) => { if (/Content Security Policy|CSP|Refused to/i.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  page.on("dialog", async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  page.on("request", (r) => { if (r.method() === "POST") posts.push(r.url()); });
  await ctx.route("https://checkout.stripe.test/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<h1>stripe</h1>" }));

  await page.goto(BASE + "/");
  await page.waitForSelector(".authcard");
  check("auth screen renders", await page.locator(".authcard").isVisible());

  await page.click(".tabs button:nth-child(2)");
  const email = `e2e${Date.now()}@example.com`;
  await page.fill("input[type=email]", email); await page.fill("input[type=password]", "correct-horse-battery");
  await page.click("button[type=submit]");
  await page.waitForSelector(".err:not(:empty)");
  check("register without accepting terms is refused with a message", (await page.locator(".err").innerText()).length > 0);
  await page.check("#accept"); await page.click("button[type=submit]");
  await page.waitForSelector(".app");
  check("registered and landed on dashboard", await page.locator(".app .hero h1").isVisible());

  const nav = async (n) => { await page.locator(".nav button", { hasText: n }).first().click(); await page.waitForTimeout(150); };
  await nav("Idea Generator");
  await page.fill("#topic", "retro gaming");
  await page.click("button[type=submit]");
  await page.waitForSelector(".idea");
  check("ideas generated and shown", (await page.locator(".idea").count()) >= 1);
  await page.locator(".idea .btn.secondary").first().click();
  await page.waitForSelector(".toast");
  check("idea saved to planner (toast)", true);

  await nav("Script Studio");
  await page.fill("#topic", "x");
  await page.click("button[type=submit]");
  await page.waitForSelector(".output");
  const scriptText = await page.locator(".output").innerText();
  check("XSS: <script> from AI is shown as text, not executed", scriptText.includes("<script>alert(1)</script>") && dialogs.length === 0 && (await page.locator(".output script").count()) === 0);

  await nav("Titles");
  await page.fill("#topic", "x"); await page.click("button[type=submit]"); await page.waitForSelector(".idea");
  check("titles tool works", true);
  await nav("Hashtags");
  await page.fill("#topic", "x"); await page.click("button[type=submit]"); await page.waitForSelector(".chip");
  check("hashtags tool works", (await page.locator(".chip").count()) === 2);

  await nav("Content Plan");
  check("content plan is locked on Free plan", await page.locator("text=available on Basic and Pro").isVisible());

  await nav("Planner");
  await page.waitForSelector("table.table");
  check("planner lists the saved idea", (await page.locator("table.table tbody tr").count()) === 1);
  await page.fill("form input[maxlength='200']", "Manual post"); await page.click("form button[type=submit]");
  await page.waitForFunction(() => document.querySelectorAll("table.table tbody tr").length === 2);
  check("planner add works", true);
  await page.locator("table.table tbody tr select").first().selectOption("posted");
  check("planner status change works", true);

  await nav("Analytics");
  await page.fill("form input[maxlength='200']", "Video 1");
  await page.locator("form input[type=number]").first().fill("1500");
  await page.click("form button[type=submit]");
  await page.waitForSelector("table.table");
  check("analytics saves and totals views", (await page.locator(".num").first().innerText()).includes("1,500"));

  await nav("History");
  await page.waitForSelector(".card.mt");
  check("history shows generations", (await page.locator(".card.mt").count()) >= 3);

  await nav("Account");
  await page.waitForSelector(".plans");
  check("account shows 3 plan cards", (await page.locator(".plancard").count()) === 3);
  const w = await page.locator(".bar > i").first().evaluate((el) => el.style.width);
  check("usage bar width applied under strict CSP", w !== "" && w !== "0%", w);
  await page.locator(".plancard").nth(1).locator("button").click();
  await page.waitForURL("https://checkout.stripe.test/**");
  check("Subscribe redirects to provider checkout URL from server", page.url().startsWith("https://checkout.stripe.test"));
  await page.goto(BASE + "/?checkout=success");
  await page.waitForSelector(".notice");
  check("checkout success return shows confirmation-pending notice", (await page.locator(".notice").first().innerText()).includes("updates"));

  await page.selectOption("select.select", "ru");
  await page.waitForFunction(() => document.querySelector(".nav button")?.textContent === "Главная");
  check("language switch to Russian", true);
  await page.reload(); await page.waitForSelector(".app");
  check("language persisted after reload (server+local)", (await page.locator(".nav button").first().innerText()) === "Главная");

  const html = await page.content();
  check("no inline scripts / inline event handlers in DOM", !/<script(?![^>]*src)[^>]*>[^<]+/.test(html) && !/\son[a-z]+=/.test(html));
  check("no CSP violations or JS errors", problems.length === 0, problems.join(" | "));

  // mobile
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: { "CF-Connecting-IP": "10.55.0.2" } });
  const mp = await m.newPage();
  await mp.goto(BASE + "/"); await mp.waitForSelector(".authcard");
  const sw = await mp.evaluate(() => document.documentElement.scrollWidth <= 391);
  check("mobile: auth screen has no horizontal scroll", sw);
  await mp.screenshot({ path: "/tmp/mobile-auth.png" });
  await mp.click(".tabs button:nth-child(2)");
  await mp.fill("input[type=email]", `mob${Date.now()}@example.com`); await mp.fill("input[type=password]", "correct-horse-battery");
  await mp.check("#accept"); await mp.click("button[type=submit]"); await mp.waitForSelector(".app");
  check("mobile: dashboard has no horizontal scroll", await mp.evaluate(() => document.documentElement.scrollWidth <= 391));
  await mp.screenshot({ path: "/tmp/mobile-dash.png" });
  await mp.locator(".nav button", { hasText: "Account" }).click(); await mp.waitForSelector(".plans");
  check("mobile: account/pricing has no horizontal scroll", await mp.evaluate(() => document.documentElement.scrollWidth <= 391));
  await mp.screenshot({ path: "/tmp/mobile-account.png", fullPage: true });
  await page.screenshot({ path: "/tmp/desktop-account.png" });

  await browser.close(); mock.close();
  const failed = results.filter((r) => !r[1]).length;
  console.log(`\nE2E: ${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
