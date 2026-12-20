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
//
// --- B2 PRIVATE-BUCKET FETCH (added 2026-12-19, PREPARED — not deployed) ---
// When the FK_S3_* env vars are set in the Vercel project, the ZIP is
// fetched from the PRIVATE Backblaze B2 bucket with a server-side SigV4-
// signed GET against the S3 endpoint. The object key is derived from the
// stored download_url (everything from "downloads/" onward — identical
// for Blob URLs and B2 S3 URLs), the bucket itself stays private, and no
// public or presigned URL ever exists or leaves the server. When the
// FK_S3_* vars are ABSENT, behavior is byte-for-byte the original Blob
// path below (plain fetch of rec.download_url) — unset the vars in
// Vercel and redeploy to roll back. The Stripe gate above is untouched:
// the signed fetch happens only AFTER payment coverage is verified, and
// any B2 error fails closed with the same 502 as a Blob error today.

const crypto = require('crypto');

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

// --- B2 signed fetch -------------------------------------------------------
// Object key = the pathname already stored in products.json, i.e.
// everything from the LAST "downloads/" onward, minus any query string.
// (lastIndexOf: B2 S3 URLs contain "downloads" inside the bucket name
// "form-king-downloads" — the first match would double the segment and
// 404 every B2-era product; fixed 2026-12-19.) Works for
// the current Blob URLs and for B2 S3 URLs written by the B2 uploader
// switch, so no products.json rewrite is needed for this patch.
function objectKeyFromUrl(url) {
  const clean = String(url || '').split('?')[0];
  const i = clean.lastIndexOf('downloads/');
  return i === -1 ? null : clean.slice(i);
}

const B2 = {
  endpoint: (process.env.FK_S3_ENDPOINT || '').replace(/\/+$/, ''),
  bucket: process.env.FK_S3_BUCKET || '',
  access: process.env.FK_S3_ACCESS_KEY || '',
  secret: process.env.FK_S3_SECRET_KEY || '',
  region: process.env.FK_S3_REGION || 'us-east-005',
};
const B2_ENABLED = Boolean(
  B2.endpoint && B2.bucket && B2.access && B2.secret
);

function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
}
function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// SigV4-signed GET of one object from the private B2 bucket (S3 API).
// Returns the fetch Response; callers treat !ok exactly like a failed
// Blob fetch today (502, fail closed).
async function fetchB2Signed(objectKey) {
  const host = new URL(B2.endpoint).host;
  const path =
    '/' + B2.bucket + '/' +
    objectKey.split('/').map(encodeURIComponent).join('/');
  const url = B2.endpoint + path;
  const now = new Date();
  const amzdate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const datestamp = amzdate.slice(0, 8);
  const payloadHash = sha256Hex('');
  const headers = {
    host: host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzdate,
  };
  const signedNames = Object.keys(headers).sort();
  const canonHeaders = signedNames
    .map(function (k) { return k + ':' + String(headers[k]).trim() + '\n'; })
    .join('');
  const canon = [
    'GET', path, '', canonHeaders, signedNames.join(';'), payloadHash,
  ].join('\n');
  const scope = datestamp + '/' + B2.region + '/s3/aws4_request';
  const stringToSign = [
    'AWS4-HMAC-SHA256', amzdate, scope, sha256Hex(canon),
  ].join('\n');
  let k = hmac('AWS4' + B2.secret, datestamp);
  k = hmac(k, B2.region);
  k = hmac(k, 's3');
  k = hmac(k, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', k)
    .update(stringToSign, 'utf8')
    .digest('hex');
  headers['Authorization'] =
    'AWS4-HMAC-SHA256 Credential=' + B2.access + '/' + scope +
    ', SignedHeaders=' + signedNames.join(';') +
    ', Signature=' + signature;
  return fetch(url, { headers: headers });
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
    let blob;
    if (B2_ENABLED) {
      const objectKey = objectKeyFromUrl(rec.download_url);
      if (!objectKey) {
        res.status(502).json({ error: 'File unavailable — please try again.' });
        return;
      }
      blob = await fetchB2Signed(objectKey);
    } else {
      blob = await fetch(rec.download_url);
    }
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
