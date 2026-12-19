// Local mock of Gemini and Stripe APIs for tests. Never used in production.
import http from "node:http";
export const calls = { gemini: [], stripe: [] };
export function startMocks(port = 8799) {
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url.includes(":generateContent")) {
        calls.gemini.push({ key: req.headers["x-goog-api-key"], url: req.url, body: JSON.parse(body) });
        const p = JSON.parse(body).contents[0].parts[0].text;
        let text;
        if (p.includes('"ideas"')) text = JSON.stringify({ ideas: [{ title: "Idea A", hook: "Hook A" }, { title: "Idea B", hook: "Hook B" }, { title: "C", hook: "c" }, { title: "D", hook: "d" }, { title: "E", hook: "e" }, { title: "F", hook: "f" }] });
        else if (p.includes('"items"')) text = JSON.stringify({ items: [{ title: "T1", description: "D1" }] });
        else if (p.includes('"hashtags"')) text = JSON.stringify({ hashtags: ["#one", "#two", "bad tag"] });
        else if (p.includes('"plan"')) text = JSON.stringify({ plan: [{ day: 1, title: "P1", format: "short", hook: "h" }, { day: 99, title: "P2", format: "x", hook: "y" }] });
        else text = "SCENE 1: hello <script>alert(1)</script>";
        if (p.includes("FORCE_FAIL")) { res.statusCode = 500; return res.end("{}"); }
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { totalTokenCount: 321 } }));
      }
      if (!req.url.startsWith("/v6/")) calls.stripe.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      if (req.url.startsWith("/v6/latest/")) return res.end(JSON.stringify({ rates: { EUR: 1, USD: 1.1, GBP: 0.85, RUB: 100 } }));
      if (req.method === "GET" && req.url.startsWith("/v1/invoices")) return res.end(JSON.stringify({ data: [{ id: "in_1", number: "N-1", status: "paid", amount_paid: 500, currency: "eur", created: 1700000000, hosted_invoice_url: "https://invoice.stripe.test/i/1" }] }));
      if (req.url.startsWith("/v1/checkout/sessions")) return res.end(JSON.stringify({ url: "https://checkout.stripe.test/s/abc" }));
      if (req.url.startsWith("/v1/billing_portal/sessions")) return res.end(JSON.stringify({ url: "https://portal.stripe.test/p/abc" }));
      if (req.method === "GET" && req.url.startsWith("/v1/subscriptions/")) return res.end(JSON.stringify({ id: "sub_1", items: { data: [{ id: "si_1" }] } }));
      return res.end(JSON.stringify({ id: "ok" }));
    });
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
