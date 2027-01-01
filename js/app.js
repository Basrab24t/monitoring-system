(function () {
  const schema = window.BUDGET_SCHEMA || {};
  const DEPTS = schema.DEPTS || [];
  const MONTHS = schema.MONTHS || [];
  const DEFAULT_EXP_ITEMS = schema.DEFAULT_EXP_ITEMS || [];
  const DEFAULT_REV_ITEMS = schema.DEFAULT_REV_ITEMS || [];
  const STORAGE_KEY = "budget_system_11_depts_v22_supabase_sync";
  const SUPABASE_URL = "https://zljtzutlrnkshtymmzhd.supabase.co";
  const SUPABASE_PUBLIC_KEY = "sb_publishable_DnkDoqSRDIOtUBXPRo4baQ_IDij0rVQ";

  let db = createEmptyDB();
  let supabaseClient = null;
  let currentUser = null;
  let cloudReady = false;
  let cloudSaveTimer = null;
  let realtimeChannel = null;
  let activePage = "home";
  let activeDept = 0;
  let monthlySubTab = "expenses";
  let generalSubTab = "expenses";
  let globalMonth = 0;
  let editingIdx = -1;

  function createEmptyDB() {
    return {
      expItems: JSON.parse(JSON.stringify(DEFAULT_EXP_ITEMS)),
      revItems: JSON.parse(JSON.stringify(DEFAULT_REV_ITEMS)),
      expSpend: Array.from({ length: 11 }, () => Array.from({ length: 12 }, () => DEFAULT_EXP_ITEMS.map(() => 0))),
      expAlloc: Array.from({ length: 11 }, () => DEFAULT_EXP_ITEMS.map(() => 0)),
      revAmt: Array.from({ length: 11 }, () => Array.from({ length: 12 }, () => DEFAULT_REV_ITEMS.map(() => 0))),
      revAlloc: Array.from({ length: 11 }, () => DEFAULT_REV_ITEMS.map(() => 0)),
      prevYearTotalExp: 0
    };
  }


  function lockExpClassification(items) {
    if (!Array.isArray(items) || items.length === 0) return JSON.parse(JSON.stringify(DEFAULT_EXP_ITEMS));
    return items.map((cur, idx) => {
      const base = DEFAULT_EXP_ITEMS[idx] || cur || {};
      return {
        form: cur.form || base.form || "2",
        type: cur.type || base.type || "1",
        ch: cur.ch || base.ch || "-",
        mat: cur.mat || base.mat || "-",
        kind: cur.kind || base.kind || "-",
        detail: cur.detail || base.detail || "-",
        title: cur.title || base.title || ""
      };
    });
  }

  function loadDB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) { const parsed = JSON.parse(raw); if (parsed && Array.isArray(parsed.expItems)) parsed.expItems = lockExpClassification(parsed.expItems);
       return parsed; }
    } catch (err) {}
    return createEmptyDB();
  }

  function saveDB() {
    try {
      db.expItems = lockExpClassification(db.expItems);
      if (!cloudReady || !currentUser || !supabaseClient) return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      clearTimeout(cloudSaveTimer);
      cloudSaveTimer = setTimeout(saveDBToCloud, 450);
    } catch (err) { console.error("Save error:", err); }
  }

  async function saveDBToCloud() {
    if (!cloudReady || !currentUser || !supabaseClient) return;
    const payload = {
      id: "main_budget",
      data: db,
      updated_by: currentUser.id,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabaseClient.from("budget_states").upsert(payload, { onConflict: "id" });
    if (error) {
      console.error("Supabase save error:", error);
      showToast("تعذر مزامنة البيانات مع الخادم");
    }
  }

  function renderAllPages() {
    renderDeptNav();
    switchPage(activePage || "home");
  }

  function showAuthError(message) {
    const el = document.getElementById("authError");
    if (el) { el.textContent = message; el.classList.remove("hidden"); }
  }

  async function activateUser(user) {
    currentUser = user;
    const { data: profile, error: profileError } = await supabaseClient
      .from("profiles").select("id,email,role,is_active").eq("id", user.id).maybeSingle();
    if (profileError || !profile || profile.is_active !== true || profile.role !== "admin") {
      await supabaseClient.auth.signOut();
      currentUser = null;
      throw new Error("هذا الحساب غير مخوّل بالدخول إلى نظام الموازنة.");
    }

    const { data: state, error: stateError } = await supabaseClient
      .from("budget_states").select("data").eq("id", "main_budget").maybeSingle();
    if (stateError) throw stateError;

    if (state && state.data && typeof state.data === "object") {
      db = state.data;
      db.expItems = lockExpClassification(db.expItems);
    } else {
      db = createEmptyDB();
      cloudReady = true;
      await saveDBToCloud();
    }

    cloudReady = true;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    document.getElementById("authScreen").classList.add("hidden");
    document.getElementById("appRoot").classList.remove("hidden");
    document.getElementById("signedInEmail").textContent = user.email || "";
    renderAllPages();
    subscribeToBudgetChanges();
  }

  function subscribeToBudgetChanges() {
    if (realtimeChannel) supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = supabaseClient.channel("budget-state-live-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "budget_states", filter: "id=eq.main_budget" }, payload => {
        if (!payload.new || !payload.new.data || JSON.stringify(payload.new.data) === JSON.stringify(db)) return;
        db = payload.new.data;
        db.expItems = lockExpClassification(db.expItems);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
        renderAllPages();
        showToast("تم تحديث البيانات من جهاز آخر");
      }).subscribe(status => console.log("Realtime status:", status));
  }

  function initAuth() {
    if (!window.supabase || !window.supabase.createClient) {
      showAuthError("تعذر تحميل مكتبة الاتصال. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.");
      return;
    }
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    document.getElementById("authForm").addEventListener("submit", async event => {
      event.preventDefault();
      const button = document.getElementById("authSubmit");
      button.disabled = true;
      button.textContent = "جارٍ تسجيل الدخول...";
      document.getElementById("authError").classList.add("hidden");
      try {
        const email = document.getElementById("authEmail").value.trim();
        const password = document.getElementById("authPassword").value;
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await activateUser(data.user);
      } catch (error) {
        showAuthError(error.message === "Invalid login credentials" ? "البريد الإلكتروني أو كلمة المرور غير صحيحة." : (error.message || "تعذر تسجيل الدخول."));
      } finally {
        button.disabled = false;
        button.textContent = "دخول";
      }
    });
    document.getElementById("logoutBtn").addEventListener("click", async () => {
      cloudReady = false;
      if (realtimeChannel) await supabaseClient.removeChannel(realtimeChannel);
      await supabaseClient.auth.signOut();
      currentUser = null;
      document.getElementById("appRoot").classList.add("hidden");
      document.getElementById("authScreen").classList.remove("hidden");
      document.getElementById("authPassword").value = "";
    });
    supabaseClient.auth.getSession().then(async ({ data, error }) => {
      if (error) { showAuthError("تعذر التحقق من جلسة الدخول."); return; }
      if (data.session) {
        try { await activateUser(data.session.user); }
        catch (err) { showAuthError(err.message || "تعذر تحميل بيانات النظام."); }
      }
    });
  }


  function statusBadgeByValue(diff, hasData, mode) {
    if (!hasData) {
      return "<span class='status-badge status-pending'>بانتظار بيانات</span>";
    }
    const n = Number(diff || 0);
    if (n === 0) {
      return "<span class='status-badge status-equal'>متساوية</span>";
    }
    const isSurplus = mode === "exp" ? (n < 0) : (n > 0);
    return isSurplus
      ? "<span class='status-badge status-surplus'>فائض</span>"
      : "<span class='status-badge status-deficit'>عجز</span>";
  }


  function numClass(diff, hasData, mode) {
    if (!hasData) return "";
    const n = Number(diff || 0);
    if (n === 0) return "num-equal";
    const isSurplus = mode === "exp" ? (n < 0) : (n > 0);
    return isSurplus ? "num-surplus" : "num-deficit";
  }


  function svgEdit() {
    return "<svg width='13' height='13' fill='none' stroke='currentColor' stroke-width='2' viewBox='0 0 24 24'><path stroke-linecap='round' stroke-linejoin='round' d='M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z'/></svg>";
  }
  function svgDelete() {
    return "<svg width='13' height='13' fill='none' stroke='currentColor' stroke-width='2' viewBox='0 0 24 24'><path stroke-linecap='round' stroke-linejoin='round' d='M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'/></svg>";
  }
  function svgUp() {
    return "<svg width='13' height='13' fill='none' stroke='currentColor' stroke-width='2.5' viewBox='0 0 24 24'><path stroke-linecap='round' stroke-linejoin='round' d='M5 15l7-7 7 7'/></svg>";
  }
  function svgDown() {
    return "<svg width='13' height='13' fill='none' stroke='currentColor' stroke-width='2.5' viewBox='0 0 24 24'><path stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7'/></svg>";
  }

  function swapItems(tab, i, j) {
    if (i < 3 || j < 3) return;
    if (tab === "expenses") {
      if (j >= db.expItems.length) return;
      [db.expItems[i], db.expItems[j]] = [db.expItems[j], db.expItems[i]];
      for (let d = 0; d < 11; d++) {
        [db.expAlloc[d][i], db.expAlloc[d][j]] = [db.expAlloc[d][j], db.expAlloc[d][i]];
        for (let m = 0; m < 12; m++) {
          [db.expSpend[d][m][i], db.expSpend[d][m][j]] = [db.expSpend[d][m][j], db.expSpend[d][m][i]];
        }
      }
    } else {
      if (j >= db.revItems.length) return;
      [db.revItems[i], db.revItems[j]] = [db.revItems[j], db.revItems[i]];
      for (let d = 0; d < 11; d++) {
        [db.revAlloc[d][i], db.revAlloc[d][j]] = [db.revAlloc[d][j], db.revAlloc[d][i]];
        for (let m = 0; m < 12; m++) {
          [db.revAmt[d][m][i], db.revAmt[d][m][j]] = [db.revAmt[d][m][j], db.revAmt[d][m][i]];
        }
      }
    }
    saveDB();
    renderMonthlyTable();
    showToast("تم تغيير ترتيب الصف بنجاح");
  }

  function deleteItem(tab, idx) {
    if (idx < 3) return;
    const item = tab === "expenses" ? db.expItems[idx] : db.revItems[idx];
    const label = item ? item.title : "هذا البند";
    if (!confirm("هل أنت متأكد من حذف: " + label + "؟")) return;
    if (tab === "expenses") {
      db.expItems.splice(idx, 1);
      for (let d = 0; d < 11; d++) {
        db.expAlloc[d].splice(idx, 1);
        for (let m = 0; m < 12; m++) db.expSpend[d][m].splice(idx, 1);
      }
    } else {
      db.revItems.splice(idx, 1);
      for (let d = 0; d < 11; d++) {
        db.revAlloc[d].splice(idx, 1);
        for (let m = 0; m < 12; m++) db.revAmt[d][m].splice(idx, 1);
      }
    }
    saveDB();
    renderMonthlyTable();
    showToast("تم حذف البند بنجاح");
  }

  function openEditModal(idx) {
    if (idx < 3) return;
    editingIdx = idx;
    const item = monthlySubTab === "expenses" ? db.expItems[idx] : db.revItems[idx];
    document.getElementById("editItemTitle").value = item ? item.title : "";
    document.getElementById("editRowModal").classList.remove("hidden");
  }

  function exportTableToExcel(tableId, filename) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const clone = table.cloneNode(true);
    // Replace input elements with their text values
    clone.querySelectorAll("input").forEach((inp) => {
      const span = document.createElement("span");
      span.textContent = inp.value;
      inp.parentNode.replaceChild(span, inp);
    });
    // Remove action columns from export
    clone.querySelectorAll(".no-print").forEach((el) => el.remove());

    const html = "<html dir='rtl' lang='ar'><head><meta charset='UTF-8'></head><body>" + clone.outerHTML + "</body></html>";
    const blob = new Blob(["﻿" + html], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    showToast("تم تصدير ملف Excel بنجاح");
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => el.classList.add("hidden"), 2500);
  }

  function getDeptExpCum(d, i, m) {
    let s = 0;
    for (let k = 0; k <= m; k++) s += Number(db.expSpend[d][k][i] || 0);
    return s;
  }

  function getDeptRevCum(d, i, m) {
    let s = 0;
    for (let k = 0; k <= m; k++) s += Number(db.revAmt[d][k][i] || 0);
    return s;
  }


  function matchesExpSummaryRule(item, idx, ruleIndex) {
    if (idx < 3) return false;
    const form = String((item && item.form) || "").trim();
    const type = String((item && item.type) || "").trim();
    const ch = String((item && item.ch) || "").trim();
    if (ruleIndex === 0) return form === "2";
    if (ruleIndex === 1) return form === "2" && type === "1";
    if (ruleIndex === 2) return form === "2" && type === "1" && ch === "1";
    return false;
  }

  function getDeptExpSummaryStats(d, m) {
    const sums = [0, 1, 2].map(() => ({ month: 0, cum: 0, alloc: 0, rev2: 0 }));
    db.expItems.forEach((it, idx) => {
      const base = DEFAULT_EXP_ITEMS[idx] || it;
      const val = Number(db.expSpend[d][m][idx] || 0);
      const cum = getDeptExpCum(d, idx, m);
      const alloc = Number(db.expAlloc[d][idx] || 0);
      const rev2 = cum - alloc;
      [0, 1, 2].forEach((r) => {
        if (matchesExpSummaryRule(base, idx, r)) {
          sums[r].month += val;
          sums[r].cum += cum;
          sums[r].alloc += alloc;
          sums[r].rev2 += rev2;
        }
      });
    });
    return sums;
  }


  function matchesRevSummaryRule(item, idx, ruleIndex) {
    if (idx < 3) return false;
    const form = String((item && item.form) || "").trim();
    const type = String((item && item.type) || "").trim();
    const count = String((item && item.count) || "").trim();
    if (ruleIndex === 0) return form === "1";
    if (ruleIndex === 1) return form === "1" && type === "1";
    if (ruleIndex === 2) return form === "1" && type === "1" && (count === "1" || count === "01");
    return false;
  }

  function getDeptRevSummaryStats(d, m) {
    const sums = [0, 1, 2].map(() => ({ month: 0, cum: 0, alloc: 0, rev1: 0 }));
    db.revItems.forEach((it, idx) => {
      const base = DEFAULT_REV_ITEMS[idx] || it;
      const val = Number(db.revAmt[d][m][idx] || 0);
      const cum = getDeptRevCum(d, idx, m);
      const alloc = Number(db.revAlloc[d][idx] || 0);
      const rev1 = cum - alloc;
      [0, 1, 2].forEach((r) => {
        if (matchesRevSummaryRule(base, idx, r)) {
          sums[r].month += val;
          sums[r].cum += cum;
          sums[r].alloc += alloc;
          sums[r].rev1 += rev1;
        }
      });
    });
    return sums;
  }

  function getDeptTotals(d, m) {
    const expSummary = getDeptExpSummaryStats(d, m)[0];
    let revCum = 0, revAlloc = 0;
    db.revItems.forEach((_, i) => {
      revCum += getDeptRevCum(d, i, m);
      revAlloc += Number(db.revAlloc[d][i] || 0);
    });
    const expCum = expSummary.cum;
    const expAlloc = expSummary.alloc;
    const expMonth = expSummary.month;
    const expRev2 = expSummary.rev2;
    return { expMonth, expCum, expAlloc, revCum, revAlloc, revised2: expRev2, revised1: revCum - revAlloc };
  }

  function switchPage(page) {
    activePage = page;
    ["home", "monthly", "general", "stats"].forEach((p) => {
      document.getElementById("page-" + p).classList.toggle("hidden", p !== page);
      document.getElementById("nav-" + p).classList.toggle("active", p === page);
    });
    const titles = {
      home: "الصفحة الرئيسية",
      monthly: "الموقف الشهري للأقسام الـ 11",
      general: "الموقف العام للنفقات والإيرادات",
      stats: "الإحصائيات والرسوم البيانية"
    };
    document.getElementById("currentPageTitle").textContent = titles[page] || "الصفحة الرئيسية";
    refreshCurrentPage();
  }

  function refreshCurrentPage() {
    if (activePage === "home") renderHome();
    else if (activePage === "monthly") renderMonthlyTable();
    else if (activePage === "general") renderGeneralTable();
    else if (activePage === "stats") renderCharts();
  }

  function renderDeptNav() {
    const bar = document.getElementById("deptNavBar");
    bar.innerHTML = "";
    DEPTS.forEach((name, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = (i + 1) + ". " + name;
      btn.className = "dept-btn" + (i === activeDept ? " active" : "");
      btn.addEventListener("click", () => {
        activeDept = i;
        renderDeptNav();
        renderMonthlyTable();
      });
      bar.appendChild(btn);
    });
  }

  function renderHome() {
    let totalExp = 0, totalRev = 0, totalAlloc = 0, totalItems = 0, completed = 0;
    const tbody = document.getElementById("homeDeptSummary");
    tbody.innerHTML = "";

    DEPTS.forEach((name, d) => {
      const t = getDeptTotals(d, globalMonth);
      totalExp += t.expCum;
      totalRev += t.revCum;
      totalAlloc += t.expAlloc;

      db.expItems.forEach((_, i) => {
        totalItems++;
        if (Number(db.expSpend[d][globalMonth][i] || 0) > 0) completed++;
      });
      db.revItems.forEach((_, i) => {
        totalItems++;
        if (Number(db.revAmt[d][globalMonth][i] || 0) > 0) completed++;
      });

      const bal = t.revCum - t.expCum;
      const hasDeptData = (t.expCum !== 0 || t.revCum !== 0 || t.expAlloc !== 0);
      const tr = document.createElement("tr");
      tr.innerHTML =
        "<td class='seq-cell font-bold'>" + (d + 1) + "</td>" +
        "<td class='font-semibold'>" + name + "</td>" +
        "<td dir='ltr'>" + fmt(t.expAlloc) + "</td>" +
        "<td dir='ltr' class='font-semibold text-teal-800'>" + fmt(t.expCum) + "</td>" +
        "<td dir='ltr' class='" + numClass(t.revised2, hasDeptData, "exp") + "'>" + fmt(t.revised2) + "</td>" +
        "<td dir='ltr' class='font-semibold text-emerald-700'>" + fmt(t.revCum) + "</td>" +
        "<td dir='ltr' class='" + numClass(bal, hasDeptData, "balance") + "'>" + fmt(bal) + "</td>" +
        "<td class='text-center'>" + statusBadgeByValue(bal, hasDeptData, "balance") + "</td>";
      tbody.appendChild(tr);
    });

    document.getElementById("kpiTotalItems").textContent = fmt(totalItems);
    document.getElementById("kpiCompletedItems").textContent = fmt(completed);
    document.getElementById("kpiPendingItems").textContent = fmt(totalItems - completed);
    document.getElementById("kpiTotalRev").textContent = fmt(totalRev);
    document.getElementById("kpiTotalExp").textContent = fmt(totalExp);

    const bal = totalRev - totalExp;
    const balEl = document.getElementById("kpiBalance");
    balEl.textContent = fmt(bal);
    balEl.className = "kpi-value " + (bal > 0 ? "num-surplus" : bal < 0 ? "num-deficit" : "num-equal");

    document.getElementById("kpiRequiredAlloc").textContent = fmt(totalAlloc);
    document.getElementById("kpiActualSpend").textContent = fmt(totalExp);

    const diff = totalExp - Number(db.prevYearTotalExp || 0);
    const diffEl = document.getElementById("kpiPrevYearDiff");
    diffEl.textContent = (diff > 0 ? "+" : "") + fmt(diff);
    diffEl.className = "kpi-value " + (diff > 0 ? "text-red-700" : "text-emerald-700");
  }

  function renderMonthlyTable() {
    const m = Number(document.getElementById("monthlyMonthSelect").value || 0);
    const thead = document.getElementById("monthlyTableHead");
    const tbody = document.getElementById("monthlyTableBody");
    const tfoot = document.getElementById("monthlyTableFoot");
    tbody.innerHTML = "";

    const totals = getDeptTotals(activeDept, m);
    document.getElementById("deptKpiExp").textContent = fmt(totals.expCum);
    document.getElementById("deptKpiRev").textContent = fmt(totals.revCum);
    document.getElementById("deptKpiAlloc").textContent = fmt(monthlySubTab === "expenses" ? totals.expAlloc : totals.revAlloc);

    let sumM = 0, sumC = 0, sumA = 0;

    if (monthlySubTab === "expenses") {
      thead.innerHTML = "<tr><th class='v-col'><span>التسلسل</span></th><th class='v-col'><span>الاستمارة</span></th><th class='v-col'><span>نوع النفقة</span></th><th class='v-col'><span>فصل</span></th><th class='v-col'><span>مادة</span></th><th class='v-col'><span>نوع</span></th><th class='v-col'><span>تفاصيل النوع</span></th><th>العنوان</th><th>المصروف لشهر (" + (m + 1) + ")</th><th>مجموع المصروفات التراكمية لغاية الشهر الحالي</th><th>التخصيص</th><th>المنقح 2</th><th>الحالة</th><th class='no-print'>إجراءات</th></tr>";
      const expSummary = getDeptExpSummaryStats(activeDept, m);
      db.expItems.forEach((it, idx) => {
        const isSummaryRow = idx < 3;
        const sumRow = isSummaryRow ? expSummary[idx] : null;
        const val = isSummaryRow ? sumRow.month : Number(db.expSpend[activeDept][m][idx] || 0);
        const cum = isSummaryRow ? sumRow.cum : getDeptExpCum(activeDept, idx, m);
        const alloc = isSummaryRow ? sumRow.alloc : Number(db.expAlloc[activeDept][idx] || 0);
        const rev2 = isSummaryRow ? sumRow.rev2 : (cum - alloc);
        if (idx === 0) {
          sumM += val; sumC += cum; sumA += alloc;
        }
        const tr = document.createElement("tr");
        if (isSummaryRow) tr.className = (monthlySubTab === "expenses" && idx === 0 ? "exp-summary-row-0" : "summary-row-" + idx) + " font-bold";
        const fixed = DEFAULT_EXP_ITEMS[idx] || it;
        const monthCell = isSummaryRow
          ? "<td dir='ltr' class='font-bold text-emerald-900'>" + fmt(val) + "</td>"
          : "<td><input type='number' class='num-input exp-val' data-m='" + m + "' data-i='" + idx + "' value='" + val + "' /></td>";
        const allocCell = isSummaryRow
          ? "<td dir='ltr' class='font-bold text-emerald-900'>" + fmt(alloc) + "</td>"
          : "<td><input type='number' class='num-input exp-alloc' data-i='" + idx + "' value='" + alloc + "' /></td>";
        const hasExpData = (val !== 0 || cum !== 0 || alloc !== 0);
        tr.innerHTML =
          "<td class='seq-cell font-bold'>" + (idx + 1) + "</td>" +
          "<td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.form + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.type + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.ch + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.mat + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.kind + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + fixed.detail + "</td><td class='font-semibold'>" + it.title + "</td>" +
          monthCell +
          "<td dir='ltr' class='font-bold text-teal-800'>" + fmt(cum) + "</td>" +
          allocCell +
          "<td dir='ltr' class='" + numClass(rev2, hasExpData, "exp") + "'>" + fmt(rev2) + "</td>" +
                    "<td class='text-center'>" + statusBadgeByValue(rev2, hasExpData, "exp") + "</td>" +
          (isSummaryRow
            ? "<td class='no-print text-center text-xs' style='color:#64748b'>ثابت</td>"
            : "<td class='no-print text-center'><div class='row-actions'>" +
                "<button type='button' class='act-btn act-move btn-up' data-i='" + idx + "' title='نقل لأعلى' " + (idx <= 3 ? "disabled" : "") + ">" + svgUp() + "</button>" +
                "<button type='button' class='act-btn act-move btn-down' data-i='" + idx + "' title='نقل لأسفل' " + (idx >= db.expItems.length - 1 ? "disabled" : "") + ">" + svgDown() + "</button>" +
                "<button type='button' class='act-btn act-edit btn-edit' data-i='" + idx + "' title='تعديل البند'>" + svgEdit() + "</button>" +
                "<button type='button' class='act-btn act-delete btn-del' data-i='" + idx + "' title='حذف البند'>" + svgDelete() + "</button>" +
              "</div></td>");
        tbody.appendChild(tr);
      });
    } else {
      thead.innerHTML = "<tr><th class='v-col'><span>التسلسل</span></th><th class='v-col'><span>الاستمارة</span></th><th class='v-col'><span>نوع الإيراد</span></th><th class='v-col'><span>عدد</span></th><th class='v-col'><span>مادة</span></th><th class='v-col'><span>نوع</span></th><th class='v-col'><span>تفاصيل النوع</span></th><th>البيان</th><th>الإيرادات لشهر (" + (m + 1) + ")</th><th>مجموع الإيرادات لغاية الشهر الحالي</th><th>التخصيص</th><th>المنقح 1</th><th>الحالة</th><th class='no-print'>إجراءات</th></tr>";
      const revSummary = getDeptRevSummaryStats(activeDept, m);
      db.revItems.forEach((it, idx) => {
        const isSummaryRow = idx < 3;
        const sumRow = isSummaryRow ? revSummary[idx] : null;
        const val = isSummaryRow ? sumRow.month : Number(db.revAmt[activeDept][m][idx] || 0);
        const cum = isSummaryRow ? sumRow.cum : getDeptRevCum(activeDept, idx, m);
        const alloc = isSummaryRow ? sumRow.alloc : Number(db.revAlloc[activeDept][idx] || 0);
        const rev1 = isSummaryRow ? sumRow.rev1 : (cum - alloc);
        if (idx === 0) {
          sumM += val; sumC += cum; sumA += alloc;
        }
        const tr = document.createElement("tr");
        if (isSummaryRow) tr.className = (monthlySubTab === "expenses" && idx === 0 ? "exp-summary-row-0" : "summary-row-" + idx) + " font-bold";
        const base = DEFAULT_REV_ITEMS[idx] || it;
        const valCell = isSummaryRow
          ? "<td dir='ltr' class='font-bold text-emerald-900'>" + fmt(val) + "</td>"
          : "<td><input type='number' class='num-input rev-val' data-m='" + m + "' data-i='" + idx + "' value='" + val + "' /></td>";
        const allocCell = isSummaryRow
          ? "<td dir='ltr' class='font-bold text-emerald-900'>" + fmt(alloc) + "</td>"
          : "<td><input type='number' class='num-input rev-alloc' data-i='" + idx + "' value='" + alloc + "' /></td>";
        const hasRevData = (val !== 0 || cum !== 0 || alloc !== 0);
        tr.innerHTML =
          "<td class='seq-cell font-bold'>" + (idx + 1) + "</td>" +
          "<td class='code-cell'>" + base.form + "</td><td class='code-cell'>" + base.type + "</td><td class='code-cell'>" + base.count + "</td><td class='code-cell'>" + base.mat + "</td><td class='code-cell'>" + base.kind + "</td><td class='code-cell'>" + base.detail + "</td><td class='font-semibold'>" + it.title + "</td>" +
          valCell +
          "<td dir='ltr' class='font-bold text-emerald-700'>" + fmt(cum) + "</td>" +
          allocCell +
          "<td dir='ltr' class='" + numClass(rev1, hasRevData, "rev") + "'>" + fmt(rev1) + "</td>" +
                    "<td class='text-center'>" + statusBadgeByValue(rev1, hasRevData, "rev") + "</td>" +
          (isSummaryRow
            ? "<td class='no-print text-center text-xs' style='color:#64748b'>ثابت</td>"
            : "<td class='no-print text-center'><div class='row-actions'>" +
                "<button type='button' class='act-btn act-move btn-up' data-i='" + idx + "' title='نقل لأعلى' " + (idx <= 3 ? "disabled" : "") + ">" + svgUp() + "</button>" +
                "<button type='button' class='act-btn act-move btn-down' data-i='" + idx + "' title='نقل لأسفل' " + (idx >= db.revItems.length - 1 ? "disabled" : "") + ">" + svgDown() + "</button>" +
                "<button type='button' class='act-btn act-edit btn-edit' data-i='" + idx + "' title='تعديل البند'>" + svgEdit() + "</button>" +
                "<button type='button' class='act-btn act-delete btn-del' data-i='" + idx + "' title='حذف البند'>" + svgDelete() + "</button>" +
              "</div></td>");
        tbody.appendChild(tr);
      });
    }

    const footHasData = (sumM !== 0 || sumC !== 0 || sumA !== 0);
    const footMode = monthlySubTab === "expenses" ? "exp" : "rev";
    tfoot.innerHTML = "<tr><td colspan='8'>المجموع الكلي للقسم</td><td dir='ltr'>" + fmt(sumM) + "</td><td dir='ltr'>" + fmt(sumC) + "</td><td dir='ltr'>" + fmt(sumA) + "</td><td dir='ltr' class='" + numClass(sumC - sumA, footHasData, footMode) + "'>" + fmt(sumC - sumA) + "</td><td class='text-center'>" + statusBadgeByValue(sumC - sumA, footHasData, footMode) + "</td></tr>";

    tbody.querySelectorAll(".exp-val").forEach((inp) => inp.addEventListener("change", (e) => {
      db.expSpend[activeDept][Number(e.target.dataset.m)][Number(e.target.dataset.i)] = Number(e.target.value || 0);
      saveDB(); renderMonthlyTable();
    }));
    tbody.querySelectorAll(".exp-alloc").forEach((inp) => inp.addEventListener("change", (e) => {
      db.expAlloc[activeDept][Number(e.target.dataset.i)] = Number(e.target.value || 0);
      saveDB(); renderMonthlyTable();
    }));
    tbody.querySelectorAll(".rev-val").forEach((inp) => inp.addEventListener("change", (e) => {
      db.revAmt[activeDept][Number(e.target.dataset.m)][Number(e.target.dataset.i)] = Number(e.target.value || 0);
      saveDB(); renderMonthlyTable();
    }));
    tbody.querySelectorAll(".rev-alloc").forEach((inp) => inp.addEventListener("change", (e) => {
      db.revAlloc[activeDept][Number(e.target.dataset.i)] = Number(e.target.value || 0);
      saveDB(); renderMonthlyTable();
    }));

    tbody.querySelectorAll(".btn-up").forEach((btn) => btn.addEventListener("click", (e) => {
      const i = Number(e.currentTarget.dataset.i);
      swapItems(monthlySubTab, i, i - 1);
    }));
    tbody.querySelectorAll(".btn-down").forEach((btn) => btn.addEventListener("click", (e) => {
      const i = Number(e.currentTarget.dataset.i);
      swapItems(monthlySubTab, i, i + 1);
    }));
    tbody.querySelectorAll(".btn-edit").forEach((btn) => btn.addEventListener("click", (e) => {
      openEditModal(Number(e.currentTarget.dataset.i));
    }));
    tbody.querySelectorAll(".btn-del").forEach((btn) => btn.addEventListener("click", (e) => {
      deleteItem(monthlySubTab, Number(e.currentTarget.dataset.i));
    }));

  }

  function renderGeneralTable() {
    let gAlloc = 0, gExp = 0, gRev = 0;
    DEPTS.forEach((_, d) => {
      const t = getDeptTotals(d, globalMonth);
      gAlloc += t.expAlloc; gExp += t.expCum; gRev += t.revCum;
    });
    document.getElementById("genKpiAlloc").textContent = fmt(gAlloc);
    document.getElementById("genKpiExp").textContent = fmt(gExp);
    document.getElementById("genKpiRev").textContent = fmt(gRev);
    document.getElementById("genKpiPct").textContent = gAlloc > 0 ? ((gExp / gAlloc) * 100).toFixed(1) + "%" : "0%";

    const isExp = generalSubTab === "expenses";
    const items = isExp ? db.expItems : db.revItems;
    const thead = document.getElementById("generalTableHead");
    const tbody = document.getElementById("generalTableBody");
    const tfoot = document.getElementById("generalTableFoot");
    tbody.innerHTML = "";

    const firstRowFixed = isExp
      ? "<th rowspan='2' class='v-col'><span>التسلسل</span></th><th rowspan='2' class='v-col'><span>الاستمارة</span></th><th rowspan='2' class='v-col'><span>نوع النفقة</span></th><th rowspan='2' class='v-col'><span>فصل</span></th><th rowspan='2' class='v-col'><span>مادة</span></th><th rowspan='2' class='v-col'><span>نوع</span></th><th rowspan='2' class='v-col'><span>تفاصيل النوع</span></th><th rowspan='2'>العنوان</th>"
      : "<th rowspan='2' class='v-col'><span>التسلسل</span></th><th rowspan='2' class='v-col'><span>الاستمارة</span></th><th rowspan='2' class='v-col'><span>نوع الإيراد</span></th><th rowspan='2' class='v-col'><span>عدد</span></th><th rowspan='2' class='v-col'><span>مادة</span></th><th rowspan='2' class='v-col'><span>نوع</span></th><th rowspan='2' class='v-col'><span>تفاصيل النوع</span></th><th rowspan='2'>البيان</th>";

    const deptGroupHeaders = DEPTS.map((d, i) => "<th colspan='2' class='dept-group-th'>" + (i + 1) + " / " + d + "</th>").join("");
    const deptSubHeaders = DEPTS.map(() =>
      "<th>" + (isExp ? "إجمالي المصروفات" : "إجمالي الإيرادات") + "</th><th>التخصيص</th>"
    ).join("");

    thead.innerHTML =
      "<tr>" +
        firstRowFixed +
        deptGroupHeaders +
        "<th rowspan='2'>" + (isExp ? "مجموع المصروفات التراكمية لغاية الشهر الحالي" : "إجمالي الإيرادات") + "</th>" +
        "<th rowspan='2'>التخصيص</th>" +
        "<th rowspan='2'>" + (isExp ? "المنقح 2" : "المنقح 1") + "</th>" +
        "<th rowspan='2'>الحالة</th>" +
      "</tr>" +
      "<tr class='sub-header-row'>" + deptSubHeaders + "</tr>";

    const deptGrandSpend = Array(11).fill(0);
    const deptGrandAlloc = Array(11).fill(0);
    let grandTotal = 0, grandAlloc = 0;

    const deptExpSummaries = isExp ? DEPTS.map((_, d) => getDeptExpSummaryStats(d, globalMonth)) : null;
    const deptRevSummaries = !isExp ? DEPTS.map((_, d) => getDeptRevSummaryStats(d, globalMonth)) : null;
    let grandRev2 = 0;

    items.forEach((it, idx) => {
      const isSummary = idx < 3;
      let rowTotal = 0, rowAlloc = 0, rowRev = 0;
      const cells = DEPTS.map((_, d) => {
        const s = isExp ? deptExpSummaries[d] : deptRevSummaries[d];
        const v = isSummary
          ? s[idx].cum
          : (isExp ? getDeptExpCum(d, idx, globalMonth) : getDeptRevCum(d, idx, globalMonth));
        const a = isSummary
          ? s[idx].alloc
          : Number((isExp ? db.expAlloc[d][idx] : db.revAlloc[d][idx]) || 0);
        const r = isSummary ? (isExp ? s[idx].rev2 : s[idx].rev1) : (v - a);
        rowTotal += v; rowAlloc += a; rowRev += r;
        if (idx === 0) {
          deptGrandSpend[d] += v;
          deptGrandAlloc[d] += a;
        }
        return "<td dir='ltr'>" + fmt(v) + "</td><td dir='ltr' class='dept-alloc-cell'>" + fmt(a) + "</td>";
      }).join("");
      if (idx === 0) {
        grandTotal += rowTotal;
        grandAlloc += rowAlloc;
        grandRev2 += rowRev;
      }
      const tr = document.createElement("tr");
      if (isSummary) tr.className = (isExp && idx === 0 ? "exp-summary-row-0" : "summary-row-" + idx) + " font-bold";
      const baseRev = DEFAULT_REV_ITEMS[idx] || it;
      tr.innerHTML =
        (isExp
          ? "<td class='seq-cell font-bold'>" + (idx + 1) + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>2</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + (DEFAULT_EXP_ITEMS[idx] ? DEFAULT_EXP_ITEMS[idx].type : it.type) + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + (DEFAULT_EXP_ITEMS[idx] ? DEFAULT_EXP_ITEMS[idx].ch : it.ch) + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + (DEFAULT_EXP_ITEMS[idx] ? DEFAULT_EXP_ITEMS[idx].mat : it.mat) + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + (DEFAULT_EXP_ITEMS[idx] ? DEFAULT_EXP_ITEMS[idx].kind : it.kind) + "</td><td class='code-cell fixed-meta' title='قيمة ثابتة'>" + (DEFAULT_EXP_ITEMS[idx] ? DEFAULT_EXP_ITEMS[idx].detail : it.detail) + "</td><td class='font-semibold'>" + it.title + "</td>"
          : "<td class='seq-cell font-bold'>" + (idx + 1) + "</td><td class='code-cell'>" + baseRev.form + "</td><td class='code-cell'>" + baseRev.type + "</td><td class='code-cell'>" + baseRev.count + "</td><td class='code-cell'>" + baseRev.mat + "</td><td class='code-cell'>" + baseRev.kind + "</td><td class='code-cell'>" + baseRev.detail + "</td><td class='font-semibold'>" + it.title + "</td>"
        ) +
        cells +
        "<td dir='ltr' class='font-bold text-emerald-900'>" + fmt(rowTotal) + "</td>" +
        "<td dir='ltr'>" + fmt(rowAlloc) + "</td>" +
        "<td dir='ltr' class='" + numClass(rowRev, (rowTotal !== 0 || rowAlloc !== 0), isExp ? "exp" : "rev") + "'>" + fmt(rowRev) + "</td>" +
        "<td class='text-center'>" + statusBadgeByValue(rowRev, (rowTotal !== 0 || rowAlloc !== 0), isExp ? "exp" : "rev") + "</td>";
      tbody.appendChild(tr);
    });

    const genFootDiff = isExp ? grandRev2 : (grandTotal - grandAlloc);
    const genFootHas = (grandTotal !== 0 || grandAlloc !== 0);
    const genFootMode = isExp ? "exp" : "rev";
    const deptFootCells = DEPTS.map((_, d) =>
      "<td dir='ltr'>" + fmt(deptGrandSpend[d]) + "</td><td dir='ltr' class='dept-alloc-cell'>" + fmt(deptGrandAlloc[d]) + "</td>"
    ).join("");
    tfoot.innerHTML =
      "<tr><td colspan='8'>المجموع العام للـ 11 قسماً</td>" +
      deptFootCells +
      "<td dir='ltr'>" + fmt(grandTotal) + "</td>" +
      "<td dir='ltr'>" + fmt(grandAlloc) + "</td>" +
      "<td dir='ltr' class='" + numClass(genFootDiff, genFootHas, genFootMode) + "'>" + fmt(genFootDiff) + "</td>" +
      "<td class='text-center'>" + statusBadgeByValue(genFootDiff, genFootHas, genFootMode) + "</td></tr>";
  }

  function renderCharts() {
    const expByDept = DEPTS.map((_, d) => getDeptTotals(d, globalMonth).expCum);
    const revByDept = DEPTS.map((_, d) => getDeptTotals(d, globalMonth).revCum);
    const monthlyExp = MONTHS.map((_, m) => {
      let s = 0;
      for (let d = 0; d < 11; d++) s += db.expSpend[d][m].reduce((a, b) => a + Number(b || 0), 0);
      return s;
    });
    const monthlyRev = MONTHS.map((_, m) => {
      let s = 0;
      for (let d = 0; d < 11; d++) s += db.revAmt[d][m].reduce((a, b) => a + Number(b || 0), 0);
      return s;
    });

    window.BudgetCharts.drawBar(document.getElementById("barChart"), DEPTS.map((_, i) => String(i + 1)), expByDept, revByDept);
    window.BudgetCharts.drawLine(document.getElementById("lineChart"), MONTHS.map((_, i) => "ش" + (i + 1)), monthlyExp, monthlyRev);
    window.BudgetCharts.drawDoughnut(document.getElementById("doughnutChart"), DEPTS.map((d, i) => (i + 1) + ". " + d), expByDept);
  }

  function copyTableTSV(tableId) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const tsv = Array.from(table.rows).map((row) =>
      Array.from(row.cells).map((cell) => {
        const inp = cell.querySelector("input");
        return inp ? inp.value : cell.innerText.replace(/\s+/g, " ").trim();
      }).join("\t")
    ).join("\n");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => showToast("تم نسخ الجدول للصقه مباشرة في Excel")).catch(() => fallbackCopy(tsv));
    } else {
      fallbackCopy(tsv);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    showToast("تم نسخ الجدول للصقه مباشرة في Excel");
  }

  function bindEvents() {

    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest && e.target.closest(".nav-btn[data-page]");
      if (navBtn && navBtn.dataset.page) {
        switchPage(navBtn.dataset.page);
      }
    });

    document.querySelectorAll(".nav-btn[data-page]").forEach((btn) => {
      btn.addEventListener("click", () => switchPage(btn.dataset.page));
    });

    document.getElementById("goMonthlyBtn").addEventListener("click", () => switchPage("monthly"));

    const gm = document.getElementById("globalMonthSelect");
    const mm = document.getElementById("monthlyMonthSelect");
    MONTHS.forEach((m, i) => {
      gm.add(new Option(m, i));
      mm.add(new Option(m, i));
    });

    gm.addEventListener("change", (e) => {
      globalMonth = Number(e.target.value);
      mm.value = String(globalMonth);
      refreshCurrentPage();
    });

    mm.addEventListener("change", () => renderMonthlyTable());

    document.getElementById("prevYearInput").value = db.prevYearTotalExp || "";
    document.getElementById("prevYearInput").addEventListener("change", (e) => {
      db.prevYearTotalExp = Number(e.target.value || 0);
      saveDB();
      renderHome();
    });

    document.getElementById("subTabExp").addEventListener("click", () => {
      monthlySubTab = "expenses";
      document.getElementById("subTabExp").classList.add("active");
      document.getElementById("subTabRev").classList.remove("active");
      renderMonthlyTable();
    });

    document.getElementById("subTabRev").addEventListener("click", () => {
      monthlySubTab = "revenue";
      document.getElementById("subTabRev").classList.add("active");
      document.getElementById("subTabExp").classList.remove("active");
      renderMonthlyTable();
    });

    document.getElementById("genTabExp").addEventListener("click", () => {
      generalSubTab = "expenses";
      document.getElementById("genTabExp").classList.add("active");
      document.getElementById("genTabRev").classList.remove("active");
      renderGeneralTable();
    });

    document.getElementById("genTabRev").addEventListener("click", () => {
      generalSubTab = "revenue";
      document.getElementById("genTabRev").classList.add("active");
      document.getElementById("genTabExp").classList.remove("active");
      renderGeneralTable();
    });

    document.getElementById("openAddRowBtn").addEventListener("click", () => {
      document.getElementById("newItemTitle").value = "";
      document.getElementById("addRowModal").classList.remove("hidden");
    });

    document.getElementById("cancelAddRowBtn").addEventListener("click", () => {
      document.getElementById("addRowModal").classList.add("hidden");
    });

    document.getElementById("confirmAddRowBtn").addEventListener("click", () => {
      const title = document.getElementById("newItemTitle").value.trim();
      if (!title) return;
      if (monthlySubTab === "expenses") {
        db.expItems.push({ form: "2", type: "1", ch: "-", mat: "-", kind: "-", detail: "-", title });
        for (let d = 0; d < 11; d++) {
          db.expAlloc[d].push(0);
          for (let m = 0; m < 12; m++) db.expSpend[d][m].push(0);
        }
      } else {
        db.revItems.push({ form: "1", type: "الإيرادات الجارية", count: "-", mat: "-", kind: "-", detail: "-", title });
        for (let d = 0; d < 11; d++) {
          db.revAlloc[d].push(0);
          for (let m = 0; m < 12; m++) db.revAmt[d][m].push(0);
        }
      }
      saveDB();
      document.getElementById("addRowModal").classList.add("hidden");
      renderMonthlyTable();
      showToast("تمت إضافة البند بنجاح");
    });

    document.getElementById("copyMonthlyBtn").addEventListener("click", () => copyTableTSV("monthlyTable"));

    document.getElementById("cancelEditRowBtn").addEventListener("click", () => {
      document.getElementById("editRowModal").classList.add("hidden");
      editingIdx = -1;
    });
    document.getElementById("confirmEditRowBtn").addEventListener("click", () => {
      const title = document.getElementById("editItemTitle").value.trim();
      if (!title || editingIdx < 3) return;
      if (monthlySubTab === "expenses" && db.expItems[editingIdx]) {
        db.expItems[editingIdx].title = title;
      } else if (monthlySubTab === "revenue" && db.revItems[editingIdx]) {
        db.revItems[editingIdx].title = title;
      }
      saveDB();
      document.getElementById("editRowModal").classList.add("hidden");
      editingIdx = -1;
      renderMonthlyTable();
      showToast("تم تعديل البند بنجاح");
    });

    document.getElementById("printMonthlyBtn").addEventListener("click", () => window.print());
    document.getElementById("printGeneralBtn").addEventListener("click", () => window.print());

    document.getElementById("exportMonthlyExcelBtn").addEventListener("click", () => {
      const deptName = (DEPTS[activeDept] || "قسم").replace(/\s+/g, "_");
      const tabName = monthlySubTab === "expenses" ? "النفقات" : "الإيرادات";
      exportTableToExcel("monthlyTable", "الموقف_الشهري_" + deptName + "_" + tabName + ".xls");
    });
    document.getElementById("exportGeneralExcelBtn").addEventListener("click", () => {
      const tabName = generalSubTab === "expenses" ? "النفقات" : "الإيرادات";
      exportTableToExcel("generalTable", "الموقف_العام_" + tabName + ".xls");
    });

    document.getElementById("copyGeneralBtn").addEventListener("click", () => copyTableTSV("generalTable"));

    document.getElementById("exportJsonBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "نسخة_احتياطية_الموازنة.json";
      a.click();
    });

    document.getElementById("importJsonInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          if (parsed && Array.isArray(parsed.expItems) && Array.isArray(parsed.revItems)) {
            db = parsed;
            saveDB();
            refreshCurrentPage();
            showToast("تم استيراد النسخة الاحتياطية بنجاح");
          }
        } catch (err) {
          showToast("تعذر قراءة ملف JSON");
        }
      };
      reader.readAsText(file, "utf-8");
    });

    setInterval(() => {
      document.getElementById("clock24").textContent = new Date().toLocaleTimeString("en-GB", { hour12: false });
    }, 1000);
  }

  function initApp() {
    try {
      bindEvents();
      initAuth();
    } catch (err) {
      console.error("Init error:", err);
      showAuthError("حدث خطأ أثناء تهيئة التطبيق.");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp);
  } else {
    initApp();
  }
})();
