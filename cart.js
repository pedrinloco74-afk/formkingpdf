(function () {
  /* Cart catalog (nav remake, 2026-12-19): the catalog JSON moved OUT
     of every page's HTML into the cacheable static cart-catalog.json
     (written by build_site.py next to cart.js). Same data, same shape —
     cart.js fetches it once and re-renders when it lands. */
  var CATALOG = {};
  function catalogUrl() {
    var s = document.querySelector('script[src$="cart.js"]');
    if (s) return s.getAttribute('src').replace(/cart\.js(\?.*)?$/, 'cart-catalog.json');
    return '/cart-catalog.json';
  }
  var KEY = 'fk_cart_v1';
  var MAXQ = 10;

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '{}');
      var out = {};
      Object.keys(raw).forEach(function (slug) {
        var q = parseInt(raw[slug], 10);
        if (CATALOG[slug] && q > 0) out[slug] = Math.min(q, MAXQ);
      });
      return out;
    } catch (e) { return {}; }
  }
  function save(cart) {
    try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {}
  }
  function money(x) { return '$' + Number(x).toFixed(2); }
  function count(cart) {
    return Object.keys(cart).reduce(function (n, s) { return n + cart[s]; }, 0);
  }
  function total(cart) {
    return Object.keys(cart).reduce(function (sum, s) {
      return sum + (CATALOG[s] ? CATALOG[s].price * cart[s] : 0);
    }, 0);
  }

  var cart = load();
  var drawer = document.querySelector('[data-cart-drawer]');
  var overlay = document.querySelector('[data-cart-overlay]');

  function render() {
    var n = count(cart);
    document.querySelectorAll('[data-cart-count]').forEach(function (el) {
      el.textContent = n;
      el.hidden = n === 0;
    });
    if (!drawer) return;
    var itemsEl = drawer.querySelector('[data-cart-items]');
    var emptyEl = drawer.querySelector('[data-cart-empty]');
    var footEl = drawer.querySelector('[data-cart-foot]');
    var slugs = Object.keys(cart);
    itemsEl.innerHTML = '';
    slugs.forEach(function (slug) {
      var item = CATALOG[slug];
      if (!item) return;
      var row = document.createElement('div');
      row.className = 'cart-item';
      row.innerHTML =
        '<div class="cart-item-info"><p class="cart-item-name"></p>' +
        '<p class="cart-item-price"></p></div>' +
        '<div class="cart-qty">' +
        '<button type="button" data-cart-dec aria-label="One less">&minus;</button>' +
        '<span></span>' +
        '<button type="button" data-cart-inc aria-label="One more">+</button>' +
        '</div>' +
        '<button type="button" class="cart-remove" data-cart-remove>Remove</button>';
      row.querySelector('.cart-item-name').textContent = item.name;
      row.querySelector('.cart-item-price').textContent =
        money(item.price) + (cart[slug] > 1 ? ' × ' + cart[slug] : '');
      row.querySelector('.cart-qty span').textContent = cart[slug];
      row.querySelector('[data-cart-dec]').addEventListener('click', function () { setQty(slug, cart[slug] - 1); });
      row.querySelector('[data-cart-inc]').addEventListener('click', function () { setQty(slug, cart[slug] + 1); });
      row.querySelector('[data-cart-remove]').addEventListener('click', function () { setQty(slug, 0); });
      itemsEl.appendChild(row);
    });
    emptyEl.hidden = slugs.length > 0;
    footEl.hidden = slugs.length === 0;
    drawer.querySelector('[data-cart-total]').textContent = money(total(cart));
  }

  function setQty(slug, q) {
    if (q <= 0) delete cart[slug];
    else cart[slug] = Math.min(q, MAXQ);
    save(cart);
    render();
  }

  function openCart() {
    if (!drawer) return;
    drawer.hidden = false;
    overlay.hidden = false;
    document.body.classList.add('cart-open');
  }
  function closeCart() {
    if (!drawer) return;
    drawer.hidden = true;
    overlay.hidden = true;
    document.body.classList.remove('cart-open');
  }

  document.querySelectorAll('[data-cart-open]').forEach(function (el) {
    el.addEventListener('click', openCart);
  });
  if (drawer) {
    drawer.querySelector('[data-cart-close]').addEventListener('click', closeCart);
    overlay.addEventListener('click', closeCart);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeCart();
    });
    var msg = drawer.querySelector('[data-cart-msg]');
    drawer.querySelector('[data-cart-checkout]').addEventListener('click', function () {
      var items = Object.keys(cart).map(function (slug) {
        return { slug: slug, quantity: cart[slug] };
      });
      if (!items.length) return;
      var btn = this;
      btn.disabled = true;
      msg.textContent = 'Taking you to secure checkout…';
      fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: items })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          return { ok: r.ok, data: data };
        });
      }).then(function (res) {
        if (res.ok && res.data.url) {
          window.location.href = res.data.url;
          return;
        }
        btn.disabled = false;
        msg.textContent = (res.data && res.data.error) ||
          'Checkout is not available yet — please use the gold Buy buttons for now.';
      }).catch(function () {
        btn.disabled = false;
        msg.textContent = 'Checkout is not available yet — please use the gold Buy buttons for now.';
      });
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-add-cart]') : null;
    if (!t) return;
    var slug = t.getAttribute('data-add-cart');
    if (!CATALOG[slug]) return;
    cart[slug] = Math.min((cart[slug] || 0) + 1, MAXQ);
    save(cart);
    render();
    openCart();
  });

  // Catalog-only Buy Now (2026-12-18): no Payment Link exists — go straight
  // to /api/checkout with just this item; on any failure, fall back to
  // adding it to the cart and opening the drawer.
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-buy-now]') : null;
    if (!t) return;
    var slug = t.getAttribute('data-buy-now');
    if (!CATALOG[slug]) return;
    t.disabled = true;
    fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ slug: slug, quantity: 1 }] })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        return { ok: r.ok, data: data };
      });
    }).then(function (res) {
      if (res.ok && res.data.url) {
        window.location.href = res.data.url;
        return;
      }
      t.disabled = false;
      cart[slug] = Math.min((cart[slug] || 0) + 1, MAXQ);
      save(cart);
      render();
      openCart();
    }).catch(function () {
      t.disabled = false;
      cart[slug] = Math.min((cart[slug] || 0) + 1, MAXQ);
      save(cart);
      render();
      openCart();
    });
  });

  render();

  if (window.fetch) {
    fetch(catalogUrl()).then(function (r) { return r.json(); })
      .then(function (data) {
        if (data && typeof data === 'object') {
          CATALOG = data;
          cart = load();
          render();
        }
      }).catch(function () {});
  }

  /* Delivery pages (/thanks/ and /thanks/<slug>/): verify the paid session
     with /api/delivery and render the download buttons it releases. A slug
     page (data-delivery-slug) shows ONLY that item, and only if the verified
     session actually paid for it — the page itself contains no URLs. */
  var deliveryEl = document.querySelector('[data-delivery]');
  if (deliveryEl) {
    var sid = new URLSearchParams(location.search).get('session_id');
    var onlySlug = deliveryEl.getAttribute('data-delivery-slug');
    var listEl = deliveryEl.querySelector('[data-delivery-list]');
    var statusEl = deliveryEl.querySelector('[data-delivery-status]');
    if (!sid) {
      statusEl.textContent = 'No checkout session was found in this link. If you just paid, ' +
        'reply to your Stripe receipt email and we will send your files right away.';
    } else {
      if (!onlySlug) {
        try { localStorage.removeItem(KEY); } catch (e) {}
        document.querySelectorAll('[data-cart-count]').forEach(function (el) {
          el.textContent = '0'; el.hidden = true;
        });
      }
      fetch('/api/delivery?session_id=' + encodeURIComponent(sid))
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (data) {
          var downloads = (data.downloads || []).filter(function (d) {
            return !onlySlug || d.slug === onlySlug;
          });
          if (!downloads.length) {
            statusEl.textContent = onlySlug
              ? 'This payment does not cover this item. If you bought it, reply to your ' +
                'Stripe receipt email and we will send your file right away.'
              : 'We could not verify this payment yet. If your payment ' +
                'cleared, reply to your Stripe receipt email and we will send your files right away.';
            return;
          }
          statusEl.textContent = 'Payment confirmed — your file is ready:';
          downloads.forEach(function (d) {
            var p = document.createElement('p');
            var a = document.createElement('a');
            a.className = 'buy';
            a.href = d.url;
            a.setAttribute('download', '');
            a.textContent = 'Download ' + d.name;
            p.appendChild(a);
            listEl.appendChild(p);
          });
          /* Google Customer Reviews opt-in (enrolled 2026-12-21): render
             ONLY here — after /api/delivery has verified the PAID session
             with Stripe — and ONLY with the order fields that verified
             response carries (server-side values, never URL parameters).
             platform.js loads on demand, so no other page, and no
             unverified visit, ever loads or renders it. */
          if (data.order && data.order.email && data.order.delivery_country) {
            window.renderOptIn = function () {
              window.gapi.load('surveyoptin', function () {
                window.gapi.surveyoptin.render({
                  'merchant_id': 5938370960,
                  'order_id': data.order.order_id,
                  'email': data.order.email,
                  'delivery_country': data.order.delivery_country,
                  'estimated_delivery_date': data.order.estimated_delivery_date
                });
              });
            };
            var gcrScript = document.createElement('script');
            gcrScript.src = 'https://apis.google.com/js/platform.js?onload=renderOptIn';
            gcrScript.async = true;
            gcrScript.defer = true;
            document.head.appendChild(gcrScript);
          }
        })
        .catch(function () {
          statusEl.textContent = 'We could not verify this payment yet. If your payment ' +
            'cleared, reply to your Stripe receipt email and we will send your files right away.';
        });
    }
  }
})();
