/* Dashboard: accounts, monthly entries, carry-over, history and the AI money coach. */
(function () {
  "use strict";

  const { esc, api, toast, KINDS, ACCOUNT_TYPES, summarize, formatRM, toPeriod, periodRange, shiftPeriod, periodLabel, isValidPeriod, ICONS } = Kelp;
  const $ = (id) => document.getElementById(id);

  const state = {
    user: null,
    accounts: [],
    accountId: null,
    period: toPeriod(new Date()),
    current: [],
    previous: [],
    opening: 0,
    savedBefore: 0,
    passiveHistory: {},
    totals: [],
    totalsOpening: 0,
    history: [],
    insight: null,
    loading: true,
    generating: false,
    menuFor: null,
    token: 0,
    entryCtx: null,
    renameTarget: null,
    deleteTarget: null,
    removeTarget: null,
    pending: [],
    upcoming: [],
    transfers: [],
    wallets: [],
    expectedAll: 0,
  };

  const active = () => state.accounts.find((a) => a.id === state.accountId) || null;
  const byKind = (list, kind) => list.filter((e) => e.kind === kind);
  const monthsBetween = (from, to) => {
    const [y1, m1] = from.split("-").map(Number);
    const [y2, m2] = to.split("-").map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  };
  const shortMonth = (period) => {
    const [y, m] = period.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-MY", { month: "short", year: "2-digit" });
  };
  const discountOf = (e) => (e.regular_price !== null && e.regular_price > e.amount ? e.regular_price - e.amount : 0);
  // Estimates are guesses: they are listed, but never counted as money received.
  const counted = (list) => list.filter((e) => !e.estimated);
  const expectedOf = (list) => Math.round(list.filter((e) => e.estimated).reduce((a, e) => a + e.amount, 0) * 100) / 100;
  // Items dated after today have not happened yet, so they are not part of "money available now".
  const todayStr = () => {
    const d = new Date();
    return toPeriod(d) + "-" + String(d.getDate()).padStart(2, "0");
  };
  const isProjected = () => state.period > toPeriod(new Date());
  const roundMoney = (n) => Math.round(n * 100) / 100;
  // Transfers move money between your own accounts: they change balances but are not income or spending.
  const transferNet = (list) => roundMoney(list.reduce((a, t) => a + (t.direction === "in" ? t.amount : -t.amount), 0));
  const typeInfo = (type) => ACCOUNT_TYPES[type] || ACCOUNT_TYPES.bank;

  /* ---------- URL <-> state ---------- */
  function readUrl() {
    const p = new URLSearchParams(location.search);
    if (isValidPeriod(p.get("month"))) state.period = p.get("month");
    state.accountId = p.get("account");
  }
  function writeUrl() {
    const p = new URLSearchParams();
    if (state.accountId) p.set("account", state.accountId);
    p.set("month", state.period);
    history.replaceState(null, "", "?" + p.toString());
  }

  /* ---------- dialogs ---------- */
  function wireDialog(dialog) {
    dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => dialog.close()));
    dialog.addEventListener("click", (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) dialog.close();
    });
  }
  ["entry-dialog", "account-dialog", "delete-dialog", "remove-dialog", "transfer-dialog"].forEach((id) => wireDialog($(id)));

  /* ---------- rendering ---------- */
  function renderHeader() {
    const name = state.user.display_name || state.user.email.split("@")[0] || "there";
    $("greeting").textContent = "Hi, " + name;
    $("month-label").textContent = periodLabel(state.period);
    $("today").hidden = state.period === toPeriod(new Date());

    const settled = summarize(state.totals);
    const later = summarize(state.upcoming);
    const projected = isProjected();
    const closing = Math.round((state.totalsOpening + settled.balance + (projected ? later.balance : 0)) * 100) / 100;
    $("overall").innerHTML =
      "All accounts in " + esc(periodLabel(state.period)) + ': <span class="num semibold' + (closing < 0 ? " t-danger" : "") + '">' +
      esc(formatRM(closing)) + "</span> " + (projected ? "projected" : "available now") + " · " +
      esc(formatRM(settled.totalIncome + later.totalIncome)) + " income this month · " + esc(formatRM(settled.savings + later.savings)) + " saved" +
      (!projected && state.upcoming.length > 0 ? " · " + esc(formatRM(later.balance)) + " still to come" : "") +
      (state.expectedAll > 0 ? " · " + esc(formatRM(state.expectedAll)) + " expected (not counted yet)" : "");
  }

  function walletBal(id) {
    const w = state.wallets.find((x) => x.id === id);
    return w ? '<span class="bal num">' + esc(formatRM(w.balance)) + "</span>" : "";
  }

  function renderWallets() {
    const w = state.wallets;
    if (!w.length) {
      $("wallets").innerHTML = "";
      return;
    }
    const sum = (pred) => roundMoney(w.filter(pred).reduce((a, x) => a + x.balance, 0));
    const cash = sum((x) => x.type === "cash");
    const online = sum((x) => typeInfo(x.type).online);
    const when = isProjected() ? "projected" : state.period === toPeriod(new Date()) ? "now" : "at month end";
    const box = (k, v, cls) =>
      '<div class="wallet' + (cls || "") + '"><span class="k">' + k + '</span><span class="v num' + (v < 0 ? " t-danger" : "") + '">' + esc(formatRM(v)) + "</span></div>";
    $("wallets").innerHTML =
      box("Physical cash " + when, cash) + box("Online (bank + e-wallet) " + when, online) + box("Total " + when, roundMoney(cash + online), " total");
  }

  function renderAccounts() {
    const html = state.accounts
      .map((a) => {
        const isActive = a.id === state.accountId;
        const menu =
          state.menuFor === a.id
            ? '<div class="menu" role="menu">' +
              '<button type="button" data-act="rename" data-id="' + esc(a.id) + '">' + ICONS.pencil + " Edit name or type</button>" +
              '<button type="button" class="danger" data-act="delete" data-id="' + esc(a.id) + '"' + (state.accounts.length <= 1 ? " disabled" : "") + ">" + ICONS.trash + " Delete</button>" +
              "</div>"
            : "";
        return (
          '<div class="menu-wrap"><div class="acc-pill' + (isActive ? " active" : "") + '">' +
          '<button type="button" class="name" data-act="select" data-id="' + esc(a.id) + '">' + esc(a.name) + '<span class="tag">' + esc(typeInfo(a.type).tag) + "</span>" + walletBal(a.id) + "</button>" +
          '<button type="button" class="more" data-act="menu" data-id="' + esc(a.id) + '" aria-label="Options for ' + esc(a.name) + '">' + ICONS.more + "</button>" +
          "</div>" + menu + "</div>"
        );
      })
      .join("");
    $("accounts").innerHTML =
      html +
      '<button type="button" class="btn btn-outline btn-sm" style="height:36px" data-act="new">' + ICONS.plus + " New account</button>" +
      (state.accounts.length > 1 ? '<button type="button" class="btn btn-soft btn-sm" style="height:36px" data-act="transfer">' + ICONS.swap + " Transfer</button>" : "");
  }

  function chipsFor(e) {
    let out = "";
    if (!e.estimated && !isProjected() && e.entry_date > todayStr()) {
      out += ' <span class="chip chip-repeat" title="Dated later, so not counted in what you have today">upcoming</span>';
    }
    if (e.estimated) out += ' <span class="chip chip-est" title="Guessed from your past months. Tap to enter the real amount.">estimate</span>';
    if (e.promo_until && e.regular_price !== null) {
      out += ' <span class="chip chip-promo" title="Switches to ' + esc(formatRM(e.regular_price)) + ' after the promo">promo until ' + esc(shortMonth(e.promo_until)) + "</span>";
    }
    return out;
  }

  function sectionHtml(kind, allowCopy) {
    const meta = KINDS[kind];
    const list = byKind(state.current, kind);
    const prev = byKind(state.previous, kind);
    const total = list.filter((e) => !e.estimated).reduce((a, e) => a + e.amount, 0);
    const expected = expectedOf(list);

    let body;
    if (list.length === 0) {
      body =
        '<div class="hint soft-' + meta.tone + '"><p>' + esc(meta.hint) + "</p>" +
        (allowCopy && prev.length > 0
          ? '<button type="button" class="btn btn-ghost btn-sm" data-act="copy" data-kind="' + kind + '">' + ICONS.copy + " Copy " + prev.length + " from last month</button>"
          : "") +
        "</div>";
    } else {
      body =
        '<ul class="entries">' +
        list
          .map((e) => {
            const date = new Date(e.entry_date + "T00:00:00").toLocaleDateString("en-MY", { day: "numeric", month: "short" });
            const was = discountOf(e) > 0 ? '<span class="was num">' + esc(formatRM(e.regular_price)) + "</span>" : "";
            return (
              "<li>" +
              '<button type="button" class="main" data-act="edit" data-id="' + esc(e.id) + '" aria-label="Edit ' + esc(e.title) + '">' +
              '<p class="title truncate">' + esc(e.title) + chipsFor(e) + "</p>" +
              '<p class="tiny muted truncate">' + esc(date) + (e.note ? " · " + esc(e.note) : "") + "</p></button>" +
              '<span class="amt">' + was + '<span class="num small semibold' + (e.estimated ? " est-amt" : "") + '">' + (e.estimated ? "~" : "") + esc(formatRM(e.amount)) + "</span></span>" +
              '<button type="button" class="del" data-act="remove" data-id="' + esc(e.id) + '" aria-label="Delete ' + esc(e.title) + '">' + ICONS.trash + "</button>" +
              "</li>"
            );
          })
          .join("") +
        "</ul>" +
        (kind === "passive_income" && list.some((e) => e.estimated)
          ? '<p class="tiny muted" style="margin-top:12px">Passive income changes from month to month. Items marked <b>estimate</b> use the average of your last confirmed months and are <b>not counted</b> until you tap them and enter what you really received.</p>'
          : "");
    }

    return (
      '<section class="surface section"><header class="section-head"><div>' +
      '<div class="row"><span class="dot bg-' + meta.tone + '"></span><h2>' + esc(meta.label) + "</h2></div>" +
      '<p class="num section-total t-' + meta.tone + '">' + esc(formatRM(total)) + "</p>" +
      (expected > 0 ? '<p class="tiny muted">+ ' + esc(formatRM(expected)) + " expected, not counted yet</p>" : "") + "</div>" +
      '<button type="button" class="btn btn-soft btn-sm" data-act="add" data-kind="' + kind + '">' + ICONS.plus + " Add</button></header>" +
      body + "</section>"
    );
  }

  function summaryHtml(s, accountName) {
    const projected = isProjected();
    const roundTo = (n) => Math.round(n * 100) / 100;
    const sNow = summarize(counted(state.current).filter((e) => e.entry_date <= todayStr()));
    const sUp = summarize(counted(state.current).filter((e) => e.entry_date > todayStr()));
    const tNow = transferNet(state.transfers.filter((t) => t.transfer_date <= todayStr()));
    const tUp = transferNet(state.transfers.filter((t) => t.transfer_date > todayStr()));
    const tAll = roundTo(tNow + tUp);
    const hasUpcoming = !projected && (counted(state.current).some((e) => e.entry_date > todayStr()) || state.transfers.some((t) => t.transfer_date > todayStr()));
    const endBalance = roundTo(state.opening + s.balance + tAll);
    const closing = projected ? endBalance : roundTo(state.opening + sNow.balance + tNow);
    const carry = (label, value, extra) =>
      '<div class="carry-row"' + (extra || "") + '><span class="muted">' + label + '</span><span class="num semibold' + (value < 0 ? " t-danger" : "") + '">' + esc(formatRM(value)) + "</span></div>";
    const pct = (v) => (s.totalIncome > 0 ? Math.min(100, (v / s.totalIncome) * 100) : 0);
    const out = s.bills + s.expenses + s.savings;
    const discount = Math.round(state.current.reduce((a, e) => a + discountOf(e), 0) * 100) / 100;
    const expected = expectedOf(state.current);
    const savedSoFar = Math.round((state.savedBefore + s.savings) * 100) / 100;
    const sign = (v) => (v < 0 ? "\u2212 " : "+ ");
    const rows = [
      ["Active income", s.activeIncome, "t-active", "+ "],
      ["Passive income", s.passiveIncome, "t-passive", "+ "],
      ["Bills", s.bills, "t-bill", "\u2212 "],
      ["Expenses", s.expenses, "t-expense", "\u2212 "],
      ["Savings", s.savings, "t-saving", "\u2212 "],
    ];
    return (
      '<section class="surface overflow-hidden"><div class="summary-top">' +
      '<p class="small muted semibold">' + (projected ? "Projected at end of month" : "Money available now") + " · " + esc(accountName) + "</p>" +
      '<p class="num big' + (closing < 0 ? " t-danger" : "") + '">' + esc(formatRM(closing)) + "</p>" +
      '<p class="small muted" style="margin-top:4px">' +
      (closing < 0 ? "You are spending more than you have." : projected ? "Carried over plus everything planned for this month." : hasUpcoming ? "What you have today, before the bills and income still to come." : "Carried over plus this month, after bills, expenses and savings.") + "</p>" +
      carry("Carried over from earlier months", state.opening) +
      carry(projected ? "Planned for this month" : "This month so far", projected ? s.balance : sNow.balance, ' style="margin-top:6px"') +
      (state.transfers.length ? carry("Transfers in minus out", projected ? tAll : tNow, ' style="margin-top:6px"') : "") +
      (hasUpcoming ? carry("Still to come this month", roundTo(sUp.balance + tUp), ' style="margin-top:6px"') + carry("Expected at end of month", endBalance, ' style="margin-top:6px"') : "") +
      '<div class="stack-bar"><div class="bg-bill" style="width:' + pct(s.bills) + '%"></div><div class="bg-expense" style="width:' + pct(s.expenses) + '%"></div><div class="bg-saving" style="width:' + pct(s.savings) + '%"></div></div>' +
      '<p class="tiny muted" style="margin-top:8px">' +
      (s.totalIncome > 0 ? Math.round(pct(out)) + "% of income used · saving " + s.savingsRate + "%" : "Add income to see how it's being used.") + "</p></div>" +
      '<div class="summary-rows">' +
      rows.map((r) => '<div><span class="muted">' + r[0] + '</span><span class="num semibold ' + r[2] + '">' + r[3] + esc(formatRM(r[1])) + "</span></div>").join("") +
      '<div style="padding:12px 0"><span class="semibold">Total income</span><span class="num bold">' + esc(formatRM(s.totalIncome)) + "</span></div>" +
      (discount > 0 ? '<div><span class="muted">Saved from discounts</span><span class="num semibold t-passive">' + esc(formatRM(discount)) + "</span></div>" : "") +
      (expected > 0 ? '<div><span class="muted">Expected passive income (not counted yet)</span><span class="num semibold" style="color:var(--muted-foreground)">' + esc(formatRM(expected)) + "</span></div>" : "") +
      '<div><span class="muted">Saved so far (all months)</span><span class="num semibold t-saving">' + esc(formatRM(savedSoFar)) + "</span></div>" +
      "</div></section>"
    );
  }

  function transfersHtml() {
    const acc = active();
    const list = state.transfers;
    let body;
    if (list.length) {
      body =
        '<ul class="entries">' +
        list
          .map((t) => {
            const incoming = t.direction === "in";
            const date = new Date(t.transfer_date + "T00:00:00").toLocaleDateString("en-MY", { day: "numeric", month: "short" });
            return (
              '<li><div class="main"><p class="title truncate">' + esc(t.from_name) + " \u2192 " + esc(t.to_name) + "</p>" +
              '<p class="tiny muted truncate">' + esc(date) + (t.note ? " \u00b7 " + esc(t.note) : "") + "</p></div>" +
              '<span class="amt"><span class="num small semibold ' + (incoming ? "t-in" : "t-out") + '">' + (incoming ? "+ " : "\u2212 ") + esc(formatRM(t.amount)) + "</span></span>" +
              '<button type="button" class="del" data-act="remove-transfer" data-id="' + esc(t.id) + '" aria-label="Delete transfer">' + ICONS.trash + "</button></li>"
            );
          })
          .join("") +
        "</ul>";
    } else {
      body =
        '<div class="hint soft-saving"><p>' +
        (state.accounts.length < 2
          ? "Add a second account (for example Physical cash) to start moving money between your accounts."
          : "Withdrew cash or topped up an e-wallet? Record it here. It will not count as income or spending.") +
        "</p></div>";
    }
    return (
      '<section class="surface section"><header class="section-head"><div><div class="row"><span class="dot" style="background:var(--primary)"></span><h2>Transfers</h2></div>' +
      '<p class="tiny muted" style="margin-top:4px">In and out of ' + esc(acc.name) + "</p></div>" +
      '<button type="button" class="btn btn-soft btn-sm" data-act="transfer"' + (state.accounts.length < 2 ? " disabled" : "") + ">" + ICONS.swap + " Transfer</button></header>" +
      body + "</section>"
    );
  }

  function pendingHtml() {
    if (!state.pending.length) return "";
    return (
      '<div class="note-box warn"><p class="semibold">Confirm your passive income</p>' +
      '<p style="margin-top:4px">These were only estimates, so they are not counted anywhere yet. Enter what you really received (0 if nothing came):</p>' +
      '<ul style="margin-top:10px;display:grid;gap:8px">' +
      state.pending
        .map(
          (e) =>
            '<li class="row" style="justify-content:space-between;gap:12px"><span>' + esc(e.title) + " · " + esc(shortMonth(e.entry_date.slice(0, 7))) +
            ' · est. ' + esc(formatRM(e.amount)) + '</span><button type="button" class="btn btn-soft btn-sm" data-act="confirm" data-id="' + esc(e.id) + '">Enter amount</button></li>',
        )
        .join("") +
      "</ul></div>"
    );
  }

  function renderMain() {
    const acc = active();
    if (!acc) return;
    if (state.loading) {
      $("main").innerHTML = '<div class="pair"><div class="skeleton" style="height:160px"></div><div class="skeleton" style="height:160px"></div></div><div class="skeleton" style="height:160px"></div>';
      return;
    }
    $("main").innerHTML =
      pendingHtml() +
      '<div class="pair">' + sectionHtml("active_income", false) + sectionHtml("passive_income", false) + "</div>" +
      sectionHtml("bill", false) + sectionHtml("expense", false) + sectionHtml("saving", true) +
      transfersHtml() +
      summaryHtml(summarize(counted(state.current)), acc.name);
  }

  function renderHistory() {
    $("history-summary").innerHTML = ICONS.history + " Month-by-month history";
    const months = state.history.slice().reverse();
    if (!months.length) {
      $("history").innerHTML = '<p class="small muted" style="padding:0 8px">Your past months will show up here.</p>';
      return;
    }
    $("history").innerHTML =
      '<table class="hist"><thead><tr><th>Month</th><th>Income</th><th>Bills + expenses</th><th>Saved</th><th>Left</th><th>Transfers</th><th>Balance carried</th></tr></thead><tbody>' +
      months
        .map(
          (m) =>
            "<tr><td>" + esc(shortMonth(m.period)) + '</td><td class="num">' + esc(formatRM(m.income)) + '</td><td class="num">' + esc(formatRM(m.bills + m.expenses)) +
            '</td><td class="num">' + esc(formatRM(m.savings)) + '</td><td class="num' + (m.balance < 0 ? " t-danger" : "") + '">' + esc(formatRM(m.balance)) +
            '</td><td class="num">' + esc(formatRM(m.transfers || 0)) + '</td><td class="num semibold' + (m.closing < 0 ? " t-danger" : "") + '">' + esc(formatRM(m.closing)) + "</td></tr>",
        )
        .join("") +
      "</tbody></table>";
  }

  function ringHtml(score) {
    const r = 26;
    const c = 2 * Math.PI * r;
    return (
      '<div class="ring"><svg viewBox="0 0 64 64"><circle class="track" cx="32" cy="32" r="' + r + '"/>' +
      '<circle class="meter" cx="32" cy="32" r="' + r + '" stroke-dasharray="' + c + '" stroke-dashoffset="' + (c - (score / 100) * c) + '"/></svg>' +
      '<span class="num score">' + score + "</span></div>"
    );
  }

  function tipsHtml(icon, title, items, tone) {
    if (!items || !items.length) return "";
    return (
      '<div class="tips"><h3><span class="' + tone + '" style="line-height:0">' + icon + "</span> " + title + "</h3><ul>" +
      items.map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul></div>"
    );
  }

  function renderCoach() {
    const hasEntries = state.current.length > 0;
    const ins = state.insight ? state.insight.content : null;
    let body;

    if (state.loading || state.generating) {
      body =
        '<div class="coach-body"><div class="skeleton" style="height:64px"></div><div class="skeleton" style="height:16px;width:75%"></div>' +
        '<div class="skeleton" style="height:16px;width:66%"></div><div class="skeleton" style="height:80px"></div>' +
        (state.generating ? '<p class="tiny muted center">Reading your month and your past months…</p>' : "") + "</div>";
    } else if (ins) {
      const when = new Date(state.insight.created_at).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" });
      body =
        '<div class="coach-body"><div class="score-card">' + ringHtml(ins.health_score) +
        '<div><p class="semibold" style="font-family:var(--font-display);line-height:1.3">' + esc(ins.headline) + '</p><p class="tiny muted" style="margin-top:2px">Money health score</p></div></div>' +
        '<p class="small muted" style="line-height:1.6">' + esc(ins.summary) + "</p>" +
        tipsHtml(ICONS.comment, "Comments", ins.comments, "t-active") +
        tipsHtml(ICONS.bulb, "Ways to save", ins.saving_tips, "t-bill") +
        tipsHtml(ICONS.trend, "Ways to earn more", ins.earning_ideas, "t-passive") +
        '<p class="tiny muted">Generated ' + esc(when) + " · AI advice, not financial advice.</p></div>";
    } else {
      body =
        '<div class="coach-empty"><p class="small muted">' +
        (hasEntries ? "Get an honest read on this month. The coach also looks at your earlier months to spot patterns." : "Add a few entries this month, then ask the coach for a summary.") +
        '</p><button type="button" class="btn btn-hero" data-act="generate"' + (hasEntries ? "" : " disabled") + ">" + ICONS.sparkles + " Summarise my month</button></div>";
    }

    const refresh =
      ins && !state.loading
        ? '<button type="button" class="btn btn-ghost btn-sm" data-act="generate"' + (state.generating || !hasEntries ? " disabled" : "") + ' aria-label="Refresh AI summary">' +
          '<span class="' + (state.generating ? "spin" : "") + '" style="display:inline-flex">' + ICONS.refresh + "</span> Refresh</button>"
        : "";

    $("coach").innerHTML =
      '<section class="surface coach"><header class="coach-head"><div class="coach-title"><span class="icon">' + ICONS.sparkles + "</span>" +
      '<div><h2>AI money coach</h2><p class="tiny muted">' + esc(periodLabel(state.period)) + "</p></div></div>" + refresh + "</header>" + body + "</section>";
  }

  function renderAll() {
    renderHeader();
    renderAccounts();
    renderWallets();
    renderMain();
    renderHistory();
    renderCoach();
  }

  /* ---------- data loading ---------- */
  function applyEntries(entries, totals, history) {
    state.current = entries.current;
    state.previous = entries.previous;
    state.opening = entries.opening;
    state.savedBefore = entries.saved_before;
    state.passiveHistory = entries.passive_history || {};
    state.totals = totals.totals;
    state.totalsOpening = totals.opening;
    state.history = history.months;
    state.pending = entries.pending_estimates || [];
    state.expectedAll = totals.expected_passive || 0;
    state.upcoming = totals.upcoming || [];
    state.transfers = entries.transfers || [];
    state.wallets = totals.wallets || [];
  }

  async function loadMonth() {
    const acc = active();
    if (!acc) return;
    const token = ++state.token;
    state.loading = true;
    state.insight = null;
    renderAll();
    try {
      const q = "account=" + encodeURIComponent(acc.id) + "&period=" + encodeURIComponent(state.period);
      // Entries first: opening a month is what brings the repeating items in.
      const entries = await api("/api/entries?" + q);
      const [totals, insight, history] = await Promise.all([
        api("/api/entries/totals?period=" + encodeURIComponent(state.period) + "&today=" + todayStr()),
        api("/api/insights?" + q),
        api("/api/history?account=" + encodeURIComponent(acc.id)),
      ]);
      if (token !== state.token) return; // a newer request replaced this one
      applyEntries(entries, totals, history);
      state.insight = insight.insight;
    } catch (err) {
      if (token !== state.token) return;
      if (err.status === 401) return location.replace("/account?mode=signin");
      toast(err.message, "error");
    }
    state.loading = false;
    renderAll();
  }

  async function refreshEntries() {
    const acc = active();
    if (!acc) return;
    const token = ++state.token;
    try {
      const q = "account=" + encodeURIComponent(acc.id) + "&period=" + encodeURIComponent(state.period);
      const [entries, totals, history] = await Promise.all([
        api("/api/entries?" + q),
        api("/api/entries/totals?period=" + encodeURIComponent(state.period) + "&today=" + todayStr()),
        api("/api/history?account=" + encodeURIComponent(acc.id)),
      ]);
      if (token !== state.token) return;
      applyEntries(entries, totals, history);
    } catch (err) {
      toast(err.message, "error");
    }
    renderAll();
  }

  async function loadAccounts() {
    const data = await api("/api/accounts");
    state.accounts = data.accounts;
    if (!state.accounts.some((a) => a.id === state.accountId)) state.accountId = state.accounts[0] ? state.accounts[0].id : null;
  }

  function selectAccount(id) {
    state.accountId = id;
    state.menuFor = null;
    writeUrl();
    loadMonth();
  }

  /* ---------- entry dialog ---------- */
  function defaultDate(period) {
    const today = new Date();
    if (toPeriod(today) === period) return period + "-" + String(today.getDate()).padStart(2, "0");
    return periodRange(period).start;
  }

  function passiveHintText(entry) {
    const past = entry && state.passiveHistory[entry.series_id] ? state.passiveHistory[entry.series_id] : [];
    if (!past.length) {
      return "Passive income changes from month to month. Enter what you actually received. Next month, we'll suggest an estimate from your past months.";
    }
    const amounts = past.map((p) => p.amount);
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    return (
      "<b>Past months:</b> " + past.map((p) => esc(shortMonth(p.period)) + " " + esc(formatRM(p.amount))).join(" · ") +
      "<br><b>Average</b> " + esc(formatRM(avg)) + " · <b>range</b> " + esc(formatRM(Math.min(...amounts))) + " to " + esc(formatRM(Math.max(...amounts))) +
      ". Plan with the low end and treat anything above it as a bonus."
    );
  }

  function openEntry(kind, entry) {
    const meta = KINDS[kind];
    state.entryCtx = { kind, entry: entry || null };
    $("entry-title-h").textContent = (entry ? "Edit " : "Add ") + meta.singular;
    $("entry-desc").textContent = meta.hint;
    $("entry-title").value = entry ? entry.title : "";
    $("entry-title").placeholder = meta.titleHint;
    $("entry-amount").value = entry ? String(entry.amount) : "";
    $("entry-amount-label").textContent = kind === "bill" ? "Amount you pay now (RM)" : "Amount (RM)";
    const entryPeriod = entry ? entry.entry_date.slice(0, 7) : state.period;
    const range = periodRange(entryPeriod);
    $("entry-date").min = range.start;
    $("entry-date").max = range.end;
    $("entry-date").value = entry ? entry.entry_date : defaultDate(state.period);
    $("entry-note").value = entry && entry.note ? entry.note : "";
    $("entry-note").placeholder = kind === "expense" ? "What was it for? e.g. Group study snacks" : "Anything to remember";
    $("entry-note-opt").hidden = kind === "expense";

    // Passive income: show how much it moved before.
    const hint = $("passive-hint");
    hint.hidden = kind !== "passive_income";
    if (kind === "passive_income") {
      hint.innerHTML =
        (entry && entry.estimated ? "<b>This amount is an estimate and is not counted yet.</b> Enter what you really received (0 if nothing came) and save.<br>" : "") +
        passiveHintText(entry);
    }

    // Bill promo
    $("promo-block").hidden = kind !== "bill";
    const hasPromo = !!(entry && entry.promo_until && entry.regular_price !== null);
    $("promo-on").checked = hasPromo;
    $("promo-fields").hidden = !hasPromo;
    $("promo-regular").value = hasPromo ? String(entry.regular_price) : "";
    $("promo-months").value = hasPromo ? String(Math.max(1, monthsBetween(entry.entry_date.slice(0, 7), entry.promo_until) + 1)) : "";

    // Expense discount
    $("expense-block").hidden = kind !== "expense";
    const hasDisc = !!(entry && entry.regular_price !== null);
    $("disc-on").checked = hasDisc;
    $("disc-fields").hidden = !hasDisc;
    $("disc-regular").value = hasDisc ? String(entry.regular_price) : "";

    $("entry-dialog").showModal();
    $("entry-title").focus();
  }

  $("promo-on").addEventListener("change", (e) => ($("promo-fields").hidden = !e.target.checked));
  $("disc-on").addEventListener("change", (e) => ($("disc-fields").hidden = !e.target.checked));

  $("entry-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ctx = state.entryCtx;
    if (!ctx) return;
    const title = $("entry-title").value.trim();
    const value = Number($("entry-amount").value);
    const date = $("entry-date").value;
    if (!title) return toast("Please add a title", "error");
    if ($("entry-amount").value === "" || !Number.isFinite(value) || value < 0) return toast("Enter a valid amount", "error");
    if (!date) return toast("Pick a date", "error");

    const row = { title, amount: Math.round(value * 100) / 100, entry_date: date, note: $("entry-note").value.trim() || null, regular_price: null, promo_months: null };

    if (ctx.kind === "bill" && $("promo-on").checked) {
      const regular = Number($("promo-regular").value);
      const months = Number($("promo-months").value);
      if ($("promo-regular").value === "" || !Number.isFinite(regular) || regular < 0) return toast("Enter the regular price", "error");
      if (!Number.isInteger(months) || months < 1 || months > 60) return toast("Promo months must be a whole number from 1 to 60", "error");
      row.regular_price = Math.round(regular * 100) / 100;
      row.promo_months = months;
    }
    if (ctx.kind === "expense" && $("disc-on").checked) {
      const regular = Number($("disc-regular").value);
      if ($("disc-regular").value === "" || !Number.isFinite(regular) || regular < 0) return toast("Enter the normal price", "error");
      row.regular_price = Math.round(regular * 100) / 100;
    }

    const btn = $("entry-save");
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
      if (ctx.entry) await api("/api/entries/" + ctx.entry.id, { method: "PATCH", body: row });
      else await api("/api/entries", { method: "POST", body: { ...row, kind: ctx.kind, account_id: state.accountId } });
      $("entry-dialog").close();
      toast(ctx.entry ? "Saved" : KINDS[ctx.kind].label.replace(/s$/, "") + " added");
      await refreshEntries();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Save";
    }
  });

  /* ---------- removing entries ---------- */
  async function removeEntry(id, scope) {
    try {
      await api("/api/entries/" + id + (scope === "future" ? "?scope=future" : ""), { method: "DELETE" });
      toast(scope === "future" ? "Removed from this and future months" : "Removed");
      await refreshEntries();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  $("remove-one").addEventListener("click", async () => {
    const t = state.removeTarget;
    $("remove-dialog").close();
    if (t) await removeEntry(t.id, "one");
  });
  $("remove-future").addEventListener("click", async () => {
    const t = state.removeTarget;
    $("remove-dialog").close();
    if (t) await removeEntry(t.id, "future");
  });

  /* ---------- account dialogs ---------- */
  function openAccountDialog(target) {
    state.renameTarget = target || null;
    $("account-dialog-title").textContent = target ? "Edit account" : "New account";
    $("account-name").value = target ? target.name : "";
    $("account-type").value = target ? target.type || "bank" : "bank";
    $("account-dialog").showModal();
    $("account-name").focus();
  }

  $("account-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("account-name").value.trim();
    if (!name) return toast("Give the account a name", "error");
    const btn = $("account-save");
    btn.disabled = true;
    try {
      let selectId = null;
      const type = $("account-type").value;
      if (state.renameTarget) {
        await api("/api/accounts/" + state.renameTarget.id, { method: "PATCH", body: { name, type } });
      } else {
        selectId = (await api("/api/accounts", { method: "POST", body: { name, type } })).id;
      }
      $("account-dialog").close();
      await loadAccounts();
      if (selectId) selectAccount(selectId);
      else renderAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  $("delete-confirm").addEventListener("click", async () => {
    const target = state.deleteTarget;
    if (!target) return;
    const btn = $("delete-confirm");
    btn.disabled = true;
    try {
      await api("/api/accounts/" + target.id, { method: "DELETE" });
      $("delete-dialog").close();
      toast('"' + target.name + '" deleted');
      const wasActive = target.id === state.accountId;
      await loadAccounts();
      if (wasActive) selectAccount(state.accountId);
      else renderAll();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- transfers ---------- */
  function openTransfer() {
    if (state.accounts.length < 2) return toast("Create a second account first", "error");
    const opts = state.accounts.map((a) => '<option value="' + esc(a.id) + '">' + esc(a.name) + " (" + esc(typeInfo(a.type).tag) + ")</option>").join("");
    $("transfer-from").innerHTML = opts;
    $("transfer-to").innerHTML = opts;
    $("transfer-from").value = state.accountId;
    const other = state.accounts.find((a) => a.id !== state.accountId);
    $("transfer-to").value = other.id;
    $("transfer-amount").value = "";
    const range = periodRange(state.period);
    $("transfer-date").min = range.start;
    $("transfer-date").max = range.end;
    $("transfer-date").value = defaultDate(state.period);
    $("transfer-note").value = "";
    $("transfer-dialog").showModal();
    $("transfer-amount").focus();
  }

  // Keep "from" and "to" different.
  function keepDifferent(changed, other) {
    if ($(changed).value !== $(other).value) return;
    const next = state.accounts.find((a) => a.id !== $(changed).value);
    if (next) $(other).value = next.id;
  }
  $("transfer-from").addEventListener("change", () => keepDifferent("transfer-from", "transfer-to"));
  $("transfer-to").addEventListener("change", () => keepDifferent("transfer-to", "transfer-from"));

  $("transfer-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const from = $("transfer-from").value;
    const to = $("transfer-to").value;
    const amount = Number($("transfer-amount").value);
    const date = $("transfer-date").value;
    if (from === to) return toast("Pick two different accounts", "error");
    if ($("transfer-amount").value === "" || !Number.isFinite(amount) || amount <= 0) return toast("Enter an amount above zero", "error");
    if (!date) return toast("Pick a date", "error");

    const btn = $("transfer-save");
    btn.disabled = true;
    try {
      await api("/api/transfers", {
        method: "POST",
        body: { from_account_id: from, to_account_id: to, amount: Math.round(amount * 100) / 100, transfer_date: date, note: $("transfer-note").value.trim() || null },
      });
      $("transfer-dialog").close();
      toast("Transfer saved");
      await refreshEntries();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  /* ---------- AI coach ---------- */
  async function generate() {
    if (state.generating || !state.accountId) return;
    state.generating = true;
    renderCoach();
    try {
      const data = await api("/api/insights", { method: "POST", body: { account_id: state.accountId, period: state.period } });
      state.insight = { id: data.id, created_at: new Date().toISOString(), content: data.insight };
    } catch (err) {
      toast(err.message, "error");
    }
    state.generating = false;
    renderCoach();
  }

  /* ---------- clicks ---------- */
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) {
      if (state.menuFor) {
        state.menuFor = null;
        renderAccounts();
      }
      return;
    }
    const act = el.dataset.act;
    const id = el.dataset.id;
    const kind = el.dataset.kind;

    if (act === "select") return selectAccount(id);
    if (act === "menu") {
      state.menuFor = state.menuFor === id ? null : id;
      return renderAccounts();
    }
    if (act === "new") return openAccountDialog(null);
    if (act === "rename") {
      state.menuFor = null;
      renderAccounts();
      return openAccountDialog(state.accounts.find((a) => a.id === id));
    }
    if (act === "delete") {
      state.menuFor = null;
      renderAccounts();
      state.deleteTarget = state.accounts.find((a) => a.id === id) || null;
      if (!state.deleteTarget) return;
      $("delete-title").textContent = 'Delete "' + state.deleteTarget.name + '"?';
      return $("delete-dialog").showModal();
    }
    if (act === "transfer") return openTransfer();
    if (act === "remove-transfer") {
      el.disabled = true;
      try {
        await api("/api/transfers/" + id, { method: "DELETE" });
        toast("Transfer removed");
        await refreshEntries();
      } catch (err) {
        toast(err.message, "error");
        el.disabled = false;
      }
      return;
    }
    if (act === "add") return openEntry(kind, null);
    if (act === "edit") {
      const entry = state.current.find((x) => x.id === id);
      return entry && openEntry(entry.kind, entry);
    }
    if (act === "confirm") {
      const entry = state.pending.find((x) => x.id === id);
      return entry && openEntry(entry.kind, entry);
    }
    if (act === "remove") {
      const entry = state.current.find((x) => x.id === id);
      if (!entry) return;
      if (KINDS[entry.kind].repeats) {
        state.removeTarget = entry;
        $("remove-title").textContent = 'Remove "' + entry.title + '"?';
        return $("remove-dialog").showModal();
      }
      el.disabled = true;
      await removeEntry(id, "one");
      return;
    }
    if (act === "copy") {
      el.disabled = true;
      try {
        const res = await api("/api/entries/copy", { method: "POST", body: { account_id: state.accountId, kind, period: state.period } });
        toast("Copied " + res.copied + " from last month");
        await refreshEntries();
      } catch (err) {
        toast(err.message, "error");
        el.disabled = false;
      }
      return;
    }
    if (act === "generate") return generate();
  });

  /* ---------- month switch + sign out ---------- */
  $("prev").innerHTML = ICONS.left;
  $("next").innerHTML = ICONS.right;
  $("signout").innerHTML = ICONS.logout + '<span class="hide-sm"> Sign out</span>';
  $("profile-link").innerHTML = ICONS.user + '<span class="hide-sm"> Profile</span>';

  function changeMonth(period) {
    state.period = period;
    writeUrl();
    loadMonth();
  }
  $("prev").addEventListener("click", () => changeMonth(shiftPeriod(state.period, -1)));
  $("next").addEventListener("click", () => changeMonth(shiftPeriod(state.period, 1)));
  $("today").addEventListener("click", () => changeMonth(toPeriod(new Date())));

  $("signout").addEventListener("click", async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      location.replace("/account?mode=signin");
    }
  });

  /* ---------- start ---------- */
  async function init() {
    readUrl();
    try {
      const me = await api("/api/me");
      if (!me.user) return location.replace("/account?mode=signin&next=" + encodeURIComponent("/dashboard" + location.search));
      state.user = me.user;
      await loadAccounts();
    } catch (err) {
      toast(err.message, "error");
      return;
    }
    writeUrl();
    $("content").hidden = false;
    await loadMonth();
  }
  init();
})();
