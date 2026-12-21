// Form King — GET /api/delivery?session_id=cs_...
// The ONLY door to the download URLs. Verifies with Stripe that the session
// is PAID, maps the session's line-item price IDs back to products via
// products.json, and returns that order's downloads:
//   { downloads: [{ slug, name, url }] }
// Used by BOTH paths: cart checkouts (success_url /thanks/?session_id=…)
// and single-item Payment Links (redirect /thanks/<slug>/?session_id=… —
// the links are configured with the {CHECKOUT_SESSION_ID} placeholder).
// Fails CLOSED on every error: no paid session, no URLs, no exceptions.
// The url handed out is NOT the Blob URL: it is a same-origin
// /api/download link, which re-verifies the paid session per download and
// streams the ZIP back with Content-Disposition filename="<Title>.zip"
// so the buyer's saved file carries the product title. The high-entropy
// Blob URLs appear nowhere client-side at all — not in any page, sitemap,
// client script, or API response.

const PRODUCTS = require('./products.json');

const PRICE_TO_SLUG = {};
Object.keys(PRODUCTS.products).forEach(function (slug) {
  const rec = PRODUCTS.products[slug];
  if (rec.sale_price_id) PRICE_TO_SLUG[rec.sale_price_id] = slug;
  if (rec.everyday_price_id) PRICE_TO_SLUG[rec.everyday_price_id] = slug;
});

module.exports = async function handler(req, res) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    res.status(501).json({ error: 'Delivery verification is not configured yet.' });
    return;
  }
  const sid = (req.query && req.query.session_id) || '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) {
    res.status(400).json({ error: 'Invalid session.' });
    return;
  }
  try {
    const r = await fetch(
      'https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sid) +
        '?expand[]=line_items&expand[]=payment_intent.payment_method',
      { headers: { Authorization: 'Bearer ' + key } }
    );
    const session = await r.json();
    if (!r.ok || session.payment_status !== 'paid') {
      res.status(402).json({ error: 'Payment not verified.' });
      return;
    }
    const downloads = [];
    const seen = {};
    const items = (session.line_items && session.line_items.data) || [];
    // Catalog-only checkouts (2026-12-18) carry their slugs in the session
    // metadata — ad-hoc price_data line items have no price->slug map hit.
    const metaSlugs = ((session.metadata && session.metadata.slugs) || '')
      .split(',')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    const coveredSlugs = [];
    for (const li of items) {
      const slug = li.price && PRICE_TO_SLUG[li.price.id];
      if (slug) coveredSlugs.push(slug);
    }
    for (const slug of metaSlugs) coveredSlugs.push(slug);
    for (const slug of coveredSlugs) {
      if (!slug || seen[slug]) continue;
      seen[slug] = true;
      const rec = PRODUCTS.products[slug];
      if (rec && rec.download_url) {
        downloads.push({
          slug: slug,
          name: rec.name,
          url:
            '/api/download?session_id=' + encodeURIComponent(sid) +
            '&slug=' + encodeURIComponent(slug),
        });
      }
    }
    if (!downloads.length) {
      res.status(402).json({ error: 'No downloads found for this payment.' });
      return;
    }
    // Google Customer Reviews opt-in (enrolled 2026-12-21): verified order
    // fields for the surveyoptin module the /thanks/ pages render. Built
    // ONLY from this Stripe-verified PAID session — never from client
    // input. Country falls back session address -> billing address ->
    // card country -> buyer_country session metadata (the buyer's own
    // country pick at checkout, bound to the session server-side at
    // creation — added 2026-12-21 for $0 orders, which carry no card or
    // address); when none exists it stays null and the client skips
    // the opt-in render rather than inventing a value. Downloads are
    // instant, so the purchase date IS the delivery date.
    const cd = session.customer_details || {};
    const pi = (session.payment_intent && typeof session.payment_intent === 'object')
      ? session.payment_intent : {};
    const pm = (pi.payment_method && typeof pi.payment_method === 'object')
      ? pi.payment_method : {};
    const order = {
      order_id: session.id,
      email: cd.email || session.customer_email || null,
      delivery_country:
        (cd.address && cd.address.country) ||
        (pm.billing_details && pm.billing_details.address &&
          pm.billing_details.address.country) ||
        (pm.card && pm.card.country) ||
        (session.metadata && session.metadata.buyer_country) ||
        null,
      estimated_delivery_date: new Date((session.created || 0) * 1000)
        .toISOString().slice(0, 10),
    };
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ downloads: downloads, order: order });
  } catch (e) {
    res.status(502).json({ error: 'Verification failed — please try again.' });
  }
};
