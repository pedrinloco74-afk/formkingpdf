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
//
// Post-purchase block (added 2026-12-21, Cesar's order): once a session is
// verified PAID here, the Form King thank-you email job runs best-effort
// (it can never break or delay-fail the delivery response):
//   THANK-YOU EMAIL — composes the Form King thank-you email (download
//      links + refunds-policy line + the honest Google-survey note) and
//      sends it via the configured sender (FK_MAIL_API_URL /
//      FK_MAIL_API_KEY / FK_MAIL_FROM). Exactly ONE per order, ever: the
//      Stripe session metadata field thankyou_status is checked before
//      composing and written after a successful send (sent:<ts>:<id>) or
//      after the composed email is durably queued (queued:<ts>). When no
//      sender is configured, the composed email is stored in the private
//      B2 bucket under email-outbox/<session_id>.json as the durable
//      record, ready to send the moment a sender exists.

const crypto = require('crypto');

const PRODUCTS = require('./products.json');

const PRICE_TO_SLUG = {};
Object.keys(PRODUCTS.products).forEach(function (slug) {
  const rec = PRODUCTS.products[slug];
  if (rec.sale_price_id) PRICE_TO_SLUG[rec.sale_price_id] = slug;
  if (rec.everyday_price_id) PRICE_TO_SLUG[rec.everyday_price_id] = slug;
});

const SITE_URL = 'https://formkingpdf.com';

function formEncode(obj, prefix, out) {
  out = out || [];
  Object.keys(obj).forEach(function (k) {
    const key = prefix ? prefix + '[' + k + ']' : k;
    const v = obj[k];
    if (v === undefined || v === null) return;
    if (typeof v === 'object') formEncode(v, key, out);
    else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(v));
  });
  return out;
}

async function stripePost(key, path, params) {
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: formEncode(params).join('&'),
  });
  const data = await r.json().catch(function () { return {}; });
  if (!r.ok) {
    throw new Error(
      'Stripe POST ' + path + ' -> ' + r.status + ' ' +
        ((data.error && data.error.message) || '')
    );
  }
  return data;
}

// --- B2 (S3) signed PUT — same SigV4 pattern as api/download.js's GET. ---
const B2 = {
  endpoint: (process.env.FK_S3_ENDPOINT || '').replace(/\/+$/, ''),
  bucket: process.env.FK_S3_BUCKET || '',
  access: process.env.FK_S3_ACCESS_KEY || '',
  secret: process.env.FK_S3_SECRET_KEY || '',
  region: process.env.FK_S3_REGION || 'us-east-005',
};
const B2_ENABLED = Boolean(B2.endpoint && B2.bucket && B2.access && B2.secret);

function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
}
function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

async function putB2Signed(objectKey, bodyText, contentType) {
  const host = new URL(B2.endpoint).host;
  const path =
    '/' + B2.bucket + '/' +
    objectKey.split('/').map(encodeURIComponent).join('/');
  const url = B2.endpoint + path;
  const now = new Date();
  const amzdate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const datestamp = amzdate.slice(0, 8);
  const payloadHash = sha256Hex(bodyText);
  const headers = {
    'content-type': contentType,
    host: host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzdate,
  };
  const signedNames = Object.keys(headers).sort();
  const canonHeaders = signedNames
    .map(function (k) { return k + ':' + String(headers[k]).trim() + '\n'; })
    .join('');
  const canon = [
    'PUT', path, '', canonHeaders, signedNames.join(';'), payloadHash,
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
  return fetch(url, { method: 'PUT', headers: headers, body: bodyText });
}

// SigV4-signed GET of one object (idempotency re-check on the outbox).
// Returns the fetch Response, or null when B2 is not configured.
async function getB2Signed(objectKey) {
  if (!B2_ENABLED) return null;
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

// --- Thank-you email -------------------------------------------------------
function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function composeThankYou(session, downloads) {
  const links = downloads.map(function (d) {
    return { name: d.name, url: SITE_URL + d.url };
  });
  let subject;
  if (links.length === 1) {
    let n = links[0].name || 'your form';
    if (n.length > 57) n = n.slice(0, 57).trim() + '…';
    subject = 'Your Form King download is ready — ' + n;
  } else {
    subject = 'Your Form King downloads are ready (' + links.length + ' files)';
  }
  const textLines = [
    'Thank you for your order — truly.',
    '',
    'You just bought from a small shop, and we don\u2019t take that lightly. ' +
      'Your download is ready at the link below. It stays live, so you can ' +
      'come back to your file any time:',
    '',
  ];
  links.forEach(function (l) {
    textLines.push(l.name);
    textLines.push(l.url);
    textLines.push('');
  });
  textLines.push(
    'One small, honest ask: if you accepted Google\u2019s survey prompt on ' +
      'the confirmation page, Google will email you a one-minute survey ' +
      'about this purchase in the next few days. If it lands in your inbox, ' +
      'we\u2019d be grateful for your honest feedback — it genuinely helps a ' +
      'small shop like ours.',
    '',
    'And if anything about your file isn\u2019t right — defective or ' +
      'corrupted, the wrong product, pages missing — tell us and we\u2019ll ' +
      'make it right. Downloads are final sale, but a defective, wrong, or ' +
      'incomplete file is always fixed or refunded. The full policy: ' +
      SITE_URL + '/legal/refunds/',
    '',
    'Thanks again for trusting us with this one.',
    '',
    '— King',
    'Form King · formkingpdf.com'
  );
  const text = textLines.join('\n');
  const htmlLinks = links
    .map(function (l) {
      return (
        '<p style="margin:0 0 14px"><strong>' + escHtml(l.name) + '</strong><br>' +
        '<a href="' + escHtml(l.url) + '" style="color:#8a6d00">' +
        'Download your file</a></p>'
      );
    })
    .join('\n');
  const html =
    '<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;' +
    'color:#1c1a15;line-height:1.55">' +
    '<h1 style="font-size:22px;margin:0 0 12px">Thank you for your order — truly.</h1>' +
    '<p>You just bought from a small shop, and we don\u2019t take that ' +
    'lightly. Your download is ready at the link below. It stays live, so ' +
    'you can come back to your file any time:</p>' +
    htmlLinks +
    '<p>One small, honest ask: if you accepted Google\u2019s survey prompt ' +
    'on the confirmation page, Google will email you a one-minute survey ' +
    'about this purchase in the next few days. If it lands in your inbox, ' +
    'we\u2019d be grateful for your honest feedback — it genuinely helps a ' +
    'small shop like ours.</p>' +
    '<p>And if anything about your file isn\u2019t right — defective or ' +
    'corrupted, the wrong product, pages missing — tell us and we\u2019ll ' +
    'make it right. Downloads are final sale, but a defective, wrong, or ' +
    'incomplete file is always fixed or refunded. The full policy: ' +
    '<a href="' + SITE_URL + '/legal/refunds/" style="color:#8a6d00">' +
    'formkingpdf.com/legal/refunds</a>.</p>' +
    '<p>Thanks again for trusting us with this one.</p>' +
    '<p style="margin-top:20px">— King<br>Form King · formkingpdf.com</p>' +
    '</div>';
  return { subject: subject, text: text, html: html };
}

const MAIL = {
  url: process.env.FK_MAIL_API_URL || '',
  key: process.env.FK_MAIL_API_KEY || '',
  from: process.env.FK_MAIL_FROM || '',
};
const MAIL_ENABLED = Boolean(MAIL.url && MAIL.key && MAIL.from);

async function sendThankYou(to, msg) {
  const r = await fetch(MAIL.url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + MAIL.key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: MAIL.from,
      to: to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    }),
  });
  const data = await r.json().catch(function () { return {}; });
  if (!r.ok) throw new Error('mail send -> ' + r.status);
  return data.id || data.message_id || 'ok';
}

// Best-effort post-purchase jobs. NEVER throws: the delivery response has
// already been earned by the verified payment and must not depend on these.
async function postPurchase(key, session, downloads, order) {
  try {
    // Thank-you email — exactly once per order, ever. (Cesar
    // 2026-12-21 11:03 PT: buyers get ONLY this email — no Stripe
    // receipt. The receipt_email hook that used to run here was
    // removed the same day; do not re-add it.)
    const meta = session.metadata || {};
    if (!order.email || meta.thankyou_status) return;
    const msg = composeThankYou(session, downloads);
    const record = {
      order_id: session.id,
      to: order.email,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      products: downloads.map(function (d) { return d.slug; }),
    };
    let marker = null;
    if (MAIL_ENABLED) {
      // Second idempotency layer: if a previous call already sent (its
      // outbox record says so) but the Stripe marker write failed, do not
      // send again — just retry the marker.
      let alreadySent = null;
      try {
        const prev = await getB2Signed('email-outbox/' + session.id + '.json');
        if (prev && prev.ok) {
          const prevRec = await prev.json().catch(function () { return null; });
          if (prevRec && prevRec.status === 'sent') {
            alreadySent = prevRec.provider_id || 'ok';
          }
        }
      } catch (e) { /* best-effort */ }
      if (alreadySent) {
        marker =
          'sent:' + Math.floor(Date.now() / 1000) + ':' + alreadySent;
        record.status = 'sent';
        record.provider_id = alreadySent;
      } else {
        try {
          const providerId = await sendThankYou(order.email, msg);
          marker = 'sent:' + Math.floor(Date.now() / 1000) + ':' + providerId;
          record.status = 'sent';
          record.provider_id = providerId;
        } catch (e) {
          console.error('[delivery] thank-you send failed: ' + e.message);
          record.status = 'send_failed';
        }
      }
    } else {
      record.status = 'queued_no_sender';
    }
    if (B2_ENABLED) {
      try {
        const bodyText = JSON.stringify(record, null, 2);
        const pr = await putB2Signed(
          'email-outbox/' + session.id + '.json',
          bodyText,
          'application/json'
        );
        if (!pr.ok) throw new Error('outbox PUT -> ' + pr.status);
        if (!marker && record.status === 'queued_no_sender') {
          marker = 'queued:' + Math.floor(Date.now() / 1000);
        }
      } catch (e) {
        console.error('[delivery] outbox write failed: ' + e.message);
      }
    }
    if (marker) {
      try {
        await stripePost(key, '/checkout/sessions/' + session.id, {
          metadata: { thankyou_status: marker },
        });
        console.log('[delivery] thankyou_status=' + marker + ' for ' + session.id);
      } catch (e) {
        console.error('[delivery] thankyou marker write failed: ' + e.message);
      }
    }
  } catch (e) {
    console.error('[delivery] postPurchase failed: ' + e.message);
  }
}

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
    // Merchant Center conversion tracking (2026-12-22): per-item prices
    // for the purchase event the /thanks/ pages fire from this verified
    // response. Resolution: the session's own line items first (actual
    // amounts paid -- price-id map, then product-name match for ad-hoc
    // price_data checkouts), catalog list price last; unresolved items
    // simply carry no price -- never an invented one.
    const priceBySlug = {};
    const priceByName = {};
    for (const li of items) {
      if (typeof li.amount_total !== 'number') continue;
      const unit = Math.round(li.amount_total / (li.quantity || 1)) / 100;
      const s = li.price && PRICE_TO_SLUG[li.price.id];
      if (s && priceBySlug[s] === undefined) priceBySlug[s] = unit;
      if (li.description && priceByName[li.description] === undefined) {
        priceByName[li.description] = unit;
      }
    }
    function priceForSlug(slug) {
      if (priceBySlug[slug] !== undefined) return priceBySlug[slug];
      const rec = PRODUCTS.products[slug];
      if (rec) {
        if (priceByName[rec.name] !== undefined) return priceByName[rec.name];
        if (typeof rec.price_cents === 'number') return rec.price_cents / 100;
      }
      return null;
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
      // Merchant Center conversion tracking (2026-12-22): the same
      // Stripe-verified PAID session, extended with the amounts the
      // /thanks/ pages need for the gtag purchase event. Built ONLY
      // here, from the verified session -- never from client input.
      amount_total: (session.amount_total || 0) / 100,
      currency: (session.currency || 'usd').toUpperCase(),
      items: downloads.map(function (d) {
        const item = { item_id: d.slug, item_name: d.name, quantity: 1 };
        const price = priceForSlug(d.slug);
        if (price !== null) item.price = price;
        return item;
      }),
    };
    // Post-purchase thank-you email (2026-12-21). Best-effort by
    // design: postPurchase swallows its own errors, so a mail
    // hiccup can never hold a paid buyer's downloads hostage.
    await postPurchase(key, session, downloads, order);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ downloads: downloads, order: order });
  } catch (e) {
    res.status(502).json({ error: 'Verification failed — please try again.' });
  }
};
