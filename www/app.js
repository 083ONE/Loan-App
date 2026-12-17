/* Loan Book app. Data lives only on this device (localStorage). */
(function () {
  "use strict";
  var C = window.LoanCore;
  var VERSION = "1.0.0";
  var KEY = "loanbook-v1";

  // ---------- tiny DOM helper ----------
  function h(tag, attrs) {
    var e = document.createElement(tag);
    attrs = attrs || {};
    for (var k in attrs) {
      var v = attrs[k];
      if (k === "class") e.className = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (var i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (c) {
        if (c == null || c === false) return;
        e.append(c.nodeType ? c : document.createTextNode(String(c)));
      });
    }
    return e;
  }
  function $(s) { return document.querySelector(s); }
  function money(n) { return "₹" + (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
  function fdate(s) { return C.parseISO(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var PER = { day: "day", week: "week", month: "month" };

  // ---------- storage ----------
  var storageOK = true;
  function fresh() { return { v: 1, pin: null, loans: [], settings: { remind: true, time: "09:00" } }; }
  function migrate(d) {
    if (!d || typeof d !== "object") return fresh();
    d.v = d.v || 1;
    d.loans = Array.isArray(d.loans) ? d.loans : [];
    d.settings = Object.assign({ remind: true, time: "09:00" }, d.settings || {});
    // future versions: add `if (d.v < 2) { ...; d.v = 2; }` blocks here so old data keeps working
    return d;
  }
  function load() {
    try { var s = localStorage.getItem(KEY); if (s) return migrate(JSON.parse(s)); } catch (e) { storageOK = false; }
    return fresh();
  }
  var state = load();
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageOK = true; } catch (e) { storageOK = false; }
    scheduleSoon();
  }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

  // ---------- UI state ----------
  var ui = { tab: "home", detail: null, filter: "active", q: "" };
  var locked = true, hiddenAt = 0;

  // ---------- PIN ----------
  async function hashPin(pin, salt) {
    var text = salt + ":" + pin;
    try {
      var buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    } catch (e) {
      var x = 5381; for (var i = 0; i < text.length; i++) x = ((x << 5) + x + text.charCodeAt(i)) | 0;
      return "f" + x;
    }
  }
  function lockScreen(opts) {
    // opts: {title, sub, onDone(pin) -> Promise<string|undefined>  (return error text to retry), cancel}
    var buf = "";
    var dots = h("div", { class: "dots" });
    var msg = h("div", { class: "err" });
    var root = $("#lockRoot");
    function draw() {
      dots.replaceChildren.apply(dots, [0, 1, 2, 3].map(function (i) { return h("i", { class: i < buf.length ? "f" : "" }); }));
    }
    async function press(d) {
      if (buf.length >= 4) return;
      buf += d; draw();
      if (buf.length === 4) {
        var pin = buf;
        var err = await opts.onDone(pin);
        if (err) { msg.textContent = err; buf = ""; draw(); }
      }
    }
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(function (d) { return h("button", { onclick: function () { press(d); } }, d); });
    var bottomLeft = opts.extra ? h("button", { class: "ghost", onclick: opts.extra.fn }, opts.extra.label) : h("span");
    var del = h("button", { class: "ghost", onclick: function () { buf = buf.slice(0, -1); draw(); } }, "⌫");
    root.replaceChildren(h("div", { class: "lock" },
      h("h1", null, opts.title), h("div", { class: "sub" }, opts.sub || ""),
      dots, msg,
      h("div", { class: "pad" }, keys, bottomLeft, h("button", { onclick: function () { press("0"); } }, "0"), del)
    ));
    draw();
  }
  function unlockUI() { $("#lockRoot").replaceChildren(); locked = false; render(); scheduleSoon(); }
  function startLock() {
    locked = true;
    if (!state.pin) { setupPin(); return; }
    lockScreen({
      title: "Loan Book", sub: "Enter your PIN",
      onDone: async function (pin) {
        var hsh = await hashPin(pin, state.pin.salt);
        if (hsh === state.pin.hash) { unlockUI(); return; }
        return "Wrong PIN. Try again.";
      },
      extra: { label: "Forgot?", fn: forgotPin }
    });
  }
  function setupPin(afterDone) {
    var first = null;
    function step1() {
      first = null;
      lockScreen({ title: afterDone ? "New PIN" : "Create a PIN", sub: "Choose 4 digits. Write it down: it can't be recovered.",
        onDone: async function (pin) { first = pin; step2(); },
        extra: afterDone ? { label: "Cancel", fn: function () { $("#lockRoot").replaceChildren(); } } : null });
    }
    function step2() {
      lockScreen({ title: "Confirm PIN", sub: "Enter the same 4 digits again",
        onDone: async function (pin) {
          if (pin !== first) { setTimeout(step1, 0); return; }
          var salt = uid();
          state.pin = { salt: salt, hash: await hashPin(pin, salt) };
          persist();
          if (afterDone) { $("#lockRoot").replaceChildren(); locked = false; render(); afterDone(); } else unlockUI();
        } });
    }
    step1();
  }
  function forgotPin() {
    $("#lockRoot").replaceChildren();
    var body = h("div", null,
      h("p", null, "There is no way to recover a lost PIN, because nothing is stored online."),
      h("p", null, "You can reset the app. This erases every loan on this phone. If you have a backup, you can restore it afterwards in Settings."),
      h("div", { class: "row" },
        h("button", { class: "btn", onclick: function () { closeModal(); startLock(); } }, "Back"),
        h("button", { class: "btn danger", onclick: function () { state = fresh(); persist(); closeModal(); startLock(); } }, "Erase and reset")));
    openModal("Forgot PIN?", body, true);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) hiddenAt = Date.now();
    else if (!locked && hiddenAt && Date.now() - hiddenAt > 60000) startLock();
  });

  // ---------- modals ----------
  function closeModal() { $("#modalRoot").replaceChildren(); }
  function openModal(title, body, noDismiss) {
    var ov = h("div", { class: "overlay", onmousedown: function (e) { if (!noDismiss && e.target === ov) closeModal(); } },
      h("div", { class: "modal" }, h("h2", null, title), body));
    $("#modalRoot").replaceChildren(ov);
  }
  function field(label, input) { return h("div", { class: "field" }, h("label", null, label), input); }
  function seg(options, value, onchange) {
    var wrap = h("div", { class: "seg" });
    function draw() {
      wrap.replaceChildren.apply(wrap, options.map(function (o) {
        return h("button", { type: "button", class: o[0] === value ? "on" : "", onclick: function () { value = o[0]; onchange(value); draw(); } }, o[1]);
      }));
    }
    draw();
    return wrap;
  }

  // ---------- derived ----------
  function rows() {
    return state.loans.map(function (l) { return { l: l, s: C.status(l) }; });
  }

  // ---------- views ----------
  function render() {
    if (locked) return;
    var app = $("#app"), nav = $("#nav");
    nav.hidden = false;
    nav.replaceChildren.apply(nav, [["home", "Home"], ["loans", "Loans"], ["settings", "Settings"]].map(function (t) {
      return h("button", { class: (ui.tab === t[0] && !ui.detail) ? "on" : "", onclick: function () { ui.tab = t[0]; ui.detail = null; render(); window.scrollTo(0, 0); } }, t[1]);
    }));
    var note = !storageOK ? h("div", { class: "note" }, "This browser is not saving data. Your loans will be lost when you close it.") : null;
    var view;
    if (ui.detail) view = detailView(ui.detail);
    else if (ui.tab === "home") view = homeView();
    else if (ui.tab === "loans") view = loansView();
    else view = settingsView();
    app.replaceChildren(note, view);
    var fab = $("#fab");
    if (fab) fab.remove();
    if (!ui.detail && ui.tab !== "settings") {
      document.body.append(h("button", { id: "fab", class: "btn primary fab", onclick: function () { loanForm(null); } }, "+ New loan"));
    }
  }

  function badge(s) {
    if (s.settled) return h("span", { class: "badge paid" }, "Paid");
    if (s.overdueAmt > 0) return h("span", { class: "badge over" }, "Overdue");
    if (s.dueTodayAmt > 0) return h("span", { class: "badge today" }, "Due today");
    return null;
  }
  function loanItem(r, showDue) {
    var l = r.l, s = r.s;
    var amtMain = showDue === "today" ? s.dueTodayAmt : showDue === "over" ? s.overdueAmt : s.balance;
    var small = showDue === "today" ? "to collect today" : showDue === "over" ? s.overdueCount + " late · " + (s.next ? "since " + fdate(s.next.due) : "") : "of " + money(s.total);
    var pct = s.total > 0 ? Math.min(100, s.paid / s.total * 100) : 0;
    return h("div", { class: "card" },
      h("button", { class: "item", onclick: function () { ui.detail = l.id; render(); window.scrollTo(0, 0); } },
        h("div", null, h("div", { class: "name" }, l.name, badge(s)),
          h("div", { class: "meta" }, l.rate + "% / " + PER[l.ratePer] + " · " + (s.next && !s.settled ? "next " + fdate(s.next.due) : s.settled ? "closed" : "ends " + fdate(s.endDate)))),
        h("div", { class: "amt" }, money(amtMain), h("small", null, small))),
      h("div", { class: "prog" }, h("i", { style: "width:" + pct + "%" })));
  }

  function homeView() {
    var rs = rows();
    var pending = 0, collected = 0, overdue = 0, today = 0, active = 0;
    rs.forEach(function (r) {
      collected += r.s.paid; pending += r.s.balance; overdue += r.s.overdueAmt; today += r.s.dueTodayAmt;
      if (!r.s.settled) active++;
    });
    var dueToday = rs.filter(function (r) { return r.s.dueTodayAmt > 0; });
    var late = rs.filter(function (r) { return r.s.overdueAmt > 0; }).sort(function (a, b) { return a.s.next.due < b.s.next.due ? -1 : 1; });
    var wrap = h("div", null,
      h("div", { class: "top" }, h("div", null, h("h1", null, "Loan Book"), h("div", { class: "sub" }, new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }))),
        h("button", { class: "btn small", onclick: startLock }, "Lock")),
      h("div", { class: "tiles" },
        h("div", { class: "tile hero" }, h("div", { class: "l" }, "Still to collect"), h("div", { class: "v" }, money(pending))),
        h("div", { class: "tile" }, h("div", { class: "l" }, "Collect today"), h("div", { class: "v" }, money(today))),
        h("div", { class: "tile" + (overdue > 0 ? " bad" : "") }, h("div", { class: "l" }, "Overdue"), h("div", { class: "v" }, money(overdue))),
        h("div", { class: "tile" }, h("div", { class: "l" }, "Collected so far"), h("div", { class: "v" }, money(collected))),
        h("div", { class: "tile" }, h("div", { class: "l" }, "Active loans"), h("div", { class: "v" }, String(active)))));
    if (late.length) { wrap.append(h("h3", null, "Overdue")); late.forEach(function (r) { wrap.append(loanItem(r, "over")); }); }
    if (dueToday.length) { wrap.append(h("h3", null, "Due today")); dueToday.forEach(function (r) { wrap.append(loanItem(r, "today")); }); }
    if (!late.length && !dueToday.length) {
      wrap.append(h("div", { class: "empty" }, state.loans.length ? "Nothing to collect today. All clear." : "No loans yet. Tap “+ New loan” to add the first one."));
    }
    return wrap;
  }

  function loansView() {
    var rs = rows();
    var counts = { active: 0, overdue: 0, paid: 0, all: rs.length };
    rs.forEach(function (r) { if (r.s.settled) counts.paid++; else { counts.active++; if (r.s.overdueAmt > 0) counts.overdue++; } });
    var q = ui.q.trim().toLowerCase();
    var shown = rs.filter(function (r) {
      if (ui.filter === "active" && r.s.settled) return false;
      if (ui.filter === "overdue" && !(r.s.overdueAmt > 0)) return false;
      if (ui.filter === "paid" && !r.s.settled) return false;
      if (q && ((r.l.name || "") + " " + (r.l.phone || "") + " " + (r.l.notes || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    shown.sort(function (a, b) {
      if (a.s.settled !== b.s.settled) return a.s.settled ? 1 : -1;
      var ad = a.s.next ? a.s.next.due : "9999", bd = b.s.next ? b.s.next.due : "9999";
      return ad < bd ? -1 : ad > bd ? 1 : 0;
    });
    var search = h("input", { type: "search", placeholder: "Search name or phone", value: ui.q });
    var list = h("div");
    function fill() {
      list.replaceChildren();
      if (!shown.length) list.append(h("div", { class: "empty" }, rs.length ? "No loans match." : "No loans yet."));
      shown.forEach(function (r) { list.append(loanItem(r)); });
    }
    search.addEventListener("input", function () {
      ui.q = search.value; q = ui.q.trim().toLowerCase();
      shown = rs.filter(function (r) {
        if (ui.filter === "active" && r.s.settled) return false;
        if (ui.filter === "overdue" && !(r.s.overdueAmt > 0)) return false;
        if (ui.filter === "paid" && !r.s.settled) return false;
        return !q || ((r.l.name || "") + " " + (r.l.phone || "") + " " + (r.l.notes || "")).toLowerCase().indexOf(q) >= 0;
      });
      fill();
    });
    fill();
    var chips = h("div", { class: "chips" }, [["active", "Active"], ["overdue", "Overdue"], ["paid", "Paid"], ["all", "All"]].map(function (d) {
      return h("button", { class: "chip" + (ui.filter === d[0] ? " on" : ""), onclick: function () { ui.filter = d[0]; render(); } }, d[1] + " " + counts[d[0]]);
    }));
    return h("div", null, h("div", { class: "top" }, h("h1", null, "Loans")), search, chips, list);
  }

  function detailView(id) {
    var l = state.loans.filter(function (x) { return x.id === id; })[0];
    if (!l) { ui.detail = null; return homeView(); }
    var s = C.status(l);
    var wrap = h("div");
    var tel = (l.phone || "").replace(/[^0-9+]/g, "");
    wrap.append(h("div", { class: "top" },
      h("button", { class: "btn small", onclick: function () { ui.detail = null; render(); } }, "‹ Back"),
      h("div", null, badge(s))));
    wrap.append(h("h1", null, l.name));
    if (l.phone) wrap.append(tel ? h("a", { href: "tel:" + tel, class: "sub" }, l.phone) : h("div", { class: "sub" }, l.phone));
    var card = h("div", { class: "card", style: "margin-top:12px" },
      h("div", { class: "kv" },
        kv("Lent", money(l.principal)), kv("Balance", money(s.balance)),
        kv("Interest", l.rate + "% / " + PER[l.ratePer]), kv("Total to get back", money(s.total)),
        kv("Repaid", money(s.paid)), kv("Ends", fdate(s.endDate)),
        kv("Started", fdate(l.start)), kv("Type", l.mode === "interest" ? "Interest only, principal at end" : "Principal + interest installments")),
      h("div", { class: "prog" }, h("i", { style: "width:" + (s.total > 0 ? Math.min(100, s.paid / s.total * 100) : 0) + "%" })));
    wrap.append(card);
    if (l.notes) wrap.append(h("div", { class: "sub", style: "white-space:pre-wrap;margin-bottom:10px" }, l.notes));
    wrap.append(h("div", { class: "row", style: "margin-bottom:6px" },
      s.settled ? null : h("button", { class: "btn primary", onclick: function () { paymentForm(l, s); } }, "+ Record payment"),
      h("button", { class: "btn", onclick: function () { loanForm(l); } }, "Edit")));
    wrap.append(h("h3", null, "Schedule"));
    var sc = h("div", { class: "card" });
    var today = C.todayISO();
    s.items.forEach(function (it, i) {
      var cls = "sched" + (it.left <= 0.005 ? " done" : it.due < today ? " over" : "");
      sc.append(h("div", { class: cls }, h("span", null, (i + 1) + ". " + fdate(it.due)),
        h("span", null, it.left <= 0.005 ? money(it.amount) : (it.paid > 0 ? money(it.left) + " left of " + money(it.amount) : money(it.amount)))));
    });
    wrap.append(sc);
    wrap.append(h("h3", null, "Payments received"));
    var pays = (l.payments || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var pc = h("div", { class: "card" });
    if (!pays.length) pc.append(h("div", { class: "empty" }, "None yet"));
    pays.forEach(function (p) {
      pc.append(h("div", { class: "pay" },
        h("div", null, fdate(p.date), p.note ? h("span", { class: "sub" }, " · " + p.note) : null),
        h("div", null, h("b", null, money(p.amount)), h("button", { title: "Remove", onclick: function () { confirmBox("Remove this payment?", money(p.amount) + " on " + fdate(p.date), "Remove", function () { l.payments = l.payments.filter(function (x) { return x.id !== p.id; }); persist(); render(); }); } }, "×"))));
    });
    wrap.append(pc);
    wrap.append(h("div", { style: "margin-top:14px" }, h("button", { class: "btn danger block", onclick: function () {
      confirmBox("Delete this loan?", "This removes " + l.name + " and all payments. This can't be undone.", "Delete", function () {
        state.loans = state.loans.filter(function (x) { return x.id !== l.id; }); persist(); ui.detail = null; render(); });
    } }, "Delete loan")));
    return wrap;
  }
  function kv(k, v) { return h("div", null, h("span", null, k), h("b", null, v)); }

  function confirmBox(title, text, okLabel, onOk) {
    openModal(title, h("div", null, h("p", null, text), h("div", { class: "row" },
      h("button", { class: "btn", onclick: closeModal }, "Cancel"),
      h("button", { class: "btn danger", onclick: function () { closeModal(); onOk(); } }, okLabel))));
  }

  // ---------- forms ----------
  function loanForm(existing) {
    var l = existing || {};
    var f = { ratePer: l.ratePer || "month", mode: l.mode || "emi" };
    var name = h("input", { placeholder: "Person's name", value: l.name || "" });
    var phone = h("input", { type: "tel", placeholder: "Optional", value: l.phone || "" });
    var amt = h("input", { type: "number", inputmode: "decimal", min: "0", step: "any", placeholder: "0", value: l.principal != null ? l.principal : "" });
    var rate = h("input", { type: "number", inputmode: "decimal", min: "0", step: "any", value: l.rate != null ? l.rate : 3 });
    var periods = h("input", { type: "number", inputmode: "numeric", min: "1", step: "1", value: l.periods || "" });
    var start = h("input", { type: "date", value: l.start || C.todayISO() });
    var notes = h("textarea", { rows: "2", placeholder: "Reason, guarantee, anything to remember" }); notes.value = l.notes || "";
    var preview = h("div", { class: "preview" });
    var err = h("div", { class: "err" });
    var perLabel = h("label", null, "Number of months");
    function draft() {
      return { principal: parseFloat(amt.value), rate: parseFloat(rate.value) || 0, ratePer: f.ratePer, mode: f.mode, periods: parseInt(periods.value, 10), start: start.value };
    }
    function upd() {
      perLabel.textContent = "Number of " + f.ratePer + "s";
      var d = draft();
      if (!(d.principal > 0) || !(d.periods > 0) || !d.start) { preview.textContent = "Fill in the amount and number of " + f.ratePer + "s to see the totals."; return; }
      var s = C.status(Object.assign({ payments: [] }, d));
      var first = s.items[0].amount, last = s.items[s.items.length - 1].amount;
      preview.replaceChildren(
        h("div", null, "Interest: ", h("b", null, money(s.interestTotal))),
        h("div", null, "Total to get back: ", h("b", null, money(s.total))),
        h("div", null, f.mode === "interest"
          ? ["Each ", f.ratePer, ": ", h("b", null, money(first)), " (last one ", h("b", null, money(last)), ")"]
          : ["Each ", f.ratePer, ": ", h("b", null, money(first))]),
        h("div", null, "Ends on ", h("b", null, fdate(s.endDate))));
    }
    [amt, rate, periods, start].forEach(function (i) { i.addEventListener("input", upd); });
    var perSeg = seg([["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]], f.ratePer, function (v) { f.ratePer = v; upd(); });
    var modeSeg = seg([["emi", "Principal + interest"], ["interest", "Interest only"]], f.mode, function (v) { f.mode = v; upd(); });
    var save = h("button", { class: "btn primary", onclick: function () {
      var d = draft();
      if (!name.value.trim()) { err.textContent = "Enter the person's name."; return; }
      if (!(d.principal > 0)) { err.textContent = "Enter the amount lent."; return; }
      if (!(d.periods >= 1)) { err.textContent = "Enter how many " + f.ratePer + "s the loan runs."; return; }
      if (!d.start) { err.textContent = "Pick the start date."; return; }
      var obj = Object.assign({}, l, d, { id: l.id || uid(), name: name.value.trim(), phone: phone.value.trim(), notes: notes.value.trim(), payments: l.payments || [], createdAt: l.createdAt || Date.now() });
      if (!existing) state.loans.push(obj);
      else state.loans = state.loans.map(function (x) { return x.id === obj.id ? obj : x; });
      persist(); closeModal(); ui.detail = obj.id; render(); window.scrollTo(0, 0);
    } }, existing ? "Save changes" : "Add loan");
    openModal(existing ? "Edit loan" : "New loan", h("div", null,
      field("Name", name),
      h("div", { class: "row" }, field("Amount lent (₹)", amt), field("Phone", phone)),
      field("Interest charged", perSeg),
      h("div", { class: "row" }, field("Interest %", rate), h("div", { class: "field" }, perLabel, periods)),
      field("How it is paid back", modeSeg),
      field("Start date", start),
      preview, field("Notes", notes), err,
      h("div", { class: "row" }, h("button", { class: "btn", onclick: closeModal }, "Cancel"), save)));
    upd();
  }

  function paymentForm(l, s) {
    var amt = h("input", { type: "number", inputmode: "decimal", min: "0", step: "any", placeholder: "0" });
    var date = h("input", { type: "date", value: C.todayISO() });
    var note = h("input", { placeholder: "Cash, UPI, part payment…" });
    var err = h("div", { class: "err" });
    var quick = h("div", { class: "row", style: "margin:-4px 0 12px" });
    if (s.next) quick.append(h("button", { class: "btn small", onclick: function () { amt.value = s.next.left; } }, "Next: " + money(s.next.left)));
    quick.append(h("button", { class: "btn small", onclick: function () { amt.value = s.balance; } }, "All: " + money(s.balance)));
    var save = h("button", { class: "btn primary", onclick: function () {
      var a = parseFloat(amt.value);
      if (!(a > 0)) { err.textContent = "Enter the amount received."; return; }
      if (!date.value) { err.textContent = "Pick a date."; return; }
      l.payments = (l.payments || []).concat([{ id: uid(), date: date.value, amount: a, note: note.value.trim() }]);
      persist(); closeModal(); render();
    } }, "Save payment");
    openModal("Payment from " + l.name, h("div", null,
      h("div", { class: "sub", style: "margin-bottom:10px" }, "Balance: " + money(s.balance)),
      field("Amount received (₹)", amt), quick, field("Date", date), field("Note", note), err,
      h("div", { class: "row" }, h("button", { class: "btn", onclick: closeModal }, "Cancel"), save)));
    setTimeout(function () { amt.focus(); }, 60);
  }

  // ---------- settings / backup ----------
  function settingsView() {
    var native = isNative();
    var remind = h("input", { type: "checkbox", checked: state.settings.remind ? "checked" : null, style: "width:auto" });
    remind.checked = !!state.settings.remind;
    remind.addEventListener("change", function () { state.settings.remind = remind.checked; persist(); });
    var time = h("input", { type: "time", value: state.settings.time });
    time.addEventListener("change", function () { if (time.value) { state.settings.time = time.value; persist(); } });
    return h("div", null,
      h("div", { class: "top" }, h("h1", null, "Settings")),
      h("div", { class: "card", style: "padding:14px" },
        h("h3", { style: "margin-top:0" }, "Reminders"),
        h("label", { style: "display:flex;gap:10px;align-items:center;margin-bottom:12px" }, remind, "Remind me on due dates"),
        field("Reminder time", time),
        h("div", { class: "sub" }, native ? "Reminders are set on this phone and work without internet." : "Reminders only work in the Android app, not in a browser.")),
      h("div", { class: "card", style: "padding:14px" },
        h("h3", { style: "margin-top:0" }, "Security"),
        h("button", { class: "btn block", onclick: function () { setupPin(function () { ui.tab = "settings"; render(); }); } }, "Change PIN")),
      h("div", { class: "card", style: "padding:14px" },
        h("h3", { style: "margin-top:0" }, "Backup"),
        h("div", { class: "sub", style: "margin-bottom:10px" }, "Everything is stored only on this phone. Save a backup now and then, and keep it somewhere safe (WhatsApp to yourself, email, Drive)."),
        h("div", { class: "row" },
          h("button", { class: "btn", onclick: exportBackup }, "Save backup"),
          h("button", { class: "btn", onclick: importBackup }, "Restore backup"))),
      h("div", { class: "sub", style: "text-align:center;margin-top:16px" }, "Loan Book v" + VERSION));
  }

  function backupText() {
    return JSON.stringify({ app: "loanbook", v: state.v, exportedAt: new Date().toISOString(), loans: state.loans, settings: state.settings }, null, 1);
  }
  function exportBackup() {
    var text = backupText();
    var ta = h("textarea", { rows: "8", readonly: "readonly", style: "font-size:11px;font-family:monospace" }); ta.value = text;
    var msg = h("div", { class: "sub", style: "min-height:18px;margin:6px 0" });
    function copy() {
      ta.focus(); ta.select();
      var p;
      try { p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(); } catch (e) { p = Promise.reject(); }
      p.then(function () { msg.textContent = "Copied. Paste it into WhatsApp, email or Notes."; }, function () {
        try { document.execCommand("copy"); msg.textContent = "Copied. Paste it into WhatsApp, email or Notes."; } catch (e) { msg.textContent = "Select the text above and copy it."; }
      });
    }
    function download() {
      try {
        var a = h("a", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: "loanbook-backup-" + C.todayISO() + ".json" });
        document.body.append(a); a.click(); a.remove();
        msg.textContent = "If nothing downloaded, use Copy instead.";
      } catch (e) { msg.textContent = "Download isn't available here. Use Copy."; }
    }
    openModal("Save backup", h("div", null, ta, msg,
      h("div", { class: "row" }, h("button", { class: "btn primary", onclick: copy }, "Copy"), h("button", { class: "btn", onclick: download }, "Download file")),
      h("div", { style: "margin-top:10px" }, h("button", { class: "btn block", onclick: closeModal }, "Close"))));
  }
  function importBackup() {
    var ta = h("textarea", { rows: "7", placeholder: "Paste backup text here", style: "font-size:11px;font-family:monospace" });
    var file = h("input", { type: "file", accept: ".json,application/json,text/plain" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0]; if (!f) return;
      var r = new FileReader(); r.onload = function () { ta.value = String(r.result || ""); }; r.readAsText(f);
    });
    var err = h("div", { class: "err" });
    openModal("Restore backup", h("div", null,
      h("div", { class: "sub", style: "margin-bottom:8px" }, "This replaces all loans on this phone with the backup."),
      field("Choose a backup file", file), field("Or paste the backup text", ta), err,
      h("div", { class: "row" }, h("button", { class: "btn", onclick: closeModal }, "Cancel"),
        h("button", { class: "btn primary", onclick: function () {
          var d;
          try { d = JSON.parse(ta.value); } catch (e) { err.textContent = "That doesn't look like a backup."; return; }
          if (!d || d.app !== "loanbook" || !Array.isArray(d.loans)) { err.textContent = "That doesn't look like a Loan Book backup."; return; }
          var ok = d.loans.every(function (l) { return l && typeof l.name === "string" && typeof l.principal === "number" && typeof l.start === "string" && l.periods >= 1; });
          if (!ok) { err.textContent = "The backup has damaged entries."; return; }
          state.loans = d.loans.map(function (l) { l.payments = Array.isArray(l.payments) ? l.payments : []; return l; });
          state.settings = Object.assign(state.settings, d.settings || {});
          state = migrate(state);
          persist(); closeModal(); ui.detail = null; ui.tab = "home"; render();
        } }, "Restore"))));
  }

  // ---------- reminders (Capacitor local notifications; no-op in a browser) ----------
  function isNative() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
  var schedTimer = null;
  function scheduleSoon() { clearTimeout(schedTimer); schedTimer = setTimeout(scheduleReminders, 800); }
  async function scheduleReminders() {
    if (locked && !state.pin) return;
    var LN = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications;
    if (!isNative() || !LN) return;
    try {
      var pend = await LN.getPending();
      if (pend && pend.notifications && pend.notifications.length) await LN.cancel({ notifications: pend.notifications });
      if (!state.settings.remind) return;
      var perm = await LN.checkPermissions();
      if (perm.display !== "granted") { perm = await LN.requestPermissions(); if (perm.display !== "granted") return; }
      var hm = (state.settings.time || "09:00").split(":");
      var now = new Date(), list = [];
      function at(iso) { var d = C.parseISO(iso); d.setHours(+hm[0], +hm[1], 0, 0); return d; }
      C.reminderPlan(state.loans, C.todayISO(), 60).slice(0, 55).forEach(function (day) {
        var when = at(day.date);
        if (when <= now) return;
        var total = day.entries.reduce(function (s, e) { return s + e.amount; }, 0);
        var who = day.entries.slice(0, 4).map(function (e) { return e.name + " " + money(e.amount); }).join(", ") + (day.entries.length > 4 ? " +" + (day.entries.length - 4) + " more" : "");
        list.push({ id: parseInt(day.date.replace(/-/g, ""), 10), title: "Collect today: " + money(total), body: who, schedule: { at: when, allowWhileIdle: true } });
      });
      // overdue nudge for the next 7 mornings
      var od = rows().filter(function (r) { return r.s.overdueAmt > 0; });
      if (od.length) {
        var tot = od.reduce(function (s, r) { return s + r.s.overdueAmt; }, 0);
        for (var i = 0; i < 7; i++) {
          var when2 = at(C.addPeriods(C.todayISO(), "day", i)); when2.setMinutes(when2.getMinutes() + 5);
          if (when2 <= now) continue;
          list.push({ id: 100 + i, title: od.length + " overdue: " + money(tot), body: od.slice(0, 4).map(function (r) { return r.l.name; }).join(", "), schedule: { at: when2, allowWhileIdle: true } });
        }
      }
      if (list.length) await LN.schedule({ notifications: list });
    } catch (e) { /* reminders are best effort */ }
  }

  // ---------- go ----------
  if (navigator.serviceWorker && location.protocol === "https:") {
    try { navigator.serviceWorker.register("sw.js").catch(function () {}); } catch (e) {}
  }
  startLock();
})();
