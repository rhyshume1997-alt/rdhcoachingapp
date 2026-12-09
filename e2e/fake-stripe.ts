/**
 * A stand-in for the bits of Stripe's API the app uses, for the DB test (as a fetch) and the live
 * e2e (as a local HTTP server the app is pointed at with STRIPE_API_BASE). Test data only: no real
 * Stripe account is touched and nothing is charged.
 */
import { createServer, type Server } from "node:http";

type Obj = Record<string, unknown>;
interface Sub { id: string; customer: string; email: string; status: string; cancel_at_period_end: boolean; current_period_end: number; amount: number; pm: Obj; latest_invoice: string | null; coupon: string | null }

export function fakeStripe() {
  let n = 0;
  const id = (p: string) => `${p}_${(++n).toString().padStart(6, "0")}`;
  const subs = new Map<string, Sub>();
  const invoices = new Map<string, Obj>();
  const sessions = new Map<string, Obj>();
  const links: { id: string; url: string; active: boolean; amount: number; interval: string | null }[] = [];
  const coupons: { id: string; percent_off: number; meta: Obj }[] = [];
  const promos: { id: string; code: string; coupon: string }[] = [];
  const calls: { method: string; path: string; params: Record<string, string> }[] = [];

  const reply = (status: number, body: unknown) => ({ status, body });
  const notFound = () => reply(404, { error: { code: "resource_missing", message: "No such object" } });
  const subJson = (s: Sub) => ({
    id: s.id, object: "subscription", status: s.status, cancel_at_period_end: s.cancel_at_period_end, current_period_end: s.current_period_end,
    customer: { id: s.customer, email: s.email, invoice_settings: { default_payment_method: null } },
    items: { data: [{ price: { unit_amount: s.amount, recurring: { interval: "month" } }, quantity: 1 }] },
    default_payment_method: s.pm, latest_invoice: s.latest_invoice, discount: s.coupon ? { coupon: { id: s.coupon } } : null,
  });

  function handle(method: string, path: string, params: Record<string, string>) {
    calls.push({ method, path, params });
    let m: RegExpMatchArray | null;
    if (method === "GET" && (m = path.match(/^\/v1\/subscriptions\/([^/]+)$/))) { const s = subs.get(m[1]!); return s ? reply(200, subJson(s)) : notFound(); }
    if (method === "POST" && (m = path.match(/^\/v1\/subscriptions\/([^/]+)$/))) {
      const s = subs.get(m[1]!); if (!s) return notFound();
      if ("cancel_at_period_end" in params) s.cancel_at_period_end = params.cancel_at_period_end === "true";
      if (params.coupon) s.coupon = params.coupon;
      return reply(200, subJson(s));
    }
    if (method === "GET" && (m = path.match(/^\/v1\/invoices\/([^/]+)$/))) { const i = invoices.get(m[1]!); return i ? reply(200, i) : notFound(); }
    if (method === "GET" && (m = path.match(/^\/v1\/checkout\/sessions\/([^/]+)$/))) { const c = sessions.get(m[1]!); return c ? reply(200, c) : notFound(); }
    if (method === "POST" && path === "/v1/billing_portal/sessions") return params.customer ? reply(200, { url: `https://billing.stripe.com/p/session/test_${params.customer}` }) : reply(400, { error: { message: "customer" } });
    if (method === "GET" && path === "/v1/payment_links") return reply(200, { data: links.map((l) => ({ id: l.id, url: l.url, active: l.active })), has_more: false });
    if (method === "GET" && (m = path.match(/^\/v1\/payment_links\/([^/]+)\/line_items$/))) {
      const l = links.find((x) => x.id === m![1]); if (!l) return notFound();
      return reply(200, { data: [{ price: { unit_amount: l.amount, recurring: l.interval ? { interval: l.interval } : null }, quantity: 1 }] });
    }
    if (method === "POST" && path === "/v1/coupons") { const c = { id: id("coupon"), percent_off: Number(params.percent_off), meta: params }; coupons.push(c); return reply(200, { id: c.id, percent_off: c.percent_off }); }
    if (method === "POST" && path === "/v1/promotion_codes") {
      if (promos.some((p) => p.code === params.code)) return reply(400, { error: { code: "resource_already_exists", message: "code taken" } });
      const p = { id: id("promo"), code: params.code!, coupon: params.coupon! }; promos.push(p); return reply(200, { id: p.id, code: p.code });
    }
    return notFound();
  }

  /** A client pays with a payment link: customer, subscription, first invoice and a completed checkout. */
  function checkout(o: { clientId: string; email: string; amount: number; fingerprint: string; last4?: string; promoCode?: string; kind?: "card" | "bacs"; invoiceStatus?: "paid" | "open" }) {
    const customer = id("cus");
    const sub: Sub = {
      id: id("sub"), customer, email: o.email, status: o.invoiceStatus === "open" ? "past_due" : "active", cancel_at_period_end: false,
      current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, amount: o.amount, latest_invoice: null, coupon: null,
      pm: o.kind === "bacs" ? { id: id("pm"), type: "bacs_debit", bacs_debit: { last4: o.last4 ?? "6789", fingerprint: o.fingerprint } } : { id: id("pm"), type: "card", card: { last4: o.last4 ?? "4242", fingerprint: o.fingerprint } },
    };
    const promo = o.promoCode ? promos.find((p) => p.code === o.promoCode) : undefined;
    const pct = promo ? coupons.find((c) => c.id === promo.coupon)?.percent_off ?? 0 : 0;
    const inv = { id: id("in"), customer, subscription: sub.id, status: o.invoiceStatus ?? "paid", amount_paid: o.invoiceStatus === "open" ? 0 : Math.round(o.amount * (1 - pct / 100)), amount_due: Math.round(o.amount * (1 - pct / 100)), created: Math.floor(Date.now() / 1000) };
    sub.latest_invoice = inv.id;
    subs.set(sub.id, sub);
    invoices.set(inv.id, inv);
    const cs = { id: id("cs"), mode: "subscription", client_reference_id: o.clientId, customer, subscription: sub.id, customer_details: { email: o.email }, total_details: { breakdown: { discounts: promo ? [{ discount: { promotion_code: promo.id } }] : [] } } };
    sessions.set(cs.id, cs);
    return { customer, sub: sub.id, invoice: inv.id, session: cs.id };
  }
  /** The next month's invoice. */
  function renew(subId: string, status: "paid" | "open" = "paid") {
    const s = subs.get(subId)!;
    const inv = { id: id("in"), customer: s.customer, subscription: s.id, status, amount_paid: status === "paid" ? s.amount : 0, amount_due: s.amount, created: Math.floor(Date.now() / 1000) };
    invoices.set(inv.id, inv);
    s.latest_invoice = inv.id;
    s.status = status === "paid" ? "active" : "past_due";
    return inv.id;
  }
  const event = (type: string, object: Obj) => ({ id: id("evt"), type, created: Math.floor(Date.now() / 1000), data: { object } });

  async function fetcher(url: string | URL | Request, init?: RequestInit): Promise<Response> {
    const u = new URL(String(url));
    const params = Object.fromEntries(new URLSearchParams(init?.method === "POST" ? String(init.body ?? "") : u.search));
    const r = handle(init?.method ?? "GET", u.pathname, params);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }

  function serve(port: number): Promise<Server> {
    const srv = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const u = new URL(req.url ?? "/", "http://x");
        const auth = req.headers.authorization ?? "";
        if (!/^Bearer sk_test_/.test(auth)) { res.writeHead(401).end(JSON.stringify({ error: { message: "test keys only" } })); return; }
        const r = handle(req.method ?? "GET", u.pathname, Object.fromEntries(new URLSearchParams(req.method === "POST" ? body : u.search)));
        res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify(r.body));
      });
    });
    return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok(srv)));
  }

  return { subs, invoices, links, coupons, promos, calls, checkout, renew, event, fetch: fetcher, serve, handle };
}
