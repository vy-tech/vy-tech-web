/*
 * play.vy.vision/check: plain-language green / amber / red lines about the Vy kiosk software on
 * this player, and a text summary to copy for support. Reads only the hub's public status
 * (GET /api/status, /api/experiences on the player itself); nothing is sent anywhere.
 */
(function () {
  "use strict";

  var P = window.VyPlay;
  var MIN_CHROMIUM = 87;          // the oldest player browser we've tested on

  var linesEl = document.getElementById("lines");
  var results = document.getElementById("results");

  function line(state, what, why) {
    return { state: state, what: what, why: why || "" };
  }

  function render(lines) {
    linesEl.textContent = "";
    lines.forEach(function (l) {
      var li = document.createElement("li");
      li.className = l.state;
      var dot = document.createElement("span"); dot.className = "dot";
      var text = document.createElement("span");
      var w = document.createElement("span"); w.className = "what"; w.textContent = l.what;
      var y = document.createElement("span"); y.className = "why"; y.textContent = l.why;
      text.appendChild(w); text.appendChild(y);
      li.appendChild(dot); li.appendChild(text);
      linesEl.appendChild(li);
    });
  }

  function browserLine() {
    var v = P.chromiumVersion();
    if (v === null) {
      return line("warn", "Browser: not Chromium-based",
                  "Vy is tested on Chromium and Chrome. " + navigator.userAgent);
    }
    if (v < MIN_CHROMIUM) {
      return line("bad", "Browser: Chromium " + v + " is too old",
                  "Vy needs Chromium " + MIN_CHROMIUM + " or later.");
    }
    return line("ok", "Browser: Chromium " + v, "Supported.");
  }

  function hubLines(status, exps) {
    var out = [];
    var hub = P.hubOrigin();
    if (!status.ok) {
      out.push(line("bad", "Vy software on this player: not answering",
                    "Looked for it at " + hub + " (" + status.error + "). Restart the player; if it " +
                    "still fails, contact " + P.SUPPORT + "."));
      return out;
    }
    var s = status.data;
    out.push(line("ok", "Vy software on this player: running",
                  "Found at " + hub + (s.environment ? " (" + s.environment + ")" : "") + "."));

    // The camera the display uses.
    var camId = s.shell && s.shell.camera;
    var cams = s.cameras || [];
    var cam = null;
    for (var i = 0; i < cams.length; i++) if (cams[i].id === camId) cam = cams[i];
    if (!cams.length) {
      out.push(line("bad", "Camera: none set up", "The kiosk has no camera configured."));
    } else if (!cam || !cam.ready) {
      out.push(line("bad", "Camera: not producing video",
                    "Camera “" + (cam ? cam.name || cam.id : camId) + "” isn't ready. Check that it's plugged in."));
    } else {
      out.push(line("ok", "Camera: producing video", "Camera “" + (cam.name || cam.id) + "”."));
    }

    // People detection (VES).
    var v = s.ves || {};
    var fps = cam && cam.fps != null ? cam.fps : null;
    if (v.state === "live" && v.connected) {
      out.push(line(fps != null && fps < 5 ? "warn" : "ok", "People detection: running",
                    fps != null ? fps + " frames a second" + (fps < 5 ? " (slow: experiences may lag)" : "") + "."
                                : "Running."));
    } else if (v.state === "paused") {
      out.push(line("warn", "People detection: paused",
                    "It starts when an experience is on screen. Normal while this page is open instead."));
    } else if (v.state === "failed") {
      out.push(line("bad", "People detection: failed", "It stopped after repeated errors. Restart the player."));
    } else if (v.state === "external" && v.connected) {
      out.push(line("ok", "People detection: running", fps != null ? fps + " frames a second." : "Running."));
    } else {
      out.push(line("warn", "People detection: " + (v.state || "unknown"),
                    "Not running yet. It may still be starting."));
    }

    // The experiences installed, and the one in the address if there is one.
    if (exps.ok) {
      var ids = (exps.data.experiences || []).map(function (e) { return e.id; });
      var want = P.experienceId();
      if (want && ids.indexOf(want) < 0) {
        out.push(line("bad", "Experience “" + want + "”: not on this kiosk",
                      "Installed: " + (ids.join(", ") || "none") + "."));
      } else {
        out.push(line(ids.length ? "ok" : "bad", "Experiences: " + ids.length + " installed",
                      ids.join(", ") || "None installed."));
      }
    }

    // What the display did last time it loaded.
    var st = s.shell && s.shell.startup;
    if (st && st.marks) {
      var m = st.marks;
      var parts = [];
      if (m.bundle_ready != null) parts.push("ready in " + (m.bundle_ready / 1000).toFixed(1) + " s");
      if (m.cameras_live != null) parts.push("detection live in " + (m.cameras_live / 1000).toFixed(1) + " s");
      out.push(line("ok", "Last time Vy was on screen: " + (st.experience || "?"),
                    parts.join(", ") + "."));
    }
    return out;
  }

  function summary(lines, status) {
    var s = status.ok ? status.data : null;
    var text = [
      "Vy kiosk check, " + new Date().toISOString(),
      "Page: " + location.href,
      "Browser: " + navigator.userAgent,
      "Screen: " + screen.width + "x" + screen.height + ", window " + innerWidth + "x" + innerHeight,
      "",
    ];
    lines.forEach(function (l) {
      text.push((l.state === "ok" ? "[ok]  " : l.state === "warn" ? "[!]   " : "[FAIL]") + " " + l.what +
                (l.why ? " — " + l.why : ""));
    });
    if (s) {
      // The status fields support needs, nothing about the people in front of the kiosk.
      text.push("", "Status: " + JSON.stringify({
        environment: s.environment, sdk_version: s.sdk_version, ves: s.ves, mediamtx: s.mediamtx,
        cameras: (s.cameras || []).map(function (c) {
          return { id: c.id, kind: c.kind, ready: c.ready, fps: c.fps, latency_ms: c.latency_ms };
        }),
        shell: s.shell ? { experience: s.shell.experience, pinned: s.shell.pinned, clients: s.shell.clients,
                           phase: s.shell.phase, startup: s.shell.startup } : null,
        tunnel: s.tunnel,
      }));
    }
    return text.join("\n");
  }

  function run() {
    render([line("", "Checking…")]);
    Promise.all([P.hubGet("/api/status", 4000), P.hubGet("/api/experiences", 4000)]).then(function (r) {
      var lines = [browserLine()].concat(hubLines(r[0], r[1]));
      render(lines);
      results.value = summary(lines, r[0]);
    });
  }

  document.getElementById("again").addEventListener("click", run);
  document.getElementById("copy").addEventListener("click", function () {
    var done = function () {
      var c = document.getElementById("copied");
      c.classList.remove("hidden");
      setTimeout(function () { c.classList.add("hidden"); }, 2000);
    };
    var fallback = function () { results.select(); try { document.execCommand("copy"); done(); } catch (_) {} };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(results.value).then(done, fallback);
    } else {
      fallback();
    }
  });
  run();
})();
