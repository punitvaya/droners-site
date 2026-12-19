// Droners scroll effects: FPV hero with goggles HUD, scroll-to-fly video, 3D flight scene loader, drone flight path, fly-in reveals.
// No libraries. Respects prefers-reduced-motion and Data Saver (both get a still, lighter page).
(function () {
  "use strict";
  var doc = document.documentElement;
  var conn = navigator.connection || {};
  if (conn.saveData) doc.classList.add("rm");
  var reduce = doc.classList.contains("rm");
  var fine = !!(window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches);
  var hasIO = "IntersectionObserver" in window;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pad(n, w) { n = String(Math.max(0, Math.round(n))); while (n.length < w) n = "0" + n; return n; }

  // One requestAnimationFrame per scroll or resize, shared by every effect.
  var tasks = [], queued = false;
  function frame() { queued = false; for (var i = 0; i < tasks.length; i++) tasks[i](); }
  function request() { if (!queued) { queued = true; requestAnimationFrame(frame); } }
  addEventListener("scroll", request, { passive: true });
  addEventListener("resize", request);
  function pageProgress() { var max = doc.scrollHeight - innerHeight; return max > 0 ? clamp(scrollY / max, 0, 1) : 0; }

  // ---------------------------------------------------------------- nav progress line
  var navBar = document.querySelector(".navprog i");
  if (navBar) tasks.push(function () { navBar.style.transform = "scaleX(" + pageProgress() + ")"; });

  // ---------------------------------------------------------------- hero: push-in + HUD
  var hero = document.querySelector("[data-fpv]");
  if (hero) {
    var bg = hero.querySelector(".fpv-bg"), copy = hero.querySelector(".fpv-copy"), hud = {};
    Array.prototype.forEach.call(hero.querySelectorAll("[data-hud]"), function (el) { hud[el.getAttribute("data-hud")] = el; });
    if (reduce) { bg.removeAttribute("autoplay"); bg.pause(); }
    var heroP = 0, lastY = scrollY, burst = 0, born = Date.now();
    tasks.push(function () {
      var y = scrollY;
      heroP = clamp(y / (hero.offsetHeight || 1), 0, 1);
      burst = Math.min(160, burst + Math.abs(y - lastY) * 0.6);
      lastY = y;
      if (reduce || heroP >= 1) return;
      // The camera pushes forward and banks as you scroll away, like the drone flying into the page.
      bg.style.transform = "scale(" + (1 + heroP * 0.22).toFixed(4) + ") rotate(" + (-heroP * 2.5).toFixed(3) + "deg)";
      copy.style.transform = "translate3d(0," + (-heroP * 70).toFixed(1) + "px,0)";
      copy.style.opacity = clamp(1 - heroP * 1.3, 0, 1).toFixed(3);
    });
    if (!reduce) {
      var heroOn = true;
      if (hasIO) new IntersectionObserver(function (en) { heroOn = en[0].isIntersecting; }).observe(hero);
      setInterval(function () {
        if (!heroOn) return;
        var t = (Date.now() - born) / 1000;
        burst *= 0.82;
        if (hud.time) hud.time.textContent = pad(Math.floor(t / 60), 2) + ":" + pad(Math.floor(t % 60), 2);
        if (hud.bat) hud.bat.textContent = pad(clamp(98 - Math.floor(t / 25), 61, 98), 2);
        if (hud.spd) hud.spd.textContent = pad(38 + Math.sin(t * 1.3) * 5 + burst, 3);
        if (hud.alt) hud.alt.textContent = pad(12 + heroP * 110 + Math.sin(t * 0.7) * 1.5, 3);
        if (hud.hdg) hud.hdg.textContent = pad(90 + Math.sin(t / 3) * 8 + heroP * 30, 3);
      }, 120);
    }
  }

  // ---------------------------------------------------------------- scroll-to-fly
  var fly = document.querySelector("[data-fly]");
  if (fly) {
    var fv = fly.querySelector(".fly-video");
    if (reduce || !hasIO) {
      fv.controls = true;
    } else {
      var fbar = fly.querySelector(".fly-bar i");
      var steps = Array.prototype.slice.call(fly.querySelectorAll(".fly-steps li"));
      var target = 0, shown = 0, seekAt = 0, flyOn = false, looping = false;
      fv.addEventListener("seeked", function () { seekAt = 0; });
      fv.addEventListener("loadedmetadata", request);
      // Start loading a screen before the section arrives; iOS only buffers after a play() call.
      var pre = new IntersectionObserver(function (en) {
        if (!en[0].isIntersecting) return;
        pre.disconnect();
        // Load the whole clip into memory: a blob is always seekable, even on servers without byte-range support.
        var big = matchMedia("(min-width: 701px)").matches;
        var url = "/assets/video/flythrough" + (big ? "" : "-sm") + ".mp4";
        var prime = function () { var pr = fv.play(); if (pr && pr.then) pr.then(function () { fv.pause(); }).catch(function () {}); };
        if (window.fetch && window.URL && URL.createObjectURL) {
          fetch(url).then(function (r) { if (!r.ok) throw r; return r.blob(); })
            .then(function (b) { fv.src = URL.createObjectURL(b); fv.load(); prime(); })
            .catch(function () { fv.preload = "auto"; prime(); });
        } else { fv.preload = "auto"; prime(); }
      }, { rootMargin: "100% 0px" });
      pre.observe(fly);
      new IntersectionObserver(function (en) {
        flyOn = en[0].isIntersecting;
        if (flyOn && !looping) { looping = true; requestAnimationFrame(loop); }
      }).observe(fly);
      tasks.push(function () {
        var r = fly.getBoundingClientRect();
        var p = clamp(-r.top / ((r.height - innerHeight) || 1), 0, 1);
        target = p;
        fbar.style.transform = "scaleX(" + p.toFixed(4) + ")";
        for (var i = 0; i < steps.length; i++) {
          var next = steps[i + 1] ? parseFloat(steps[i + 1].getAttribute("data-at")) : 2;
          steps[i].classList.toggle("on", p >= parseFloat(steps[i].getAttribute("data-at")) && p < next);
        }
      });
      // Ease the video time toward the scroll position so fast flicks still look like smooth flight.
      var loop = function () {
        shown += (target - shown) * 0.16;
        var d = fv.duration;
        if (d && isFinite(d) && fv.readyState >= 1) {
          var t = shown * (d - 0.08), now = Date.now();
          if (seekAt && now - seekAt > 300) seekAt = 0;
          if (!seekAt && Math.abs(fv.currentTime - t) > 0.025) { seekAt = now; fv.currentTime = t; }
        }
        if (flyOn || Math.abs(target - shown) > 0.001) requestAnimationFrame(loop); else looping = false;
      };
    }
  }

  // ---------------------------------------------------------------- preview reel tiles
  var tileVids = document.querySelectorAll(".tile video");
  if (!reduce && hasIO) {
    var tio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var v = en.target;
        if (en.isIntersecting) { v.preload = "auto"; var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); } else { v.pause(); }
      });
    }, { threshold: 0.35 });
    Array.prototype.forEach.call(tileVids, function (v) { tio.observe(v); });
  }
  if (fine && !reduce) {
    Array.prototype.forEach.call(document.querySelectorAll(".tile"), function (t) {
      var v = t.querySelector("video");
      t.addEventListener("pointermove", function (ev) {
        var r = v.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width - 0.5, y = (ev.clientY - r.top) / r.height - 0.5;
        v.style.transform = "perspective(800px) rotateX(" + (-y * 6).toFixed(2) + "deg) rotateY(" + (x * 8).toFixed(2) + "deg) scale(1.02)";
      });
      t.addEventListener("pointerleave", function () { v.style.transform = ""; });
    });
    // Cards tilt towards the pointer and a soft orange light follows it.
    Array.prototype.forEach.call(document.querySelectorAll("a.card"), function (c) {
      c.addEventListener("pointermove", function (ev) {
        if (c.classList.contains("rv")) return;
        var r = c.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
        c.style.transform = "perspective(900px) rotateX(" + ((0.5 - y) * 7).toFixed(2) + "deg) rotateY(" + ((x - 0.5) * 9).toFixed(2) + "deg) translateZ(10px)";
        c.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
        c.style.setProperty("--my", (y * 100).toFixed(1) + "%");
      });
      c.addEventListener("pointerleave", function () { c.style.transform = ""; });
    });
  }

  // ---------------------------------------------------------------- FPV video background
  // The Gemini preview clips fly behind the page. Each section brings in its own clip
  // (data-bg, set by build.py) and scrolling faster speeds the flight up.
  // Reduced motion, Data Saver and 2G get the clips' still frames instead of video.
  var bgSecs = Array.prototype.slice.call(document.querySelectorAll("[data-bg]"));
  if (bgSecs.length) (function () {
    var stills = reduce || /2g/.test(conn.effectiveType || "");
    var portrait = innerHeight > innerWidth * 1.1;
    var box = document.createElement("div");
    box.id = "bgfly"; box.setAttribute("aria-hidden", "true");
    var layers = [0, 1].map(function () {
      var el = document.createElement(stills ? "img" : "video");
      if (stills) el.alt = "";
      else { el.muted = true; el.loop = true; el.playsInline = true; el.setAttribute("muted", ""); el.setAttribute("playsinline", ""); el.preload = "auto"; }
      box.appendChild(el);
      return el;
    });
    var scrim = document.createElement("div"); scrim.className = "bgfly-scrim"; box.appendChild(scrim);
    document.body.insertBefore(box, document.body.firstChild);
    doc.classList.add("hasbg");

    var target = document.getElementById("enquire") ? "#enquire" : "/#enquire";
    var chip = document.createElement("a");
    chip.className = "hud3d"; chip.href = target;
    chip.innerHTML = '<i></i><b data-k="clip"></b><b data-k="spd" class="w">SPD 000km/h</b><span class="w">' + (/^hi/.test(doc.lang) ? "अपना शूट बुक करें →" : "Book your shoot →") + '</span>';
    document.body.appendChild(chip);
    var chipClip = chip.querySelector('[data-k="clip"]'), chipSpd = chip.querySelector('[data-k="spd"]');

    var front = 0, current = null;
    var src = function (n) { return stills ? "/assets/video/" + n + ".jpg" : "/assets/video/bg/" + n + (portrait ? "-p" : "") + ".mp4"; };
    function show(name) {
      if (name === current) return;
      current = name;
      var next = layers[1 - front], prev = layers[front];
      var reveal = function () {
        if (current !== name) return;
        next.classList.add("on"); prev.classList.remove("on"); front = layers.indexOf(next);
        setTimeout(function () { if (!prev.classList.contains("on") && prev.pause) prev.pause(); }, 1000);
      };
      if (stills) { next.onload = reveal; next.src = src(name); return; }
      next.addEventListener("playing", reveal, { once: true });
      next.src = src(name);
      var pr = next.play(); if (pr && pr.catch) pr.catch(function () {});
    }

    var covers = Array.prototype.slice.call(document.querySelectorAll(".hero.fpv, .flythrough"));
    var lastY = scrollY, lastT = performance.now(), rate = 1, shownRate = 1, started = false;
    function tick() {
      var now = performance.now(), dt = Math.max(16, now - lastT), v = Math.abs(scrollY - lastY) / dt * 1000;
      lastY = scrollY; lastT = now;
      // the hero starts under the nav bar, so "covering" allows a gap at the top
      var covered = covers.some(function (c) { var r = c.getBoundingClientRect(); return r.top <= innerHeight * 0.12 && r.bottom >= innerHeight * 0.6; });
      var mark = innerHeight * 0.55, active = bgSecs[0];
      for (var i = 0; i < bgSecs.length; i++) { if (bgSecs[i].getBoundingClientRect().top < mark) active = bgSecs[i]; else break; }
      if (!started && !covered) started = true;   // visitor has left the hero: start now, even before load
      if (started) show(active.getAttribute("data-bg"));
      chipClip.textContent = "AI preview · " + (active.getAttribute("data-bgl") || "");
      var vid = layers[front];
      if (!stills) {
        if (covered || document.hidden) { if (!vid.paused) vid.pause(); }
        else if (started && vid.paused && vid.src) { var pp = vid.play(); if (pp && pp.catch) pp.catch(function () {}); }
        // scroll speed pushes the flight forward: 1x at rest, up to 2.6x on a fast flick
        rate += ((1 + Math.min(1.6, v / 1400)) - rate) * 0.12;
        if (Math.abs(rate - shownRate) > 0.04) { shownRate = rate; try { vid.playbackRate = rate; } catch (e) {} }
      }
      chipSpd.textContent = "SPD " + ("00" + Math.round(42 + (rate - 1) * 70 + Math.min(30, v / 60))).slice(-3) + "km/h";
      chip.classList.toggle("on", !covered && started);
      requestAnimationFrame(tick);
    }
    var go = function () { started = true; };
    if (document.readyState === "complete") setTimeout(go, 200); else addEventListener("load", function () { setTimeout(go, 200); });
    requestAnimationFrame(tick);
  })();

  // ---------------------------------------------------------------- drone flight path (wide screens)
  if (!reduce) {
    var fp = document.createElement("div");
    fp.className = "flightpath";
    fp.setAttribute("aria-hidden", "true");
    fp.innerHTML = '<svg><path class="trail"/><path class="flown"/></svg>' +
      '<svg class="drone" viewBox="0 0 26 26"><g stroke="#C2410C" stroke-width="2" fill="none"><path d="M7 7l12 12M19 7L7 19"/>' +
      '<circle cx="6" cy="6" r="4"/><circle cx="20" cy="6" r="4"/><circle cx="6" cy="20" r="4"/><circle cx="20" cy="20" r="4"/></g>' +
      '<rect x="10" y="10" width="6" height="6" rx="1.5" fill="#C2410C"/></svg>';
    document.body.appendChild(fp);
    var trail = fp.querySelector(".trail"), flown = fp.querySelector(".flown"), drone = fp.querySelector(".drone");
    var len = 0, builtH = 0;
    var build = function () {
      var h = fp.clientHeight;
      if (!h || h === builtH) return;
      builtH = h;
      var d = "M22 0", seg = 130, y = 0, left = true;
      while (y < h) { var ny = Math.min(h, y + seg); d += " Q" + (left ? 4 : 40) + " " + ((y + ny) / 2) + " 22 " + ny; y = ny; left = !left; }
      trail.setAttribute("d", d);
      flown.setAttribute("d", d);
      len = flown.getTotalLength();
      flown.style.strokeDasharray = len + " " + len;
    };
    tasks.push(function () {
      if (!fp.offsetWidth) return;
      build();
      if (!len) return;
      var p = pageProgress(), at = len * p;
      flown.style.strokeDashoffset = (len - at).toFixed(1);
      var a = flown.getPointAtLength(at), b = flown.getPointAtLength(Math.min(len, at + 2));
      var bank = Math.atan2(b.x - a.x, b.y - a.y) * 180 / Math.PI;
      drone.style.transform = "translate3d(" + a.x.toFixed(1) + "px," + a.y.toFixed(1) + "px,0) rotate(" + (-bank).toFixed(1) + "deg)";
    });
  }

  // ---------------------------------------------------------------- fly-in reveals
  if (hasIO) {
    var sel = "main > section:not(.flythrough) .kicker, main > section:not(.flythrough) h2, main > section:not(.flythrough) .sub," +
              " main .card, main .tile, main .shots li, main details, main form.lead, main .pilots .btn";
    var ro = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target, delay = parseInt(el.style.transitionDelay, 10) || 0;
        ro.unobserve(el);
        el.classList.add("in");
        // Hand the element back to its normal hover styles once it has landed.
        setTimeout(function () { el.classList.remove("rv", "rv-l", "rv-r", "in"); el.style.transitionDelay = ""; }, 850 + delay);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) {
      var r = el.getBoundingClientRect();
      if (r.top < innerHeight && r.bottom > 0) return; // already on screen: never hide it
      var idx = Array.prototype.indexOf.call(el.parentNode.children, el);
      el.classList.add("rv", idx % 2 ? "rv-r" : "rv-l");
      el.style.transitionDelay = Math.min(idx, 6) * 60 + "ms";
      ro.observe(el);
    });
  }

  request();
})();
