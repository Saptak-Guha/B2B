/*! AdmitFlow AI chat widget — <script src=".../widget.js" data-key="pk_..." async></script> */
(function () {
  "use strict";
  var script = document.currentScript || document.querySelector('script[data-key^="pk_"]');
  if (!script || window.__admitflowLoaded) return;
  window.__admitflowLoaded = true;
  var KEY = script.getAttribute("data-key");
  var API = (script.getAttribute("data-api") || new URL(script.src).origin) + "/api/v1/public/widget/" + KEY;
  var STORE = "admitflow:" + KEY;

  function load() { try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch (e) { return {}; } }
  function save(v) { try { localStorage.setItem(STORE, JSON.stringify(v)); } catch (e) {} }
  var state = load();
  if (!state.visitor) { state.visitor = "v_" + Math.random().toString(36).slice(2) + Date.now().toString(36); save(state); }

  function api(path, opts) {
    opts = opts || {};
    return fetch(API + path, {
      method: opts.method || "GET",
      headers: opts.body ? { "Content-Type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error((d.detail && (d.detail.message || d.detail)) || "Something went wrong"); e.status = r.status; throw e; }
        return d;
      });
    });
  }

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "text") n.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  var host = el("div", { id: "admitflow-widget" });
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: "open" });

  api("/config").then(init).catch(function (e) { console.warn("[AdmitFlow] widget disabled:", e.message); host.remove(); });

  function init(cfg) {
    var color = (cfg.branding && cfg.branding.primary_color) || "#0F766E";
    var title = (cfg.branding && cfg.branding.title) || cfg.institute_name;
    root.appendChild(el("style", { text: [
      ":host{all:initial}",
      "*{box-sizing:border-box;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}",
      ".fab{position:fixed;right:20px;bottom:20px;width:58px;height:58px;border-radius:50%;border:0;background:" + color + ";color:#fff;cursor:pointer;box-shadow:0 8px 24px rgba(15,23,42,.25);z-index:2147483000;display:flex;align-items:center;justify-content:center}",
      ".fab:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #a5b4fc;outline-offset:2px}",
      ".panel{position:fixed;right:20px;bottom:90px;width:370px;max-width:calc(100vw - 24px);height:560px;max-height:calc(100vh - 110px);background:#fff;color:#0f172a;border-radius:16px;box-shadow:0 20px 50px rgba(15,23,42,.3);z-index:2147483000;display:flex;flex-direction:column;overflow:hidden;border:1px solid #e2e8f0}",
      ".panel[hidden]{display:none}",
      "@media (max-width:480px){.panel{right:0;bottom:0;width:100vw;max-width:100vw;height:100%;max-height:100%;border-radius:0}.panel:not([hidden])~.fab{display:none}}",
      ".hd{background:" + color + ";color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between}",
      ".hd b{font-size:15px}.hd small{display:block;opacity:.85;font-size:12px}",
      ".x{background:transparent;border:0;color:#fff;font-size:22px;cursor:pointer;line-height:1}",
      ".body{flex:1;overflow-y:auto;padding:14px;background:#f8fafc;display:flex;flex-direction:column;gap:8px}",
      ".m{max-width:85%;padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}",
      ".in{align-self:flex-end;background:" + color + ";color:#fff;border-bottom-right-radius:4px}",
      ".out{align-self:flex-start;background:#fff;border:1px solid #e2e8f0;border-bottom-left-radius:4px}",
      ".sys{align-self:center;background:#eef2ff;color:#3730a3;font-size:12px;border-radius:10px;text-align:center}",
      ".ft{border-top:1px solid #e2e8f0;padding:10px;display:flex;gap:8px;background:#fff}",
      ".ft input{flex:1;border:1px solid #cbd5e1;border-radius:10px;padding:10px;font-size:16px}",
      ".btn{background:" + color + ";color:#fff;border:0;border-radius:10px;padding:10px 14px;font-size:14px;cursor:pointer;font-weight:600}",
      ".btn[disabled]{opacity:.6;cursor:default}",
      ".ghost{background:#fff;color:" + color + ";border:1px solid " + color + ";border-radius:999px;padding:6px 10px;font-size:12px;cursor:pointer}",
      ".chips{display:flex;gap:6px;flex-wrap:wrap;padding:8px 10px 0;background:#fff}",
      "form{padding:16px;display:flex;flex-direction:column;gap:10px;overflow-y:auto}",
      "label{font-size:13px;color:#334155;display:flex;flex-direction:column;gap:4px}",
      "label.c{flex-direction:row;align-items:flex-start;gap:8px;font-size:12px;color:#475569}",
      "form input,form select{border:1px solid #cbd5e1;border-radius:10px;padding:10px;font-size:14px;width:100%}",
      ".err{color:#b91c1c;font-size:12px;min-height:16px}",
      ".slots{display:flex;flex-direction:column;gap:6px}",
      ".slot{text-align:left;background:#fff;border:1px solid #c7d2fe;border-radius:10px;padding:8px 10px;cursor:pointer;font-size:13px}",
      ".dots{align-self:flex-start;color:#64748b;font-size:12px}",
      ".pw{font-size:10px;color:#94a3b8;text-align:center;padding:4px;background:#fff}",
    ].join("") }));

    var panel = el("div", { class: "panel", role: "dialog", "aria-label": "Chat with " + title, hidden: "" });
    var fab = el("button", { class: "fab", "aria-label": "Open admissions chat", onclick: toggle });
    fab.appendChild(svg());
    root.appendChild(panel);
    root.appendChild(fab);

    var header = el("div", { class: "hd" }, [
      el("div", {}, [el("b", { text: title }), el("small", { text: "Admissions assistant · usually replies instantly" })]),
      el("button", { class: "x", "aria-label": "Close chat", text: "×", onclick: toggle }),
    ]);
    panel.appendChild(header);
    var content = el("div", { style: "flex:1;display:flex;flex-direction:column;min-height:0" });
    panel.appendChild(content);
    panel.appendChild(el("div", { class: "pw", text: "AI assistant · answers use the institute's verified information" }));

    var lastTs = null, pollTimer = null, body, input, sendBtn;

    function toggle() {
      if (panel.hasAttribute("hidden")) {
        panel.removeAttribute("hidden");
        fab.setAttribute("aria-expanded", "true");
        if (!content.firstChild) (state.token ? chatView() : formView());
      } else {
        panel.setAttribute("hidden", "");
        fab.setAttribute("aria-expanded", "false");
      }
    }

    function formView() {
      content.textContent = "";
      var err = el("div", { class: "err", role: "alert" });
      var course = el("select", { name: "course" }, [el("option", { value: "", text: "Select a course (optional)" })]);
      (cfg.courses || []).forEach(function (c) { course.appendChild(el("option", { value: c.id, text: c.name })); });
      var f = el("form", { novalidate: "" }, [
        el("div", { style: "font-size:14px;color:#334155", text: "Hi! Share a few details so we can help you with admissions." }),
        el("label", {}, [document.createTextNode("Your name"), el("input", { name: "name", required: "", maxlength: "80", autocomplete: "name" })]),
        el("label", {}, [document.createTextNode("Mobile number"), el("input", { name: "phone", required: "", type: "tel", maxlength: "20", autocomplete: "tel", placeholder: "98xxxxxxxx" })]),
        el("label", {}, [document.createTextNode("Email (optional)"), el("input", { name: "email", type: "email", maxlength: "120", autocomplete: "email" })]),
        el("label", {}, [document.createTextNode("Interested in"), course]),
        el("label", { class: "c" }, [el("input", { type: "checkbox", name: "consent", style: "width:auto;margin-top:2px" }),
          document.createTextNode("I agree to receive course updates and follow-ups on WhatsApp/SMS. I can opt out anytime by replying STOP.")]),
        el("label", { class: "c" }, [el("input", { type: "checkbox", name: "minor", style: "width:auto;margin-top:2px" }),
          document.createTextNode("I am under 18 (a parent/guardian will be contacted for consent).")]),
        err,
        el("button", { class: "btn", type: "submit", text: "Start chat" }),
      ]);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var d = new FormData(f), btn = f.querySelector("button[type=submit]");
        if (!String(d.get("name")).trim() || String(d.get("phone")).replace(/\D/g, "").length < 10) { err.textContent = "Please enter your name and a valid mobile number."; return; }
        btn.disabled = true; err.textContent = "";
        api("/session", { method: "POST", body: {
          name: String(d.get("name")).trim(), phone: String(d.get("phone")).trim(), email: String(d.get("email") || "").trim() || null,
          course_id: d.get("course") || null, consent: !!d.get("consent"), is_minor: d.get("minor") ? true : null, visitor_id: state.visitor,
        } }).then(function (r) {
          state.token = r.session_token; save(state);
          chatView(r.greeting);
        }).catch(function (e) { err.textContent = e.message; btn.disabled = false; });
      });
      content.appendChild(f);
    }

    function chatView(greeting) {
      content.textContent = "";
      body = el("div", { class: "body", "aria-live": "polite" });
      var chips = el("div", { class: "chips" }, [
        el("button", { class: "ghost", text: "📅 Book a demo", onclick: function () { showSlots("demo"); } }),
        el("button", { class: "ghost", text: "🎓 Counselling", onclick: function () { showSlots("counselling"); } }),
        el("button", { class: "ghost", text: "🙋 Talk to a human", onclick: human }),
        el("button", { class: "ghost", text: "Stop follow-ups", onclick: optOut }),
      ]);
      input = el("input", { "aria-label": "Type your message", placeholder: "Ask about courses, fees, batches…", maxlength: "1000" });
      sendBtn = el("button", { class: "btn", text: "Send", onclick: send });
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
      content.appendChild(body);
      content.appendChild(chips);
      content.appendChild(el("div", { class: "ft" }, [input, sendBtn]));
      if (greeting) add("out", greeting);
      poll(true);
      clearInterval(pollTimer);
      pollTimer = setInterval(function () { if (!panel.hasAttribute("hidden")) poll(false); }, 6000);
      input.focus();
    }

    function add(cls, text) {
      var n = el("div", { class: "m " + cls, text: text });
      body.appendChild(n);
      body.scrollTop = body.scrollHeight;
      return n;
    }

    var seen = {};
    function poll(initial) {
      return api("/messages?session_token=" + encodeURIComponent(state.token) + (lastTs ? "&after=" + encodeURIComponent(lastTs) : ""))
        .then(function (r) {
          r.messages.forEach(function (m) {
            lastTs = m.created_at;
            if (seen[m.id]) return;
            seen[m.id] = 1;
            if (!initial && m.direction === "inbound") return;            // already rendered optimistically
            add(m.direction === "inbound" ? "in" : m.sender === "system" ? "sys" : "out", m.body);
          });
        })
        .catch(function (e) { if (e.status === 401) { state.token = null; save(state); formView(); } });
    }

    function send() {
      var text = input.value.trim();
      if (!text) return;
      input.value = ""; sendBtn.disabled = true;
      add("in", text);
      var typing = el("div", { class: "dots", text: "typing…" });
      body.appendChild(typing);
      api("/messages", { method: "POST", body: { session_token: state.token, text: text } })
        .then(function (r) {
          typing.remove();
          // render the stored reply first (single source of truth), then the slot picker under it
          poll(false).then(function () { if (r.offer_booking) showSlots(null); });
        })
        .catch(function (e) { typing.remove(); add("sys", e.message); })
        .then(function () { sendBtn.disabled = false; input.focus(); });
    }

    function showSlots(kind) {
      var box = el("div", { class: "m out" }, [el("div", { text: "Loading available slots…" })]);
      body.appendChild(box); body.scrollTop = body.scrollHeight;
      api("/slots" + (kind ? "?kind=" + kind : "")).then(function (slots) {
        box.textContent = "";
        if (!slots.length) { box.appendChild(el("div", { text: "No open slots right now. Tap “Talk to a human” and a counsellor will arrange a time." })); return; }
        box.appendChild(el("div", { text: "Pick a slot:", style: "margin-bottom:6px" }));
        var list = el("div", { class: "slots" });
        slots.slice(0, 8).forEach(function (s) {
          var d = new Date(s.starts_at);
          var label = (s.kind === "demo" ? "Demo class · " : "Counselling · ") +
            d.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
          list.appendChild(el("button", { class: "slot", text: label, onclick: function () { book(s.id, box); } }));
        });
        box.appendChild(list);
      }).catch(function (e) { box.textContent = e.message; });
    }

    function book(slotId, box) {
      box.textContent = "Booking…";
      api("/book", { method: "POST", body: { session_token: state.token, slot_id: slotId } })
        .then(function (r) {
          box.textContent = "Booked! ";
          box.appendChild(el("div", {}, [el("a", { href: r.calendar_link, target: "_blank", rel: "noopener noreferrer", text: "Add to Google Calendar", style: "font-size:12px" })]));
          poll(false);
        })
        .catch(function (e) { box.textContent = e.message + " "; box.appendChild(el("button", { class: "ghost", text: "See other slots", onclick: function () { box.remove(); showSlots(null); } })); });
    }

    function human() {
      api("/human", { method: "POST", body: { session_token: state.token } })
        .then(function () { poll(false); })
        .catch(function (e) { add("sys", e.message); });
    }

    function optOut() {
      api("/opt-out", { method: "POST", body: { session_token: state.token } })
        .then(function () { add("sys", "You won't receive automated follow-ups. You can still chat here anytime."); })
        .catch(function (e) { add("sys", e.message); });
    }
  }

  function svg() {
    var ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
    s.setAttribute("width", "26"); s.setAttribute("height", "26"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2"); s.setAttribute("aria-hidden", "true");
    p.setAttribute("d", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z");
    s.appendChild(p);
    return s;
  }
})();
