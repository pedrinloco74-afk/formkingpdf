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
        '?expand[]=line_items',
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
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ downloads: downloads });
  } catch (e) {
    res.status(502).json({ error: 'Verification failed — please try again.' });
  }
};
