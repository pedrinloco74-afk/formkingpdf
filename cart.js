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
  /* Buyer country (Google Customer Reviews fix, 2026-12-21): the drawer
     asks the buyer to pick their country before checkout; the pick is
     posted to /api/checkout, which binds it to the Stripe session as
     metadata. /api/delivery then returns it as the order's
     delivery_country when Stripe itself collected no country (a $0
     order has no card and no address, so without this the GCR opt-in
     could never render for discounted orders). */
  var CKEY = 'fk_country_v1';
  var COUNTRIES = [["US", "United States"], ["AF", "Afghanistan"], ["AL", "Albania"], ["DZ", "Algeria"], ["AS", "American Samoa"], ["AD", "Andorra"], ["AO", "Angola"], ["AI", "Anguilla"], ["AQ", "Antarctica"], ["AG", "Antigua and Barbuda"], ["AR", "Argentina"], ["AM", "Armenia"], ["AW", "Aruba"], ["AU", "Australia"], ["AT", "Austria"], ["AZ", "Azerbaijan"], ["BS", "Bahamas"], ["BH", "Bahrain"], ["BD", "Bangladesh"], ["BB", "Barbados"], ["BY", "Belarus"], ["BE", "Belgium"], ["BZ", "Belize"], ["BJ", "Benin"], ["BM", "Bermuda"], ["BT", "Bhutan"], ["BO", "Bolivia"], ["BQ", "Bonaire, Sint Eustatius and Saba"], ["BA", "Bosnia and Herzegovina"], ["BW", "Botswana"], ["BV", "Bouvet Island"], ["BR", "Brazil"], ["IO", "British Indian Ocean Territory"], ["BN", "Brunei Darussalam"], ["BG", "Bulgaria"], ["BF", "Burkina Faso"], ["BI", "Burundi"], ["CV", "Cabo Verde"], ["KH", "Cambodia"], ["CM", "Cameroon"], ["CA", "Canada"], ["KY", "Cayman Islands"], ["CF", "Central African Republic"], ["TD", "Chad"], ["CL", "Chile"], ["CN", "China"], ["CX", "Christmas Island"], ["CC", "Cocos (Keeling) Islands"], ["CO", "Colombia"], ["KM", "Comoros"], ["CG", "Congo"], ["CD", "Congo, The Democratic Republic of the"], ["CK", "Cook Islands"], ["CR", "Costa Rica"], ["HR", "Croatia"], ["CU", "Cuba"], ["CW", "Curaçao"], ["CY", "Cyprus"], ["CZ", "Czechia"], ["CI", "Côte d'Ivoire"], ["DK", "Denmark"], ["DJ", "Djibouti"], ["DM", "Dominica"], ["DO", "Dominican Republic"], ["EC", "Ecuador"], ["EG", "Egypt"], ["SV", "El Salvador"], ["GQ", "Equatorial Guinea"], ["ER", "Eritrea"], ["EE", "Estonia"], ["SZ", "Eswatini"], ["ET", "Ethiopia"], ["FK", "Falkland Islands (Malvinas)"], ["FO", "Faroe Islands"], ["FJ", "Fiji"], ["FI", "Finland"], ["FR", "France"], ["GF", "French Guiana"], ["PF", "French Polynesia"], ["TF", "French Southern Territories"], ["GA", "Gabon"], ["GM", "Gambia"], ["GE", "Georgia"], ["DE", "Germany"], ["GH", "Ghana"], ["GI", "Gibraltar"], ["GR", "Greece"], ["GL", "Greenland"], ["GD", "Grenada"], ["GP", "Guadeloupe"], ["GU", "Guam"], ["GT", "Guatemala"], ["GG", "Guernsey"], ["GN", "Guinea"], ["GW", "Guinea-Bissau"], ["GY", "Guyana"], ["HT", "Haiti"], ["HM", "Heard Island and McDonald Islands"], ["VA", "Holy See (Vatican City State)"], ["HN", "Honduras"], ["HK", "Hong Kong"], ["HU", "Hungary"], ["IS", "Iceland"], ["IN", "India"], ["ID", "Indonesia"], ["IR", "Iran"], ["IQ", "Iraq"], ["IE", "Ireland"], ["IM", "Isle of Man"], ["IL", "Israel"], ["IT", "Italy"], ["JM", "Jamaica"], ["JP", "Japan"], ["JE", "Jersey"], ["JO", "Jordan"], ["KZ", "Kazakhstan"], ["KE", "Kenya"], ["KI", "Kiribati"], ["KW", "Kuwait"], ["KG", "Kyrgyzstan"], ["LA", "Laos"], ["LV", "Latvia"], ["LB", "Lebanon"], ["LS", "Lesotho"], ["LR", "Liberia"], ["LY", "Libya"], ["LI", "Liechtenstein"], ["LT", "Lithuania"], ["LU", "Luxembourg"], ["MO", "Macao"], ["MG", "Madagascar"], ["MW", "Malawi"], ["MY", "Malaysia"], ["MV", "Maldives"], ["ML", "Mali"], ["MT", "Malta"], ["MH", "Marshall Islands"], ["MQ", "Martinique"], ["MR", "Mauritania"], ["MU", "Mauritius"], ["YT", "Mayotte"], ["MX", "Mexico"], ["FM", "Micronesia, Federated States of"], ["MD", "Moldova"], ["MC", "Monaco"], ["MN", "Mongolia"], ["ME", "Montenegro"], ["MS", "Montserrat"], ["MA", "Morocco"], ["MZ", "Mozambique"], ["MM", "Myanmar"], ["NA", "Namibia"], ["NR", "Nauru"], ["NP", "Nepal"], ["NL", "Netherlands"], ["NC", "New Caledonia"], ["NZ", "New Zealand"], ["NI", "Nicaragua"], ["NE", "Niger"], ["NG", "Nigeria"], ["NU", "Niue"], ["NF", "Norfolk Island"], ["KP", "North Korea"], ["MK", "North Macedonia"], ["MP", "Northern Mariana Islands"], ["NO", "Norway"], ["OM", "Oman"], ["PK", "Pakistan"], ["PW", "Palau"], ["PS", "Palestine, State of"], ["PA", "Panama"], ["PG", "Papua New Guinea"], ["PY", "Paraguay"], ["PE", "Peru"], ["PH", "Philippines"], ["PN", "Pitcairn"], ["PL", "Poland"], ["PT", "Portugal"], ["PR", "Puerto Rico"], ["QA", "Qatar"], ["RO", "Romania"], ["RU", "Russian Federation"], ["RW", "Rwanda"], ["RE", "Réunion"], ["BL", "Saint Barthélemy"], ["SH", "Saint Helena, Ascension and Tristan da Cunha"], ["KN", "Saint Kitts and Nevis"], ["LC", "Saint Lucia"], ["MF", "Saint Martin (French part)"], ["PM", "Saint Pierre and Miquelon"], ["VC", "Saint Vincent and the Grenadines"], ["WS", "Samoa"], ["SM", "San Marino"], ["ST", "Sao Tome and Principe"], ["SA", "Saudi Arabia"], ["SN", "Senegal"], ["RS", "Serbia"], ["SC", "Seychelles"], ["SL", "Sierra Leone"], ["SG", "Singapore"], ["SX", "Sint Maarten (Dutch part)"], ["SK", "Slovakia"], ["SI", "Slovenia"], ["SB", "Solomon Islands"], ["SO", "Somalia"], ["ZA", "South Africa"], ["GS", "South Georgia and the South Sandwich Islands"], ["KR", "South Korea"], ["SS", "South Sudan"], ["ES", "Spain"], ["LK", "Sri Lanka"], ["SD", "Sudan"], ["SR", "Suriname"], ["SJ", "Svalbard and Jan Mayen"], ["SE", "Sweden"], ["CH", "Switzerland"], ["SY", "Syria"], ["TW", "Taiwan"], ["TJ", "Tajikistan"], ["TZ", "Tanzania"], ["TH", "Thailand"], ["TL", "Timor-Leste"], ["TG", "Togo"], ["TK", "Tokelau"], ["TO", "Tonga"], ["TT", "Trinidad and Tobago"], ["TN", "Tunisia"], ["TM", "Turkmenistan"], ["TC", "Turks and Caicos Islands"], ["TV", "Tuvalu"], ["TR", "Türkiye"], ["UG", "Uganda"], ["UA", "Ukraine"], ["AE", "United Arab Emirates"], ["GB", "United Kingdom"], ["UM", "United States Minor Outlying Islands"], ["UY", "Uruguay"], ["UZ", "Uzbekistan"], ["VU", "Vanuatu"], ["VE", "Venezuela"], ["VN", "Vietnam"], ["VG", "Virgin Islands, British"], ["VI", "Virgin Islands, U.S."], ["WF", "Wallis and Futuna"], ["EH", "Western Sahara"], ["YE", "Yemen"], ["ZM", "Zambia"], ["ZW", "Zimbabwe"], ["AX", "Åland Islands"]];
  function buyerCountry() {
    try {
      var c = localStorage.getItem(CKEY);
      if (c && /^[A-Z]{2}$/.test(c)) return c;
    } catch (e) {}
    return 'US';
  }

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
    var countrySel = drawer.querySelector('[data-cart-country]');
    if (countrySel) {
      COUNTRIES.forEach(function (pair) {
        var opt = document.createElement('option');
        opt.value = pair[0];
        opt.textContent = pair[1];
        countrySel.appendChild(opt);
      });
      countrySel.value = buyerCountry();
      countrySel.addEventListener('change', function () {
        try { localStorage.setItem(CKEY, countrySel.value); } catch (e) {}
      });
    }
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
        body: JSON.stringify({ items: items, country: buyerCountry() })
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
      body: JSON.stringify({ items: [{ slug: slug, quantity: 1 }], country: buyerCountry() })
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
        'reply to your Form King order email and we will send your files right away.';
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
                'Form King order email and we will send your file right away.'
              : 'We could not verify this payment yet. If your payment ' +
                'cleared, reply to your Form King order email and we will send your files right away.';
            return;
          }
          statusEl.textContent = 'Payment confirmed — your file is ready:';
          var reviewEl = deliveryEl.querySelector('[data-review-note]');
          if (reviewEl) reviewEl.hidden = false;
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
          /* Merchant Center conversion tracking (2026-12-22): fire the
             gtag purchase event ONLY here -- after /api/delivery has
             verified the PAID session with Stripe -- using ONLY the
             verified order fields in this response (never URL params).
             Once per session: sessionStorage guard; Google also dedupes
             by transaction_id. */
          if (data.order && data.order.order_id &&
              typeof data.order.amount_total === 'number' &&
              typeof window.gtag === 'function') {
            var fkKey = 'fk_purchase_fired:' + data.order.order_id;
            var fkFired = false;
            try { fkFired = sessionStorage.getItem(fkKey) === '1'; } catch (e) {}
            if (!fkFired) {
              window.gtag('event', 'purchase', {
                transaction_id: data.order.order_id,
                value: data.order.amount_total,
                currency: data.order.currency || 'USD',
                items: (data.order.items || []).map(function (it) {
                  var o = { item_id: it.item_id, item_name: it.item_name, quantity: 1 };
                  if (typeof it.price === 'number') o.price = it.price;
                  return o;
                })
              });
              /* Pinterest conversion tracking (2026-12-24): fire the
                 Pinterest checkout event ONLY here -- in the same
                 Stripe-verified PAID-session block as the gtag purchase
                 event above, using ONLY the verified order fields in
                 this response (never URL params). Shares the gtag
                 block's once-per-session guard. The pintrk base tag
                 loads in <head> on every page; if it is unavailable
                 this silently skips, mirroring the gtag guard. */
              if (typeof window.pintrk === 'function') {
                window.pintrk('track', 'checkout', {
                  event_id: data.order.order_id,
                  value: data.order.amount_total,
                  order_quantity: (data.order.items || []).length || 1,
                  currency: data.order.currency || 'USD'
                });
              }
              try { sessionStorage.setItem(fkKey, '1'); } catch (e) {}
            }
          }
        })
        .catch(function () {
          statusEl.textContent = 'We could not verify this payment yet. If your payment ' +
            'cleared, reply to your Form King order email and we will send your files right away.';
        });
    }
  }
})();
