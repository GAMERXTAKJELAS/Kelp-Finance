/* Dashboard: accounts, monthly entries, summary and the AI money coach. */
(function () {
  "use strict";

  const { esc, api, toast, KINDS, summarize, formatRM, toPeriod, periodRange, shiftPeriod, periodLabel, isValidPeriod, ICONS } = Kelp;
  const $ = (id) => document.getElementById(id);

  const state = {
    user: null,
    accounts: [],
    accountId: null,
    period: toPeriod(new Date()),
    current: [],
    previous: [],
    totals: [],
    insight: null,
    loading: true,
    generating: false,
    menuFor: null,
    token: 0,
    entryCtx: null,
    renameTarget: null,
    deleteTarget: null,
  };

  const active = () => state.accounts.find((a) => a.id === state.accountId) || null;
  const byKind = (list, kind) => list.filter((e) => e.kind === kind);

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
  ["entry-dialog", "account-dialog", "delete-dialog"].forEach((id) => wireDialog($(id)));

  /* ---------- rendering ---------- */
  function renderHeader() {
    const name = state.user.display_name || state.user.email.split("@")[0] || "there";
    $("greeting").textContent = "Hi, " + name;
    $("month-label").textContent = periodLabel(state.period);
    $("today").hidden = state.period === toPeriod(new Date());

    const all = summarize(state.totals);
    $("overall").innerHTML =
      "All accounts in " + esc(periodLabel(state.period)) + ': <span class="num semibold' + (all.balance < 0 ? " t-danger" : "") + '">' +
      esc(formatRM(all.balance)) + "</span> left · " + esc(formatRM(all.totalIncome)) + " in · " + esc(formatRM(all.savings)) + " saved";
  }

  function renderAccounts() {
    const html = state.accounts
      .map((a) => {
        const isActive = a.id === state.accountId;
        const menu =
          state.menuFor === a.id
            ? '<div class="menu" role="menu">' +
              '<button type="button" data-act="rename" data-id="' + esc(a.id) + '">' + ICONS.pencil + " Rename</button>" +
              '<button type="button" class="danger" data-act="delete" data-id="' + esc(a.id) + '"' + (state.accounts.length <= 1 ? " disabled" : "") + ">" + ICONS.trash + " Delete</button>" +
              "</div>"
            : "";
        return (
          '<div class="menu-wrap"><div class="acc-pill' + (isActive ? " active" : "") + '">' +
          '<button type="button" class="name" data-act="select" data-id="' + esc(a.id) + '">' + esc(a.name) + "</button>" +
          '<button type="button" class="more" data-act="menu" data-id="' + esc(a.id) + '" aria-label="Options for ' + esc(a.name) + '">' + ICONS.more + "</button>" +
          "</div>" + menu + "</div>"
        );
      })
      .join("");
    $("accounts").innerHTML = html + '<button type="button" class="btn btn-outline btn-sm" style="height:36px" data-act="new">' + ICONS.plus + " New account</button>";
  }

  function sectionHtml(kind, allowCopy) {
    const meta = KINDS[kind];
    const list = byKind(state.current, kind);
    const prev = byKind(state.previous, kind);
    const total = list.reduce((a, e) => a + e.amount, 0);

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
            return (
              "<li>" +
              '<button type="button" class="main" data-act="edit" data-id="' + esc(e.id) + '" aria-label="Edit ' + esc(e.title) + '">' +
              '<p class="title truncate">' + esc(e.title) + "</p>" +
              '<p class="tiny muted truncate">' + esc(date) + (e.note ? " · " + esc(e.note) : "") + "</p></button>" +
              '<span class="num small semibold">' + esc(formatRM(e.amount)) + "</span>" +
              '<button type="button" class="del" data-act="remove" data-id="' + esc(e.id) + '" aria-label="Delete ' + esc(e.title) + '">' + ICONS.trash + "</button>" +
              "</li>"
            );
          })
          .join("") +
        "</ul>";
    }

    return (
      '<section class="surface section"><header class="section-head"><div>' +
      '<div class="row"><span class="dot bg-' + meta.tone + '"></span><h2>' + esc(meta.label) + "</h2></div>" +
      '<p class="num section-total t-' + meta.tone + '">' + esc(formatRM(total)) + "</p></div>" +
      '<button type="button" class="btn btn-soft btn-sm" data-act="add" data-kind="' + kind + '">' + ICONS.plus + " Add</button></header>" +
      body + "</section>"
    );
  }

  function summaryHtml(s, accountName) {
    const pct = (v) => (s.totalIncome > 0 ? Math.min(100, (v / s.totalIncome) * 100) : 0);
    const out = s.bills + s.expenses + s.savings;
    const rows = [
      ["Active income", s.activeIncome, "t-active", "+"],
      ["Passive income", s.passiveIncome, "t-passive", "+"],
      ["Bills", s.bills, "t-bill", "\u2212"],
      ["Expenses", s.expenses, "t-expense", "\u2212"],
      ["Savings", s.savings, "t-saving", "\u2212"],
    ];
    return (
      '<section class="surface overflow-hidden"><div class="summary-top">' +
      '<p class="small muted semibold">Sum of all · ' + esc(accountName) + "</p>" +
      '<p class="num big' + (s.balance < 0 ? " t-danger" : "") + '">' + esc(formatRM(s.balance)) + "</p>" +
      '<p class="small muted" style="margin-top:4px">' + (s.balance < 0 ? "You spent more than you earned this month." : "Left after bills, expenses and savings.") + "</p>" +
      '<div class="stack-bar"><div class="bg-bill" style="width:' + pct(s.bills) + '%"></div><div class="bg-expense" style="width:' + pct(s.expenses) + '%"></div><div class="bg-saving" style="width:' + pct(s.savings) + '%"></div></div>' +
      '<p class="tiny muted" style="margin-top:8px">' +
      (s.totalIncome > 0 ? Math.round(pct(out)) + "% of income used · saving " + s.savingsRate + "%" : "Add income to see how it's being used.") + "</p></div>" +
      '<div class="summary-rows">' +
      rows.map((r) => '<div><span class="muted">' + r[0] + '</span><span class="num semibold ' + r[2] + '">' + r[3] + " " + esc(formatRM(r[1])) + "</span></div>").join("") +
      '<div style="padding:12px 0"><span class="semibold">Total income</span><span class="num bold">' + esc(formatRM(s.totalIncome)) + "</span></div>" +
      "</div></section>"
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
      '<div class="pair">' + sectionHtml("active_income", true) + sectionHtml("passive_income", true) + "</div>" +
      sectionHtml("bill", true) + sectionHtml("expense", false) + sectionHtml("saving", true) +
      summaryHtml(summarize(state.current), acc.name);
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
        (state.generating ? '<p class="tiny muted center">Reading your month…</p>' : "") + "</div>";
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
        (hasEntries ? "Get an honest read on this month, plus tips to save and earn more." : "Add a few entries this month, then ask the coach for a summary.") +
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
    renderMain();
    renderCoach();
  }

  /* ---------- data loading ---------- */
  async function loadMonth() {
    const acc = active();
    if (!acc) return;
    const token = ++state.token;
    state.loading = true;
    state.insight = null;
    renderAll();
    try {
      const q = "account=" + encodeURIComponent(acc.id) + "&period=" + encodeURIComponent(state.period);
      const [entries, totals, insight] = await Promise.all([
        api("/api/entries?" + q),
        api("/api/entries/totals?period=" + encodeURIComponent(state.period)),
        api("/api/insights?" + q),
      ]);
      if (token !== state.token) return; // a newer request replaced this one
      state.current = entries.current;
      state.previous = entries.previous;
      state.totals = totals.totals;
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
      const [entries, totals] = await Promise.all([api("/api/entries?" + q), api("/api/entries/totals?period=" + encodeURIComponent(state.period))]);
      if (token !== state.token) return;
      state.current = entries.current;
      state.previous = entries.previous;
      state.totals = totals.totals;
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

  function openEntry(kind, entry) {
    const meta = KINDS[kind];
    state.entryCtx = { kind, entry: entry || null };
    $("entry-title-h").textContent = (entry ? "Edit " : "Add ") + meta.singular;
    $("entry-desc").textContent = meta.hint;
    $("entry-title").value = entry ? entry.title : "";
    $("entry-title").placeholder = meta.titleHint;
    $("entry-amount").value = entry ? String(entry.amount) : "";
    const range = periodRange(state.period);
    $("entry-date").min = range.start;
    $("entry-date").max = range.end;
    $("entry-date").value = entry ? entry.entry_date : defaultDate(state.period);
    $("entry-note").value = entry && entry.note ? entry.note : "";
    $("entry-note").placeholder = kind === "expense" ? "What was it for? e.g. Group study snacks" : "Anything to remember";
    $("entry-note-opt").hidden = kind === "expense";
    $("entry-dialog").showModal();
    $("entry-title").focus();
  }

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

    const row = { title, amount: Math.round(value * 100) / 100, entry_date: date, note: $("entry-note").value.trim() || null };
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

  /* ---------- account dialogs ---------- */
  function openAccountDialog(target) {
    state.renameTarget = target || null;
    $("account-dialog-title").textContent = target ? "Rename account" : "New account";
    $("account-name").value = target ? target.name : "";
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
      if (state.renameTarget) {
        await api("/api/accounts/" + state.renameTarget.id, { method: "PATCH", body: { name } });
      } else {
        selectId = (await api("/api/accounts", { method: "POST", body: { name } })).id;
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
    if (act === "add") return openEntry(kind, null);
    if (act === "edit") return openEntry(state.current.find((x) => x.id === id).kind, state.current.find((x) => x.id === id));
    if (act === "remove") {
      el.disabled = true;
      try {
        await api("/api/entries/" + id, { method: "DELETE" });
        toast("Removed");
        await refreshEntries();
      } catch (err) {
        toast(err.message, "error");
        el.disabled = false;
      }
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
  $("signout").innerHTML = ICONS.logout + " Sign out";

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
