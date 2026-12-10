/* Polaris Acústica · App Store / Google Play edition: Pro is bought through the store */
(function () {
  if (!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform())) return;
  var PID = "mx.polarissoundlab.acustica.pro", R = window.__resona, product = null;
  var es = function () { return (document.documentElement.lang || "es").indexOf("es") === 0; };
  var T = function (a, b) { return es() ? a : b; };
  var css = document.createElement("style");
  css.textContent = "#fbPay,#fbPayCopy{display:none!important}.storeNote{opacity:.8}details.proact{display:none!important}";   /* store edition: Pro only through the store (no codes bought elsewhere) */
  document.head.appendChild(css);
  // hide the coffee line (tips go through the store rules) — keep suggestions
  document.querySelectorAll("#fbk p").forEach(function (p) { if (/caf[eé]|coffee/i.test(p.textContent)) p.style.display = "none"; });
  /* clock and battery always readable: dark icons on a light page, light icons on a dark one (Android 15+ draws the app under the bar) */
  function bars() {
    try {
      var m = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [255, 255, 255], l = (0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2]) / 255, style = l > 0.5 ? "LIGHT" : "DARK", P = Capacitor.Plugins || {};
      if (P.StatusBar) P.StatusBar.setStyle({ style: style }).catch(function () {});
      if (P.SystemBars) P.SystemBars.setStyle({ style: style }).catch(function () {});
    } catch (e) {}
  }
  bars(); setTimeout(bars, 600);
  new MutationObserver(bars).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
  try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { setTimeout(bars, 50); }); } catch (e) {}
  function askReview() {
    try { var at = +localStorage.getItem("psl_review_at") || 0; if (Date.now() - at < 120 * 864e5) return; localStorage.setItem("psl_review_at", String(Date.now())); } catch (e) {}
    try { Capacitor.nativePromise("InAppReview", "requestReview", {}).catch(function () {}); } catch (e) {}
  }
  // a finished PDF report is a good moment to ask for a store review (the store decides whether to show it)
  document.addEventListener("click", function (e) { var t = e.target && e.target.closest && e.target.closest("#proPdf"); if (t) setTimeout(askReview, 4000); }, true);
  function grant(save) {
    if (!R || !R.PRO) return;
    R.PRO.lic = { p: "pro", n: Capacitor.getPlatform() === "ios" ? "App Store" : "Google Play", d: new Date().toLocaleDateString() , store: true };
    if (save) try { localStorage.setItem("psl_store_pro", "1"); } catch (e) {}
    try { window.proRender && window.proRender(); window.update && window.update(); } catch (e) {}
  }
  function patchPanel() {
    var a = document.getElementById("proPay"); if (!a || a.dataset.native) return;
    if (a.tagName === "BUTTON") return;
    var box = a.parentNode, note = box.previousElementSibling;
    if (note && note.classList.contains("note") && /PayPal/i.test(note.textContent)) note.textContent = T("Pago único. Se compra en la tienda y queda en tu cuenta: si cambias de teléfono, pulsa Restaurar compras.", "One payment. Bought through the store and kept on your account: on a new phone, press Restore purchases.");
    var b = document.createElement("button"); b.className = a.className; b.type = "button"; b.dataset.native = "1";
    b.textContent = T("Obtener Pro", "Get Pro") + (product && product.pricing ? " · " + product.pricing.price : "");
    b.onclick = function () { var C = window.CdvPurchase, p = C && C.store.get(PID), o = p && p.getOffer(); if (o) o.order(); else alert(T("La tienda no respondió. Revisa tu conexión.", "The store didn't answer. Check your connection.")); };
    var r = document.createElement("button"); r.className = "btn"; r.type = "button"; r.textContent = T("Restaurar compras", "Restore purchases");
    r.onclick = function () { var C = window.CdvPurchase; if (C) C.store.restorePurchases(); };
    box.replaceChild(b, a); box.insertBefore(r, b.nextSibling);
    box.querySelectorAll("a[href*='paypal'],a[href^='mailto:']").forEach(function (x) { x.remove(); });
    var tag = document.querySelector("#pro h2 .tag"); if (tag && /MXN|USD|\$/.test(tag.textContent)) tag.textContent = product && product.pricing ? product.pricing.price : "Pro";
  }
  /* store edition: the web's licence price (149 MXN) and the word "licence" never show; the store's price does */
  function scrub() {
    var price = product && product.pricing ? product.pricing.price : "Pro";
    ["pro", "proBar", "recs", "shop"].forEach(function (id) {
      var el = document.getElementById(id); if (!el) return;
      var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        var t = n.nodeValue, u = t.replace(/149\s*MXN/g, price).replace(/la licencia/g, "Pro").replace(/the licen[cs]e/g, "Pro").replace(/activa la licencia/g, "activa Pro").replace(/licen[cs]e/gi, "Pro");
        if (u !== t) n.nodeValue = u;
      }
    });
  }
  var scrubbing = false;
  new MutationObserver(function () { if (scrubbing) return; scrubbing = true; try { scrub(); } finally { scrubbing = false; } }).observe(document.body, { childList: true, subtree: true, characterData: true });
  scrub();
  var pro = document.getElementById("pro");
  if (pro) new MutationObserver(patchPanel).observe(pro, { childList: true, subtree: true });
  patchPanel();
  try { if (localStorage.getItem("psl_store_pro") === "1") grant(false); } catch (e) {}
  document.addEventListener("deviceready", function () {
    var C = window.CdvPurchase; if (!C) return;
    var s = C.store, plat = Capacitor.getPlatform() === "ios" ? C.Platform.APPLE_APPSTORE : C.Platform.GOOGLE_PLAY;
    s.register([{ id: PID, type: C.ProductType.NON_CONSUMABLE, platform: plat }]);
    s.when().productUpdated(function (p) { if (p.id === PID) { product = p; var b = document.querySelector("#pro [data-native]"); if (b) b.textContent = T("Obtener Pro", "Get Pro") + " · " + p.pricing.price; } })
      .approved(function (t) { t.verify(); }).verified(function (r) { r.finish(); })
      .finished(function () { grant(true); setTimeout(askReview, 5000); })
      .receiptUpdated(function () { var p = s.get(PID, plat); if (p && p.owned) grant(true); });
    s.initialize([plat]);
  }, false);
})();
