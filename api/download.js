// Form King — GET /api/download?session_id=cs_...&slug=<slug>
// The buyer's actual file door. /api/delivery releases links to THIS
// endpoint (never the raw Blob URLs), and this endpoint re-verifies with
// Stripe that the session is PAID and that it covers the requested slug —
// the same price→slug map /api/delivery uses — then streams the product
// ZIP back with:
//   Content-Disposition: attachment; filename="<Product Title>.zip"
// so the file lands on the buyer's disk under the product's title, not
// under the high-entropy Blob pathname (downloads/<slug>-<48 hex>.zip).
// The Blob URL itself never leaves the server.
// Fails CLOSED on every error: no paid session covering the slug, no file.

const PRODUCTS = require('./products.json');

const PRICE_TO_SLUG = {};
Object.keys(PRODUCTS.products).forEach(function (slug) {
  const rec = PRODUCTS.products[slug];
  if (rec.sale_price_id) PRICE_TO_SLUG[rec.sale_price_id] = slug;
  if (rec.everyday_price_id) PRICE_TO_SLUG[rec.everyday_price_id] = slug;
});

// Buyer's-disk filename: the product title with filesystem-illegal
// characters (/ \ : * ? " < > |) and control characters removed, ends
// trimmed of spaces and dots. Everything else stays exactly as titled —
// form numbers, parentheses, punctuation.
function titleFilename(name, slug) {
  let base = String(name || '')
    .replace(/[\/\\:*?"<>|\x00-\x1F\x7F]/g, '')
    .replace(/^[ .]+/, '')
    .replace(/[ .]+$/, '');
  if (!base) base = slug;
  return base + '.zip';
}

// RFC 5987: ASCII fallback (non-ASCII → _) plus a UTF-8 filename* so
// titles with em-dashes/accents arrive intact in modern browsers.
function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_');
  const encoded = encodeURIComponent(filename).replace(
    /[!'()*]/g,
    function (c) {
      return '%' + c.charCodeAt(0).toString(16).toUpperCase();
    }
  );
  return 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + encoded;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    res.status(501).json({ error: 'Delivery verification is not configured yet.' });
    return;
  }
  const sid = (req.query && req.query.session_id) || '';
  const slug = (req.query && req.query.slug) || '';
  if (!/^cs_[A-Za-z0-9_]+$/.test(sid)) {
    res.status(400).json({ error: 'Invalid session.' });
    return;
  }
  const rec = PRODUCTS.products[slug];
  if (!rec || !rec.download_url) {
    res.status(404).json({ error: 'Unknown download.' });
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
    const items = (session.line_items && session.line_items.data) || [];
    let covered = false;
    for (const li of items) {
      if (li.price && PRICE_TO_SLUG[li.price.id] === slug) {
        covered = true;
        break;
      }
    }
    // Catalog-only checkouts (2026-12-18) verify via session metadata.
    if (!covered && session.metadata && session.metadata.slugs) {
      covered = session.metadata.slugs
        .split(',')
        .map(function (s) { return s.trim(); })
        .indexOf(slug) !== -1;
    }
    if (!covered) {
      res.status(402).json({ error: 'This payment does not cover that item.' });
      return;
    }
    const blob = await fetch(rec.download_url);
    if (!blob.ok) {
      res.status(502).json({ error: 'File unavailable — please try again.' });
      return;
    }
    const buf = Buffer.from(await blob.arrayBuffer());
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader(
      'Content-Disposition',
      contentDisposition(titleFilename(rec.name, slug))
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(buf);
  } catch (e) {
    res.status(502).json({ error: 'Verification failed — please try again.' });
  }
};
