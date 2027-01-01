(function () {
  const CFG = window.SUPABASE_CONFIG || {};
  const SUPABASE_URL = (CFG.url || "").replace(/\/+$/, "");
  const ANON_KEY = CFG.anonKey || "";
  const BUDGET_ROW_ID = CFG.budgetRowId || "main_budget";
  const CREATE_USER_FN = CFG.createUserFunction || "admin-create-user";

  const DEPTS = [
    "الديوان العام",
    "التخطيط والموازنة",
    "الحسابات والرقابة",
    "الموارد البشرية",
    "المشتريات والعقود",
    "المشاريع الهندسية",
    "الخدمات والصيانة",
    "تقنية المعلومات",
    "الشؤون القانونية",
    "الإعلام والعلاقات",
    "المتابعة والتقييم"
  ];

  let sbClient = null;
  let currentSession = null;
  let currentProfile = null;
  let budgetState = {
    row_id: BUDGET_ROW_ID,
    fiscal_year: 2027,
    departments: DEPTS.map((name, idx) => ({
      index: idx,
      name,
      allocated: 0,
      spent: 0,
      notes: ""
    }))
  };

  function updateClock() {
    const el = document.getElementById("militaryClock");
    if (!el) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    el.textContent = `${hh}:${mm}:${ss}`;
  }

  function switchView(viewId) {
    document.querySelectorAll(".view-section").forEach((s) => s.classList.remove("active"));
    const target = document.getElementById(viewId);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-btn[data-view]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-view") === viewId);
    });
  }

  function canMutateDept(profile, deptIndex) {
    if (!profile || profile.is_active !== true) return false;
    if (profile.role === "admin") return true;
    if (profile.role !== "editor") return false;
    const allowed = Array.isArray(profile.allowed_depts) ? profile.allowed_depts : [];
    return allowed.includes(Number(deptIndex));
  }

  function assertDeptMutationAllowed(profile, deptIndex) {
    if (!canMutateDept(profile, deptIndex)) {
      throw new Error(`غير مسموح بتعديل بيانات القسم رقم ${deptIndex} وفق صلاحياتك الحالية.`);
    }
  }

  function setStatus(msg, isError = false) {
    const el = document.getElementById("statusBanner");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "banner error" : "banner ok";
  }

  function showAuthGate(visible) {
    const gate = document.getElementById("authGate");
    const app = document.getElementById("appShell");
    if (gate) gate.style.display = visible ? "flex" : "none";
    if (app) app.style.display = visible ? "none" : "block";
  }

  function initSupabase() {
    if (!window.supabase || !SUPABASE_URL || !ANON_KEY) {
      setStatus("تعذر تهيئة عميل Supabase: تحقق من js/supabase-config.js", true);
      return;
    }
    sbClient = window.supabase.createClient(SUPABASE_URL, ANON_KEY);
  }

  async function loadProfile(userId) {
    const { data, error } = await sbClient
      .from("profiles")
      .select("id, email, full_name, role, allowed_depts, is_active")
      .eq("id", userId)
      .single();

    if (error || !data) {
      throw new Error("تعذر جلب الملف الشخصي أو الصلاحيات من قاعدة البيانات.");
    }
    if (data.is_active !== true) {
      throw new Error("هذا الحساب موقوف إدارياً.");
    }
    currentProfile = data;
    return data;
  }

  async function loadBudget() {
    const { data, error } = await sbClient
      .from("budget_states")
      .select("row_id, fiscal_year, data, updated_at")
      .eq("row_id", BUDGET_ROW_ID)
      .maybeSingle();

    if (error) {
      setStatus("تعذر قراءة بيانات الموازنة: " + error.message, true);
      return;
    }

    if (data && data.data && Array.isArray(data.data.departments)) {
      budgetState = {
        row_id: data.row_id,
        fiscal_year: data.fiscal_year || 2027,
        departments: data.data.departments
      };
    }
    renderDepartments();
  }

  async function loadUsersTable() {
    const navUsers = document.getElementById("navUsersBtn");
    const tbody = document.getElementById("usersTableBody");
    if (!tbody) return;

    const isAdmin = currentProfile && currentProfile.role === "admin";
    if (navUsers) navUsers.style.display = isAdmin ? "inline-flex" : "none";
    if (!isAdmin) return;

    const { data, error } = await sbClient
      .from("profiles")
      .select("id, email, full_name, role, allowed_depts, is_active")
      .order("email", { ascending: true });

    if (error) {
      setStatus("تعذر جلب قائمة المستخدمين: " + error.message, true);
      return;
    }

    tbody.innerHTML = "";
    (data || []).forEach((u) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${u.full_name || "-"}</td>
        <td>${u.email || "-"}</td>
        <td>${u.role || "-"}</td>
        <td>${Array.isArray(u.allowed_depts) ? u.allowed_depts.join(", ") : ""}</td>
        <td>${u.is_active ? "نشط" : "موقوف"}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  async function loadAuditLogs() {
    const tbody = document.getElementById("auditTableBody");
    if (!tbody) return;

    const { data, error } = await sbClient
      .from("audit_logs")
      .select("id, actor_id, action, details, created_at")
      .order("created_at", { ascending: false })
      .limit(25);

    if (error) return;

    tbody.innerHTML = "";
    (data || []).forEach((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${row.created_at || "-"}</td>
        <td>${row.action || "-"}</td>
        <td>${row.actor_id || "-"}</td>
        <td><code>${JSON.stringify(row.details || {})}</code></td>
      `;
      tbody.appendChild(tr);
    });
  }

  function renderUserInfo() {
    const el = document.getElementById("userInfo");
    if (!el || !currentProfile) return;
    const deptsText =
      currentProfile.role === "admin"
        ? "جميع الأقسام (0-10)"
        : (currentProfile.allowed_depts || []).join(", ") || "لا يوجد";
    el.textContent = `${currentProfile.full_name || currentProfile.email} | الدور: ${currentProfile.role} | الأقسام: ${deptsText}`;
  }

  function renderDepartments() {
    const tbody = document.getElementById("deptTableBody");
    const summaryBody = document.getElementById("summaryTableBody");
    if (!tbody) return;
    tbody.innerHTML = "";
    if (summaryBody) summaryBody.innerHTML = "";

    let totalAlloc = 0;
    let totalSpent = 0;

    budgetState.departments.forEach((dept, idx) => {
      const alloc = Number(dept.allocated || 0);
      const spent = Number(dept.spent || 0);
      const rem = alloc - spent;
      totalAlloc += alloc;
      totalSpent += spent;

      const allowed = canMutateDept(currentProfile, idx);
      const deptName = dept.name || DEPTS[idx] || "قسم " + idx;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${idx}</td>
        <td><strong>${deptName}</strong></td>
        <td><input type="number" step="0.01" data-field="allocated" data-idx="${idx}" value="${alloc}" ${allowed ? "" : "disabled"} /></td>
        <td><input type="number" step="0.01" data-field="spent" data-idx="${idx}" value="${spent}" ${allowed ? "" : "disabled"} /></td>
        <td>${rem.toLocaleString("ar-IQ")}</td>
        <td><input type="text" data-field="notes" data-idx="${idx}" value="${(dept.notes || "").replace(/"/g, "&quot;")}" ${allowed ? "" : "disabled"} /></td>
        <td>
          <button type="button" class="btn-sm" data-save-idx="${idx}" ${allowed ? "" : "disabled"}>حفظ</button>
        </td>
      `;
      tbody.appendChild(tr);

      if (summaryBody) {
        const pct = alloc > 0 ? ((spent / alloc) * 100).toFixed(1) + "%" : "0%";
        const str = document.createElement("tr");
        str.innerHTML = `
          <td>${idx}</td>
          <td>${deptName}</td>
          <td>${alloc.toLocaleString("ar-IQ")}</td>
          <td>${spent.toLocaleString("ar-IQ")}</td>
          <td>${rem.toLocaleString("ar-IQ")}</td>
          <td>${pct}</td>
        `;
        summaryBody.appendChild(str);
      }
    });

    const allocEl = document.getElementById("sumAllocated");
    const spentEl = document.getElementById("sumSpent");
    const remEl = document.getElementById("sumRemaining");
    if (allocEl) allocEl.textContent = totalAlloc.toLocaleString("ar-IQ");
    if (spentEl) spentEl.textContent = totalSpent.toLocaleString("ar-IQ");
    if (remEl) remEl.textContent = (totalAlloc - totalSpent).toLocaleString("ar-IQ");
  }

  async function saveDepartment(deptIndex) {
    try {
      assertDeptMutationAllowed(currentProfile, deptIndex);

      const allocInput = document.querySelector(`input[data-field="allocated"][data-idx="${deptIndex}"]`);
      const spentInput = document.querySelector(`input[data-field="spent"][data-idx="${deptIndex}"]`);
      const notesInput = document.querySelector(`input[data-field="notes"][data-idx="${deptIndex}"]`);

      const nextDepts = budgetState.departments.map((d, i) =>
        i === deptIndex
          ? {
              ...d,
              allocated: Number(allocInput ? allocInput.value : d.allocated || 0),
              spent: Number(spentInput ? spentInput.value : d.spent || 0),
              notes: notesInput ? notesInput.value : d.notes || ""
            }
          : d
      );

      const nextPayload = {
        row_id: BUDGET_ROW_ID,
        fiscal_year: budgetState.fiscal_year,
        data: { departments: nextDepts }
      };

      const { error } = await sbClient
        .from("budget_states")
        .upsert(nextPayload, { onConflict: "row_id" });

      if (error) throw new Error(error.message);

      await sbClient.from("audit_logs").insert({
        actor_id: currentSession.user.id,
        action: "update_department_budget",
        details: { dept_index: deptIndex, row_id: BUDGET_ROW_ID }
      });

      budgetState.departments = nextDepts;
      renderDepartments();
      await loadAuditLogs();
      setStatus(`تم حفظ بيانات القسم رقم ${deptIndex} بنجاح.`);
    } catch (err) {
      setStatus(err.message || "فشل حفظ بيانات القسم.", true);
    }
  }

  function exportBudgetCsv() {
    const rows = [["index", "department", "allocated", "spent", "remaining", "notes"]];
    budgetState.departments.forEach((d, idx) => {
      const alloc = Number(d.allocated || 0);
      const spent = Number(d.spent || 0);
      rows.push([
        idx,
        `"${String(d.name || DEPTS[idx] || "").replace(/"/g, '""')}"`,
        alloc,
        spent,
        alloc - spent,
        `"${String(d.notes || "").replace(/"/g, '""')}"`
      ]);
    });
    const csv = "\uFEFF" + rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `budget-${BUDGET_ROW_ID}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleLogin(e) {
    e.preventDefault();
    const email = (document.getElementById("loginEmail").value || "").trim();
    const password = document.getElementById("loginPassword").value || "";

    try {
      setStatus("جاري التحقق من الحساب...");
      const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);

      currentSession = data.session;
      await loadProfile(data.user.id);
      renderUserInfo();
      showAuthGate(false);
      switchView("viewDashboard");
      await loadBudget();
      await loadUsersTable();
      await loadAuditLogs();
      setStatus("تم تسجيل الدخول بنجاح.");
    } catch (err) {
      setStatus(err.message || "فشل تسجيل الدخول.", true);
    }
  }

  async function handleLogout() {
    if (sbClient) await sbClient.auth.signOut();
    currentSession = null;
    currentProfile = null;
    showAuthGate(true);
    setStatus("تم تسجيل الخروج.");
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      if (!currentSession || !currentProfile || currentProfile.role !== "admin") {
        throw new Error("صلاحية المدير مطلوبة لإنشاء الحسابات.");
      }

      const email = (document.getElementById("newUserEmail").value || "").trim();
      const fullName = (document.getElementById("newUserName").value || "").trim();
      const password = document.getElementById("newUserPassword").value || "";
      const role = document.getElementById("newUserRole").value || "viewer";
      const deptsRaw = (document.getElementById("newUserDepts").value || "").trim();

      const allowedDepts = deptsRaw
        ? deptsRaw
            .split(",")
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 10)
        : [];

      const { data, error } = await sbClient.functions.invoke(CREATE_USER_FN, {
        body: { email, full_name: fullName, password, role, allowed_depts: allowedDepts }
      });

      if (error) throw new Error(error.message);
      if (data && data.error) throw new Error(data.error);

      setStatus(`تم إنشاء الحساب بنجاح: ${email}`);
      e.target.reset();
      await loadUsersTable();
      await loadAuditLogs();
    } catch (err) {
      setStatus(err.message || "فشل إنشاء الحساب.", true);
    }
  }

  function bindEvents() {
    document.querySelectorAll(".nav-btn[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.getAttribute("data-view")));
    });

    const loginForm = document.getElementById("loginForm");
    if (loginForm) loginForm.addEventListener("submit", handleLogin);

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) logoutBtn.addEventListener("click", handleLogout);

    const refreshBtn = document.getElementById("refreshBtn");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", async () => {
        await loadBudget();
        await loadUsersTable();
        await loadAuditLogs();
        setStatus("تم تحديث البيانات.");
      });
    }

    const exportBtn = document.getElementById("exportCsvBtn");
    if (exportBtn) exportBtn.addEventListener("click", exportBudgetCsv);

    const createUserForm = document.getElementById("createUserForm");
    if (createUserForm) createUserForm.addEventListener("submit", handleCreateUser);

    const tbody = document.getElementById("deptTableBody");
    if (tbody) {
      tbody.addEventListener("click", (ev) => {
        const btn = ev.target.closest("button[data-save-idx]");
        if (!btn) return;
        const idx = Number(btn.getAttribute("data-save-idx"));
        saveDepartment(idx);
      });
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    updateClock();
    setInterval(updateClock, 1000);
    bindEvents();
    initSupabase();
    if (!sbClient) return;

    const { data } = await sbClient.auth.getSession();
    if (data && data.session && data.session.user) {
      try {
        currentSession = data.session;
        await loadProfile(data.session.user.id);
        renderUserInfo();
        showAuthGate(false);
        switchView("viewDashboard");
        await loadBudget();
        await loadUsersTable();
        await loadAuditLogs();
      } catch (err) {
        showAuthGate(true);
        setStatus(err.message, true);
      }
    } else {
      showAuthGate(true);
    }
  });
})();
