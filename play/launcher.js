/*
 * The launcher: https://play.vy.vision/ and https://play.vy.vision/<experience>.
 *
 * A site's player shows this page as a piece of content. It looks for the Vy kiosk software on
 * the same player (GET http://localhost:8090/api/status) and, once that answers, frames its
 * shell, passing the experience on as ?experience=<id>. From then on nothing goes through
 * vy.vision: not the shell, the experiences or the video.
 *
 * It never shows a browser error page:
 *   - starting (the first few seconds): a quiet "Starting…";
 *   - the software doesn't answer: what's wrong, what to try and who to contact, in plain
 *     words, and it keeps checking;
 *   - it answers: the shell, checked again every few seconds; if it stops answering, the
 *     message comes back, and the shell is framed again once it returns.
 * The shell itself explains an experience this kiosk doesn't have.
 */
(function () {
  "use strict";

  var P = window.VyPlay;
  var CHECK_DOWN_MS = 3000;       // how often to look while it isn't answering
  var CHECK_UP_MS = 10000;        // how often to make sure it still is
  var MISSES_BEFORE_DOWN = 2;     // a shell that is up survives one missed check
  var QUIET_MS = 4000;            // "Starting…" for this long before saying something is wrong

  var frame = document.getElementById("hub-frame");
  var notice = document.getElementById("notice");
  var title = document.getElementById("notice-title");
  var what = document.getElementById("notice-what");
  var tryIt = document.getElementById("notice-try");
  var detail = document.getElementById("notice-detail");

  var exp = P.experienceId();
  var hub = P.hubOrigin();
  var started = Date.now();
  var up = false;
  var misses = 0;
  var downSince = null;

  function shellUrl() {
    var q = [];
    if (exp) q.push("experience=" + encodeURIComponent(exp));
    if (P.qs.has("debug")) q.push("debug");
    return hub + "/" + (q.length ? "?" + q.join("&") : "");
  }

  function showShell() {
    frame.src = shellUrl();
    frame.classList.remove("hidden");
    notice.classList.add("hidden");
  }

  function showStarting() {
    notice.className = "notice starting";
    title.textContent = "Starting…";
  }

  function showDown(error) {
    // Unload the shell: a dead frame would show the browser's own error page.
    if (!frame.classList.contains("hidden")) {
      frame.classList.add("hidden");
      frame.removeAttribute("src");
    }
    notice.className = "notice";
    title.textContent = "This screen's interactive experience isn't running right now";
    what.textContent = "The Vy software on this player isn't answering. It may still be starting up.";
    tryIt.textContent = "If this message stays for more than a few minutes, restart the player. " +
                        "If that doesn't help, contact " + P.SUPPORT + ".";
    var mins = downSince ? Math.floor((Date.now() - downSince) / 60000) : 0;
    detail.textContent = "Looking for " + hub + " (" + error + ")" +
                         (mins >= 1 ? ", not answering for " + mins + " min" : "") +
                         ". Details: play.vy.vision/check";
  }

  function check() {
    P.hubGet("/api/status", 3000).then(function (r) {
      var answered = r.ok && r.data && r.data.type === "state";
      if (answered) {
        misses = 0;
        downSince = null;
        if (!up) { up = true; showShell(); }
      } else {
        misses += 1;
        if (downSince === null) downSince = Date.now();
        var error = r.ok ? "an unexpected answer" : r.error;
        if (up && misses >= MISSES_BEFORE_DOWN) up = false;
        if (!up) {
          if (Date.now() - started < QUIET_MS) showStarting();
          else showDown(error);
        }
      }
      setTimeout(check, up ? CHECK_UP_MS : CHECK_DOWN_MS);
    });
  }

  check();
  // A first miss shows "Starting…"; say what's wrong once the quiet period is over even if the
  // next check hasn't come back yet.
  setTimeout(function () { if (!up && downSince !== null) showDown("not answering"); }, QUIET_MS + 50);
})();
