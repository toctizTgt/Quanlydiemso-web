(() => {
  const REPO = "toctizTgt/Quanlydiemso-web";
  const BRANCH = "main";
  const TOKEN_KEY = "sodiem_admin_token";
  const GEMINI_KEY = "sodiem_gemini_key";

  const state = {
    data: null,
    selectedMemberId: null,
    config: { accessLogUrl: "" },
    visits: [],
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

  const wheel = {
    pos: 0,
    target: 0,
    vel: 0,
    dragging: false,
    dragMoved: false,
    pointerId: null,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    startPos: 0,
    rafId: null,
    scoreRafId: null,
    displayedScore: 0,
    activeIndex: -1,
    cardNodes: []
  };

  const $ = (id) => document.getElementById(id);

  function fmtSigned(n) {
    const v = Math.round(Number(n) || 0);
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

  function wrapDelta(diff, n) {
    if (n <= 0) return 0;
    let d = ((diff % n) + n) % n;
    if (d > n / 2) d -= n;
    return d;
  }

  function wrapIndex(i, n) {
    if (n <= 0) return 0;
    return ((i % n) + n) % n;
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

  function moveTabIndicator() {
    const activeTab = document.querySelector("#tabsNav .tab.active");
    const ind = $("tabIndicator");
    if (!activeTab || !ind) return;
    ind.style.width = `${activeTab.offsetWidth}px`;
    ind.style.transform = `translateX(${activeTab.offsetLeft}px)`;
  }

  function animateHeroScore(targetVal) {
    const el = $("heroMemberScore");
    const fromVal = Number.isFinite(wheel.displayedScore) ? wheel.displayedScore : targetVal;
    el.className = `hero-score-val ${scoreClass(targetVal)}`;
    if (wheel.scoreRafId) cancelAnimationFrame(wheel.scoreRafId);
    if (fromVal === targetVal) {
      el.textContent = `${fmtSigned(targetVal)} đ`;
      return;
    }
    const start = performance.now();
    const duration = 260;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = Math.round(fromVal + (targetVal - fromVal) * eased);
      wheel.displayedScore = cur;
      el.textContent = `${fmtSigned(cur)} đ`;
      if (t < 1) {
        wheel.scoreRafId = requestAnimationFrame(step);
      } else {
        wheel.displayedScore = targetVal;
        el.textContent = `${fmtSigned(targetVal)} đ`;
      }
    };
    wheel.scoreRafId = requestAnimationFrame(step);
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
    if (!isAdmin) {
      const visitsTab = document.querySelector('#tabsNav .tab[data-tab="visits"]');
      if (visitsTab && visitsTab.classList.contains("active")) {
        document.querySelector('#tabsNav .tab[data-tab="scoreboard"]')?.click();
      }
    } else if (state.config.accessLogUrl) {
      loadVisits();
    }
    if (state.data) {
      renderAiReview();
      renderLogs();
    }
    renderForum();
    renderVisits();
    requestAnimationFrame(moveTabIndicator);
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
    if (state.data.aiReview && (state.data.aiReview.strengths || state.data.aiReview.weaknesses)) {
      payloadObj.aiReview = state.data.aiReview;
    }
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
      // ignore
    }
    renderForum();
  }

  async function loadLiveJson() {
    $("syncStatus").textContent = "Đang tải...";
    $("refreshIcon").classList.add("spinning");
    $("outerPlus").classList.add("spin");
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
    } finally {
      setTimeout(() => {
        $("refreshIcon").classList.remove("spinning");
        $("outerPlus").classList.remove("spin");
      }, 350);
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
      weeks,
      aiReview: raw.aiReview && (raw.aiReview.strengths || raw.aiReview.weaknesses)
        ? {
            strengths: String(raw.aiReview.strengths || "").trim(),
            weaknesses: String(raw.aiReview.weaknesses || "").trim(),
            updatedAt: String(raw.aiReview.updatedAt || "").trim(),
            model: String(raw.aiReview.model || "").trim()
          }
        : null
    };
  }

  function renderAiReview() {
    const card = $("aiReviewCard");
    if (!card || !state.data) return;
    const rev = state.data.aiReview;
    const hasReview = Boolean(rev && (rev.strengths || rev.weaknesses));
    const isAdmin = Boolean(state.adminToken);

    if (!hasReview && !isAdmin) {
      card.hidden = true;
      return;
    }

    card.hidden = false;
    $("aiReviewMeta").textContent = hasReview && rev.updatedAt ? `Cập nhật ${rev.updatedAt}` : "";
    $("aiReviewEmpty").hidden = hasReview;
    $("aiReviewGrid").hidden = !hasReview;

    if (hasReview) {
      $("aiStrengthsText").textContent = rev.strengths || "• Không có ghi chú thêm.";
      $("aiWeaknessesText").textContent = rev.weaknesses || "• Chưa ghi nhận thành viên nào bị trừ điểm.";
    }
  }

  function renderAll() {
    if (!state.data) return;
    const d = state.data;
    const total = d.members.reduce((s, m) => s + m.score, 0);

    $("groupName").textContent = d.groupName.toLowerCase();
    $("syncStatus").textContent = state.sourceLabel;

    $("totalScore").textContent = `${fmtSigned(total)} đ`;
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

    buildWheelDom();
    renderAiReview();
    renderScoreboard();
    renderLogMemberOptions();
    renderLogs();
    renderStats();
    requestAnimationFrame(moveTabIndicator);
  }

  /* ====== Circular Draggable Wheel Engine ====== */
  function buildWheelDom() {
    const d = state.data;
    if (!d || !d.members.length) return;
    const sorted = [...d.members].sort((a, b) => b.score - a.score);

    // Choose initial index if unset
    let idx = d.members.findIndex((m) => m.id === state.selectedMemberId);
    if (idx < 0) {
      const topId = sorted[0].id;
      idx = Math.max(0, d.members.findIndex((m) => m.id === topId));
      state.selectedMemberId = d.members[idx].id;
      wheel.pos = idx;
      wheel.target = idx;
    }

    const track = $("wheelTrack");
    track.innerHTML = "";
    wheel.cardNodes = [];

    d.members.forEach((m, i) => {
      const mRank = sorted.findIndex((x) => x.id === m.id) + 1;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wheel-card";
      btn.dataset.index = String(i);
      const dur = (4.0 + (i % 4) * 0.45).toFixed(2);
      const delay = ((i % 5) * -0.8).toFixed(2);
      btn.innerHTML = `
        <div class="wheel-card-inner" style="--breath-dur:${dur}s;--breath-delay:${delay}s">
          <div class="float-rank">#${String(mRank).padStart(2, "0")}</div>
          <div class="float-name">${escapeHtml(m.name)}</div>
          <div class="float-score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</div>
        </div>
      `;
      btn.addEventListener("click", () => {
        if (wheel.dragMoved) return;
        spinWheelToIndex(i);
      });
      track.appendChild(btn);
      wheel.cardNodes.push(btn);
    });

    // Dots indicator
    const dotsEl = $("wheelDots");
    dotsEl.innerHTML = d.members.map((m, i) =>
      `<button class="wheel-dot" type="button" data-dot="${i}" aria-label="${escapeHtml(m.name)}"></button>`
    ).join("");
    dotsEl.querySelectorAll(".wheel-dot").forEach((dot) => {
      dot.addEventListener("click", () => spinWheelToIndex(Number(dot.dataset.dot)));
    });

    wheel.activeIndex = -1;
    updateWheelVisuals(true);
  }

  function spinWheelToIndex(targetIdx) {
    if (!state.data || !state.data.members.length) return;
    const n = state.data.members.length;
    const delta = wrapDelta(targetIdx - wheel.pos, n);
    wheel.target = wheel.pos + delta;
    startWheelLoop();
  }

  function spinWheelByStep(step) {
    if (!state.data || !state.data.members.length) return;
    wheel.target = Math.round(wheel.target) + step;
    startWheelLoop();
  }

  function updateHeroContent(idx, animate) {
    const d = state.data;
    if (!d || !d.members.length) return;
    const selected = d.members[idx];
    if (!selected) return;

    state.selectedMemberId = selected.id;
    const sorted = [...d.members].sort((a, b) => b.score - a.score);
    const rank = sorted.findIndex((m) => m.id === selected.id) + 1;

    const todayMs = startOfTodayMs();
    let todayDelta = 0;
    let cp = 0;
    let cn = 0;
    for (const l of d.logs) {
      if (l.noteOnly || l.memberId !== selected.id) continue;
      if (l.timestampMs >= todayMs) todayDelta += l.delta;
      if (l.delta > 0) cp++;
      else if (l.delta < 0) cn++;
    }

    const centerEl = $("heroCenter");
    if (animate) {
      centerEl.classList.remove("switching");
      void centerEl.offsetWidth;
      centerEl.classList.add("switching");
    }

    $("heroKicker").textContent = `HẠNG ${String(rank).padStart(2, "0")} / ${String(d.members.length).padStart(2, "0")}${rank === 1 ? " · DẪN ĐẦU" : ""}`;
    $("heroMemberName").textContent = selected.name;

    const pills = [];
    let pIdx = 0;
    if (selected.role) pills.push(`<span class="hero-pill" style="--i:${pIdx++}">${escapeHtml(selected.role)}</span>`);
    if (todayDelta !== 0) pills.push(`<span class="hero-pill ${todayDelta > 0 ? "pos" : "neg"}" style="--i:${pIdx++}">Hôm nay ${fmtSigned(todayDelta)}</span>`);
    if (selected.attendance && selected.attendance !== "Có mặt") pills.push(`<span class="hero-pill neg" style="--i:${pIdx++}">${escapeHtml(selected.attendance)}</span>`);
    for (const b of selected.badges) pills.push(`<span class="hero-pill" style="--i:${pIdx++}">${escapeHtml(b)}</span>`);
    $("heroMemberPills").innerHTML = pills.join("");
    $("heroMemberSub").textContent = `+${cp} lượt cộng · −${cn} lượt trừ`;

    animateHeroScore(selected.score);

    // Sync active dot & scoreboard row highlight
    document.querySelectorAll("#wheelDots .wheel-dot").forEach((dot, i) => {
      dot.classList.toggle("active", i === idx);
    });
    document.querySelectorAll("#memberList .member-row").forEach((row) => {
      row.classList.toggle("selected-row", Number(row.dataset.memberId) === selected.id);
    });
  }

  function updateWheelVisuals(forceHero = false) {
    const d = state.data;
    if (!d || !d.members.length) return;
    const n = d.members.length;
    const stageW = $("wheelStage").clientWidth || 760;
    const isMobile = stageW < 640;

    // Circular arc geometry tuned for both mobile & desktop
    const radiusX = isMobile ? Math.min(stageW * 0.62, 235) : Math.min(stageW * 0.44, 380);
    const stepAngle = isMobile ? 0.64 : 0.56;
    const arcDrop = isMobile ? 68 : 96;
    const tiltDeg = isMobile ? 11 : 10;

    wheel.cardNodes.forEach((node, i) => {
      const diff = wrapDelta(i - wheel.pos, n);
      const absD = Math.abs(diff);
      const theta = diff * stepAngle;

      // Circular arc x, y, tilt
      const x = Math.sin(theta) * radiusX;
      const y = (1 - Math.cos(theta)) * arcDrop + (absD < 1 ? (1 - absD) * 10 : 0);
      const rot = diff * tiltDeg;

      // Smoothly emerge from behind center pedestal (absD 0 -> 1) and fade on back of circle (absD > 2.2)
      let opacity = 1;
      let scale = 1;
      if (absD < 0.75) {
        opacity = Math.max(0, (absD - 0.18) / 0.57);
        scale = 0.72 + (absD / 0.75) * 0.28;
      } else {
        scale = Math.max(0.76, 1 - (absD - 1) * 0.1);
        opacity = absD > 2.15 ? Math.max(0, 1 - (absD - 2.15) * 2.2) : 1;
      }

      const z = Math.round(50 - absD * 10);
      node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      node.style.opacity = opacity.toFixed(3);
      node.style.zIndex = String(z);
      node.style.pointerEvents = opacity > 0.35 ? "auto" : "none";
    });

    // Subtle parallax on matcha hills as you spin the wheel
    const hillShift = Math.sin(wheel.pos * 0.6) * 22;
    const hills = $("heroHills");
    if (hills) {
      hills.style.transform = `translate3d(${(-hillShift).toFixed(1)}px, 0, 0)`;
    }

    const nearest = wrapIndex(Math.round(wheel.pos), n);
    if (forceHero || nearest !== wheel.activeIndex) {
      wheel.activeIndex = nearest;
      updateHeroContent(nearest, !forceHero);
    }
  }

  function startWheelLoop() {
    if (wheel.rafId) return;
    const tick = () => {
      if (wheel.dragging) {
        wheel.rafId = null;
        return;
      }
      // Spring-damper physics toward wheel.target
      const force = (wheel.target - wheel.pos) * 0.16;
      wheel.vel = (wheel.vel + force) * 0.74;
      wheel.pos += wheel.vel;

      updateWheelVisuals(false);

      if (Math.abs(wheel.target - wheel.pos) < 0.002 && Math.abs(wheel.vel) < 0.002) {
        wheel.pos = wheel.target;
        wheel.vel = 0;
        // Keep wheel.pos normalized cleanly when resting
        const n = state.data?.members?.length || 1;
        wheel.pos = wrapIndex(Math.round(wheel.pos), n);
        wheel.target = wheel.pos;
        updateWheelVisuals(false);
        wheel.rafId = null;
        return;
      }
      wheel.rafId = requestAnimationFrame(tick);
    };
    wheel.rafId = requestAnimationFrame(tick);
  }

  function bindWheelInteractions() {
    const stage = $("wheelStage");

    stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button.wheel-nav, #btnHeroAddNote")) return;
      if (!state.data || state.data.members.length <= 1) return;
      wheel.dragging = true;
      wheel.dragMoved = false;
      wheel.pointerId = e.pointerId;
      wheel.startX = e.clientX;
      wheel.lastX = e.clientX;
      wheel.lastTime = performance.now();
      wheel.startPos = wheel.pos;
      wheel.vel = 0;
      if (wheel.rafId) {
        cancelAnimationFrame(wheel.rafId);
        wheel.rafId = null;
      }
    });

    window.addEventListener("pointermove", (e) => {
      if (!wheel.dragging || e.pointerId !== wheel.pointerId) return;
      const dx = e.clientX - wheel.startX;
      if (!wheel.dragMoved && Math.abs(dx) > 7) {
        wheel.dragMoved = true;
        stage.classList.add("is-dragging");
      }
      if (!wheel.dragMoved) return;

      const stageW = stage.clientWidth || 760;
      const pxPerCard = stageW < 640 ? 105 : 145;
      const now = performance.now();
      const dt = Math.max(8, now - wheel.lastTime);
      const stepDx = e.clientX - wheel.lastX;

      wheel.pos = wheel.startPos - dx / pxPerCard;
      wheel.vel = -(stepDx / pxPerCard) * (16 / dt);
      wheel.lastX = e.clientX;
      wheel.lastTime = now;

      updateWheelVisuals(false);
    });

    const endDrag = (e) => {
      if (!wheel.dragging || e.pointerId !== wheel.pointerId) return;
      wheel.dragging = false;
      wheel.pointerId = null;
      stage.classList.remove("is-dragging");

      if (wheel.dragMoved) {
        // Momentum throw + snap to circular slot
        const momentum = Math.max(-2.4, Math.min(2.4, wheel.vel * 6.5));
        wheel.target = Math.round(wheel.pos + momentum);
        startWheelLoop();
        setTimeout(() => { wheel.dragMoved = false; }, 60);
      }
    };

    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    // Trackpad horizontal wheel support
    let wheelThrottle = 0;
    stage.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 12) {
        e.preventDefault();
        const now = performance.now();
        if (now - wheelThrottle > 220) {
          wheelThrottle = now;
          spinWheelByStep(e.deltaX > 0 ? 1 : -1);
        }
      }
    }, { passive: false });

    $("btnWheelPrev").addEventListener("click", () => spinWheelByStep(-1));
    $("btnWheelNext").addEventListener("click", () => spinWheelByStep(1));

    window.addEventListener("keydown", (e) => {
      if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      if (e.key === "ArrowLeft") spinWheelByStep(-1);
      else if (e.key === "ArrowRight") spinWheelByStep(1);
    });

    window.addEventListener("resize", () => {
      updateWheelVisuals(false);
      moveTabIndicator();
    });
  }

  /* ====== Scoreboard / Logs / Stats / Forum ====== */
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
        <div class="member-row ${selectedCls}" data-member-id="${m.id}" style="--i:${idx}">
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
        const mId = Number(row.dataset.memberId);
        const targetIdx = d.members.findIndex((x) => x.id === mId);
        if (targetIdx >= 0) spinWheelToIndex(targetIdx);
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

    container.innerHTML = filtered.slice(0, 200).map((l, idx) => {
      const deltaBadge = l.noteOnly
        ? `<span class="pill">${l.delta ? `Ghi chú ${fmtSigned(l.delta)}` : "Ghi chú"}</span>`
        : `<div class="log-delta ${l.delta > 0 ? "score-pos" : "score-neg"}">${fmtSigned(l.delta)}</div>`;
      return `
      <div class="log-row" style="--i:${idx}">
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
        ? `left:50%;width:${pct}%;background:var(--pos);transform-origin:left;`
        : m.score < 0
        ? `right:50%;width:${pct}%;background:var(--neg);transform-origin:right;`
        : `display:none;`;
      return `
        <div class="chart-row" style="--i:${idx}">
          <div class="chart-head">
            <span>${idx + 1}. ${escapeHtml(m.name)}</span>
            <span class="score ${scoreClass(m.score)}">${fmtSigned(m.score)} đ</span>
          </div>
          <div class="chart-track">
            <div class="chart-bar" style="${barStyle}--i:${idx}"></div>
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
            <div class="week-members-wrap">
              <div class="week-members">
                <div class="week-members-inner">${lines}</div>
              </div>
            </div>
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
    if (d.aiReview && (d.aiReview.strengths || d.aiReview.weaknesses)) {
      lines.push("", "NHẬN XÉT TỔ:");
      if (d.aiReview.strengths) lines.push(`• Ưu điểm:\n${d.aiReview.strengths}`);
      if (d.aiReview.weaknesses) lines.push(`• Nhược điểm:\n${d.aiReview.weaknesses}`);
    }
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
        moveTabIndicator();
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

    listEl.innerHTML = items.map((post, idx) => {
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
        <article class="forum-card" style="--i:${idx}">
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

  function detectDeviceInfo() {
    const ua = navigator.userAgent || "";
    const os = /Android/i.test(ua) ? "Android"
      : /iPhone|iPad|iPod/i.test(ua) ? "iOS"
      : /Windows/i.test(ua) ? "Windows"
      : /Mac OS X/i.test(ua) ? "macOS"
      : /Linux/i.test(ua) ? "Linux" : "Khác";

    const browser = /Zalo/i.test(ua) ? "Zalo Browser"
      : /FBAN|FBAV/i.test(ua) ? "Facebook Browser"
      : /EdgA|Edg/i.test(ua) ? "Edge"
      : /SamsungBrowser/i.test(ua) ? "Samsung Internet"
      : /OPR|Opera/i.test(ua) ? "Opera"
      : /Firefox|FxiOS/i.test(ua) ? "Firefox"
      : /CriOS|Chrome/i.test(ua) ? "Chrome"
      : /Safari/i.test(ua) ? "Safari" : "Trình duyệt khác";

    const device = /Mobile|Android|iPhone|iPod/i.test(ua) ? "Điện thoại"
      : /iPad|Tablet/i.test(ua) ? "Máy tính bảng" : "Máy tính";

    return { ua, os, browser, device };
  }

  async function loadConfigAndTrackVisit() {
    try {
      const res = await fetch(`./data/config.json?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const cfg = await res.json();
        state.config.accessLogUrl = String(cfg.accessLogUrl || "").trim();
      }
    } catch {
      // ignore
    }

    const isAdmin = Boolean(state.adminToken || localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY));
    if (isAdmin) {
      if (state.config.accessLogUrl) loadVisits();
      return;
    }

    if (!state.config.accessLogUrl || sessionStorage.getItem("sodiem_visit_logged")) return;
    sessionStorage.setItem("sodiem_visit_logged", "1");

    const info = detectDeviceInfo();
    const payload = {
      ts: Date.now(),
      time: formatNowLabel(),
      device: info.device,
      browser: info.browser,
      os: info.os,
      screen: `${window.screen?.width || 0}×${window.screen?.height || 0}`,
      lang: navigator.language || "",
      ref: document.referrer || "Truy cập trực tiếp",
      ua: info.ua
    };

    try {
      await fetch(state.config.accessLogUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
    } catch {
      // ignore tracking errors
    }
  }

  async function loadVisits() {
    if (!state.adminToken || !state.config.accessLogUrl) {
      renderVisits();
      return;
    }
    try {
      const sep = state.config.accessLogUrl.includes("?") ? "&" : "?";
      const res = await fetch(`${state.config.accessLogUrl}${sep}t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        state.visits = Array.isArray(j.visits) ? j.visits : (Array.isArray(j) ? j : []);
      }
    } catch {
      // ignore
    }
    renderVisits();
  }

  function renderVisits() {
    const isAdmin = Boolean(state.adminToken);
    if (!isAdmin) return;
    $("visitsCount").textContent = String(state.visits.length);

    const notice = $("visitsNotice");
    const listEl = $("visitsList");

    if (!state.config.accessLogUrl) {
      notice.textContent = "Chưa cấu hình URL Collector. Bấm 'Cấu hình Collector' → 'Copy code Apps Script' để tạo endpoint miễn phí nhận lịch sử truy cập từ các điện thoại khác (tự động bỏ qua Admin).";
      listEl.innerHTML = `<div class="empty-state">Chưa có dữ liệu lịch sử truy cập.</div>`;
      return;
    }

    const mobileCount = state.visits.filter((v) => v.device === "Điện thoại").length;
    notice.textContent = `Tổng ${state.visits.length} lượt truy cập (không tính Admin) · ${mobileCount} lượt từ điện thoại.`;

    if (state.visits.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Chưa có trình duyệt khác truy cập.</div>`;
      return;
    }

    listEl.innerHTML = state.visits.slice(0, 200).map((v, idx) => `
      <div class="log-row" style="--i:${idx}">
        <div class="log-main">
          <div class="log-title"><strong>${escapeHtml(v.device || "Thiết bị")} · ${escapeHtml(v.browser || "Trình duyệt")}</strong> (${escapeHtml(v.os || "")})</div>
          <div class="log-time">${escapeHtml(v.time || "")} · Màn hình ${escapeHtml(v.screen || "?")} · ${escapeHtml(v.ref || "Trực tiếp")}</div>
        </div>
        <span class="pill accent">${escapeHtml(v.lang || "vi")}</span>
      </div>
    `).join("");
  }

  function bindVisitEvents() {
    $("btnRefreshVisits").addEventListener("click", () => {
      loadVisits();
      showToast("Đã làm mới lịch sử truy cập");
    });

    $("btnConfigCollector").addEventListener("click", () => {
      $("collectorUrlInput").value = state.config.accessLogUrl || "";
      $("collectorConfigModal").hidden = false;
    });

    $("btnCollectorCancel").addEventListener("click", () => {
      $("collectorConfigModal").hidden = true;
    });

    $("btnCopyGasCode").addEventListener("click", async () => {
      const gasCode = `function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var list = JSON.parse(props.getProperty("visits") || "[]");
  var item = JSON.parse(e.postData.contents || "{}");
  list.unshift(item);
  if (list.length > 200) list = list.slice(0, 200);
  props.setProperty("visits", JSON.stringify(list));
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  if (e && e.parameter && e.parameter.action === "clear") {
    props.setProperty("visits", "[]");
    return ContentService.createTextOutput(JSON.stringify({ ok: true, visits: [] })).setMimeType(ContentService.MimeType.JSON);
  }
  var list = JSON.parse(props.getProperty("visits") || "[]");
  return ContentService.createTextOutput(JSON.stringify({ visits: list })).setMimeType(ContentService.MimeType.JSON);
}`;
      try {
        await navigator.clipboard.writeText(gasCode);
        showToast("Đã copy code Google Apps Script");
      } catch {
        showToast("Không copy được");
      }
    });

    $("btnCollectorSave").addEventListener("click", async () => {
      const url = $("collectorUrlInput").value.trim();
      const btn = $("btnCollectorSave");
      btn.disabled = true;
      btn.textContent = "Đang lưu...";
      try {
        state.config.accessLogUrl = url;
        await pushFileToGitHub("data/config.json", state.config, "Update access log collector URL");
        $("collectorConfigModal").hidden = true;
        showToast("Đã lưu cấu hình lên Web");
        loadVisits();
      } catch (err) {
        showToast(`Lỗi lưu cấu hình: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Lưu";
      }
    });

    $("btnClearVisits").addEventListener("click", async () => {
      if (!state.config.accessLogUrl) return;
      try {
        const sep = state.config.accessLogUrl.includes("?") ? "&" : "?";
        await fetch(`${state.config.accessLogUrl}${sep}action=clear&t=${Date.now()}`);
        state.visits = [];
        renderVisits();
        showToast("Đã xóa lịch sử truy cập");
      } catch (err) {
        showToast(`Không xóa được: ${err.message}`);
      }
    });
  }

  function buildAiPromptWeb(d) {
    const total = d.members.reduce((s, m) => s + m.score, 0);
    const posLogs = d.logs.filter((l) => !l.noteOnly && l.delta > 0);
    const posReasonMap = new Map();
    for (const l of posLogs) {
      const r = l.reason || "Điểm cộng";
      const cur = posReasonMap.get(r) || { count: 0, sum: 0 };
      cur.count += 1;
      cur.sum += l.delta;
      posReasonMap.set(r, cur);
    }
    const posMembersCount = d.members.filter((m) => m.score > 0).length;

    const negByMember = new Map();
    for (const l of d.logs) {
      if (l.noteOnly || l.delta >= 0) continue;
      const arr = negByMember.get(l.memberId) || [];
      arr.push(l);
      negByMember.set(l.memberId, arr);
    }
    const penalized = d.members.filter(
      (m) => negByMember.has(m.id) || m.score < 0 || (m.attendance && m.attendance !== "Có mặt")
    );

    const lines = [
      `Bạn là trợ lý tổng hợp thi đua cho ${d.groupName} (${d.members.length} thành viên).`,
      `Tổng điểm hiện tại: ${fmtSigned(total)} đ (Mục tiêu tuần: ${d.weeklyGoal} đ).`,
      "",
      "DỮ LIỆU ƯU ĐIỂM (ĐÃ ẨN DANH, KHÔNG CÓ TÊN CÁ NHÂN):"
    ];
    if (!posLogs.length) {
      lines.push(`- Chưa có lượt cộng điểm nào; có ${posMembersCount}/${d.members.length} bạn giữ điểm dương.`);
    } else {
      lines.push(`- Tổng cộng ${posLogs.length} lượt cộng điểm (+${posLogs.reduce((s, l) => s + l.delta, 0)} đ), ${posMembersCount}/${d.members.length} bạn đang có điểm dương.`);
      for (const [reason, info] of posReasonMap.entries()) {
        lines.push(`- ${reason}: ${info.count} lượt (+${info.sum} đ)`);
      }
    }

    lines.push("", "DỮ LIỆU NHƯỢC ĐIỂM / BỊ TRỪ ĐIỂM (CẦN NÊU TÊN):");
    if (!penalized.length) {
      lines.push("- Không có thành viên nào bị trừ điểm hay vắng mặt.");
    } else {
      for (const m of penalized) {
        const mNeg = negByMember.get(m.id) || [];
        const negSum = mNeg.reduce((s, l) => s + l.delta, 0);
        const byReason = new Map();
        for (const l of mNeg) {
          const r = l.reason || "Lỗi khác";
          const cur = byReason.get(r) || { count: 0, sum: 0 };
          cur.count += 1;
          cur.sum += l.delta;
          byReason.set(r, cur);
        }
        const detail = [...byReason.entries()]
          .map(([r, info]) => `${r} (${info.count} lần, ${fmtSigned(info.sum)} đ)`)
          .join(", ") || `Tổng điểm đang âm (${fmtSigned(m.score)} đ)`;
        const att = m.attendance && m.attendance !== "Có mặt" ? ` | Điểm danh: ${m.attendance}` : "";
        lines.push(`- ${m.name}: tổng trừ ${fmtSigned(negSum)} đ (${mNeg.length} lượt) — ${detail}${att}`);
      }
    }

    lines.push(
      "",
      "YÊU CẦU BẮT BUỘC:",
      '1. Trả về đúng JSON với 2 khóa: "strengths" và "weaknesses" (giá trị là chuỗi tiếng Việt ngắn gọn, mỗi ý xuống dòng bắt đầu bằng "• ").',
      '2. Mục "strengths" (Ưu điểm): Tổng hợp tinh thần, điểm tốt chung của cả tổ. TUYỆT ĐỐI KHÔNG nêu tên bất kỳ thành viên nào.',
      '3. Mục "weaknesses" (Nhược điểm): Chỉ rõ TÊN từng thành viên bị trừ điểm hoặc vắng mặt kèm lỗi cụ thể, số lần/số điểm bị trừ. Nếu không có ai bị trừ, ghi "• Chưa ghi nhận thành viên nào bị trừ điểm."'
    );
    return lines.join("\n");
  }

  async function generateAiReviewWeb(apiKey, d) {
    const prompt = buildAiPromptWeb(d);
    const models = [
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3-flash-preview"
    ];
    let lastErr = "Không gọi được Gemini API";

    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.35, responseMimeType: "application/json" }
          })
        }
      );

      if (!res.ok) {
        const errObj = await res.json().catch(() => ({}));
        lastErr = res.status === 503
          ? "Máy chủ Gemini đang quá tải tạm thời (503), thử lại sau ít phút"
          : (errObj?.error?.message || `Lỗi Gemini HTTP ${res.status}`);
        if ([400, 401, 403].includes(res.status)) throw new Error(lastErr);
        continue;
      }

      const payload = await res.json();
      const rawText = (payload?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/^```\s*/, "").replace(/```$/, "").trim();
      const sIdx = cleaned.indexOf("{");
      const eIdx = cleaned.lastIndexOf("}");
      if (sIdx >= 0 && eIdx > sIdx) {
        const parsed = JSON.parse(cleaned.slice(sIdx, eIdx + 1));
        const toBullets = (v) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).map((x) => (x.startsWith("•") ? x : `• ${x}`)).join("\n") : String(v || "").trim();
        return {
          strengths: toBullets(parsed.strengths),
          weaknesses: toBullets(parsed.weaknesses),
          updatedAt: formatNowLabel(),
          model
        };
      }
    }
    throw new Error(lastErr);
  }

  function bindAiReviewEvents() {
    $("btnOpenAiReview").addEventListener("click", () => {
      if (!state.data) return;
      $("aiGeminiKeyInput").value = localStorage.getItem(GEMINI_KEY) || "";
      $("aiStrengthsInput").value = state.data.aiReview?.strengths || "";
      $("aiWeaknessesInput").value = state.data.aiReview?.weaknesses || "";
      $("aiReviewModal").hidden = false;
    });

    $("btnAiCancelWeb").addEventListener("click", () => {
      $("aiReviewModal").hidden = true;
    });

    $("btnAiGenerateWeb").addEventListener("click", async () => {
      if (!state.data) return;
      const key = $("aiGeminiKeyInput").value.trim();
      if (!key) {
        showToast("Vui lòng nhập Gemini API Key");
        return;
      }
      localStorage.setItem(GEMINI_KEY, key);
      const btn = $("btnAiGenerateWeb");
      btn.disabled = true;
      btn.textContent = "Đang tổng hợp...";
      try {
        const rev = await generateAiReviewWeb(key, state.data);
        $("aiStrengthsInput").value = rev.strengths;
        $("aiWeaknessesInput").value = rev.weaknesses;
        showToast("Gemini đã tổng hợp xong — bấm Lưu để đẩy lên Web");
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Tạo bằng Gemini";
      }
    });

    const saveReviewToWeb = async (reviewObj, commitMsg) => {
      const nowMs = Date.now();
      const nowLabel = formatNowLabel(new Date(nowMs));
      state.data.aiReview = reviewObj;
      state.data.syncedAt = nowLabel;
      state.data.syncedAtMs = nowMs;
      state.sourceLabel = `Admin: ${nowLabel}`;
      renderAll();
      await pushDataToGitHub(commitMsg);
    };

    $("btnAiSaveWeb").addEventListener("click", async () => {
      if (!state.data) return;
      const strengths = $("aiStrengthsInput").value.trim();
      const weaknesses = $("aiWeaknessesInput").value.trim();
      const btn = $("btnAiSaveWeb");
      btn.disabled = true;
      btn.textContent = "Đang lưu...";
      try {
        const rev = strengths || weaknesses
          ? { strengths, weaknesses, updatedAt: formatNowLabel(), model: state.data.aiReview?.model || "gemini-4-hydrogen" }
          : null;
        await saveReviewToWeb(rev, rev ? "Update AI strengths & weaknesses" : "Clear AI review");
        $("aiReviewModal").hidden = true;
        showToast("Đã cập nhật Ưu & Nhược điểm lên Web");
      } catch (err) {
        showToast(`Lỗi lưu Web: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Lưu & Gửi lên Web";
      }
    });

    $("btnAiClearWeb").addEventListener("click", async () => {
      if (!state.data) return;
      try {
        await saveReviewToWeb(null, "Clear AI review");
        $("aiReviewModal").hidden = true;
        showToast("Đã xóa Ưu & Nhược điểm trên Web");
      } catch (err) {
        showToast(`Lỗi lưu Web: ${err.message}`);
      }
    });
  }

  initTheme();
  initAdminSession();
  bindEvents();
  bindWheelInteractions();
  bindForumEvents();
  bindVisitEvents();
  bindAiReviewEvents();
  requestAnimationFrame(moveTabIndicator);
  loadLiveJson();
  loadForumData();
  loadConfigAndTrackVisit();
})();
