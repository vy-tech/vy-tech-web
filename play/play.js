/*
 * Shared by the play.vy.vision pages (/, /<experience>, /check, /guide). Plain script, no build
 * and no modules: these pages run in kiosk players' own browsers, some on Chromium 87.
 *
 * The pages talk to the Vy kiosk software (the hub) on the player itself, never through
 * vy.vision: http://localhost:8090 by default. `?hub=` may name another port, or 127.0.0.1, for
 * testing, but only on this machine, so a link can never make the page frame someone else's
 * server. The site's Content-Security-Policy (firebase.json) holds the same line.
 */
(function () {
  "use strict";

  var DEFAULT_HUB = "http://localhost:8090";
  var LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;
  var EXPERIENCE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
  var PAGES = ["check", "guide", "index.html", "check.html", "guide.html"];

  // Who someone at a kiosk that isn't working should contact. The one place to change it.
  var SUPPORT = "Vy support (support@vy.vision)";

  var qs = new URLSearchParams(location.search);

  function hubOrigin() {
    var h = (qs.get("hub") || "").replace(/\/+$/, "");
    return LOOPBACK.test(h) ? h : DEFAULT_HUB;
  }

  /** The experience in the address: /<id>, or ?experience=<id>. Null when none. */
  function experienceId() {
    var m = location.pathname.match(/^\/([^/]+)\/?$/);
    var id = m ? decodeURIComponent(m[1]) : qs.get("experience");
    if (!id || PAGES.indexOf(id) >= 0) return null;
    return EXPERIENCE_ID.test(id) ? id : null;
  }

  /** GET a hub API path as JSON, giving up after `ms`. Resolves to {ok, data} or {ok, error}. */
  function hubGet(path, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 3000);
    return fetch(hubOrigin() + path, { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (data) { clearTimeout(timer); return { ok: true, data: data }; },
            function (e) {
              clearTimeout(timer);
              return { ok: false, error: e && e.name === "AbortError" ? "no answer within " + (ms || 3000) / 1000 + " s"
                                                                       : String((e && e.message) || e) };
            });
  }

  /** The browser's Chromium major version, or null for another browser. */
  function chromiumVersion() {
    var m = navigator.userAgent.match(/(?:Chrome|Chromium)\/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  // Any page's <span id="support"> names the support contact.
  var support = document.getElementById("support");
  if (support) support.textContent = SUPPORT;

  window.VyPlay = {
    hubOrigin: hubOrigin, experienceId: experienceId, hubGet: hubGet,
    chromiumVersion: chromiumVersion, SUPPORT: SUPPORT, qs: qs,
  };
})();
