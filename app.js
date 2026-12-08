(() => {
  const REPO = "toctizTgt/Quanlydiemso-web";
  const BRANCH = "main";
  const TOKEN_KEY = "sodiem_admin_token";

  const state = {
    data: null,
    sort: "default",
    memberSearch: "",
    logSearch: "",
    logType: "all",
    logMemberId: "",
    sourceLabel: "Web",
    adminToken: ""
  };

  const $ = (id) => document.getElementById(id);

  function fmtSigned(n) {
    const v = Number(n) || 0;
    if (v > 0) return `+${v}`;
    if (v < 0) return `−${Math.abs(v)}`;
    return "0";
  }

  function scoreClass(n) {
    if (n > 0) return "score-pos";
    if (n < 0) return "score-neg";
    return "score-zero";
  }

  function startOfTodayMs() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function formatNowLabel(d = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  }

  function showToast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyTheme(dark) {
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    $("btnThemeToggle").textContent = dark ? "Sáng" : "Tối";
    localStorage.setItem("sodiem_web_theme", dark ? "dark" : "light");
  }

  function initTheme() {
    const saved = localStorage.getItem("sodiem_web_theme");
    applyTheme(saved === "dark");
    $("btnThemeToggle").addEventListener("click", () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      applyTheme(!isDark);
    });
  }

  function updateAdminUi() {
    const isAdmin = Boolean(state.adminToken);
    const btn = $("btnAdminAuth");
    btn.textContent = isAdmin ? "Admin · Đăng xuất" : "Đăng nhập Admin";
    btn.classList.toggle("is-admin", isAdmin);
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.hidden = !isAdmin;
    });
    if (state.data) renderLogs();
  }

  function initAdminSession() {
    const saved = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || "";
    state.adminToken = saved;
    updateAdminUi();
  }

  async function verifyAdminToken(token) {
    const res = await fetch(`https://api.github.com/repos/${REPO}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json"
      }
    });
    if (!res.ok) throw new Error("Token không hợp lệ hoặc hết hạn");
    const repoInfo = await res.json();
    if (!repoInfo.permissions || !repoInfo.permissions.push) {
      throw new Error("Token không có quyền ghi vào repo");
    }
  }

  async function pushDataToGitHub(commitMessage) {
    if (!state.adminToken) throw new Error("Chưa đăng nhập Admin");
    const apiUrl = `https://api.github.com/repos/${REPO}/contents/data/sodiem.json`;

    let sha = null;
    const getRes = await fetch(`${apiUrl}?ref=${BRANCH}&t=${Date.now()}`, {
      headers: {
        Authorization: `Bearer ${state.adminToken}`,
        Accept: "application/vnd.github+json"
      }
    });
    if (getRes.ok) {
      const info = await getRes.json();
      sha = info.sha || null;
    }

    const payloadObj = {
      groupName: state.data.groupName,
      weeklyGoal: state.data.weeklyGoal,
      themeId: state.data.themeId || "paper",
      syncedAt: state.data.syncedAt,
      syncedAtMs: state.data.syncedAtMs || Date.now(),
      members: state.data.members,
      logs: state.data.logs.map((l) => ({
        id: l.id,
        member_id: l.memberId,
        member_name: l.memberName,
        delta: l.delta,
        reason: l.reason,
        created_at: l.createdAt,
        timestampMs: l.timestampMs,
        noteOnly: Boolean(l.noteOnly)
      })),
      weeks: state.data.weeks
    };

    const body = {
      message: commitMessage,
      content: utf8ToBase64(JSON.stringify(payloadObj, null, 2)),
      branch: BRANCH
    };
    if (sha) body.sha = sha;

    const putRes = await fetch(apiUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${state.adminToken}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${putRes.status}`);
    }
  }

  async function loadLiveJson() {
    $("syncStatus").textContent = "Đang tải...";
    try {
      const res = await fetch(`./data/sodiem.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      state.data = normalizeData(json);
      state.sourceLabel = json.syncedAt ? `Đồng bộ: ${json.syncedAt}` : "Đã tải dữ liệu Web";
      renderAll();
    } catch {
      $("syncStatus").textContent = "Không tải được dữ liệu";
      showToast("Không tải được ./data/sodiem.json");
    }
  }

  function normalizeData(raw) {
    const members = Array.isArray(raw.members) ? raw.members : [];
    const logs = Array.isArray(raw.logs) ? raw.logs : [];
    const weeks = Array.isArray(raw.weeks) ? raw.weeks : [];
    return {
      groupName: raw.groupName || "Tổ 6",
      weeklyGoal: Number.isFinite(Number(raw.weeklyGoal)) ? Math.max(0, Number(raw.weeklyGoal)) : 100,
      themeId: raw.themeId || "paper",
      syncedAt: raw.syncedAt || "",
      syncedAtMs: Number(raw.syncedAtMs || 0),
      members: members.map((m, idx) => ({
        id: Number(m.id ?? idx + 1),
        name: String(m.name || `Thành viên ${idx + 1}`),
        score: Number(m.score ?? 0),
        role: String(m.role || ""),
        badges: Array.isArray(m.badges) ? m.badges : [],
        attendance: String(m.attendance || "")
      })),
      logs: logs.map((l, idx) => ({
        id: l.id ?? idx + 1,
        memberId: Number(l.member_id ?? l.memberId ?? 0),
        memberName: String(l.member_name ?? l.memberName ?? ""),
        delta: Number(l.delta ?? 0),
        reason: String(l.reason || ""),
        createdAt: String(l.created_at ?? l.createdAt ?? ""),
        timestampMs: Number(l.timestampMs ?? 0),
        noteOnly: Boolean(l.noteOnly)
      })),
      weeks
    };
  }

  function renderAll() {
    if (!state.data) return;
    const d = state.data;
    const total = d.members.reduce((s, m) => s + m.score, 0);

    $("groupName").textContent = d.groupName;
    $("syncStatus").textContent = state.sourceLabel;

    const totalEl = $("totalScore");
    totalEl.textContent = `${fmtSigned(total)} đ`;
    totalEl.className = `summary-score ${scoreClass(total)}`;
    $("summaryMeta").textContent = `${d.members.length} thành viên · ${d.logs.length} lượt chấm`;
    $("logsCount").textContent = String(d.logs.length);

    const goal = d.weeklyGoal;
    if (goal > 0) {
      const pct = Math.max(0, Math.min(100, (total / goal) * 100));
      $("goalText").textContent = `${fmtSigned(total)} / ${goal} đ`;
      $("goalFill").style.width = `${pct.toFixed(1)}%`;
    } else {
      $("goalText").textContent = "Không đặt";
      $("goalFill").style.width = "0%";
    }

    renderScoreboard();
    renderLogMemberOptions();
    renderLogs();
    renderStats();
  }

  function renderScoreboard() {
    const d = state.data;
    const todayMs = startOfTodayMs();
    const todayMap = new Map();
    for (const l of d.logs) {
      if (!l.noteOnly && l.timestampMs >= todayMs) {
        todayMap.set(l.memberId, (todayMap.get(l.memberId) || 0) + l.delta);
      }
    }

    let list = [...d.members];
    if (state.sort === "desc") list.sort((a, b) => b.score - a.score);
    else if (state.sort === "asc") list.sort((a, b) => a.score - b.score);

    const q = state.memberSearch.trim().toLowerCase();
    if (q) list = list.filter((m) => m.name.toLowerCase().includes(q));

    const container = $("memberList");
    if (list.length === 0) {
      container.innerHTML = `<div class="empty-state">Không tìm thấy thành viên nào.</div>`;
      return;
    }

    container.innerHTML = list.map((m, idx) => {
      const todayDelta = todayMap.get(m.id) || 0;
      const pills = [];
      if (m.role) pills.push(`<span class="pill accent">${escapeHtml(m.role)}</span>`);
      if (todayDelta !== 0) {
        pills.push(`<span class="pill ${todayDelta > 0 ? "pos" : "neg"}">Hôm nay ${fmtSigned(todayDelta)}</span>`);
      }
      if (m.attendance && m.attendance !== "Có mặt") {
        pills.push(`<span class="pill neg">${escapeHtml(m.attendance)}</span>`);
      }
      for (const b of m.badges) {
        pills.push(`<span class="pill">${escapeHtml(b)}</span>`);
      }

      return `
        <div class="member-row">
          <div class="rank-num">${String(idx + 1).padStart(2, "0")}</div>
          <div class="member-main">
            <div class="member-name">${escapeHtml(m.name)}</div>
            ${pills.length ? `<div class="pills-inline">${pills.join("")}</div>` : ""}
          </div>
          <div class="member-score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</div>
        </div>
      `;
    }).join("");
  }

  function renderLogMemberOptions() {
    const sel = $("logMemberFilter");
    const prev = state.logMemberId;
    const opts = [`<option value="">Tất cả thành viên</option>`];
    const addOpts = [];
    for (const m of state.data.members) {
      opts.push(`<option value="${m.id}">${escapeHtml(m.name)}</option>`);
      addOpts.push(`<option value="${m.id}">${escapeHtml(m.name)} (${fmtSigned(m.score)} đ)</option>`);
    }
    sel.innerHTML = opts.join("");
    sel.value = prev;
    $("addLogMember").innerHTML = addOpts.join("");
  }

  function renderLogs() {
    const d = state.data;
    const todayMs = startOfTodayMs();
    const q = state.logSearch.trim().toLowerCase();
    const isAdmin = Boolean(state.adminToken);

    const filtered = d.logs.filter((l) => {
      if (state.logType === "today" && l.timestampMs < todayMs) return false;
      if (state.logType === "pos" && l.delta <= 0) return false;
      if (state.logType === "neg" && l.delta >= 0) return false;
      if (state.logMemberId && String(l.memberId) !== state.logMemberId) return false;
      if (q && !l.memberName.toLowerCase().includes(q) && !l.reason.toLowerCase().includes(q)) return false;
      return true;
    });

    const container = $("logList");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-state">Chưa có ghi chép nào khớp bộ lọc.</div>`;
      return;
    }

    container.innerHTML = filtered.slice(0, 200).map((l) => {
      const deltaBadge = l.noteOnly
        ? `<span class="pill">${l.delta ? `Ghi chú ${fmtSigned(l.delta)}` : "Ghi chú"}</span>`
        : `<div class="log-delta ${l.delta > 0 ? "score-pos" : "score-neg"}">${fmtSigned(l.delta)}</div>`;
      return `
      <div class="log-row">
        <div class="log-main">
          <div class="log-title"><strong>${escapeHtml(l.memberName)}</strong> · ${escapeHtml(l.reason)}</div>
          <div class="log-time">${escapeHtml(l.createdAt)}</div>
        </div>
        ${deltaBadge}
        ${isAdmin ? `<button class="btn-del-log" type="button" data-log-id="${l.id}">Xóa</button>` : ""}
      </div>
    `;
    }).join("");

    if (isAdmin) {
      container.querySelectorAll(".btn-del-log").forEach((btn) => {
        btn.addEventListener("click", () => handleDeleteLog(btn.dataset.logId));
      });
    }
  }

  async function handleDeleteLog(logId) {
    const idx = state.data.logs.findIndex((l) => String(l.id) === String(logId));
    if (idx < 0) return;
    const target = state.data.logs[idx];
    state.data.logs.splice(idx, 1);
    state.data.syncedAt = formatNowLabel();
    state.data.syncedAtMs = Date.now();
    state.sourceLabel = `Admin: ${state.data.syncedAt}`;
    renderAll();

    try {
      await pushDataToGitHub(`Delete note log (${target.memberName})`);
      showToast("Đã xóa ghi chú & cập nhật Web");
    } catch (err) {
      showToast(`Lỗi lưu Web: ${err.message}`);
    }
  }

  function renderStats() {
    const d = state.data;
    const sorted = [...d.members].sort((a, b) => b.score - a.score);
    const total = sorted.reduce((s, m) => s + m.score, 0);
    const avg = sorted.length ? (total / sorted.length).toFixed(1) : "0.0";
    const top = sorted[0];
    const posTurns = d.logs.filter((l) => !l.noteOnly && l.delta > 0).length;
    const negTurns = d.logs.filter((l) => !l.noteOnly && l.delta < 0).length;

    const kpiTotal = $("kpiTotal");
    kpiTotal.textContent = `${fmtSigned(total)} đ`;
    kpiTotal.className = `kpi-value ${scoreClass(total)}`;
    $("kpiAvg").textContent = `${avg} đ`;
    $("kpiTop").textContent = top ? `${top.name} (${fmtSigned(top.score)})` : "—";
    $("kpiTurns").textContent = `+${posTurns} / −${negTurns}`;

    const maxAbs = Math.max(10, ...sorted.map((m) => Math.abs(m.score)));
    $("divergingChart").innerHTML = sorted.map((m, idx) => {
      const pct = Math.min(50, (Math.abs(m.score) / maxAbs) * 50);
      const barStyle = m.score > 0
        ? `left:50%;width:${pct}%;background:var(--pos);`
        : m.score < 0
        ? `right:50%;width:${pct}%;background:var(--neg);`
        : `display:none;`;
      return `
        <div class="chart-row">
          <div class="chart-head">
            <span>${idx + 1}. ${escapeHtml(m.name)}</span>
            <span class="score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</span>
          </div>
          <div class="chart-track">
            <div class="chart-bar" style="${barStyle}"></div>
            <div class="chart-axis"></div>
          </div>
        </div>
      `;
    }).join("");

    $("rankTableBody").innerHTML = sorted.map((m, idx) => {
      const cp = d.logs.filter((l) => !l.noteOnly && l.memberId === m.id && l.delta > 0).length;
      const cn = d.logs.filter((l) => !l.noteOnly && l.memberId === m.id && l.delta < 0).length;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(m.name)}</strong></td>
          <td class="num score-pos">+${cp}</td>
          <td class="num score-neg">−${cn}</td>
          <td class="num ${scoreClass(m.score)}"><strong>${fmtSigned(m.score)} đ</strong></td>
        </tr>
      `;
    }).join("");

    $("weeksTitle").textContent = `Các tuần đã chốt (${d.weeks.length})`;
    const weeksList = $("weeksList");
    if (d.weeks.length === 0) {
      weeksList.innerHTML = `<div class="empty-state">Chưa có tuần nào được chốt.</div>`;
    } else {
      weeksList.innerHTML = d.weeks.map((w) => {
        const wMembers = [...(w.members || [])].sort((a, b) => b.score - a.score);
        const lines = wMembers.map((wm, i) => `${i + 1}. ${escapeHtml(wm.name)}: ${fmtSigned(wm.score)} đ`).join("<br>");
        return `
          <div class="week-card" onclick="this.classList.toggle('open')">
            <div class="week-head">
              <div>
                <div class="week-title">${escapeHtml(w.weekLabel)}</div>
                <div class="week-sub">${escapeHtml(w.closedAt)} · ${w.logsCount || 0} lượt</div>
              </div>
              <strong class="${scoreClass(w.totalScore)}">${fmtSigned(w.totalScore)} đ</strong>
            </div>
            <div class="week-members">${lines}</div>
          </div>
        `;
      }).join("");
    }
  }

  function buildReportText() {
    const d = state.data;
    const sorted = [...d.members].sort((a, b) => b.score - a.score);
    const total = sorted.reduce((s, m) => s + m.score, 0);
    const goalInfo = d.weeklyGoal > 0 ? ` · Mục tiêu: ${d.weeklyGoal} đ` : "";
    const lines = [`BẢNG ĐIỂM ${d.groupName.toUpperCase()} (Tổng: ${fmtSigned(total)} đ${goalInfo}):`];
    sorted.forEach((m, idx) => {
      const rolePart = m.role ? ` [${m.role}]` : "";
      const badgePart = m.badges.length ? ` (${m.badges.join(", ")})` : "";
      const attPart = m.attendance && m.attendance !== "Có mặt" ? ` - ${m.attendance}` : "";
      lines.push(`${idx + 1}. ${m.name}${rolePart}: ${fmtSigned(m.score)} đ${badgePart}${attPart}`);
    });
    return lines.join("\n");
  }

  function exportCsv() {
    const d = state.data;
    const sorted = [...d.members].sort((a, b) => b.score - a.score);
    const rows = ["\uFEFFHạng,Tên thành viên,Chức vụ,Nhãn,Điểm danh,Điểm"];
    sorted.forEach((m, i) => {
      rows.push(`${i + 1},"${m.name.replace(/"/g, '""')}","${m.role}","${m.badges.join("; ")}","${m.attendance}",${m.score}`);
    });
    rows.push("", "Thời gian,Thành viên,Điểm,Lý do");
    d.logs.forEach((l) => {
      rows.push(`"${l.createdAt}","${l.memberName.replace(/"/g, '""')}",${l.delta},"${l.reason.replace(/"/g, '""')}"`);
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "so_diem.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Đã tải file so_diem.csv");
  }

  function openAddLogModal() {
    if (!state.data || !state.data.members.length) return;
    $("addLogDelta").value = "0";
    $("addLogReason").value = "";
    $("addLogModal").hidden = false;
    $("addLogReason").focus();
  }

  function bindEvents() {
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((t) => {
          t.classList.remove("active");
          t.setAttribute("aria-selected", "false");
        });
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        $(`tab-${btn.dataset.tab}`).classList.add("active");
      });
    });

    $("memberSearch").addEventListener("input", (e) => {
      state.memberSearch = e.target.value;
      renderScoreboard();
    });
    $("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      renderScoreboard();
    });

    $("logSearch").addEventListener("input", (e) => {
      state.logSearch = e.target.value;
      renderLogs();
    });
    $("logMemberFilter").addEventListener("change", (e) => {
      state.logMemberId = e.target.value;
      renderLogs();
    });
    document.querySelectorAll("#logTypeChips .chip").forEach((ch) => {
      ch.addEventListener("click", () => {
        document.querySelectorAll("#logTypeChips .chip").forEach((c) => c.classList.remove("active"));
        ch.classList.add("active");
        state.logType = ch.dataset.type;
        renderLogs();
      });
    });

    $("btnRefresh").addEventListener("click", () => {
      loadLiveJson();
      showToast("Đã làm mới dữ liệu");
    });

    $("jsonFileInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        if (!Array.isArray(json.members)) throw new Error("Invalid");
        state.data = normalizeData(json);
        state.sourceLabel = `File: ${file.name}`;
        renderAll();
        showToast(`Đã tải ${file.name}`);
      } catch {
        showToast("File JSON không hợp lệ");
      }
      e.target.value = "";
    });

    $("btnCopyReport").addEventListener("click", async () => {
      if (!state.data) return;
      try {
        await navigator.clipboard.writeText(buildReportText());
        showToast("Đã copy báo cáo");
      } catch {
        showToast("Không copy được");
      }
    });

    $("btnExportCsv").addEventListener("click", () => {
      if (state.data) exportCsv();
    });

    // Admin Auth
    $("btnAdminAuth").addEventListener("click", () => {
      if (state.adminToken) {
        state.adminToken = "";
        localStorage.removeItem(TOKEN_KEY);
        sessionStorage.removeItem(TOKEN_KEY);
        updateAdminUi();
        showToast("Đã đăng xuất Admin");
      } else {
        $("adminTokenInput").value = "";
        $("adminLoginModal").hidden = false;
        $("adminTokenInput").focus();
      }
    });

    $("btnAdminCancel").addEventListener("click", () => {
      $("adminLoginModal").hidden = true;
    });

    $("btnAdminSubmit").addEventListener("click", async () => {
      const token = $("adminTokenInput").value.trim();
      if (!token) {
        showToast("Vui lòng nhập GitHub Token");
        return;
      }
      const btn = $("btnAdminSubmit");
      btn.disabled = true;
      btn.textContent = "Đang kiểm tra...";
      try {
        await verifyAdminToken(token);
        state.adminToken = token;
        if ($("adminRemember").checked) {
          localStorage.setItem(TOKEN_KEY, token);
        } else {
          sessionStorage.setItem(TOKEN_KEY, token);
        }
        $("adminLoginModal").hidden = true;
        updateAdminUi();
        showToast("Đã đăng nhập quyền Admin");
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Đăng nhập";
      }
    });

    // Add Log
    $("btnAddLogTop").addEventListener("click", openAddLogModal);
    $("btnAddLogTab").addEventListener("click", openAddLogModal);
    $("btnAddLogCancel").addEventListener("click", () => {
      $("addLogModal").hidden = true;
    });

    document.querySelectorAll("#addLogPresets .chip").forEach((ch) => {
      ch.addEventListener("click", () => {
        $("addLogDelta").value = ch.dataset.delta;
        $("addLogReason").value = ch.dataset.reason;
      });
    });

    $("btnAddLogSave").addEventListener("click", async () => {
      const memberId = Number($("addLogMember").value);
      const rawDelta = $("addLogDelta").value.trim();
      const delta = rawDelta === "" ? 0 : Number(rawDelta);
      const reason = $("addLogReason").value.trim();
      if (!reason) {
        showToast("Vui lòng nhập nội dung ghi chú");
        return;
      }
      if (!Number.isFinite(delta)) {
        showToast("Nhãn điểm không hợp lệ");
        return;
      }
      const member = state.data.members.find((m) => m.id === memberId);
      if (!member) return;

      const btn = $("btnAddLogSave");
      btn.disabled = true;
      btn.textContent = "Đang lưu...";

      const nowMs = Date.now();
      const nowLabel = formatNowLabel(new Date(nowMs));
      state.data.logs.unshift({
        id: nowMs,
        memberId: member.id,
        memberName: member.name,
        delta,
        reason,
        createdAt: nowLabel,
        timestampMs: nowMs,
        noteOnly: true
      });
      state.data.syncedAt = nowLabel;
      state.data.syncedAtMs = nowMs;
      state.sourceLabel = `Admin: ${nowLabel}`;
      renderAll();

      try {
        await pushDataToGitHub(`Add note log: ${member.name}`);
        $("addLogModal").hidden = true;
        showToast(`Đã thêm ghi chú (${member.name}) & gửi lên Web`);
      } catch (err) {
        showToast(`Lỗi gửi lên Web: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Lưu & Gửi lên Web";
      }
    });
  }

  initTheme();
  initAdminSession();
  bindEvents();
  loadLiveJson();
})();
