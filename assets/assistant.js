/* Droners assistant: chat + voice call, bottom-right on every page.
   AI replies come from /chat.php when the Claude key is set up on the server;
   otherwise (or if the server is busy) the guided assistant below answers from
   /assets/chat-kb.json and still collects quotes and call-back requests. */
(function () {
  "use strict";
  if (window.__dronersAssistant) return;
  window.__dronersAssistant = true;

  var d = document;
  var KEY = "dr-assist-v1";
  var KB = null, AI = false, ready = null;
  var state = load();                 // {log:[{who,text}], history:[], ctx:{}, nudged}
  var flow = null;                    // guided lead flow in progress
  var busy = false;

  // ------------------------------------------------------------------ icons
  var I = {
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5l2.6 3.3-1.5 2.4a12 12 0 0 0 7.1 7.1l2.4-1.5 3.3 2.6-1.1 3a2 2 0 0 1-2 1.1A17.5 17.5 0 0 1 2.5 6.6a2 2 0 0 1 1.1-2z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l16-8-6 16-2-6z"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    end: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14.5c5-4.6 13-4.6 18 0l-2.3 2.6-3.4-1.3v-2.4a10 10 0 0 0-6.6 0v2.4L5.3 17z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/></svg>',
    quad: '<svg viewBox="2 4 60 47" aria-hidden="true" class="gog"><path d="M18 18V9M46 18V9" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/><rect x="5" y="18" width="54" height="30" rx="11" fill="#fff" stroke="none"/><rect x="11" y="24" width="42" height="13" rx="6.5" fill="#16130f" stroke="none"/></svg>'
  };

  // ------------------------------------------------------------------ DOM
  var root = el("div", "as");
  root.innerHTML =
    '<div class="as-nudge" hidden><button class="as-nudge-x" aria-label="Dismiss">' + I.close + '</button><p>Planning a shoot? Ask me anything, or talk to me.</p></div>' +
    '<div class="as-launch">' +
      '<button class="as-btn-call" type="button" aria-label="Talk to the Droners assistant by voice">' + I.phone + '</button>' +
      '<button class="as-btn-chat" type="button" aria-haspopup="dialog" aria-expanded="false">' + I.chat + '<span>Ask Droners</span></button>' +
    '</div>' +
    '<section class="as-panel" role="dialog" aria-modal="false" aria-label="Droners assistant">' +
      '<header class="as-head"><span class="as-av">' + I.quad + '</span><div class="as-id"><b>Droners assistant</b><small class="as-sub">Online · replies in seconds</small></div>' +
        '<button class="as-hbtn as-h-call" type="button" aria-label="Start a voice call">' + I.phone + '</button>' +
        '<button class="as-hbtn as-h-close" type="button" aria-label="Close">' + I.close + '</button></header>' +
      '<div class="as-chat">' +
        '<div class="as-log" role="log" aria-live="polite"></div>' +
        '<div class="as-chips"></div>' +
        '<form class="as-form"><label class="as-sr" for="as-in">Your message</label><input id="as-in" class="as-in" maxlength="1000" autocomplete="off" placeholder="Type your question…">' +
          '<button class="as-send" type="submit" aria-label="Send">' + I.send + '</button></form>' +
        '<p class="as-fine"></p>' +
      '</div>' +
      '<div class="as-callv" hidden>' +
        '<div class="as-orb" data-state="idle"><span class="as-orb-ring"></span><span class="as-orb-core">' + I.quad + '</span></div>' +
        '<p class="as-cstate" aria-live="polite">Connecting…</p>' +
        '<p class="as-caption"></p>' +
        '<div class="as-lang" role="group" aria-label="Language"><button type="button" data-lang="hi-IN" aria-pressed="true">हिंदी</button><button type="button" data-lang="en-IN" aria-pressed="false">English</button></div>' +
        '<div class="as-cbtns"><button class="as-talk" type="button" hidden>' + I.mic + '<span>Tap to talk</span></button>' +
          '<button class="as-end" type="button" aria-label="End call">' + I.end + '</button></div>' +
        '<p class="as-phone"></p>' +
      '</div>' +
    '</section>';
  d.body.appendChild(root);

  var $ = function (s) { return root.querySelector(s); };
  var panel = $(".as-panel"), log = $(".as-log"), chips = $(".as-chips"), input = $(".as-in"), chatBtn = $(".as-btn-chat");

  // ------------------------------------------------------------------ open / close
  function open(mode) {
    stopNudge();
    root.classList.add("open");
    chatBtn.setAttribute("aria-expanded", "true");
    boot().then(function () {
      if (!state.log.length) greet();
      else redraw();
      if (mode === "call") startCall();
      else if (matchMedia("(pointer:fine)").matches) input.focus();
    });
  }
  function close() {
    endCall();
    root.classList.remove("open");
    chatBtn.setAttribute("aria-expanded", "false");
    chatBtn.focus({ preventScroll: true });
  }
  chatBtn.addEventListener("click", function () { open("chat"); });
  $(".as-btn-call").addEventListener("click", function () { unlockAudio(); open("call"); });
  $(".as-h-close").addEventListener("click", close);
  $(".as-h-call").addEventListener("click", function () { if (!inCall) unlockAudio(); inCall ? endCall() : startCall(); });
  d.addEventListener("keydown", function (e) { if (e.key === "Escape" && root.classList.contains("open")) close(); });
  d.addEventListener("click", function (e) {   // any "Get a quote" style link can open the assistant with data-assist
    var t = e.target.closest && e.target.closest("[data-assist]");
    if (t) { e.preventDefault(); open(t.getAttribute("data-assist") === "call" ? "call" : "chat"); }
  });

  // A gentle one-time nudge, only on the first page of a visit and only after a while.
  var nudgeT = null;
  if (!state.nudged) nudgeT = setTimeout(function () {
    if (root.classList.contains("open")) return;
    $(".as-nudge").hidden = false;
    requestAnimationFrame(function () { root.classList.add("nudging"); });
    state.nudged = true; save();
  }, 14000);
  function stopNudge() { clearTimeout(nudgeT); root.classList.remove("nudging"); $(".as-nudge").hidden = true; state.nudged = true; save(); }
  $(".as-nudge-x").addEventListener("click", stopNudge);
  $(".as-nudge p").addEventListener("click", function () { open("chat"); });

  // ------------------------------------------------------------------ data
  function boot() {
    if (ready) return ready;
    var kb = fetch("/assets/chat-kb.json").then(function (r) { return r.json(); }).then(function (j) { KB = j; }).catch(function () { KB = { industries: [], cities: [], faq: [], zones: [], steps: [], business: {} }; });
    // AI brain: the Cloudflare Worker's /chat (set in chat-kb.json), or chat.php on a PHP host
    var st = kb.then(function () { return fetch(aiUrl() + (aiUrl() === "/chat.php" ? "?status" : ""), { headers: { Accept: "application/json" } }); })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) { AI = !!j.ai; }).catch(function () { AI = false; });
    ready = Promise.all([kb, st]).then(function () {
      $(".as-fine").innerHTML = (AI ? "AI assistant. It can make mistakes; the team confirms every detail. " : "") + 'See our <a href="/privacy/">privacy note</a>.';
      var b = KB.business || {}, extra = "";
      if (b.phone_next && Date.now() >= Date.parse(b.phone_switch)) b.phone = b.phone_next;   // number change date has passed
      if (b.phone) extra += '<a href="tel:' + esc(b.phone.replace(/\s/g, "")) + '">' + I.phone + "Call " + esc(b.phone) + "</a>";
      if (b.whatsapp) extra += '<a href="https://wa.me/' + esc(b.whatsapp) + '">' + I.wa + "WhatsApp</a>";
      $(".as-phone").innerHTML = extra;
    });
    return ready;
  }

  function load() {
    try { var s = JSON.parse(sessionStorage.getItem(KEY)); if (s && s.log) return s; } catch (e) {}
    return { log: [], history: [], ctx: {}, nudged: false };
  }
  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  // ------------------------------------------------------------------ chat log
  function redraw() {
    log.innerHTML = "";
    state.log.forEach(function (m) { paint(m.who, m.text, true); });
    setChips(state.chips || START_CHIPS);
  }
  function say(who, text) {
    state.log.push({ who: who, text: text });
    if (state.log.length > 80) state.log = state.log.slice(-80);
    save();
    paint(who, text);
  }
  function paint(who, text, instant) {
    var b = el("div", "as-msg as-" + who + (instant ? "" : " as-new"));
    b.innerHTML = linkify(esc(text)).replace(/\n/g, "<br>");
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
  }
  function typing(on) {
    var t = log.querySelector(".as-typing");
    if (on && !t) { t = el("div", "as-msg as-bot as-typing"); t.innerHTML = "<i></i><i></i><i></i>"; t.setAttribute("aria-label", "Typing"); log.appendChild(t); log.scrollTop = log.scrollHeight; }
    if (!on && t) t.remove();
  }
  var START_CHIPS = ["Get a quote", "Request a call back", "What can you shoot?", "How much does it cost?", "Drone permissions", "I'm an FPV pilot"];
  function setChips(list) {
    state.chips = list || []; save();
    chips.innerHTML = "";
    (list || []).forEach(function (c) {
      var b = el("button", "as-chip"); b.type = "button"; b.textContent = c;
      b.addEventListener("click", function () { submit(c); });
      chips.appendChild(b);
    });
  }
  function greet() {
    say("bot", /^hi/.test(document.documentElement.lang)
      ? "नमस्ते! मैं Droners की असिस्टेंट हूँ। भारत में कहीं भी FPV drone shoot plan करने में मदद कर सकती हूँ: hotels, शादियाँ, property, factories, sports, films और भी बहुत कुछ। आप क्या plan कर रहे हैं?"
      : "Hi! I'm the Droners assistant. I can help you plan an FPV drone shoot anywhere in India: hotels, weddings, property, factories, sports, films and more. What are you planning?");
    setChips(START_CHIPS);
  }

  $(".as-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var v = input.value.trim();
    if (!v) return;
    input.value = "";
    submit(v);
  });

  function submit(text) {
    if (busy) return;
    say("user", text);
    setChips([]);
    respond(text, false).then(function (r) {
      say("bot", r.text);
      setChips(r.chips);
    });
  }

  // One reply, from the AI when it's available, otherwise from the guided assistant.
  // Lead flows always stay in the guided assistant so a half-typed phone number isn't lost.
  function aiUrl() { return (KB && KB.business && KB.business.ai) || "/chat.php"; }
  // onDelta (calls only): gets the reply as it's written, so the assistant can start speaking after the first sentence.
  var canStream = !!(window.ReadableStream && window.TextDecoder && window.Response && "body" in Response.prototype);
  function readReply(r, onDelta) {
    if (!onDelta || !r.body || !/ndjson/.test(r.headers.get("Content-Type") || "")) return r.json();
    var reader = r.body.getReader(), dec = new TextDecoder(), buf = "", end = null;
    function line(l) {
      if (!l.trim()) return;
      var ev; try { ev = JSON.parse(l); } catch (e) { return; }
      if (ev.t === "d") { try { onDelta(ev.v); } catch (e) {} }
      else if (ev.t === "end") end = ev;
    }
    function pump() {
      return reader.read().then(function (x) {
        if (x.value) { buf += dec.decode(x.value, { stream: true }); var parts = buf.split("\n"); buf = parts.pop(); parts.forEach(line); }
        if (!x.done) return pump();
        line(buf);
        if (!end) throw new Error("stream cut");
        return end;
      });
    }
    return pump();
  }
  function respond(text, voice, onDelta) {
    busy = true;
    typing(true);
    var p, stream = !!(onDelta && canStream);
    if (AI && !flow) {
      p = fetch(aiUrl(), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history: state.history, page: location.pathname, voice: voice, stream: stream })
      }).then(function (r) { return readReply(r, stream ? onDelta : null); }).then(function (j) {
        if (j.reply && j.history) {
          state.history = j.history; save();
          var r = { text: j.reply, chips: j.lead ? [] : (state.history.length <= 2 ? ["Get a quote", "Request a call back"] : []) };
          if (j.lead && typeof j.lead === "object") {   // the Worker hands the lead back; send it to the team like the forms do
            var L = j.lead;
            return postLead({ action: "lead", kind: L.kind, name: L.name, phone: L.phone, city: L.city, type: L.type || (L.kind === "callback" ? "Call-back request" : ""),
                              date: L.date, email: L.email, message: "From the AI assistant" + (L.kind === "voice" ? " (voice call)" : "") + ":\n" + L.message, page: L.page || location.pathname })
              .then(function (ok) { if (!ok) r.text += " (If you don't hear from us, please email " + (KB.business.email || "us") + ".)"; return r; });
          }
          return r;
        }
        if (j.reply) { return { text: j.reply, chips: ["Request a call back"] }; }   // busy / limit
        if (j.mode === "guided") AI = false;
        return guided(text);
      }).catch(function () { return guided(text); });
    } else {
      p = new Promise(function (res) { setTimeout(function () { res(guided(text)); }, 380 + Math.random() * 300); });
    }
    return Promise.resolve(p).then(function (r) { typing(false); busy = false; return r; });
  }

  // ------------------------------------------------------------------ guided assistant
  var CITY_ALIASES = { bangalore: "Bengaluru", bombay: "Mumbai", gurgaon: "Delhi NCR", gurugram: "Delhi NCR", noida: "Delhi NCR", delhi: "Delhi NCR", calcutta: "Kolkata", cochin: "Kochi", madras: "Chennai", ernakulam: "Kochi", mohali: "Chandigarh", "navi mumbai": "Mumbai", thane: "Mumbai" };

  function findCity(t) {
    var hit = null;
    (KB.cities || []).forEach(function (c) { if (!hit && t.indexOf(c.name.toLowerCase()) > -1) hit = c; });
    if (!hit) Object.keys(CITY_ALIASES).forEach(function (a) {
      if (!hit && new RegExp("\\b" + a + "\\b").test(t)) hit = (KB.cities || []).filter(function (c) { return c.name === CITY_ALIASES[a]; })[0];
    });
    return hit;
  }
  function findIndustry(t) {
    var best = null, score = 0;
    (KB.industries || []).forEach(function (a) {
      var s = 0;
      (a.keywords || []).forEach(function (k) { if (t.indexOf(k) > -1) s += k.length; });
      if (s > score) { score = s; best = a; }
    });
    return best;
  }
  function lc(x) { return /^[A-Z][a-z]/.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x; }
  function faq(q) { return ((KB.faq || []).filter(function (f) { return f.q === q; })[0] || {}).a || ""; }

  function guided(raw) {
    var t = " " + raw.toLowerCase().replace(/\s+/g, " ") + " ";
    if (flow) return step(raw);
    var city = findCity(t), ind = findIndustry(t);
    if (city) state.ctx.city = city.name;
    if (ind) state.ctx.type = ind.type;
    save();

    if (/call ?back|call me|phone call|ring me|baat kar|call kar|talk to (someone|a person|the team|team|a human|human)|speak to/.test(t))
      return startFlow("callback");
    if (/\bquote|\bbook\b|\bbooking|\bhire\b|enquir|inquir|interested|want (a|an|to) (shoot|fpv|book)/.test(t) && !/how much|cost|price/.test(t))
      return startFlow("quote");
    if (/\b(cost|costs|price|prices|pricing|rate|rates|charge|charges|kitna|kitne|budget|fee|fees|paisa|rupees|rs)\b|₹|how much/.test(t))
      return { text: faq("How much does an FPV shoot cost?") + " Want me to take a few details for a quote?", chips: ["Get a quote", "Request a call back"] };
    if (/permission|\blegal\b|allowed|\bdgca\b|digital ?sky|airspace|\bzones?\b|airport|no.?fly|\brules?\b|licen[cs]e/.test(t)) {
      var z = (KB.zones || []).map(function (x) { return x.name + ": " + x.text; }).join("\n");
      return { text: "We check the airspace for every location before we confirm a shoot.\n" + z + (city ? "\n\n" + city.name + ": " + city.airspace : ""), chips: ["Get a quote", "Which cities do you cover?"] };
    }
    if (/\bpilots?\b|\bjoin\b|\bapply\b|freelanc|career|work with you|\brpc\b/.test(t) && !/your pilot/.test(t))
      return { text: KB.pilots.text + " Apply here: " + KB.pilots.url, chips: [] };
    if (/\bai\b|real footage|your work|portfolio|\bsamples?\b|showreel|previous work|past work|generated/.test(t))
      return { text: KB.ai_note, chips: ["Get a quote"] };
    if (/what is fpv|fpv kya|first.person|what('s| is) an fpv|difference|normal drone/.test(t))
      return { text: faq("What is an FPV drone shoot?"), chips: ["What can you shoot?", "Get a quote"] };
    if (/\bsafe|\bsafety\b|\bcrash|accident|insur/.test(t))
      return { text: faq("Is it safe indoors and near people?"), chips: ["Get a quote"] };
    if (/how (does it|do you) work|process|steps|kaise/.test(t))
      return { text: (KB.steps || []).map(function (s, i) { return (i + 1) + ". " + s.title + ": " + s.text; }).join("\n"), chips: ["Get a quote"] };
    if (/\bemail|whatsapp|\bcontact|phone number|your number|\baddress\b/.test(t)) {
      var b = KB.business, c = "You can email " + b.email + ".";
      if (b.phone) c += " Call " + b.phone + ".";
      if (b.whatsapp) c += " WhatsApp: https://wa.me/" + b.whatsapp;
      return { text: c + " Or I can arrange a call from the team.", chips: ["Request a call back"] };
    }
    if (/which cities|what cities|where do you|\bcities\b|\blocations\b|\bcover\b/.test(t) && !city)
      return { text: "We have city pages for " + (KB.cities || []).map(function (c) { return c.name; }).join(", ") + ". " + KB.other_cities, chips: ["Get a quote"] };
    if (/what can you|what do you shoot|services|industries|what all/.test(t) && !ind)
      return { text: "We fly FPV shoots for " + (KB.industries || []).map(function (a) { return a.name.toLowerCase(); }).join(", ") + ". Tell me what you're planning and I'll suggest shots.", chips: ["Hotels & resorts", "Events & weddings", "Real estate", "Factories & industry"] };
    if (ind) {
      var txt = ind.summary + " Popular shots: " + ind.shots.slice(0, 4).map(lc).join(", ") + ". More here: " + ind.url;
      if (city) txt += "\nAnd yes, we plan shoots in " + city.name + ".";
      return { text: txt, chips: ["Get a quote", "How much does it cost?", "Request a call back"] };
    }
    if (city)
      return { text: "Yes, we plan FPV shoots in " + city.name + ". Popular there: " + city.ideas.map(lc).join(", ") + ". " + city.airspace + " More: " + city.url, chips: ["Get a quote", "Request a call back"] };
    if (/^ ?(hi|hii+|hello|hey|namaste|namaskar|hola|good (morning|evening|afternoon))\b/.test(t))
      return { text: "Hello! What would you like to shoot, and where?", chips: START_CHIPS };
    if (/\bthank|\bthx\b|dhanyavad|shukriya|\bgreat\b|\bok(ay)?\b|\bcool\b/.test(t))
      return { text: "Happy to help. Anything else about your shoot?", chips: ["Get a quote", "Request a call back"] };
    if (/[\u0900-\u097F]/.test(raw) || lang === "hi-IN")
      return { text: "माफ़ कीजिए, मैं यह ठीक से समझ नहीं पाई। मैं बता सकती हूँ कि हम क्या शूट करते हैं, परमिशन कैसे मिलती है, या हमारी टीम आपको कॉल कर सकती है।", chips: START_CHIPS };
    return { text: "I'm not sure about that one. I can tell you what we shoot, how pricing and permissions work, or have our team call you.", chips: START_CHIPS };
  }

  // Lead flows: quote and call-back, one question at a time.
  var FLOWS = {
    quote: [["name", "Great, let's get you a quote. What's your name?"], ["phone", "Thanks, {name}. What's your phone or WhatsApp number?"],
            ["city", "Where is the shoot? A city or venue is fine."], ["type", "What are you shooting?"], ["date", "Do you have a date in mind?"]],
    callback: [["name", "Sure, our team can call you. What's your name?"], ["phone", "Thanks, {name}. Which number should we call?"],
               ["city", "Which city is the shoot in?"], ["time", "When is a good time to call?"]]
  };
  function startFlow(kind) {
    flow = { kind: kind, i: 0, data: { city: state.ctx.city || "", type: state.ctx.type || "" } };
    return ask();
  }
  function ask() {
    var steps = FLOWS[flow.kind];
    while (flow.i < steps.length && flow.data[steps[flow.i][0]]) flow.i++;   // skip what we already know
    if (flow.i >= steps.length) return finish();
    var s = steps[flow.i], chipsFor = { type: (KB.industries || []).map(function (a) { return a.type; }).concat(["Something else"]),
      date: ["Flexible", "This month", "Next month"], time: ["Now", "Morning", "Afternoon", "Evening"] };
    return { text: s[1].replace("{name}", flow.data.name || ""), chips: (chipsFor[s[0]] || []).concat(["Cancel"]) };
  }
  function step(raw) {
    var v = raw.trim();
    if (/^(cancel|stop|exit|no thanks|nevermind|never mind)$/i.test(v)) { flow = null; return { text: "No problem. Anything else I can help with?", chips: START_CHIPS }; }
    var key = FLOWS[flow.kind][flow.i][0];
    if (key === "phone") {
      var digits = v.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "").replace(/^0(?=\d{10}$)/, "");
      if (digits.length < 10) return { text: "That doesn't look like a full phone number. Could you type it again, with all 10 digits?", chips: ["Cancel"] };
    }
    if (key === "name" && v.length > 60) return { text: "Just your name is enough. What should we call you?", chips: ["Cancel"] };
    flow.data[key] = v.slice(0, 200);
    flow.i++;
    return ask();
  }
  function finish() {
    var f = flow, data = f.data; flow = null;
    var lines = state.log.filter(function (m) { return m.who === "user"; }).slice(-8).map(function (m) { return "- " + m.text; }).join("\n");
    var payload = { action: "lead", kind: f.kind === "callback" ? "callback" : (inCall ? "voice" : "chat"), name: data.name, phone: data.phone, city: data.city,
      type: data.type || (f.kind === "callback" ? "Call-back request" : ""), date: data.date || "",
      message: (data.time ? "Best time to call: " + data.time + "\n" : "") + "From the assistant. Visitor said:\n" + lines, page: location.pathname };
    return postLead(payload).then(function (ok) {
      if (!ok) return { text: "Sorry, that didn't go through. Please use the form on this page, or email " + (KB.business.email || "us") + ".", chips: [] };
      return { text: f.kind === "callback"
        ? "Done, " + data.name + ". Our team will call you on " + data.phone + (data.time ? " (" + data.time.toLowerCase() + ")" : "") + ". Anything else?"
        : "Thanks, " + data.name + "! We've got your details and will come back with a pilot and a quote on " + data.phone + ". Anything else?", chips: ["What can you shoot?", "Drone permissions"] };
    });
  }
  function postLead(p) {
    return fetch("/chat.php", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) })
      .then(function (r) { return r.json(); }).then(function (j) { return !!j.ok; })
      .catch(function () {                       // no PHP assistant endpoint: fall back to the normal enquiry form
        var fd = new FormData();
        fd.append("kind", "client"); fd.append("name", p.name); fd.append("phone", p.phone); fd.append("city", p.city || "Not given");
        fd.append("type", p.type || "Something else"); fd.append("date", p.date); fd.append("message", p.message);
        return (fd.append("access_key", "009c424f-55ad-4321-9d2c-f57875dab736"), fd.append("subject", "New Droners chat lead"), fetch("https://api.web3forms.com/submit", { method: "POST", body: fd, headers: { Accept: "application/json" } })).then(function (r) { return r.ok; }).catch(function () { return false; });
      });
  }

  // ------------------------------------------------------------------ voice call
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis;
  var inCall = false, rec = null, silent = 0;
  var lang = "hi-IN";   // calls start in Hindi; a visitor who picks English keeps it next time
  try { if (localStorage.getItem("droners-call-lang") === "en-IN") lang = "en-IN"; } catch (e) {}
  var callv = $(".as-callv"), orb = $(".as-orb"), cstate = $(".as-cstate"), caption = $(".as-caption"), talk = $(".as-talk");

  function setCall(s, label) { orb.setAttribute("data-state", s); cstate.textContent = label; }

  function startCall() {
    if (!SR) {
      say("bot", "Voice calls work in Chrome, Edge and Safari. I can have our team phone you instead.");
      var r = startFlow("callback"); say("bot", r.text); setChips(r.chips);
      return;
    }
    inCall = true;
    unlockAudio();
    root.classList.add("calling");
    callv.hidden = false;
    $(".as-h-call").setAttribute("aria-label", "End the voice call");
    caption.textContent = "";
    setCall("speaking", lang === "hi-IN" ? "Droners असिस्टेंट · बीच में बोल सकते हैं" : "Droners assistant · you can interrupt");
    var hello = lang === "hi-IN" ? "नमस्ते! मैं Droners की असिस्टेंट हूँ। आप किस तरह का FPV शूट प्लान कर रहे हैं?" : "Hi, this is the Droners assistant. What kind of FPV shoot are you planning?";
    say("bot", hello);
    speak(hello, listen);
  }
  function endCall() {
    if (!inCall) return;
    inCall = false;
    try { rec && rec.abort(); } catch (e) {}
    stopBarge(); turn++; stopGate(); gate.k = 3.2; gate.misses = 0;
    stopSpeaking();
    root.classList.remove("calling");
    callv.hidden = true;
    $(".as-h-call").setAttribute("aria-label", "Start a voice call");
    setChips(state.chips && state.chips.length ? state.chips : START_CHIPS);
  }
  function syncLang() { root.querySelectorAll(".as-lang button").forEach(function (x) { x.setAttribute("aria-pressed", x.getAttribute("data-lang") === lang ? "true" : "false"); }); }
  syncLang();
  $(".as-end").addEventListener("click", endCall);
  talk.addEventListener("click", function () { talk.hidden = true; silent = 0; listen(); });
  root.querySelectorAll(".as-lang button").forEach(function (b) {
    b.addEventListener("click", function () {
      lang = b.getAttribute("data-lang");
      try { localStorage.setItem("droners-call-lang", lang); } catch (e) {}
      syncLang();
      if (inCall && orb.getAttribute("data-state") === "listening") { try { rec.abort(); } catch (e) {} setTimeout(listen, 150); }
    });
  });

  // Pick the most natural voice the visitor's device has, not just the first match.
  // Neural/cloud voices first (Edge "Swara Online (Natural)", Chrome "Google हिन्दी", Apple "Lekha (Premium/Enhanced)"),
  // female voices preferred to match the assistant's persona ("सुन रही हूँ"), robotic local voices last.
  var voiceCache = {};
  if (synth && "onvoiceschanged" in synth) synth.onvoiceschanged = function () { voiceCache = {}; };
  function bestVoice(want) {
    if (voiceCache[want] !== undefined) return voiceCache[want];
    var w = want.toLowerCase(), base = w.split("-")[0];
    var all = synth.getVoices().filter(function (x) { return x.lang && x.lang.replace("_", "-").toLowerCase().split("-")[0] === base; });
    function score(x) {
      var n = (x.name + " " + (x.voiceURI || "")).toLowerCase(), l = x.lang.replace("_", "-").toLowerCase(), sc = 0;
      if (l === w) sc += 40;
      if (/natural|neural|online|wavenet|studio/.test(n)) sc += 60;
      if (/premium/.test(n)) sc += 50; else if (/enhanced/.test(n)) sc += 40;
      if (/google/.test(n)) sc += 35;
      if (!x.localService) sc += 10;
      if (/swara|neerja|lekha|kiyara|veena|kalpana|heera|female/.test(n)) sc += 15;
      if (/compact|espeak|robot/.test(n)) sc -= 50;
      return sc;
    }
    all.sort(function (a, b) { return score(b) - score(a); });
    var pick = all[0] || null;
    if (all.length) voiceCache[want] = pick;   // voices can arrive late; don't cache an empty list
    return pick;
  }

  // Cloud voice: the same natural Hindi/English voice for every caller. Falls back to the browser voice if it fails.
  var player = null, SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  function unlockAudio() {   // must run inside the tap itself, or iPhones block the audio
    if (player) return;
    player = new Audio(); player.src = SILENT; player.play().catch(function () {});
  }
  // Fetch one sentence of cloud voice. Resolves to the audio, or null to use the browser voice instead.
  function ttsFetch(text, want) {
    var url = KB && KB.business && KB.business.tts;
    if (!url || !player) return Promise.resolve(null);
    return new Promise(function (res) {
      var ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); res(null); }, 6000);
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text, lang: want }), signal: ctl ? ctl.signal : undefined })
        .then(function (r) { if (!r.ok) throw 0; return r.blob(); })
        .then(function (bl) { clearTimeout(timer); res(bl); })
        .catch(function () { clearTimeout(timer); res(null); });
    });
  }
  function playBlob(bl, text, next) {
    var src = URL.createObjectURL(bl), done = false;
    var fin = function () { if (done) return; done = true; URL.revokeObjectURL(src); next(); };
    if (synth) synth.cancel();
    player.onended = fin; player.onerror = fin;
    player.src = src;
    player.play().catch(function () { if (done) return; done = true; URL.revokeObjectURL(src); browserSpeak(text, next); });
  }

  // One spoken reply. Sentences are queued as they arrive from the AI; the voice for the next one is fetched
  // while the current one plays, so the caller hears the answer start within a couple of seconds.
  function speaker(onStart) {
    var id = ++turn, buf = "", q = [], playing = false, finished = false, started = false, then = null, echo = {};
    function live() { return id === turn && inCall; }
    function push(t) {
      t = t.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
      if (!/[\p{L}\p{N}]/u.test(t)) return;
      words(t).forEach(function (w) { echo[w] = 1; });
      q.push({ text: t, lang: /[ऀ-ॿ]/.test(t) ? "hi-IN" : lang });
      pump();
    }
    function prefetch() { q.slice(0, 2).forEach(function (it) { if (!it.audio) it.audio = ttsFetch(it.text, it.lang); }); }
    function pump() {
      if (!live() || playing) return;
      prefetch();
      if (!q.length) {
        if (finished) { stopBarge(); setTimeout(function () { if (live()) then(); }, 150); }
        return;
      }
      var it = q.shift(); playing = true;
      if (!started) { started = true; if (onStart) onStart(); startBarge(echo, id); }
      prefetch();
      var next = function () { playing = false; if (live()) pump(); };
      it.audio.then(function (bl) {
        if (!live()) return;
        if (bl && player) playBlob(bl, it.text, next); else browserSpeak(it.text, next);
      });
    }
    // Cut at a sentence end: the first piece as soon as it's a phrase long, later pieces in bigger chunks.
    function cut() {
      var first = !started && !q.length, re = /[.!?।,]+["'”’)]?(\s+|$)/g, m, at = -1, min = first ? 12 : 70;
      while ((m = re.exec(buf))) {
        var end = m.index + m[0].length, comma = m[0].charAt(0) === ",";
        if (!/\s$/.test(m[0]) || (comma && (!first || end < 30))) continue;   // a comma only splits the opening phrase
        if (end >= min) { at = end; break; }
      }
      if (at < 0) return;
      push(buf.slice(0, at)); buf = buf.slice(at);
      cut();
    }
    return {
      feed: function (d) { if (!live()) return; buf += d; cut(); },
      finish: function (full, cb) {
        then = cb;
        if (!live()) return;
        if (!q.length && !started && !buf.trim()) push(full);   // nothing streamed: speak the whole reply
        else if (buf.trim()) push(buf);
        buf = "";
        if (/https?:\/\//.test(full)) push(lang === "hi-IN" ? "लिंक चैट में है।" : "I've put the link in the chat.");
        finished = true; pump();
      }
    };
  }

  // Each spoken reply is one "turn". Interrupting bumps the turn so the old reply's callbacks do nothing.
  var turn = 0, barge = null, bargeOff = false, pausing = false;
  function stopSpeaking() {
    if (synth) synth.cancel();
    if (player) { pausing = true; try { player.pause(); } catch (e) {} pausing = false; }
  }
  // Some phones (iPhones especially) pause page audio when the mic opens. If that happens,
  // switch interrupting off for this visit and carry on speaking.
  function watchPlayer() {
    if (!player || player._watched) return;
    player._watched = true;
    player.addEventListener("pause", function () {
      if (pausing || player.ended || !barge || barge.on) return;
      bargeOff = true; stopBarge();
      player.play().catch(function () {});
    });
  }
  function speak(text, then) { speaker().finish(text, then); }

  // Barge-in: while the assistant talks, keep the mic open. The speaker's own voice can leak into the mic,
  // so it only counts as the caller interrupting when they say at least two words the assistant isn't saying.
  function words(t) { return t.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean); }
  function stopBarge() { if (barge) { var b = barge; barge = null; try { b.rec.abort(); } catch (e) {} clearTimeout(b.quiet); } }
  function startBarge(echo, id) {   // echo: the words the assistant is saying (it grows as the reply streams in)
    stopBarge();
    if (!SR || !inCall || bargeOff) return;
    watchPlayer();
    var b = { rec: new SR(), on: false, finalText: "", interim: "", quiet: 0 };
    b.rec.lang = lang; b.rec.interimResults = true; b.rec.continuous = true; b.rec.maxAlternatives = 1;
    b.rec.onresult = function (e) {
      if (barge !== b) return;
      var fin = "", inter = "";
      for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript + " "; else inter += e.results[i][0].transcript; }
      if (!b.on) {
        var heard = words(fin + inter), fresh = heard.filter(function (w) { return !echo[w]; });
        if (fresh.length < 2 || !meaningful(fresh.join(" "))) return;   // just the assistant's own voice, or a cough
        if (gate.ok && gate.loudMs < 250) return;     // words, but not from someone close to the phone (TV, people nearby)
        b.on = true; turn++;                          // the reply that was playing is now cancelled
        stopSpeaking();
        setCall("listening", lang === "hi-IN" ? "सुन रही हूँ…" : "Listening…");
      }
      b.finalText = fin; b.interim = inter;
      caption.textContent = (fin + inter).trim();
      clearTimeout(b.quiet);                          // they've paused for a moment: treat that as the end of their turn
      b.quiet = setTimeout(function () { try { b.rec.stop(); } catch (e) {} }, 1000);
    };
    b.rec.onerror = function (e) { if (e.error === "audio-capture" && gateStream) gateGiveUp(); };
    startGate();
    b.rec.onend = function () {
      if (barge !== b) return;
      barge = null; clearTimeout(b.quiet);
      if (!b.on) { if (id === turn && inCall) startBarge(echo, id); return; }   // still talking: keep listening for an interruption
      var said = (b.finalText + " " + b.interim).trim();
      if (said && meaningful(said)) heardCaller(said); else listen();
    };
    barge = b;
    try { b.rec.start(); } catch (e) { barge = null; }
  }

  // One thing the caller said: show it, think, answer out loud, then listen again.
  var pendingReply = Promise.resolve();
  function heardCaller(said) {
    silent = 0;
    caption.textContent = "";
    say("user", said);
    setCall("thinking", lang === "hi-IN" ? "सोच रही हूँ…" : "Thinking…");
    var sp = speaker(function () { setCall("speaking", lang === "hi-IN" ? "Droners असिस्टेंट · बीच में बोल सकते हैं" : "Droners assistant · you can interrupt"); });
    // if the caller cut in while the last reply was still arriving, let that one finish first so the history stays in order
    pendingReply = pendingReply.then(function () {
      return respond(said, true, sp.feed).then(function (r) {
        say("bot", r.text);
        if (!inCall) { setChips(r.chips); return; }
        state.chips = r.chips; save();
        sp.finish(r.text, listen);
      });
    }).catch(function () {});
  }
  function browserSpeak(spoken, then) {
    if (!synth || !window.SpeechSynthesisUtterance) { setTimeout(function () { if (inCall) then(); }, 1200); return; }
    synth.cancel();
    var u = new SpeechSynthesisUtterance(spoken);
    var want = /[ऀ-ॿ]/.test(spoken) ? "hi-IN" : lang;
    u.lang = want;
    var v = bestVoice(want);
    if (v) u.voice = v;
    u.rate = want === "hi-IN" ? 0.96 : 1.02;   // Hindi sounds more natural a touch slower
    var done = false, fin = function () { if (!done) { done = true; if (inCall) then(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, 2500 + spoken.length * 90);   // some browsers never fire onend
    synth.speak(u);
  }

  // Voice gate: a second, noise-suppressed view of the mic tracks how loud the speech band is
  // against the room's own background level. The caller, close to the phone, stands well above it;
  // fans, traffic, a TV or people talking across the room don't. Speech recognition alone can't tell them apart.
  var gate = { ok: false, floor: 0, voiced: 0, loudMs: 0, k: 3.2, misses: 0 }, gateStream = null, gateCtx = null, gateTimer = 0, gateFailed = false;
  function startGate() {
    var C = window.AudioContext || window.webkitAudioContext;
    if (gateStream || gateFailed || !C || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    gateStream = "opening";
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } }).then(function (st) {
      if (!inCall) { st.getTracks().forEach(function (t) { t.stop(); }); gateStream = null; return; }
      gateStream = st; gateCtx = new C();
      var src = gateCtx.createMediaStreamSource(st);
      var hp = gateCtx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 250;   // below this: hum, wind, traffic rumble
      var lp = gateCtx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800;   // above this: hiss, clatter
      var an = gateCtx.createAnalyser(); an.fftSize = 1024;
      src.connect(hp); hp.connect(lp); lp.connect(an);
      var buf = new Float32Array(an.fftSize), last = performance.now(), t0 = last;
      gateTimer = setInterval(function () {
        an.getFloatTimeDomainData(buf);
        var sum = 0; for (var i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        var rms = Math.sqrt(sum / buf.length), now = performance.now(), dt = now - last; last = now;
        var loud = gate.floor && rms > Math.max(gate.floor * gate.k, 0.004);
        // background level: drops quickly to quieter moments, creeps up only while nobody is speaking
        if (!gate.floor) gate.floor = rms || 0.0005;
        else if (rms < gate.floor) gate.floor = gate.floor * 0.8 + rms * 0.2;
        else if (!loud) gate.floor = gate.floor * 0.98 + rms * 0.02;
        gate.floor = Math.max(gate.floor, 0.0005);
        if (loud) { gate.voiced += dt; gate.loudMs += dt; } else gate.loudMs = Math.max(0, gate.loudMs - dt * 2);
        if (!gate.ok && now - t0 > 700) gate.ok = true;
      }, 40);
    }).catch(function () { gateFailed = true; gateStream = null; });
  }
  function stopGate() {
    clearInterval(gateTimer); gateTimer = 0; gate.ok = false; gate.floor = 0;
    if (gateStream && gateStream.getTracks) gateStream.getTracks().forEach(function (t) { t.stop(); });
    gateStream = null;
    if (gateCtx) { try { gateCtx.close(); } catch (e) {} gateCtx = null; }
  }
  function gateGiveUp() { gateFailed = true; stopGate(); }   // the phone can't share the mic: carry on without it
  // Filler and stray sounds the recogniser turns into words ("hmm", "uh", "आ") never count as the caller talking.
  var FILLER = /^(?:h+m+|u+h+|u+m+|a+h+|e+r+|o+h+|हम्म+|हुम्?म*|अ+|आ+|उ+|ओ+|ऊ+|हं+|ह+)$/;
  function meaningful(t) { return words(t).filter(function (w) { return !FILLER.test(w); }).length > 0; }
  // Did this utterance come from someone close to the phone? Without the gate, trust the recogniser.
  function nearVoice() {
    if (!gate.ok) return true;
    if (gate.voiced >= 280) { gate.misses = 0; return true; }
    if (++gate.misses >= 2) { gate.misses = 0; gate.k = Math.max(2, gate.k - 0.5); return true; }   // a quiet caller: ease the gate
    return false;
  }

  function listen() {
    if (!inCall) return;
    stopBarge();
    try { rec && rec.abort(); } catch (e) {}
    var me = rec = new SR();   // events from an older, aborted round are ignored below
    rec.lang = lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    var finalText = "";
    startGate(); gate.voiced = 0;
    setCall("listening", lang === "hi-IN" ? "सुन रही हूँ…" : "Listening…");
    rec.onresult = function (e) {
      if (rec !== me) return;
      var s = "";
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var alt = e.results[i][0];
        s += alt.transcript;
        // a final result the recogniser itself doubts (muffled, far away, half a word) is dropped
        if (e.results[i].isFinal && !(alt.confidence > 0 && alt.confidence < 0.35)) finalText += alt.transcript;
      }
      caption.textContent = s;
    };
    rec.onerror = function (e) {
      if (e.error === "audio-capture" && gateStream) { gateGiveUp(); return; }   // onend restarts listening without the gate
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        endCall();
        say("bot", "I couldn't use your microphone. You can type here instead, or I can have the team call you.");
        setChips(["Request a call back"]);
      }
    };
    rec.onend = function () {
      if (!inCall || rec !== me) return;
      var said = finalText.trim();
      if (said && (!meaningful(said) || !nearVoice())) { caption.textContent = ""; return listen(); }   // background noise, not the caller
      if (!said) {
        if (++silent >= 2) { setCall("idle", lang === "hi-IN" ? "बोलने के लिए टैप करें" : "Tap to talk when you're ready"); talk.hidden = false; return; }
        return listen();
      }
      heardCaller(said);
    };
    try { rec.start(); } catch (e) { setCall("idle", "Tap to talk"); talk.hidden = false; }
  }

  // ------------------------------------------------------------------ utils
  function el(tag, cls) { var x = d.createElement(tag); if (cls) x.className = cls; return x; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function linkify(s) {
    return s.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, function (u) {
      var raw = u.replace(/&amp;/g, "&"), href = raw, label = raw;
      try { var p = new URL(raw); if (/(^|\.)droners\.in$/.test(p.hostname) || p.hostname === location.hostname) { href = p.pathname + p.hash; label = "droners.in" + p.pathname.replace(/\/$/, ""); } } catch (e) {}
      var ext = /^https?:/.test(href);
      return '<a href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : "") + ">" + esc(label) + "</a>";
    });
  }
})();
