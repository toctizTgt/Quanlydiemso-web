(() => {
  const REPO = "toctizTgt/Quanlydiemso-web";
  const BRANCH = "main";
  const TOKEN_KEY = "sodiem_admin_token";

  const state = {
    data: null,
    selectedMemberId: null,
    forum: { posts: [], privateQa: [] },
    issueForum: [],
    issueQa: [],
    forumMode: "public",
    replyTarget: null,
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
    btn.textContent = isAdmin ? "Admin · Thoát" : "Admin";
    btn.classList.toggle("is-admin", isAdmin);
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.hidden = !isAdmin;
    });
    if (state.data) renderLogs();
    renderForum();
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

  async function pushFileToGitHub(filePath, jsonObj, commitMessage) {
    if (!state.adminToken) throw new Error("Chưa đăng nhập Admin");
    const apiUrl = `https://api.github.com/repos/${REPO}/contents/${filePath}`;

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

    const body = {
      message: commitMessage,
      content: utf8ToBase64(JSON.stringify(jsonObj, null, 2)),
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

  async function pushDataToGitHub(commitMessage) {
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
    return pushFileToGitHub("data/sodiem.json", payloadObj, commitMessage);
  }

  async function loadForumData() {
    try {
      const res = await fetch(`./data/forum.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        state.forum = {
          posts: Array.isArray(j.posts) ? j.posts : [],
          privateQa: Array.isArray(j.privateQa) ? j.privateQa : []
        };
      }
    } catch {
      // ignore
    }

    try {
      const headers = { Accept: "application/vnd.github+json" };
      if (state.adminToken) headers.Authorization = `Bearer ${state.adminToken}`;
      const ir = await fetch(`https://api.github.com/repos/${REPO}/issues?state=open&per_page=40&t=${Date.now()}`, { headers });
      if (ir.ok) {
        const issues = await ir.json();
        const forumList = [];
        const qaList = [];
        for (const it of issues) {
          if (it.pull_request) continue;
          const labels = (it.labels || []).map((lb) => lb.name);
          const item = {
            id: `gh-${it.number}`,
            issueNumber: it.number,
            author: it.user?.login || "Thành viên",
            isAdmin: it.author_association === "OWNER",
            title: it.title || "Câu hỏi",
            body: it.body || "",
            createdAt: formatNowLabel(new Date(it.created_at)),
            commentsCount: it.comments || 0,
            htmlUrl: it.html_url,
            replies: []
          };
          if (labels.includes("qa-admin")) qaList.push(item);
          else if (labels.includes("forum")) forumList.push(item);
        }
        state.issueForum = forumList;
        state.issueQa = qaList;
      }
    } catch {
      // ignore rate limit / offline
    }
    renderForum();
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

    $("groupName").textContent = d.groupName.toLowerCase();
    $("syncStatus").textContent = state.sourceLabel;

    const totalEl = $("totalScore");
    totalEl.textContent = `${fmtSigned(total)} đ`;
    $("summaryMeta").textContent = `${d.members.length} thành viên · ${d.logs.length} lượt chấm`;
    $("logsCount").textContent = String(d.logs.length);
    $("heroHeadline").textContent = `Chọn thành viên ${d.groupName}`;

    const goal = d.weeklyGoal;
    if (goal > 0) {
      const pct = Math.max(0, Math.min(100, (total / goal) * 100));
      $("goalText").textContent = `${fmtSigned(total)} / ${goal} đ`;
      $("goalFill").style.width = `${pct.toFixed(1)}%`;
    } else {
      $("goalText").textContent = "Không đặt mục tiêu";
      $("goalFill").style.width = "0%";
    }

    renderHeroStage();
    renderScoreboard();
    renderLogMemberOptions();
    renderLogs();
    renderStats();
  }

  function renderHeroStage() {
    const d = state.data;
    if (!d || !d.members.length) return;

    const sorted = [...d.members].sort((a, b) => b.score - a.score);
    let selected = d.members.find((m) => m.id === state.selectedMemberId);
    if (!selected) {
      selected = sorted[0];
      state.selectedMemberId = selected.id;
    }

    const rank = sorted.findIndex((m) => m.id === selected.id) + 1;
    const todayMs = startOfTodayMs();
    const todayMap = new Map();
    for (const l of d.logs) {
      if (!l.noteOnly && l.timestampMs >= todayMs) {
        todayMap.set(l.memberId, (todayMap.get(l.memberId) || 0) + l.delta);
      }
    }

    const cp = d.logs.filter((l) => !l.noteOnly && l.memberId === selected.id && l.delta > 0).length;
    const cn = d.logs.filter((l) => !l.noteOnly && l.memberId === selected.id && l.delta < 0).length;
    const todayDelta = todayMap.get(selected.id) || 0;

    const centerEl = $("heroCenter");
    centerEl.style.animation = "none";
    void centerEl.offsetWidth;
    centerEl.style.animation = "";

    $("heroKicker").textContent = `HẠNG ${String(rank).padStart(2, "0")} / ${String(d.members.length).padStart(2, "0")}${rank === 1 ? " · DẪN ĐẦU" : ""}`;
    $("heroMemberName").textContent = selected.name;

    const pills = [];
    if (selected.role) pills.push(`<span class="hero-pill">${escapeHtml(selected.role)}</span>`);
    if (todayDelta !== 0) pills.push(`<span class="hero-pill ${todayDelta > 0 ? "pos" : "neg"}">Hôm nay ${fmtSigned(todayDelta)}</span>`);
    if (selected.attendance && selected.attendance !== "Có mặt") pills.push(`<span class="hero-pill neg">${escapeHtml(selected.attendance)}</span>`);
    for (const b of selected.badges) pills.push(`<span class="hero-pill">${escapeHtml(b)}</span>`);
    $("heroMemberPills").innerHTML = pills.join("");

    const scoreEl = $("heroMemberScore");
    scoreEl.textContent = `${fmtSigned(selected.score)} đ`;
    scoreEl.className = `hero-score-val ${scoreClass(selected.score)}`;
    $("heroMemberSub").textContent = `+${cp} lượt cộng · −${cn} lượt trừ`;

    const makeCardHtml = (m, idx, tilt, arcY) => {
      const mRank = sorted.findIndex((x) => x.id === m.id) + 1;
      const active = m.id === selected.id ? "active" : "";
      const dur = (4.2 + (idx % 4) * 0.45).toFixed(2);
      const delay = ((idx % 5) * -0.7).toFixed(2);
      return `
        <button class="float-card ${active}" type="button" data-member-id="${m.id}" style="--tilt: ${tilt}deg; --arc-y: ${arcY}px; --float-dur: ${dur}s; --float-delay: ${delay}s">
          <div class="float-rank">#${String(mRank).padStart(2, "0")}</div>
          <div class="float-name">${escapeHtml(m.name)}</div>
          <div class="float-score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</div>
        </button>
      `;
    };

    const others = d.members.filter((m) => m.id !== selected.id);
    const half = Math.ceil(others.length / 2);
    const leftMembers = others.slice(0, half).slice(0, 2);
    const rightMembers = others.slice(half).slice(0, 2);
    const leftTilts = [-11, -5];
    const leftY = [22, -6];
    const rightTilts = [5, 11];
    const rightY = [-6, 22];

    $("heroArcLeft").innerHTML = leftMembers
      .map((m, i) => makeCardHtml(m, i, leftTilts[i % leftTilts.length], leftY[i % leftY.length]))
      .join("");
    $("heroArcRight").innerHTML = rightMembers
      .map((m, i) => makeCardHtml(m, i, rightTilts[i % rightTilts.length], rightY[i % rightY.length]))
      .join("");

    // Mobile deck + overflow members if >5
    const mobileTilts = [-5, 3, -4, 5, -3, 4];
    const deck = $("heroFloatingCards");
    deck.innerHTML = d.members
      .map((m, idx) => makeCardHtml(m, idx, mobileTilts[idx % mobileTilts.length], 0))
      .join("");

    document.querySelectorAll(".float-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedMemberId = Number(btn.dataset.memberId);
        renderHeroStage();
        renderScoreboard();
      });
    });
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

      const selectedCls = m.id === state.selectedMemberId ? "selected-row" : "";
      return `
        <div class="member-row ${selectedCls}" data-member-id="${m.id}">
          <div class="rank-num">${String(idx + 1).padStart(2, "0")}</div>
          <div class="member-main">
            <div class="member-name">${escapeHtml(m.name)}</div>
            ${pills.length ? `<div class="pills-inline">${pills.join("")}</div>` : ""}
          </div>
          <div class="member-score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".member-row").forEach((row) => {
      row.addEventListener("click", () => {
        state.selectedMemberId = Number(row.dataset.memberId);
        renderHeroStage();
        renderScoreboard();
      });
    });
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
      loadForumData();
      showToast("Đã làm mới dữ liệu");
    });

    $("jsonFileInput").addEventListener("change", async (e) => {
      if (!state.adminToken) {
        showToast("Chỉ Admin mới có quyền nhập JSON");
        e.target.value = "";
        return;
      }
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
    $("btnHeroAddNote").addEventListener("click", () => {
      openAddLogModal();
      if (state.selectedMemberId != null) {
        $("addLogMember").value = String(state.selectedMemberId);
      }
    });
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

  function renderForum() {
    const isAdmin = Boolean(state.adminToken);
    const totalPublic = state.forum.posts.length + state.issueForum.length;
    $("forumCount").textContent = String(totalPublic);

    const notice = $("forumNotice");
    const listEl = $("forumList");
    const isQa = state.forumMode === "qa";

    $("btnNewForumPost").textContent = isQa ? "+ Hỏi riêng Admin" : "+ Viết bài mới";

    if (isQa && !isAdmin) {
      notice.hidden = false;
      notice.textContent = "Mục Hỏi đáp 1-1: Bạn có thể bấm '+ Hỏi riêng Admin' để gửi câu hỏi cho Admin. Các câu hỏi riêng chỉ hiển thị khi đăng nhập quyền Admin.";
      listEl.innerHTML = `<div class="empty-state">Đăng nhập Admin để xem và trả lời các câu hỏi 1-1.</div>`;
      return;
    }

    if (isQa) {
      notice.hidden = false;
      notice.textContent = "Đang xem ở chế độ Admin: Hiển thị các câu hỏi 1-1 gửi riêng cho Admin.";
    } else {
      notice.hidden = true;
    }

    const jsonItems = (isQa ? state.forum.privateQa : state.forum.posts).map((p) => ({ ...p, source: "json" }));
    const ghItems = (isQa ? state.issueQa : state.issueForum).map((p) => ({ ...p, source: "github" }));
    const items = [...jsonItems, ...ghItems];

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">${isQa ? "Chưa có câu hỏi 1-1 nào." : "Chưa có bài viết nào trên diễn đàn."}</div>`;
      return;
    }

    listEl.innerHTML = items.map((post) => {
      const badge = post.isAdmin ? `<span class="pill accent">Admin</span>` : `<span class="pill">Thành viên</span>`;
      const pinBadge = post.pinned ? `<span class="pill pos">Ghim</span>` : "";
      const ghBadge = post.source === "github" ? `<span class="pill">GitHub #${post.issueNumber}</span>` : "";

      const repliesHtml = (post.replies || []).length
        ? `<div class="forum-replies">${post.replies.map((r) => `
            <div class="forum-reply">
              <div class="forum-reply-head">
                <strong>${escapeHtml(r.author)} ${r.isAdmin ? "(Admin)" : ""}</strong>
                <span>${escapeHtml(r.createdAt)}</span>
              </div>
              <div>${escapeHtml(r.body)}</div>
            </div>
          `).join("")}</div>`
        : "";

      const adminActions = isAdmin
        ? `<div class="forum-actions">
            <button class="btn-subtle btn-forum-reply" type="button" data-id="${escapeHtml(post.id)}" data-source="${post.source}" data-issue="${post.issueNumber || ""}">Trả lời</button>
            ${post.source === "json" ? `<button class="btn-del-log btn-forum-del" type="button" data-id="${escapeHtml(post.id)}">Xóa</button>` : `<a class="btn-subtle" href="${escapeHtml(post.htmlUrl)}" target="_blank" rel="noopener">Mở trên GitHub</a>`}
          </div>`
        : (post.source === "github" && post.htmlUrl
            ? `<div class="forum-actions"><a class="btn-subtle" href="${escapeHtml(post.htmlUrl)}" target="_blank" rel="noopener">Xem bình luận (${post.commentsCount || 0})</a></div>`
            : "");

      return `
        <article class="forum-card">
          <div class="forum-card-head">
            <div>
              <h3 class="forum-title">${escapeHtml(post.title)}</h3>
              <div class="forum-meta">
                ${badge} ${pinBadge} ${ghBadge}
                <span>${escapeHtml(post.author)}</span>
                <span>·</span>
                <span>${escapeHtml(post.createdAt)}</span>
              </div>
            </div>
          </div>
          <div class="forum-body">${escapeHtml(post.body)}</div>
          ${repliesHtml}
          ${adminActions}
        </article>
      `;
    }).join("");

    listEl.querySelectorAll(".btn-forum-reply").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.replyTarget = {
          id: btn.dataset.id,
          source: btn.dataset.source,
          issueNumber: btn.dataset.issue
        };
        $("forumReplyInput").value = "";
        $("forumReplyTarget").textContent = state.replyTarget.source === "github"
          ? `Trả lời GitHub Issue #${state.replyTarget.issueNumber}`
          : "Trả lời bài viết trên diễn đàn";
        $("forumReplyModal").hidden = false;
        $("forumReplyInput").focus();
      });
    });

    listEl.querySelectorAll(".btn-forum-del").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.id;
        const arr = state.forumMode === "qa" ? state.forum.privateQa : state.forum.posts;
        const idx = arr.findIndex((x) => String(x.id) === String(id));
        if (idx < 0) return;
        arr.splice(idx, 1);
        renderForum();
        try {
          await pushFileToGitHub("data/forum.json", state.forum, "Delete forum post");
          showToast("Đã xóa bài viết");
        } catch (err) {
          showToast(`Lỗi lưu Web: ${err.message}`);
        }
      });
    });
  }

  function bindForumEvents() {
    document.querySelectorAll("#forumModeChips .chip").forEach((ch) => {
      ch.addEventListener("click", () => {
        document.querySelectorAll("#forumModeChips .chip").forEach((c) => c.classList.remove("active"));
        ch.classList.add("active");
        state.forumMode = ch.dataset.mode;
        renderForum();
      });
    });

    $("btnNewForumPost").addEventListener("click", () => {
      const isQa = state.forumMode === "qa";
      const isAdmin = Boolean(state.adminToken);
      $("forumPostTitle").textContent = isQa ? "Gửi câu hỏi 1-1 cho Admin" : "Viết bài lên Diễn đàn chung";
      $("forumPostDesc").textContent = isAdmin
        ? "Đang đăng bằng quyền Admin (lưu trực tiếp lên Web)."
        : (isQa
            ? "Gửi câu hỏi riêng cho Admin qua GitHub Issue (nhãn qa-admin) hoặc copy tin nhắn gửi Zalo/Messenger."
            : "Điền nội dung và bấm Đăng bài để gửi lên Diễn đàn qua GitHub Issue (tự đồng bộ lên Web).");
      $("forumAuthorInput").value = isAdmin ? "Admin" : "";
      $("forumTitleInput").value = "";
      $("forumBodyInput").value = "";
      $("btnForumCopyQa").hidden = !isQa;
      $("btnForumPostSubmit").textContent = isAdmin ? "Đăng bài ngay" : (isQa ? "Gửi qua GitHub" : "Đăng bài qua GitHub");
      $("forumPostModal").hidden = false;
    });

    $("btnForumPostCancel").addEventListener("click", () => {
      $("forumPostModal").hidden = true;
    });

    $("btnForumCopyQa").addEventListener("click", async () => {
      const author = $("forumAuthorInput").value.trim() || "Thành viên";
      const title = $("forumTitleInput").value.trim() || "Hỏi đáp 1-1";
      const body = $("forumBodyInput").value.trim();
      if (!body) {
        showToast("Vui lòng nhập nội dung câu hỏi");
        return;
      }
      const txt = `[Hỏi đáp 1-1 - ${author}]\nTiêu đề: ${title}\nNội dung: ${body}`;
      try {
        await navigator.clipboard.writeText(txt);
        showToast("Đã copy câu hỏi để gửi cho Admin");
      } catch {
        showToast("Không copy được");
      }
    });

    $("btnForumPostSubmit").addEventListener("click", async () => {
      const isQa = state.forumMode === "qa";
      const isAdmin = Boolean(state.adminToken);
      const author = $("forumAuthorInput").value.trim() || (isAdmin ? "Admin" : "Thành viên");
      const title = $("forumTitleInput").value.trim();
      const body = $("forumBodyInput").value.trim();

      if (!title || !body) {
        showToast("Vui lòng nhập đầy đủ tiêu đề và nội dung");
        return;
      }

      if (isAdmin) {
        const btn = $("btnForumPostSubmit");
        btn.disabled = true;
        btn.textContent = "Đang đăng...";
        const post = {
          id: Date.now(),
          author,
          isAdmin: true,
          title,
          body,
          createdAt: formatNowLabel(),
          pinned: false,
          replies: []
        };
        if (isQa) state.forum.privateQa.unshift(post);
        else state.forum.posts.unshift(post);
        renderForum();
        try {
          await pushFileToGitHub("data/forum.json", state.forum, `Add ${isQa ? "1-1 Q&A" : "forum"} post`);
          $("forumPostModal").hidden = true;
          showToast("Đã đăng lên Web");
        } catch (err) {
          showToast(`Lỗi lưu Web: ${err.message}`);
        } finally {
          btn.disabled = false;
          btn.textContent = "Đăng bài ngay";
        }
      } else {
        const label = isQa ? "qa-admin" : "forum";
        const issueBody = `Người gửi: ${author}\n\n${body}`;
        const url = `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(issueBody)}&labels=${encodeURIComponent(label)}`;
        window.open(url, "_blank", "noopener");
        $("forumPostModal").hidden = true;
        showToast("Đã mở trang gửi bài trên GitHub");
      }
    });

    $("btnForumReplyCancel").addEventListener("click", () => {
      $("forumReplyModal").hidden = true;
    });

    $("btnForumReplySave").addEventListener("click", async () => {
      const text = $("forumReplyInput").value.trim();
      if (!text || !state.replyTarget) {
        showToast("Vui lòng nhập nội dung trả lời");
        return;
      }
      const btn = $("btnForumReplySave");
      btn.disabled = true;
      btn.textContent = "Đang gửi...";

      try {
        if (state.replyTarget.source === "github") {
          const res = await fetch(`https://api.github.com/repos/${REPO}/issues/${state.replyTarget.issueNumber}/comments`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${state.adminToken}`,
              Accept: "application/vnd.github+json",
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ body: text })
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await loadForumData();
        } else {
          const arr = state.forumMode === "qa" ? state.forum.privateQa : state.forum.posts;
          const post = arr.find((p) => String(p.id) === String(state.replyTarget.id));
          if (post) {
            post.replies = post.replies || [];
            post.replies.push({
              id: Date.now(),
              author: "Admin",
              isAdmin: true,
              body: text,
              createdAt: formatNowLabel()
            });
            renderForum();
            await pushFileToGitHub("data/forum.json", state.forum, "Admin reply");
          }
        }
        $("forumReplyModal").hidden = true;
        showToast("Đã gửi câu trả lời");
      } catch (err) {
        showToast(`Lỗi gửi trả lời: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Gửi trả lời";
      }
    });
  }

  initTheme();
  initAdminSession();
  bindEvents();
  bindForumEvents();
  loadLiveJson();
  loadForumData();
})();
