/* Loan Book core: dates, schedule, status. Pure functions, no DOM. */
(function (root) {
  "use strict";

  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtISO(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseISO(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function todayISO() { return fmtISO(new Date()); }

  // Add k periods to an ISO date. Months clamp to month end (31 Jan + 1 month = 28/29 Feb).
  function addPeriods(iso, per, k) {
    var d = parseISO(iso);
    if (per === "day") { d.setDate(d.getDate() + k); return fmtISO(d); }
    if (per === "week") { d.setDate(d.getDate() + 7 * k); return fmtISO(d); }
    var day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + k);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return fmtISO(d);
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  // mode "emi": (principal + flat interest) split into equal installments.
  // mode "interest": interest only each period, principal added to the last one.
  function schedule(loan) {
    var n = Math.max(1, Math.floor(loan.periods || 1));
    var interestPer = round2(loan.principal * (loan.rate || 0) / 100);
    var items = [], i;
    if (loan.mode === "interest") {
      for (i = 1; i <= n; i++) {
        items.push({ n: i, due: addPeriods(loan.start, loan.ratePer, i), amount: interestPer + (i === n ? loan.principal : 0) });
      }
    } else {
      var total = round2(loan.principal + interestPer * n);
      var each = round2(total / n), sum = 0;
      for (i = 1; i <= n; i++) {
        var amt = i === n ? round2(total - sum) : each;
        sum += amt;
        items.push({ n: i, due: addPeriods(loan.start, loan.ratePer, i), amount: amt });
      }
    }
    return items;
  }

  function status(loan, today) {
    today = today || todayISO();
    var items = schedule(loan);
    var total = round2(items.reduce(function (s, x) { return s + x.amount; }, 0));
    var paid = round2((loan.payments || []).reduce(function (s, p) { return s + p.amount; }, 0));
    var pool = paid;
    items.forEach(function (it) {
      var take = Math.min(it.amount, pool);
      pool = round2(pool - take);
      it.paid = round2(take);
      it.left = round2(it.amount - take);
    });
    var balance = round2(Math.max(0, total - paid));
    var settled = balance <= 0.5;
    var overdueAmt = 0, overdueCount = 0, dueTodayAmt = 0, next = null;
    if (!settled) {
      items.forEach(function (it) {
        if (it.left <= 0.005) return;
        if (!next) next = it;
        if (it.due < today) { overdueAmt += it.left; overdueCount++; }
        else if (it.due === today) { dueTodayAmt += it.left; }
      });
    }
    return {
      items: items, total: total, paid: paid, balance: settled ? 0 : balance, settled: settled,
      interestTotal: round2(total - loan.principal),
      overdueAmt: round2(overdueAmt), overdueCount: overdueCount,
      dueTodayAmt: round2(dueTodayAmt), next: next,
      endDate: items[items.length - 1].due
    };
  }

  // Reminder plan: one entry per date with who to collect from.
  function reminderPlan(loans, today, horizonDays) {
    today = today || todayISO();
    var limit = addPeriods(today, "day", horizonDays || 60);
    var byDate = {};
    loans.forEach(function (l) {
      var st = status(l, today);
      if (st.settled) return;
      st.items.forEach(function (it) {
        if (it.left <= 0.005 || it.due < today || it.due > limit) return;
        (byDate[it.due] = byDate[it.due] || []).push({ name: l.name, amount: it.left });
      });
    });
    return Object.keys(byDate).sort().map(function (d) { return { date: d, entries: byDate[d] }; });
  }

  var api = { fmtISO: fmtISO, parseISO: parseISO, todayISO: todayISO, addPeriods: addPeriods, round2: round2,
              schedule: schedule, status: status, reminderPlan: reminderPlan };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LoanCore = api;
})(typeof window !== "undefined" ? window : this);
