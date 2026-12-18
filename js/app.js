/**
 * Controlador principal do app Universo Paralello #19 (v1.5.15).
 * Carrega data/lineup.json (com fallback local), gerencia busca sem acento,
 * filtros, roteiro dinâmico por blocos, compartilhamento PNG e ciclo de vida PWA/Offline.
 */
(function (global) {
  "use strict";

  const APP_VERSION = "1.5.15";
  const PRIORITY_SYMBOLS = { must: "★", want: "✓", maybe: "?" };
  const PRIORITY_LABELS = { must: "Imperdível", want: "Quero ver", maybe: "Se der" };

  const PERIODS = [
    { id: "manha", label: "🌅 Manhã", short: "Manhã" },
    { id: "tarde", label: "☀️ Tarde", short: "Tarde" },
    { id: "pordosol", label: "🌇 Pôr do Sol", short: "Pôr do Sol" },
    { id: "noite", label: "🌙 Noite", short: "Noite" },
    { id: "madrugada", label: "🌌 Madrugada", short: "Madrugada" }
  ];

  const ACTIVITIES = [
    { id: "rest", label: "🛌 Descanso / Sono", color: "#64748b" },
    { id: "beach", label: "🏖️ Praia / Mar", color: "#0ea5e9" },
    { id: "food", label: "🍔 Comida / Acampamento", color: "#eab308" },
    { id: "meetup", label: "📍 Ponto de Encontro", color: "#ec4899" },
    { id: "other", label: "✨ Atividade Livre", color: "#94a3b8" }
  ];

  let lineup = null;
  let artistIndex = {};
  let stageIndex = {};
  let activeTab = "stages"; // "stages" | "timeline" | "selection" | "schedule"
  let activeStageId = "all";
  let timelineDayId = null;
  let timelineStageId = "all";
  let timelineMyOnly = false;
  let timelineDemoMode = false;
  let timelineTickTimer = null;
  let priorityFilter = "all"; // "all" | "selected" | "must" | "want" | "maybe"
  let searchQuery = "";
  let collapsedStages = new Set();
  let collapsedSelectionStages = new Set();
  let undatedDrawerOpen = false;
  let dailyDeck = [];
  let activeDailyIndex = 0;
  let deferredInstallPrompt = null;
  let currentShareBlob = null;
  let currentShareBlobUrl = null;
  let sharePreviewSeq = 0;
  let currentShareFilename = "meu-roteiro-up19.png";
  let toastTimer = null;

  // Estado temporário do Modal de Bloco do Roteiro
  let editingBlock = {
    dayId: null,
    id: null,
    period: "tarde",
    time: "",
    targetType: "stage",
    targetId: "main-floor",
    artistIds: [],
    note: "",
    showAllSelectedArtists: false
  };

  const $ = function (id) { return document.getElementById(id); };

  function normalizeText(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isInAppBrowser() {
    const ua = navigator.userAgent || "";
    return /Instagram|FBAN|FBAV|WhatsApp|Line\/|TikTok|Snapchat/i.test(ua);
  }

  function isIOSDevice() {
    const ua = navigator.userAgent || "";
    return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function canvasToBlobAsync(canvas) {
    return new Promise(function (resolve, reject) {
      if (canvas && typeof canvas.toBlob === "function") {
        canvas.toBlob(function (blob) {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("Falha ao gerar imagem PNG."));
          }
        }, "image/png");
        return;
      }
      try {
        const dataUrl = canvas.toDataURL("image/png");
        const parts = dataUrl.split(",");
        const bin = atob(parts[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], { type: "image/png" }));
      } catch (err) {
        reject(err);
      }
    });
  }

  function canShareFiles(files) {
    try {
      return Boolean(
        navigator.share &&
        navigator.canShare &&
        Array.isArray(files) &&
        files.length > 0 &&
        navigator.canShare({ files: files })
      );
    } catch (e) {
      return false;
    }
  }

  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("visible");
    }, 2600);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "sunlight" ? "#ffffff" : "#000000");
    }
    const btn = $("themeToggleBtn");
    if (btn) {
      btn.innerHTML = theme === "sunlight" ? "🌙 <span>OLED</span>" : "☀️ <span>Sol</span>";
      btn.setAttribute("aria-label", theme === "sunlight" ? "Ativar modo escuro OLED" : "Ativar modo alto contraste para sol");
    }
  }

  function buildIndexes(data) {
    artistIndex = {};
    stageIndex = {};
    for (let i = 0; i < data.stages.length; i++) {
      const st = data.stages[i];
      stageIndex[st.id] = st;
      for (let j = 0; j < st.artists.length; j++) {
        const a = st.artists[j];
        artistIndex[a.id] = {
          id: a.id,
          name: a.name,
          stageId: st.id,
          stageName: st.name,
          stageShort: st.shortName,
          stageColor: st.color
        };
      }
    }
  }

  async function loadLineupData() {
    try {
      const resp = await fetch("./data/lineup.json", { cache: "no-cache" });
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return await resp.json();
    } catch (err) {
      if (global.UP19_LOCAL_FALLBACK) {
        return global.UP19_LOCAL_FALLBACK;
      }
      throw err;
    }
  }

  function updateCounters() {
    const counts = global.UP19Store.getCounts();
    $("statTotal").textContent = counts.total;
    $("statMust").textContent = counts.must;
    $("statWant").textContent = counts.want;
    $("statMaybe").textContent = counts.maybe;

    const badgeMobile = $("navSelectionBadge");
    if (badgeMobile) {
      badgeMobile.textContent = counts.total;
      badgeMobile.classList.toggle("hidden", counts.total === 0);
    }
    const badgeDesktop = $("desktopSelectionCount");
    if (badgeDesktop) {
      badgeDesktop.textContent = counts.total;
    }
  }

  function renderStagePills() {
    const container = $("stagePills");
    if (!container || !lineup) return;
    const selections = global.UP19Store.getState().selections;

    const totalSel = Object.keys(selections).length;
    let html =
      '<button type="button" class="pill ' + (activeStageId === "all" ? "active" : "") + '" data-stage="all">' +
      '<span>Todos (8)</span>' +
      (totalSel > 0 ? '<span class="pill-count">' + totalSel + "</span>" : "") +
      "</button>";

    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      let stCount = 0;
      for (let j = 0; j < st.artists.length; j++) {
        if (selections[st.artists[j].id]) stCount++;
      }
      html +=
        '<button type="button" class="pill ' + (activeStageId === st.id ? "active" : "") + '" data-stage="' + st.id + '">' +
        '<span class="pill-dot" style="background:' + st.color + '"></span>' +
        "<span>" + escapeHtml(st.shortName) + "</span>" +
        (stCount > 0 ? '<span class="pill-count">' + stCount + "</span>" : "") +
        "</button>";
    }
    const prevScroll = container.scrollLeft;
    container.innerHTML = html;
    container.scrollLeft = prevScroll;
    syncAllCarousels();
  }

  function syncStatFilterUI() {
    document.querySelectorAll("[data-stat-filter]").forEach(function (btn) {
      const f = btn.getAttribute("data-stat-filter");
      const active = priorityFilter === f;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const names = {
      selected: "Marcados",
      must: "★ Imperdível",
      want: "✓ Quero ver",
      maybe: "? Se der"
    };
    const chip = $("activeFilterChip");
    if (chip) {
      if (priorityFilter === "all") {
        chip.classList.add("hidden");
      } else {
        chip.textContent = "Filtro: " + (names[priorityFilter] || priorityFilter) + " ×";
        chip.classList.remove("hidden");
      }
    }
    const selChip = $("selectionFilterChip");
    if (selChip) {
      if (priorityFilter === "all" || priorityFilter === "selected") {
        selChip.classList.add("hidden");
      } else {
        selChip.textContent = "Filtro: " + (names[priorityFilter] || priorityFilter) + " ×";
        selChip.classList.remove("hidden");
      }
    }

    const sortMode = global.UP19Store.getState().stageSortMode || "alpha";
    const alphaBtn = $("sortAlphaBtn");
    const timeBtn = $("sortTimeBtn");
    if (alphaBtn) alphaBtn.classList.toggle("active", sortMode === "alpha");
    if (timeBtn) timeBtn.classList.toggle("active", sortMode === "time");
  }

  function compareArtistsInStage(a, b, sortMode) {
    if (sortMode === "time") {
      const aHasDay = Boolean(a.artist.day);
      const bHasDay = Boolean(b.artist.day);
      if (aHasDay && !bHasDay) return -1;
      if (!aHasDay && bHasDay) return 1;
      if (aHasDay && bHasDay) {
        if (a.artist.day !== b.artist.day) return a.artist.day < b.artist.day ? -1 : 1;
        const aHasTime = Boolean(a.artist.startTime);
        const bHasTime = Boolean(b.artist.startTime);
        if (aHasTime && !bHasTime) return -1;
        if (!aHasTime && bHasTime) return 1;
        if (aHasTime && bHasTime && a.artist.startTime !== b.artist.startTime) {
          return a.artist.startTime.localeCompare(b.artist.startTime);
        }
      }
    }
    const nameCmp = a.artist.name.localeCompare(b.artist.name, "pt-BR");
    if (nameCmp !== 0) return nameCmp;
    if (a.artist.day && b.artist.day && a.artist.day !== b.artist.day) {
      return a.artist.day < b.artist.day ? -1 : 1;
    }
    return String(a.artist.startTime || "").localeCompare(String(b.artist.startTime || ""));
  }

  function buildArtistCardHtml(artist, status) {
    const sym = status ? PRIORITY_SYMBOLS[status] : "+";
    const formattedDay = artist.day && global.UP19Timeline
      ? global.UP19Timeline.formatDayShort(artist.day, lineup ? lineup.days : [])
      : (artist.day || "");
    const formattedClock = artist.startTime
      ? (artist.endTime ? artist.startTime + "–" + artist.endTime : artist.startTime)
      : "";
    const timeLabel = formattedDay && formattedClock
      ? '<span class="time-chip">🕒 ' + escapeHtml(formattedDay + " • " + formattedClock) + "</span>"
      : (formattedDay
          ? '<span class="time-chip">📅 ' + escapeHtml(formattedDay) + " • a definir</span>"
          : (formattedClock ? '<span class="time-chip">🕒 ' + escapeHtml(formattedClock) + "</span>" : ""));
    const statusLabel = status ? PRIORITY_LABELS[status] : "";
    const subHtml =
      timeLabel || statusLabel
        ? '<span class="artist-sub">' +
          timeLabel +
          (statusLabel ? "<span>" + escapeHtml(statusLabel) + "</span>" : "") +
          "</span>"
        : "";

    return (
      '<button type="button" class="artist-btn" data-artist-id="' + escapeHtml(artist.id) + '" ' +
      (status ? 'data-status="' + status + '"' : "") +
      ' aria-pressed="' + (status ? "true" : "false") + '">' +
      '<span class="artist-info">' +
      '<span class="artist-name">' + escapeHtml(artist.name) + "</span>" +
      subHtml +
      "</span>" +
      '<span class="artist-status" aria-hidden="true">' + sym + "</span>" +
      "</button>"
    );
  }

  function renderStagesView() {
    const container = $("stagesList");
    if (!container || !lineup) return;
    const state = global.UP19Store.getState();
    const selections = state.selections;
    const sortMode = state.stageSortMode || "alpha";
    const q = normalizeText(searchQuery);

    let html = "";
    let totalRendered = 0;
    const visibleStageIds = [];

    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      if (activeStageId !== "all" && st.id !== activeStageId) continue;

      const filtered = [];
      let stageSelected = 0;
      for (let j = 0; j < st.artists.length; j++) {
        const artist = st.artists[j];
        const status = selections[artist.id] || null;
        if (status) stageSelected++;

        if (priorityFilter === "selected" && !status) continue;
        if ((priorityFilter === "must" || priorityFilter === "want" || priorityFilter === "maybe") && status !== priorityFilter) continue;
        if (q && normalizeText(artist.name).indexOf(q) === -1 && normalizeText(st.name).indexOf(q) === -1) continue;

        filtered.push({ artist: artist, status: status });
      }

      if (filtered.length === 0) continue;
      filtered.sort(function (a, b) { return compareArtistsInStage(a, b, sortMode); });

      totalRendered += filtered.length;
      visibleStageIds.push(st.id);

      const isCollapsed = activeStageId === "all" && !q && collapsedStages.has(st.id);

      html += '<section class="stage-section ' + (isCollapsed ? "is-collapsed" : "") + '" style="--stage-color:' + st.color + '">';
      html +=
        '<button type="button" class="stage-header stage-header-btn" data-toggle-stage-collapse="' + escapeHtml(st.id) + '" ' +
        'aria-expanded="' + (isCollapsed ? "false" : "true") + '">';
      html += "<div>";
      html += '<h2 class="stage-title">' + escapeHtml(st.name) + "</h2>";
      html += '<p class="stage-meta">' + escapeHtml(st.vibe) + " • " + escapeHtml(st.hoursHint) + "</p>";
      html += "</div>";
      html += '<span class="stage-header-right">';
      html += '<span class="stage-badge">' + stageSelected + " / " + st.artists.length + "</span>";
      html += '<span class="stage-chevron" aria-hidden="true">▾</span>';
      html += "</span>";
      html += "</button>";

      html += '<div class="artist-grid">';
      for (let k = 0; k < filtered.length; k++) {
        html += buildArtistCardHtml(filtered[k].artist, filtered[k].status);
      }
      html += "</div>";
      html += "</section>";
    }

    const collapseBtn = $("toggleCollapseAllBtn");
    if (collapseBtn) {
      const showBtn = activeStageId === "all" && !q && visibleStageIds.length > 1;
      collapseBtn.classList.toggle("hidden", !showBtn);
      if (showBtn) {
        const allCollapsed = visibleStageIds.every(function (id) { return collapsedStages.has(id); });
        collapseBtn.textContent = allCollapsed ? "Expandir todos" : "Recolher todos";
      }
    }

    if (totalRendered === 0) {
      html =
        '<div class="empty-state">' +
        "<h3>Nenhuma atração encontrada</h3>" +
        "<p>Tente limpar a busca ou mudar o filtro de palco/prioridade.</p>" +
        '<button type="button" class="btn btn-secondary" id="resetFiltersBtn">Mostrar todos os palcos</button>' +
        "</div>";
    }

    container.innerHTML = html;
    const resetBtn = $("resetFiltersBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        activeStageId = "all";
        priorityFilter = "all";
        searchQuery = "";
        $("searchInput").value = "";
        $("searchClearBtn").classList.add("hidden");
        renderAll();
      });
    }
  }

  function renderSelectionView() {
    const container = $("selectionList");
    if (!container || !lineup) return;
    const state = global.UP19Store.getState();
    const allGroups = global.UP19Share.collectSelectedGroups(lineup, state.selections);
    const hasPriorityFilter = priorityFilter === "must" || priorityFilter === "want" || priorityFilter === "maybe";

    const clearBtn = $("clearSelectionBtn");
    if (clearBtn) {
      clearBtn.disabled = allGroups.length === 0;
      clearBtn.style.opacity = allGroups.length === 0 ? "0.45" : "1";
    }

    const toolbar = $("selectionToolbar");
    const collapseBtn = $("toggleSelectionCollapseAllBtn");

    if (allGroups.length === 0) {
      if (toolbar) toolbar.classList.add("hidden");
      container.innerHTML =
        '<div class="empty-state">' +
        "<h3>Sua seleção está vazia</h3>" +
        "<p>Volte para a aba <strong>Palcos</strong> e toque nos DJs e atrações que você quer ver em Pratigi.</p>" +
        '<button type="button" class="btn btn-primary" id="goStagesBtn">Explorar os 8 Palcos</button>' +
        "</div>";
      const goBtn = $("goStagesBtn");
      if (goBtn) {
        goBtn.addEventListener("click", function () { switchTab("stages"); });
      }
      return;
    }

    const groups = [];
    for (let i = 0; i < allGroups.length; i++) {
      const g = allGroups[i];
      const filteredItems = hasPriorityFilter
        ? g.items.filter(function (it) { return it.status === priorityFilter; })
        : g.items;
      if (filteredItems.length > 0) {
        const stageObj = lineup.stages.find(function (s) { return s.name === g.name; });
        groups.push({
          id: stageObj ? stageObj.id : g.name,
          name: g.name,
          color: g.color,
          stageObj: stageObj,
          items: filteredItems
        });
      }
    }

    const showCollapseBtn = groups.length > 1;
    if (collapseBtn) {
      collapseBtn.classList.toggle("hidden", !showCollapseBtn);
      if (showCollapseBtn) {
        const allCollapsed = groups.every(function (g) { return collapsedSelectionStages.has(g.id); });
        collapseBtn.textContent = allCollapsed ? "Expandir todos" : "Recolher todos";
      }
    }
    if (toolbar) {
      toolbar.classList.toggle("hidden", !hasPriorityFilter && !showCollapseBtn);
    }

    if (groups.length === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
        "<h3>Nenhum artista neste filtro</h3>" +
        "<p>Você não tem atrações marcadas com essa prioridade no momento.</p>" +
        '<button type="button" class="btn btn-secondary" id="resetSelectionFilterBtn">Mostrar toda minha seleção</button>' +
        "</div>";
      const resetSelBtn = $("resetSelectionFilterBtn");
      if (resetSelBtn) {
        resetSelBtn.addEventListener("click", function () {
          priorityFilter = "all";
          syncStatFilterUI();
          renderSelectionView();
        });
      }
      return;
    }

    let html = "";
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const isCollapsed = collapsedSelectionStages.has(g.id);
      html += '<section class="stage-section ' + (isCollapsed ? "is-collapsed" : "") + '" style="--stage-color:' + g.color + '">';
      html +=
        '<button type="button" class="stage-header stage-header-btn" data-toggle-selection-collapse="' + escapeHtml(g.id) + '" ' +
        'aria-expanded="' + (isCollapsed ? "false" : "true") + '">';
      html += '<h2 class="stage-title">' + escapeHtml(g.name) + "</h2>";
      html += '<span class="stage-header-right">';
      html += '<span class="stage-badge">' + g.items.length + (g.items.length === 1 ? " marcado" : " marcados") + "</span>";
      html += '<span class="stage-chevron" aria-hidden="true">▾</span>';
      html += "</span>";
      html += "</button>";
      html += '<div class="artist-grid">';
      for (let k = 0; k < g.items.length; k++) {
        const it = g.items[k];
        const orig = g.stageObj ? g.stageObj.artists.find(function (a) { return a.id === it.id; }) : null;
        if (orig) {
          html += buildArtistCardHtml(orig, it.status);
        }
      }
      html += "</div>";
      html += "</section>";
    }
    container.innerHTML = html;
  }

  // ---------------- ROTEIRO DINÂMICO (V1.1 ENXUTO) ----------------
  function getPeriodInfo(periodId) {
    return PERIODS.find(function (p) { return p.id === periodId; }) || PERIODS[1];
  }

  function getTargetInfo(targetType, targetId) {
    if (targetType === "stage" && stageIndex[targetId]) {
      const st = stageIndex[targetId];
      return { label: st.name, color: st.color };
    }
    const act = ACTIVITIES.find(function (a) { return a.id === targetId; }) || ACTIVITIES[ACTIVITIES.length - 1];
    return { label: act.label, color: act.color };
  }

  function renderScheduleView() {
    if (!lineup) return;
    const state = global.UP19Store.getState();
    const activeSet = new Set(state.activeDays || []);
    const itinerary = state.itinerary || {};
    const totalBlocks = global.UP19Store.getTotalBlocks();

    // Botão Limpar Roteiro
    const clearItinBtn = $("clearItineraryBtn");
    if (clearItinBtn) {
      clearItinBtn.disabled = totalBlocks === 0;
      clearItinBtn.style.opacity = totalBlocks === 0 ? "0.45" : "1";
    }

    // Botão restaurar todos os 9 dias
    const selectAllBtn = $("selectAllDaysBtn");
    if (selectAllBtn) {
      selectAllBtn.classList.toggle("hidden", activeSet.size >= lineup.days.length);
    }

    // 1. Barra de seleção de dias (27/12 a 04/01)
    let toggleHtml = "";
    for (let i = 0; i < lineup.days.length; i++) {
      const d = lineup.days[i];
      const isActive = activeSet.has(d.id);
      const hasBlocks = Array.isArray(itinerary[d.id]) && itinerary[d.id].length > 0;
      toggleHtml +=
        '<button type="button" class="day-toggle-pill ' + (isActive ? "active" : "") + '" ' +
        'data-toggle-day="' + escapeHtml(d.id) + '" aria-pressed="' + (isActive ? "true" : "false") + '">' +
        (hasBlocks ? '<span class="day-toggle-dot" aria-hidden="true"></span>' : "") +
        '<span class="day-toggle-date">' + escapeHtml(d.label) + "</span>" +
        '<span class="day-toggle-wd">' + escapeHtml(d.weekday) + "</span>" +
        "</button>";
    }
    const dtPrev = $("dayToggleRow").scrollLeft;
    $("dayToggleRow").innerHTML = toggleHtml;
    $("dayToggleRow").scrollLeft = dtPrev;
    syncAllCarousels();

    // 2. Resumo rápido (dias ativos, blocos criados, DJs da seleção ainda sem dia)
    const selectedIds = Object.keys(state.selections || {});
    const scheduledSet = global.UP19Store.getScheduledArtistIds();
    let unscheduledCount = 0;
    for (let i = 0; i < selectedIds.length; i++) {
      if (!scheduledSet.has(selectedIds[i])) unscheduledCount++;
    }

    let sumHtml =
      '<span class="summary-chip">📅 ' + activeSet.size + (activeSet.size === 1 ? " dia ativo" : " dias ativos") + "</span>" +
      '<span class="summary-chip">🧩 ' + totalBlocks + (totalBlocks === 1 ? " bloco no roteiro" : " blocos no roteiro") + "</span>";
    if (selectedIds.length > 0) {
      sumHtml +=
        '<span class="summary-chip ' + (unscheduledCount > 0 ? "highlight" : "") + '">' +
        (unscheduledCount > 0
          ? "🎧 " + unscheduledCount + (unscheduledCount === 1 ? " DJ da seleção sem dia" : " DJs da seleção sem dia")
          : "✅ Todos os DJs marcados já estão no roteiro") +
        "</span>";
    }
    $("itinerarySummary").innerHTML = sumHtml;

    const undatedEl = $("undatedDrawer");
    if (undatedEl && global.UP19ItineraryGen) {
      const undatedGroups = global.UP19ItineraryGen.getUndatedSelectedByStage(lineup, state.selections);
      const undatedTotal = undatedGroups.reduce(function (acc, g) { return acc + g.items.length; }, 0);
      if (undatedTotal === 0) {
        undatedEl.classList.add("hidden");
      } else {
        undatedEl.classList.remove("hidden");
        let uHtml =
          '<button type="button" class="undated-drawer-head" id="toggleUndatedDrawerBtn" aria-expanded="' + (undatedDrawerOpen ? "true" : "false") + '">' +
          '<span>⏳ Aguardando horário oficial (' + undatedTotal + (undatedTotal === 1 ? " DJ" : " DJs") + " em " + undatedGroups.length + (undatedGroups.length === 1 ? " palco" : " palcos") + ")</span>" +
          '<span class="stage-chevron" style="transform:' + (undatedDrawerOpen ? "rotate(0deg)" : "rotate(-90deg)") + '">▾</span>' +
          "</button>";
        if (undatedDrawerOpen) {
          uHtml += '<div class="undated-drawer-body">';
          for (let ug = 0; ug < undatedGroups.length; ug++) {
            const grp = undatedGroups[ug];
            uHtml += '<div class="undated-stage-row">';
            uHtml += '<p class="undated-stage-label"><span class="pill-dot" style="background:' + grp.stageColor + '"></span>' + escapeHtml(grp.stageName) + " (" + grp.items.length + ")</p>";
            uHtml += '<div class="block-artists-row">';
            for (let ui = 0; ui < grp.items.length; ui++) {
              const it = grp.items[ui];
              const sym = PRIORITY_SYMBOLS[it.status] || "✓";
              uHtml += '<span class="linked-dj-chip" data-prio="' + it.status + '"><span>' + sym + "</span><span>" + escapeHtml(it.name) + "</span></span>";
            }
            uHtml += "</div></div>";
          }
          uHtml += "</div>";
        }
        undatedEl.innerHTML = uHtml;
      }
    }

    // 3. Cards dos dias ativos
    let daysHtml = "";
    for (let i = 0; i < lineup.days.length; i++) {
      const d = lineup.days[i];
      if (!activeSet.has(d.id)) continue;
      const blocks = Array.isArray(itinerary[d.id]) ? itinerary[d.id] : [];

      daysHtml += '<article class="day-card">';
      daysHtml += '<div class="day-card-head">';
      daysHtml += '<div class="day-card-title-wrap">';
      daysHtml += '<span class="day-date">' + escapeHtml(d.label) + " • " + escapeHtml(d.weekday) + "</span>";
      if (blocks.length > 0) {
        daysHtml += '<span class="day-count-tag">' + blocks.length + (blocks.length === 1 ? " bloco" : " blocos") + "</span>";
      }
      daysHtml += "</div>";
      daysHtml +=
        '<button type="button" class="btn-sm btn-add-block" data-add-block="' + escapeHtml(d.id) + '">' +
        "+ Bloco</button>";
      daysHtml += "</div>";

      if (blocks.length === 0) {
        daysHtml +=
          '<div class="day-empty-box">Dia livre — toque em <strong>+ Bloco</strong> para adicionar um palco, descanso ou DJs da sua seleção.</div>';
      } else {
        daysHtml += '<div class="block-list">';
        for (let b = 0; b < blocks.length; b++) {
          const blk = blocks[b];
          const pInfo = getPeriodInfo(blk.period);
          const tInfo = getTargetInfo(blk.targetType, blk.targetId);

          daysHtml += '<div class="block-item" style="--block-color:' + tInfo.color + '">';
          daysHtml += '<div class="block-top">';
          daysHtml += '<div class="block-main">';
          daysHtml += '<div class="block-time-row">';
          daysHtml += '<span class="block-period-badge">' + escapeHtml(pInfo.label) + "</span>";
          if (blk.time) {
            daysHtml += '<span class="block-clock-badge">🕒 ' + escapeHtml(blk.time) + "</span>";
          }
          if (blk.autoGenerated) {
            daysHtml += '<span class="block-auto-badge">AUTO</span>';
          }
          daysHtml += "</div>";
          daysHtml += '<h3 class="block-target-name">' + escapeHtml(tInfo.label) + "</h3>";
          daysHtml += "</div>";

          daysHtml += '<div class="block-actions">';
          daysHtml +=
            '<button type="button" class="block-icon-btn" title="Editar bloco" aria-label="Editar bloco" ' +
            'data-edit-block="' + escapeHtml(blk.id) + '" data-day-id="' + escapeHtml(d.id) + '">✏️</button>';
          daysHtml +=
            '<button type="button" class="block-icon-btn danger" title="Remover bloco" aria-label="Remover bloco" ' +
            'data-delete-block="' + escapeHtml(blk.id) + '" data-day-id="' + escapeHtml(d.id) + '">🗑️</button>';
          daysHtml += "</div>";
          daysHtml += "</div>";

          // Artistas vinculados
          const validArtists = (blk.artistIds || [])
            .map(function (aid) { return artistIndex[aid]; })
            .filter(Boolean);
          if (validArtists.length > 0) {
            daysHtml += '<div class="block-artists-row">';
            for (let a = 0; a < validArtists.length; a++) {
              const art = validArtists[a];
              const prio = state.selections[art.id] || "";
              const sym = prio ? PRIORITY_SYMBOLS[prio] : "•";
              daysHtml +=
                '<span class="linked-dj-chip" ' + (prio ? 'data-prio="' + prio + '"' : "") + ">" +
                "<span>" + sym + "</span>" +
                "<span>" + escapeHtml(art.name) + "</span>" +
                "</span>";
            }
            daysHtml += "</div>";
          }

          if (blk.note) {
            daysHtml += '<p class="block-note-text">📝 ' + escapeHtml(blk.note) + "</p>";
          }
          daysHtml += "</div>";
        }
        daysHtml += "</div>";
      }

      daysHtml += "</article>";
    }

    $("scheduleList").innerHTML = daysHtml;
  }

  // ---------------- BLOCK EDITOR MODAL ----------------
  function renderBlockModalChoices() {
    // Períodos
    let pHtml = "";
    for (let i = 0; i < PERIODS.length; i++) {
      const p = PERIODS[i];
      pHtml +=
        '<button type="button" class="choice-chip ' + (editingBlock.period === p.id ? "active" : "") + '" data-pick-period="' + p.id + '">' +
        escapeHtml(p.label) +
        "</button>";
    }
    $("periodChoices").innerHTML = pHtml;

    // Palcos
    let sHtml = "";
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      const active = editingBlock.targetType === "stage" && editingBlock.targetId === st.id;
      sHtml +=
        '<button type="button" class="choice-chip ' + (active ? "active" : "") + '" data-pick-target="stage" data-target-id="' + st.id + '">' +
        '<span class="pill-dot" style="background:' + st.color + '"></span>' +
        "<span>" + escapeHtml(st.shortName) + "</span>" +
        "</button>";
    }
    $("stageTargetChoices").innerHTML = sHtml;

    // Atividades
    let aHtml = "";
    for (let i = 0; i < ACTIVITIES.length; i++) {
      const act = ACTIVITIES[i];
      const active = editingBlock.targetType === "activity" && editingBlock.targetId === act.id;
      aHtml +=
        '<button type="button" class="choice-chip ' + (active ? "active" : "") + '" data-pick-target="activity" data-target-id="' + act.id + '">' +
        escapeHtml(act.label) +
        "</button>";
    }
    $("activityTargetChoices").innerHTML = aHtml;

    renderBlockArtistPicker();
  }

  function renderBlockArtistPicker() {
    const picker = $("blockArtistPicker");
    const toggleBtn = $("toggleAllArtistsPickerBtn");
    const state = global.UP19Store.getState();
    const selections = state.selections || {};
    const scheduledElsewhere = global.UP19Store.getScheduledArtistIds();
    const currentSet = new Set(editingBlock.artistIds || []);

    // Coletar todos os artistas marcados na Minha Seleção (e também qualquer artista já salvo neste bloco)
    const allIds = Array.from(new Set(Object.keys(selections).concat(editingBlock.artistIds || [])));
    const allSelected = allIds
      .map(function (id) { return artistIndex[id]; })
      .filter(Boolean);

    if (allSelected.length === 0) {
      toggleBtn.classList.add("hidden");
      picker.innerHTML =
        '<p class="picker-empty-hint">Você ainda não marcou DJs na aba <strong>Palcos</strong>. Pode salvar o bloco assim mesmo ou marcar seus favoritos primeiro para puxá-los aqui com 1 toque.</p>';
      return;
    }

    // Se for um palco, filtrar por padrão só os marcados daquele palco (com opção de ver todos)
    let displayList = allSelected;
    if (editingBlock.targetType === "stage") {
      const stageOnly = allSelected.filter(function (a) {
        return a.stageId === editingBlock.targetId || currentSet.has(a.id);
      });
      if (stageOnly.length < allSelected.length) {
        toggleBtn.classList.remove("hidden");
        toggleBtn.textContent = editingBlock.showAllSelectedArtists
          ? "Só de " + (stageIndex[editingBlock.targetId] ? stageIndex[editingBlock.targetId].shortName : "palco")
          : "Ver todos (" + allSelected.length + ")";
      } else {
        toggleBtn.classList.add("hidden");
      }
      if (!editingBlock.showAllSelectedArtists) {
        displayList = stageOnly;
      }
    } else {
      toggleBtn.classList.add("hidden");
    }

    if (displayList.length === 0) {
      const stName = stageIndex[editingBlock.targetId] ? stageIndex[editingBlock.targetId].name : "este palco";
      picker.innerHTML =
        '<p class="picker-empty-hint">Nenhum DJ marcado em <strong>' + escapeHtml(stName) + '</strong> ainda. Toque em <strong>Ver todos</strong> acima se quiser vincular de outro palco.</p>';
      return;
    }

    // Ordenar: selecionados neste bloco primeiro, depois ★ > ✓ > ?, depois alfabético
    const prioOrder = { must: 0, want: 1, maybe: 2 };
    displayList.sort(function (a, b) {
      const sa = currentSet.has(a.id) ? 0 : 1;
      const sb = currentSet.has(b.id) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      const pa = prioOrder[selections[a.id]] ?? 9;
      const pb = prioOrder[selections[b.id]] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, "pt-BR");
    });

    let html = "";
    for (let i = 0; i < displayList.length; i++) {
      const art = displayList[i];
      const isPicked = currentSet.has(art.id);
      const prio = selections[art.id];
      const sym = prio ? PRIORITY_SYMBOLS[prio] : "•";
      const showStageTag = editingBlock.targetType !== "stage" || art.stageId !== editingBlock.targetId;
      const alreadyPlaced = !isPicked && scheduledElsewhere.has(art.id);

      html +=
        '<button type="button" class="artist-pick-btn ' + (isPicked ? "selected" : "") + '" data-toggle-block-artist="' + escapeHtml(art.id) + '">' +
        "<span>" + sym + " " + escapeHtml(art.name) + "</span>" +
        (showStageTag ? '<span class="artist-pick-meta">(' + escapeHtml(art.stageShort) + ")</span>" : "") +
        (alreadyPlaced ? '<span class="artist-pick-meta">• já no roteiro</span>' : "") +
        "</button>";
    }
    picker.innerHTML = html;
  }

  function openBlockModal(dayId, blockId) {
    const dayObj = lineup.days.find(function (d) { return d.id === dayId; });
    const dayLabel = dayObj ? dayObj.label + " (" + dayObj.weekday + ")" : dayId;

    let existing = null;
    if (blockId) {
      const list = (global.UP19Store.getState().itinerary || {})[dayId] || [];
      existing = list.find(function (b) { return b.id === blockId; }) || null;
    }

    if (existing) {
      editingBlock = {
        dayId: dayId,
        id: existing.id,
        period: existing.period || "tarde",
        time: existing.time || "",
        targetType: existing.targetType || "stage",
        targetId: existing.targetId || "main-floor",
        artistIds: (existing.artistIds || []).slice(),
        note: existing.note || "",
        showAllSelectedArtists: false
      };
      $("blockModalTitle").textContent = "Editar bloco • " + dayLabel;
    } else {
      editingBlock = {
        dayId: dayId,
        id: null,
        period: "tarde",
        time: "",
        targetType: "stage",
        targetId: "main-floor",
        artistIds: [],
        note: "",
        showAllSelectedArtists: false
      };
      $("blockModalTitle").textContent = "Novo bloco • " + dayLabel;
    }

    $("blockTimeInput").value = editingBlock.time;
    $("blockNoteInput").value = editingBlock.note;
    renderBlockModalChoices();

    $("blockModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeBlockModal() {
    $("blockModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  function handleSaveBlock() {
    if (!editingBlock.dayId) return;
    editingBlock.time = $("blockTimeInput").value;
    editingBlock.note = $("blockNoteInput").value;
    editingBlock.autoGenerated = false;
    global.UP19Store.saveBlock(editingBlock.dayId, editingBlock);
    closeBlockModal();
    renderScheduleView();
    showToast(editingBlock.id ? "Bloco atualizado!" : "Adicionado ao roteiro!");
  }

  function openClearItineraryModal() {
    $("clearItineraryModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeClearItineraryModal() {
    $("clearItineraryModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  // ---------------- GERADOR AUTOMÁTICO DE ROTEIRO (V1.4.0) ----------------
  function getAutoGenOptions() {
    return {
      includeBreaks: Boolean($("optIncludeBreaks") && $("optIncludeBreaks").checked),
      suggestUndated: Boolean($("optSuggestUndated") && $("optSuggestUndated").checked),
      keepManual: Boolean($("optKeepManual") && $("optKeepManual").checked)
    };
  }

  function refreshAutoGenPreview() {
    if (!lineup || !global.UP19ItineraryGen) return;
    const state = global.UP19Store.getState();
    const res = global.UP19ItineraryGen.generate(lineup, state, getAutoGenOptions());
    const st = res.stats;
    const box = $("autoGenPreviewStats");
    const confirmBtn = $("confirmAutoGenBtn");

    if (st.blocksCreated === 0) {
      box.innerHTML =
        "Nenhum DJ selecionado para gerar blocos nos seus dias ativos. " +
        (st.undatedCount > 0
          ? "Ative <strong>Encaixar palcos ainda sem horário</strong> abaixo ou marque DJs no Main Floor."
          : "Marque seus DJs favoritos na aba <strong>Palcos</strong> primeiro!");
      confirmBtn.disabled = true;
      confirmBtn.style.opacity = "0.5";
      return;
    }

    confirmBtn.disabled = false;
    confirmBtn.style.opacity = "1";

    const parts = [];
    parts.push("<strong>" + st.blocksCreated + (st.blocksCreated === 1 ? " bloco será criado" : " blocos serão criados") + "</strong>");
    if (st.datedScheduled > 0) parts.push(st.datedScheduled + " DJs com data alocada automaticamente");
    if (st.breaksAdded > 0) parts.push(st.breaksAdded + (st.breaksAdded === 1 ? " pausa de descanso" : " pausas de descanso"));
    if (st.conflictsResolved > 0) parts.push(st.conflictsResolved + (st.conflictsResolved === 1 ? " conflito desempatado" : " conflitos desempatados"));
    if (st.undatedSuggested > 0) parts.push(st.undatedSuggested + " DJs sem horário encaixados como sugestão");
    else if (st.undatedCount > 0) parts.push(st.undatedCount + " DJs sem horário na gaveta de espera");

    box.innerHTML = "📋 " + parts.join(" • ") + ".";
  }

  function openAutoGenModal() {
    refreshAutoGenPreview();
    $("autoItineraryModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeAutoGenModal() {
    $("autoItineraryModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  function handleConfirmAutoGen() {
    if (!lineup || !global.UP19ItineraryGen) return;
    const opts = getAutoGenOptions();
    const res = global.UP19ItineraryGen.generate(lineup, global.UP19Store.getState(), opts);
    global.UP19Store.applyAutoItinerary(res.itineraryByDay, opts.keepManual);
    closeAutoGenModal();
    renderScheduleView();
    showToast("Roteiro dinâmico gerado com " + res.stats.blocksCreated + " blocos!");
  }

  // ---------------- NAVEGAÇÃO ----------------
  // ---------------- TIMELINE POR PALCO (V1.3.0) ----------------
  function renderTimelineView() {
    if (!lineup || !global.UP19Timeline) return;
    const realReady = global.UP19Timeline.hasRealTimetable(lineup);
    const useDemo = !realReady && timelineDemoMode;

    const demoToggleBtn = $("timelineDemoToggleBtn");
    const demoBanner = $("timelineDemoBanner");
    const infoBanner = $("timelineInfoBanner");
    const pendingBox = $("timelinePendingBox");
    const activeBox = $("timelineActiveBox");

    if (!realReady && !useDemo) {
      demoToggleBtn.classList.add("hidden");
      demoBanner.classList.add("hidden");
      infoBanner.classList.add("hidden");
      activeBox.classList.add("hidden");
      pendingBox.classList.remove("hidden");
      pendingBox.innerHTML =
        '<div class="timeline-pending-card">' +
        '<div class="timeline-pending-icon" aria-hidden="true">🕒</div>' +
        "<h3>Timetable oficial em breve</h3>" +
        "<p>Assim que a produção do <strong>Universo Paralello #19</strong> liberar os horários dos 8 palcos, a linha do tempo cronológica será ativada aqui automaticamente — sem perder os DJs que você já marcou.</p>" +
        '<div class="timeline-feature-pills">' +
        '<span class="summary-chip">🎛️ Grade por palco e dia</span>' +
        '<span class="summary-chip">🔴 Destaque "Tocando Agora" offline</span>' +
        '<span class="summary-chip">⚠️ Alerta de conflito entre palcos</span>' +
        '<span class="summary-chip">📅 Envio rápido pro Roteiro</span>' +
        "</div>" +
        '<div class="btn-group" style="justify-content:center;">' +
        '<button type="button" class="btn btn-primary" id="startTimelineDemoBtn">👀 Ver prévia de demonstração</button>' +
        '<button type="button" class="btn btn-secondary" id="goStagesFromTimelineBtn">🎛️ Marcar DJs agora</button>' +
        "</div>" +
        "</div>";

      const startDemoBtn = $("startTimelineDemoBtn");
      if (startDemoBtn) {
        startDemoBtn.addEventListener("click", function () {
          timelineDemoMode = true;
          timelineDayId = "2026-12-31";
          timelineStageId = "all";
          renderTimelineView();
          showToast("Prévia ativada (horários fictícios de teste).");
        });
      }
      const goStagesBtn = $("goStagesFromTimelineBtn");
      if (goStagesBtn) {
        goStagesBtn.addEventListener("click", function () { switchTab("stages"); });
      }
      return;
    }

    pendingBox.classList.add("hidden");
    activeBox.classList.remove("hidden");
    demoBanner.classList.toggle("hidden", !useDemo);
    demoToggleBtn.classList.add("hidden");

    // Banner informativo quando o timetable for parcial/provisório
    if (!useDemo && lineup.meta && lineup.meta.timetableNote) {
      infoBanner.innerHTML = "ℹ️ <strong>Grade atual:</strong> " + escapeHtml(lineup.meta.timetableNote);
      infoBanner.classList.remove("hidden");
    } else {
      infoBanner.classList.add("hidden");
    }

    const state = global.UP19Store.getState();
    const selections = state.selections || {};
    const scheduledArtistSet = global.UP19Store.getScheduledArtistIds();
    const allSlots = global.UP19Timeline.buildSlots(lineup, useDemo);
    const artistSlotsOnly = allSlots.filter(function (s) { return s.kind === "artist"; });
    const conflictsMap = global.UP19Timeline.detectConflicts(allSlots, selections);
    const nowMs = global.UP19Timeline.getNowMs(useDemo);

    // Determinar dia selecionado (prioriza dia atual do festival ou primeiro dia com sets)
    const daysWithSlots = new Set(artistSlotsOnly.map(function (s) { return s.dayId; }));
    if (!timelineDayId || !daysWithSlots.has(timelineDayId)) {
      const todayId = global.UP19Timeline.getTodayFestivalDayId(lineup, useDemo);
      if (todayId && daysWithSlots.has(todayId)) {
        timelineDayId = todayId;
      } else if (artistSlotsOnly.length > 0) {
        timelineDayId = artistSlotsOnly[0].dayId;
      } else {
        timelineDayId = lineup.days[0].id;
      }
    }

    // 1. Pílulas de Dias
    let dayPillsHtml = "";
    for (let i = 0; i < lineup.days.length; i++) {
      const d = lineup.days[i];
      const countForDay = artistSlotsOnly.filter(function (s) {
        if (s.dayId !== d.id) return false;
        if (timelineMyOnly && !selections[s.artistId]) return false;
        return true;
      }).length;
      if (!daysWithSlots.has(d.id) && timelineDayId !== d.id) continue;
      dayPillsHtml +=
        '<button type="button" class="pill ' + (timelineDayId === d.id ? "active" : "") + '" data-tl-day="' + escapeHtml(d.id) + '">' +
        "<span>" + escapeHtml(d.label) + " " + escapeHtml(d.weekday) + "</span>" +
        (countForDay > 0 ? '<span class="pill-count">' + countForDay + "</span>" : "") +
        "</button>";
    }
    const tdPrev = $("timelineDayPills").scrollLeft;
    $("timelineDayPills").innerHTML = dayPillsHtml;
    $("timelineDayPills").scrollLeft = tdPrev;

    // 2. Pílulas de Palcos
    const dayAllSlots = allSlots.filter(function (s) { return s.dayId === timelineDayId; });
    const dayArtistSlots = dayAllSlots.filter(function (s) { return s.kind === "artist"; });
    const stageStats = global.UP19Timeline.getStagesWithSchedule(lineup);

    let stPillsHtml =
      '<button type="button" class="pill ' + (timelineStageId === "all" ? "active" : "") + '" data-tl-stage="all">' +
      "<span>Todos (" + stageStats.ready.length + ")</span>" +
      '<span class="pill-count">' + dayArtistSlots.length + "</span>" +
      "</button>";

    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      const stCount = dayArtistSlots.filter(function (s) {
        if (s.stageId !== st.id) return false;
        if (timelineMyOnly && !selections[s.artistId]) return false;
        return true;
      }).length;
      if (stCount === 0 && timelineStageId !== st.id) continue;
      stPillsHtml +=
        '<button type="button" class="pill ' + (timelineStageId === st.id ? "active" : "") + '" data-tl-stage="' + escapeHtml(st.id) + '">' +
        '<span class="pill-dot" style="background:' + st.color + '"></span>' +
        "<span>" + escapeHtml(st.shortName) + "</span>" +
        '<span class="pill-count">' + stCount + "</span>" +
        "</button>";
    }
    const tsPrev = $("timelineStagePills").scrollLeft;
    $("timelineStagePills").innerHTML = stPillsHtml;
    $("timelineStagePills").scrollLeft = tsPrev;
    syncAllCarousels();

    const myOnlyBtn = $("timelineMyOnlyBtn");
    myOnlyBtn.classList.toggle("active", timelineMyOnly);
    myOnlyBtn.setAttribute("aria-pressed", timelineMyOnly ? "true" : "false");

    // 3. Filtrar slots visíveis (esconde INTERVALO/TBC quando "Só minha grade" está ativo)
    const visibleSlots = dayAllSlots.filter(function (s) {
      if (timelineStageId !== "all" && s.stageId !== timelineStageId) return false;
      if (timelineMyOnly) {
        return s.kind === "artist" && Boolean(selections[s.artistId]);
      }
      return true;
    });

    const visibleArtists = visibleSlots.filter(function (s) { return s.kind === "artist"; });

    // Resumo do dia
    let liveCount = 0;
    let markedInDay = 0;
    let conflictCount = 0;
    for (let i = 0; i < visibleArtists.length; i++) {
      const sl = visibleArtists[i];
      if (!sl.timePending && sl.startMs !== null && nowMs >= sl.startMs && nowMs < sl.endMs) liveCount++;
      if (selections[sl.artistId]) {
        markedInDay++;
        if (conflictsMap[sl.artistId] && conflictsMap[sl.artistId].length > 0) conflictCount++;
      }
    }

    let sumHtml =
      '<span class="summary-chip">🕒 ' + visibleArtists.length + (visibleArtists.length === 1 ? " set" : " sets") + "</span>" +
      '<span class="summary-chip">⭐ ' + markedInDay + (markedInDay === 1 ? " marcado" : " marcados") + "</span>";
    if (liveCount > 0) {
      sumHtml += '<span class="summary-chip" style="border-color:var(--accent);color:var(--accent-text);">🔴 ' + liveCount + " tocando agora</span>";
    }
    if (conflictCount > 0) {
      sumHtml += '<span class="summary-chip" style="background:var(--danger-bg);border-color:var(--danger);color:var(--danger);">⚠️ ' + conflictCount + " com conflito</span>";
    }
    $("timelineSummary").innerHTML = sumHtml;

    // 4. Renderizar trilha cronológica
    const listEl = $("timelineList");
    if (visibleSlots.length === 0) {
      listEl.innerHTML =
        '<div class="empty-state">' +
        "<h3>Nenhum horário para este filtro</h3>" +
        "<p>" + (timelineMyOnly
          ? "Você não tem DJs marcados tocando neste dia/palco. Desative <strong>Só minha grade</strong> para ver todos os sets."
          : "Ainda não há horários cadastrados para este dia e palco.") + "</p>" +
        (timelineMyOnly ? '<button type="button" class="btn btn-secondary" id="clearTlMyOnlyBtn">Ver toda a grade</button>' : "") +
        "</div>";
      const clearBtn = $("clearTlMyOnlyBtn");
      if (clearBtn) {
        clearBtn.addEventListener("click", function () {
          timelineMyOnly = false;
          renderTimelineView();
        });
      }
      return;
    }

    const unifyChrono = timelineStageId !== "all" || timelineMyOnly;

    function buildSlotCardHtml(sl) {
      // Cartões informativos de INTERVALO ou TBC
      if (sl.kind === "break" || sl.kind === "tbc") {
        const cls = sl.kind === "tbc" ? "tl-extra-tbc" : "tl-extra-break";
        const icon = sl.kind === "tbc" ? "❓" : "⏸️";
        return (
          '<div class="tl-extra-card ' + cls + '">' +
          '<span>' + icon + " " + escapeHtml(sl.artistName) + "</span>" +
          '<span class="tl-time-badge">' + escapeHtml(sl.displayRange) + "</span>" +
          "</div>"
        );
      }

      const status = selections[sl.artistId] || "";
      const sym = status ? PRIORITY_SYMBOLS[status] : "+";
      const isLive = !sl.timePending && sl.startMs !== null && nowMs >= sl.startMs && nowMs < sl.endMs;
      const isPast = !sl.timePending && sl.endMs !== null && nowMs >= sl.endMs;
      const progressPct = isLive
        ? Math.max(4, Math.min(100, Math.round(((nowMs - sl.startMs) / (sl.endMs - sl.startMs)) * 100)))
        : 0;
      const conflicts = status ? (conflictsMap[sl.artistId] || []) : [];
      const inRoute = scheduledArtistSet.has(sl.artistId);

      let card = '<article class="tl-card ' + (isLive ? "is-live" : "") + (isPast ? " is-past" : "") + '" ' +
        'style="--slot-color:' + sl.stageColor + '" ' +
        (status ? 'data-status="' + status + '"' : "") +
        (isLive ? ' data-live-slot="true"' : "") + ">";

      card += '<div class="tl-top">';
      card += '<button type="button" class="tl-clickable" data-tl-toggle-artist="' + escapeHtml(sl.artistId) + '">';
      card += '<div class="tl-time-line">';
      card += sl.timePending
        ? '<span class="tl-time-badge is-pending">📅 Horário a definir</span>'
        : '<span class="tl-time-badge">' + escapeHtml(sl.displayRange) + "</span>";
      if (sl.isContinuation) {
        card += '<span class="tl-cont-badge">cont. de ' + escapeHtml(sl.continuationFrom) + "</span>";
      } else if (sl.crossesMidnight) {
        card += '<span class="tl-cont-badge">vira a noite</span>';
      }
      if (unifyChrono) {
        card += '<span class="tl-stage-pill"><span class="pill-dot" style="background:' + sl.stageColor + '"></span>' + escapeHtml(sl.stageShort) + "</span>";
      }
      if (isLive) {
        card += '<span class="tl-live-badge"><span class="tl-live-dot"></span>TOCANDO AGORA</span>';
      }
      card += "</div>";
      card += '<h3 class="tl-artist-name">' + escapeHtml(sl.artistName) + "</h3>";
      card += "</button>";

      card += '<div class="tl-right-actions">';
      card +=
        '<button type="button" class="tl-route-btn ' + (inRoute ? "in-route" : "") + '" ' +
        'data-tl-send-route="' + escapeHtml(sl.artistId) + '" ' +
        'data-tl-day="' + escapeHtml(sl.dayId) + '" ' +
        'data-tl-stage="' + escapeHtml(sl.stageId) + '" ' +
        'data-tl-time="' + escapeHtml(sl.startTime) + '" ' +
        'data-tl-period="' + escapeHtml(sl.period) + '" ' +
        'title="Adicionar este set ao Meu Roteiro">' +
        (inRoute ? "✓ Roteiro" : "+ Roteiro") +
        "</button>";
      card +=
        '<button type="button" class="tl-status-btn" data-tl-toggle-artist="' + escapeHtml(sl.artistId) + '" ' +
        'aria-label="Marcar ou alternar prioridade de ' + escapeHtml(sl.artistName) + '">' +
        sym +
        "</button>";
      card += "</div>";
      card += "</div>";

      if (isLive) {
        card += '<div class="tl-progress-bar" aria-label="Progresso do set"><div class="tl-progress-fill" style="width:' + progressPct + '%"></div></div>';
      }

      if (conflicts.length > 0) {
        const names = conflicts.map(function (c) {
          return c.artistName + " (" + c.stageShort + " • " + c.startTime + ")";
        }).join(", ");
        card += '<div class="tl-conflict-box">⚠️ Conflito de horário com: ' + escapeHtml(names) + "</div>";
      }

      card += "</article>";
      return card;
    }

    let outHtml = "";
    if (unifyChrono) {
      outHtml += '<div class="timeline-track">';
      for (let i = 0; i < visibleSlots.length; i++) {
        outHtml += buildSlotCardHtml(visibleSlots[i]);
      }
      outHtml += "</div>";
    } else {
      for (let s = 0; s < lineup.stages.length; s++) {
        const st = lineup.stages[s];
        const stSlots = visibleSlots.filter(function (sl) { return sl.stageId === st.id; });
        if (stSlots.length === 0) continue;
        const stArtistCount = stSlots.filter(function (sl) { return sl.kind === "artist"; }).length;

        outHtml += '<div class="timeline-stage-group" style="--stage-color:' + st.color + '">';
        outHtml += '<div class="stage-header">';
        outHtml += '<div><h3 class="stage-title">' + escapeHtml(st.name) + '</h3><p class="stage-meta">' + escapeHtml(st.vibe) + "</p></div>";
        outHtml += '<span class="stage-badge">' + stArtistCount + (stArtistCount === 1 ? " set" : " sets") + "</span>";
        outHtml += "</div>";
        outHtml += '<div class="timeline-track">';
        for (let k = 0; k < stSlots.length; k++) {
          outHtml += buildSlotCardHtml(stSlots[k]);
        }
        outHtml += "</div>";
        outHtml += "</div>";
      }
    }

    if (!useDemo && stageStats.pending.length > 0) {
      const pendingNames = stageStats.pending.map(function (s) { return s.name; }).join(" • ");
      outHtml +=
        '<div class="timeline-pending-footer">' +
        "⏳ <strong>Aguardando horários oficiais:</strong> " + escapeHtml(pendingNames) +
        "</div>";
    }

    listEl.innerHTML = outHtml;
  }

  function jumpToLiveNow() {
    if (!lineup || !global.UP19Timeline) return;
    const realReady = global.UP19Timeline.hasRealTimetable(lineup);
    const useDemo = !realReady && timelineDemoMode;
    const todayId = global.UP19Timeline.getTodayFestivalDayId(lineup, useDemo);

    if (!todayId) {
      showToast("O festival acontece de 27/12/2026 a 04/01/2027!");
      return;
    }

    timelineDayId = todayId;
    timelineStageId = "all";
    timelineMyOnly = false;
    renderTimelineView();

    const liveEl = document.querySelector('[data-live-slot="true"]');
    if (liveEl) {
      liveEl.scrollIntoView({ behavior: "smooth", block: "center" });
      showToast(useDemo ? "Mostrando sets ao vivo na prévia (31/12 • 23:15)" : "Mostrando quem está tocando agora!");
    } else {
      showToast("Nenhum set tocando exatamente agora neste dia.");
    }
  }

  function switchTab(tab) {
    activeTab = tab;
    $("viewStages").classList.toggle("hidden", tab !== "stages");
    $("viewTimeline").classList.toggle("hidden", tab !== "timeline");
    $("viewSelection").classList.toggle("hidden", tab !== "selection");
    $("viewSchedule").classList.toggle("hidden", tab !== "schedule");

    document.querySelectorAll("[data-tab]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-tab") === tab);
    });

    if (tab === "timeline") renderTimelineView();
    if (tab === "selection") renderSelectionView();
    if (tab === "schedule") renderScheduleView();
    syncAllCarousels();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderAll() {
    updateCounters();
    renderStagePills();
    syncStatFilterUI();
    renderStagesView();
    if (activeTab === "timeline") renderTimelineView();
    if (activeTab === "selection") renderSelectionView();
    if (activeTab === "schedule") renderScheduleView();
  }

  // ---------------- MODAL EXPORTAR PNG (TODOS EM 1 ARQUIVO | POR DIA | POR PALCO | POR PRIORIDADE) ----------------
  function normalizeCardMode(mode) {
    if (mode === "stage" || mode === "byStage" || mode === "byPriority" || mode === "daily") {
      return mode;
    }
    return "daily";
  }

  function buildDeckForMode(mode, state) {
    if (!lineup) return [];
    if (mode === "byStage") return global.UP19Share.buildStageCardsDeck(lineup, state);
    if (mode === "byPriority") return global.UP19Share.buildPriorityCardsDeck(lineup, state);
    if (mode === "daily") return global.UP19Share.buildDailyCardsDeck(lineup, state);
    return [];
  }

  function generateCardForMode(mode, state, activeCard, idx, total) {
    if (mode === "byStage") {
      return global.UP19Share.generateSingleStageCardCanvas(state, activeCard, idx, total);
    }
    if (mode === "byPriority") {
      return global.UP19Share.generateSinglePriorityCardCanvas(state, activeCard, idx, total);
    }
    if (mode === "daily") {
      return global.UP19Share.generateSingleDayCardCanvas(lineup, state, activeCard, idx, total);
    }
    return global.UP19Share.generateCardCanvas(lineup, state);
  }

  function renderShareDayPills() {
    if (!lineup) return;
    const state = global.UP19Store.getState();
    const mode = normalizeCardMode(state.cardMode);
    const isMulti = mode !== "stage";
    const wrap = $("shareDayFilterWrap");
    const container = $("shareDayPills");
    const counter = $("shareDeckCounter");
    const heading = $("shareDeckHeading");

    wrap.classList.toggle("hidden", !isMulti);
    if (!isMulti) return;

    const headings = {
      daily: "Arquivos gerados (1 PNG por dia)",
      byStage: "Arquivos gerados (1 PNG por palco)",
      byPriority: "Arquivos gerados (1 PNG por prioridade)"
    };
    if (heading) heading.textContent = headings[mode] || "Arquivos gerados";

    dailyDeck = buildDeckForMode(mode, state);
    if (activeDailyIndex >= dailyDeck.length) activeDailyIndex = 0;
    if (activeDailyIndex < 0) activeDailyIndex = 0;

    if (counter) {
      counter.textContent = dailyDeck.length + (dailyDeck.length === 1 ? " arquivo" : " arquivos");
    }

    let html = "";
    for (let i = 0; i < dailyDeck.length; i++) {
      const card = dailyDeck[i];
      html +=
        '<button type="button" class="pill ' + (i === activeDailyIndex ? "active" : "") + '" data-share-deck-idx="' + i + '">' +
        "<span>" + escapeHtml(card.pillLabel) + "</span>" +
        '<span class="pill-count">' + card.count + "</span>" +
        "</button>";
    }
    container.innerHTML = html;
    syncAllCarousels();
  }

  function updateShareActionButtons(mode, activeCard) {
    const isMulti = mode !== "stage" && dailyDeck.length > 1;
    const batchRow = $("shareBatchRow");
    const singleBtn = $("downloadPngBtn");
    const deckNav = $("shareDeckNav");
    const useIosLabel = isIOSDevice();

    batchRow.classList.toggle("hidden", !isMulti);
    singleBtn.classList.toggle("hidden", isMulti);
    deckNav.classList.toggle("hidden", !isMulti);

    if (isMulti) {
      const total = dailyDeck.length;
      $("downloadAllPngBtn").textContent = useIosLabel
        ? ("📲 Salvar Todos (" + total + " PNGs)")
        : ("⬇️ Baixar Todos (" + total + " PNGs)");
      $("downloadSingleDayBtn").textContent = useIosLabel
        ? ("📲 Só " + (activeCard ? activeCard.dayLabel : "este"))
        : ("⬇️ Só " + (activeCard ? activeCard.dayLabel : "este"));
      $("deckFilenameLabel").textContent = (activeDailyIndex + 1) + "/" + total + " • " + (activeCard ? activeCard.filename : "");
      $("deckPrevBtn").disabled = activeDailyIndex <= 0;
      $("deckNextBtn").disabled = activeDailyIndex >= total - 1;
    } else if (mode !== "stage" && activeCard) {
      singleBtn.textContent = (useIosLabel ? "📲 Salvar " : "⬇️ Baixar ") + activeCard.dayLabel + " (PNG)";
    } else {
      singleBtn.textContent = useIosLabel ? "📲 Salvar Arquivo PNG" : "⬇️ Baixar Arquivo PNG";
    }
  }

  async function refreshSharePreview() {
    if (!lineup) return;
    const seq = ++sharePreviewSeq;
    const state = global.UP19Store.getState();
    const mode = normalizeCardMode(state.cardMode);

    let result = null;
    let activeCard = null;

    if (mode !== "stage") {
      dailyDeck = buildDeckForMode(mode, state);
      if (activeDailyIndex >= dailyDeck.length) activeDailyIndex = 0;
      activeCard = dailyDeck[activeDailyIndex] || null;
      result = generateCardForMode(mode, state, activeCard, activeDailyIndex, dailyDeck.length);
      currentShareFilename = result.filename || "up19-export.png";
    } else {
      result = global.UP19Share.generateCardCanvas(lineup, state);
      currentShareFilename = "up19-lineup-completo.png";
    }

    updateShareActionButtons(mode, activeCard);

    try {
      const blob = await canvasToBlobAsync(result.canvas);
      if (seq !== sharePreviewSeq) return;

      if (currentShareBlobUrl) {
        URL.revokeObjectURL(currentShareBlobUrl);
      }
      currentShareBlob = blob;
      currentShareBlobUrl = URL.createObjectURL(blob);

      const imgEl = $("sharePreviewImg");
      const infoEl = $("sharePreviewInfo");
      imgEl.src = currentShareBlobUrl;
      imgEl.alt = activeCard
        ? ("Card " + activeCard.pillLabel + " — Universo Paralello #19")
        : "Card completo — Universo Paralello #19";

      const dims = result.ratio === "9:16" ? "1080×1920" : "1080×1350";
      infoEl.textContent = currentShareFilename + " • " + dims + " • Segure na imagem para salvar";
    } catch (err) {
      console.error("Erro ao gerar prévia PNG:", err);
      showToast("Não foi possível gerar a prévia PNG.");
    }
  }

  function openShareModal() {
    const state = global.UP19Store.getState();
    $("userNameInput").value = state.userName || "";

    const activeMode = normalizeCardMode(state.cardMode);
    document.querySelectorAll("[data-card-mode]").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-card-mode") === activeMode);
    });

    $("inAppBrowserAlert").classList.toggle("hidden", !isInAppBrowser());

    renderShareDayPills();
    refreshSharePreview();
    $("shareModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeShareModal() {
    $("shareModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 4000);
  }

  async function handleDownloadAllDaily() {
    const state = global.UP19Store.getState();
    const mode = normalizeCardMode(state.cardMode);
    if (!dailyDeck || dailyDeck.length === 0) {
      showToast("Nenhuma atração encontrada para exportar neste formato.");
      return;
    }

    const total = dailyDeck.length;

    if (isIOSDevice()) {
      try {
        showToast("Preparando " + total + " imagens para salvar...");
        const files = [];
        for (let i = 0; i < total; i++) {
          const card = dailyDeck[i];
          const res = generateCardForMode(mode, state, card, i, total);
          const blob = await canvasToBlobAsync(res.canvas);
          files.push(new File([blob], card.filename, { type: "image/png" }));
        }
        if (canShareFiles(files)) {
          await navigator.share({
            files: files,
            title: "Meu Roteiro • Universo Paralello #19"
          });
          showToast("Imagens prontas! Toque em Salvar em Fotos.");
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
        console.warn("Web Share em lote indisponível no iOS:", err);
      }
      showToast("Toque em cada item acima e segure o dedo na imagem para Salvar em Fotos!");
      return;
    }

    if (isInAppBrowser()) {
      showToast("No Instagram/WhatsApp, toque em cada item e segure o dedo na imagem para salvar!");
      return;
    }

    for (let i = 0; i < total; i++) {
      const card = dailyDeck[i];
      const res = generateCardForMode(mode, state, card, i, total);
      const blob = await canvasToBlobAsync(res.canvas);
      showToast("Baixando " + (i + 1) + "/" + total + ": " + card.filename);
      triggerBlobDownload(blob, card.filename);
      if (i < total - 1) {
        await new Promise(function (resolve) { setTimeout(resolve, 340); });
      }
    }
    showToast(total + " arquivos PNG baixados!");
  }

  async function handleDownloadImage() {
    if (!currentShareBlob) return;

    // No iOS, abre o menu nativo (Salvar Imagem direto em Fotos) via Web Share com File
    if (isIOSDevice()) {
      try {
        const file = new File([currentShareBlob], currentShareFilename, { type: "image/png" });
        if (canShareFiles([file])) {
          await navigator.share({
            files: [file],
            title: "Universo Paralello #19"
          });
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
        console.warn("Web Share indisponível no iOS:", err);
      }
      showToast("Segure o dedo na imagem acima e toque em Salvar em Fotos!");
      return;
    }

    if (isInAppBrowser()) {
      showToast("Segure o dedo na imagem acima e toque em Salvar!");
      return;
    }
    triggerBlobDownload(currentShareBlob, currentShareFilename);
    showToast("Salvo: " + currentShareFilename);
  }

  // ---------------- CONFIRM CLEAR SELECTION MODAL ----------------
  function openClearModal() {
    $("clearModal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeClearModal() {
    $("clearModal").classList.add("hidden");
    document.body.style.overflow = "";
  }

  // ---------------- CARROSSÉIS DESLIZÁVEIS (MOUSE DRAG + WHEEL + SETAS) ----------------
  function syncCarousel(wrap) {
    if (!wrap) return;
    const row = wrap.querySelector(".scroll-row");
    const prevBtn = wrap.querySelector("[data-carousel-prev]");
    const nextBtn = wrap.querySelector("[data-carousel-next]");
    if (!row) return;

    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    const canLeft = row.scrollLeft > 4;
    const canRight = maxScroll > 4 && row.scrollLeft < maxScroll - 4;

    wrap.classList.toggle("can-scroll-left", canLeft);
    wrap.classList.toggle("can-scroll-right", canRight);
    if (prevBtn) prevBtn.classList.toggle("hidden", !canLeft);
    if (nextBtn) nextBtn.classList.toggle("hidden", !canRight);
  }

  function syncAllCarousels() {
    window.requestAnimationFrame(function () {
      document.querySelectorAll("[data-carousel]").forEach(syncCarousel);
    });
  }

  function initCarousels() {
    document.querySelectorAll("[data-carousel]").forEach(function (wrap) {
      const row = wrap.querySelector(".scroll-row");
      const prevBtn = wrap.querySelector("[data-carousel-prev]");
      const nextBtn = wrap.querySelector("[data-carousel-next]");
      if (!row) return;

      // Sincronizar setas e fade ao rolar
      row.addEventListener("scroll", function () { syncCarousel(wrap); }, { passive: true });

      // Botões de seta (desktop)
      if (prevBtn) {
        prevBtn.addEventListener("click", function () {
          row.scrollBy({ left: -Math.max(180, Math.round(row.clientWidth * 0.6)), behavior: "smooth" });
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener("click", function () {
          row.scrollBy({ left: Math.max(180, Math.round(row.clientWidth * 0.6)), behavior: "smooth" });
        });
      }

      // Rodinha do mouse converte scroll vertical em deslize horizontal sobre os nomes
      row.addEventListener("wheel", function (e) {
        if (row.scrollWidth <= row.clientWidth + 2) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          row.scrollLeft += e.deltaY;
          syncCarousel(wrap);
        }
      }, { passive: false });

      // Arrastar com o mouse (drag-to-scroll) sem disparar clique acidental
      let isDown = false;
      let didDrag = false;
      let startX = 0;
      let startLeft = 0;

      row.addEventListener("mousedown", function (e) {
        if (e.button !== 0 || row.scrollWidth <= row.clientWidth + 2) return;
        isDown = true;
        didDrag = false;
        startX = e.pageX;
        startLeft = row.scrollLeft;
      });

      window.addEventListener("mousemove", function (e) {
        if (!isDown) return;
        const delta = e.pageX - startX;
        if (!didDrag && Math.abs(delta) > 6) {
          didDrag = true;
          row.classList.add("is-dragging");
        }
        if (didDrag) {
          e.preventDefault();
          row.scrollLeft = startLeft - delta;
          syncCarousel(wrap);
        }
      });

      window.addEventListener("mouseup", function () {
        if (!isDown) return;
        isDown = false;
        if (didDrag) {
          row.classList.remove("is-dragging");
          // Bloqueia apenas o clique imediatamente gerado ao soltar o arraste
          const suppressClick = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
          };
          row.addEventListener("click", suppressClick, { capture: true, once: true });
          setTimeout(function () {
            row.removeEventListener("click", suppressClick, { capture: true });
          }, 80);
          didDrag = false;
        }
      });
    });

    window.addEventListener("resize", syncAllCarousels, { passive: true });
  }

  // ---------------- PWA & OFFLINE STATUS ----------------
  function updateNetworkBanner() {
    const banner = $("networkBanner");
    if (!banner) return;
    if (!navigator.onLine) {
      banner.textContent = "📡 Modo Offline ativo — sua lista continua salva e funcionando em Pratigi!";
      banner.className = "status-banner offline-ready";
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  function initPWA() {
    if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
      navigator.serviceWorker.register("./sw.js").catch(function (err) {
        console.warn("SW registration skipped:", err);
      });
    }

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      const installBtn = $("installAppBtn");
      if (installBtn) installBtn.classList.remove("hidden");
    });

    const installBtn = $("installAppBtn");
    if (installBtn) {
      installBtn.addEventListener("click", async function () {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === "accepted") {
          showToast("App instalado na tela inicial!");
        }
        deferredInstallPrompt = null;
        installBtn.classList.add("hidden");
      });
    }

    window.addEventListener("online", updateNetworkBanner);
    window.addEventListener("offline", updateNetworkBanner);
    updateNetworkBanner();
  }

  // ---------------- EVENT BINDINGS ----------------
  function bindEvents() {
    // Theme toggle
    $("themeToggleBtn").addEventListener("click", function () {
      const next = global.UP19Store.toggleTheme();
      applyTheme(next);
      showToast(next === "sunlight" ? "Modo Sol na Praia (Alto Contraste)" : "Modo Noite OLED ativado");
    });

    // Tab navigation
    document.querySelectorAll("[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    // Share triggers
    document.querySelectorAll("[data-open-share]").forEach(function (btn) {
      btn.addEventListener("click", openShareModal);
    });

    // Stage pills (clicar novamente no palco ativo volta para "Todos (8)" + centraliza pílula)
    $("stagePills").addEventListener("click", function (e) {
      const pill = e.target.closest("[data-stage]");
      if (!pill) return;
      const clickedId = pill.getAttribute("data-stage");
      if (clickedId !== "all" && activeStageId === clickedId) {
        activeStageId = "all";
      } else {
        activeStageId = clickedId;
      }
      renderStagePills();
      renderStagesView();
      const updated = $("stagePills").querySelector('[data-stage="' + activeStageId + '"]');
      if (updated && updated.scrollIntoView) {
        updated.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });

    // Stat cards clicáveis (filtro direto por prioridade em Palcos e Minha Seleção)
    document.querySelectorAll("[data-stat-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const targetFilter = btn.getAttribute("data-stat-filter");
        const isFilterableTab = activeTab === "stages" || activeTab === "selection";
        if (activeTab === "selection" && targetFilter === "selected") {
          priorityFilter = "all";
        } else if (priorityFilter === targetFilter && isFilterableTab) {
          priorityFilter = "all";
        } else {
          priorityFilter = targetFilter;
          if (!isFilterableTab) {
            switchTab("stages");
          }
        }
        syncStatFilterUI();
        if (activeTab === "selection") {
          renderSelectionView();
        } else {
          renderStagesView();
        }
      });
    });

    $("selectionFilterChip").addEventListener("click", function () {
      priorityFilter = "all";
      syncStatFilterUI();
      renderSelectionView();
    });

    $("toggleSelectionCollapseAllBtn").addEventListener("click", function () {
      if (!lineup) return;
      const state = global.UP19Store.getState();
      const allGroups = global.UP19Share.collectSelectedGroups(lineup, state.selections);
      const hasPriorityFilter = priorityFilter === "must" || priorityFilter === "want" || priorityFilter === "maybe";
      const visibleIds = [];
      for (let i = 0; i < allGroups.length; i++) {
        const g = allGroups[i];
        const items = hasPriorityFilter
          ? g.items.filter(function (it) { return it.status === priorityFilter; })
          : g.items;
        if (items.length > 0) {
          const stObj = lineup.stages.find(function (s) { return s.name === g.name; });
          visibleIds.push(stObj ? stObj.id : g.name);
        }
      }
      const allCollapsed = visibleIds.every(function (id) { return collapsedSelectionStages.has(id); });
      if (allCollapsed) {
        visibleIds.forEach(function (id) { collapsedSelectionStages.delete(id); });
      } else {
        visibleIds.forEach(function (id) { collapsedSelectionStages.add(id); });
      }
      renderSelectionView();
    });

    $("activeFilterChip").addEventListener("click", function () {
      priorityFilter = "all";
      syncStatFilterUI();
      renderStagesView();
    });

    document.querySelectorAll("[data-stage-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const mode = btn.getAttribute("data-stage-sort");
        global.UP19Store.setStageSortMode(mode);
        syncStatFilterUI();
        renderStagesView();
        showToast(mode === "time" ? "Ordenado por dia e horário!" : "Ordenado de A a Z!");
      });
    });

    $("toggleCollapseAllBtn").addEventListener("click", function () {
      if (!lineup) return;
      const allIds = lineup.stages.map(function (s) { return s.id; });
      const allCollapsed = allIds.every(function (id) { return collapsedStages.has(id); });
      if (allCollapsed) {
        collapsedStages.clear();
      } else {
        allIds.forEach(function (id) { collapsedStages.add(id); });
      }
      renderStagesView();
    });

    $("undatedDrawer").addEventListener("click", function (e) {
      if (!e.target.closest("#toggleUndatedDrawerBtn")) return;
      undatedDrawerOpen = !undatedDrawerOpen;
      renderScheduleView();
    });

    $("openAutoGenBtn").addEventListener("click", openAutoGenModal);
    $("closeAutoGenBtn").addEventListener("click", closeAutoGenModal);
    $("cancelAutoGenBtn").addEventListener("click", closeAutoGenModal);
    $("confirmAutoGenBtn").addEventListener("click", handleConfirmAutoGen);
    $("autoItineraryModal").addEventListener("click", function (e) {
      if (e.target === $("autoItineraryModal")) closeAutoGenModal();
    });
    ["optIncludeBreaks", "optSuggestUndated", "optKeepManual"].forEach(function (id) {
      $(id).addEventListener("change", refreshAutoGenPreview);
    });

    document.querySelectorAll("[data-card-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const mode = normalizeCardMode(btn.getAttribute("data-card-mode"));
        activeDailyIndex = 0;
        global.UP19Store.setCardMode(mode);
        document.querySelectorAll("[data-card-mode]").forEach(function (b) {
          b.classList.toggle("active", b.getAttribute("data-card-mode") === mode);
        });
        renderShareDayPills();
        refreshSharePreview();
      });
    });

    $("shareDayPills").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-share-deck-idx]");
      if (!btn) return;
      activeDailyIndex = parseInt(btn.getAttribute("data-share-deck-idx"), 10) || 0;
      renderShareDayPills();
      refreshSharePreview();
      const activePill = $("shareDayPills").querySelector('[data-share-deck-idx="' + activeDailyIndex + '"]');
      if (activePill && activePill.scrollIntoView) {
        activePill.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });

    $("deckPrevBtn").addEventListener("click", function () {
      if (activeDailyIndex > 0) {
        activeDailyIndex--;
        renderShareDayPills();
        refreshSharePreview();
      }
    });

    $("deckNextBtn").addEventListener("click", function () {
      if (activeDailyIndex < dailyDeck.length - 1) {
        activeDailyIndex++;
        renderShareDayPills();
        refreshSharePreview();
      }
    });

    $("downloadAllPngBtn").addEventListener("click", handleDownloadAllDaily);
    $("downloadSingleDayBtn").addEventListener("click", handleDownloadImage);

    // Search input
    const searchInput = $("searchInput");
    const searchClear = $("searchClearBtn");
    searchInput.addEventListener("input", function () {
      searchQuery = searchInput.value;
      searchClear.classList.toggle("hidden", !searchQuery);
      renderStagesView();
    });
    searchClear.addEventListener("click", function () {
      searchQuery = "";
      searchInput.value = "";
      searchClear.classList.add("hidden");
      renderStagesView();
      searchInput.focus();
    });

    // Artist selection
    function handleArtistClick(e) {
      const btn = e.target.closest("[data-artist-id]");
      if (!btn) return;
      const id = btn.getAttribute("data-artist-id");
      const nextStatus = global.UP19Store.cycleArtist(id);
      if (nextStatus) {
        btn.setAttribute("data-status", nextStatus);
        btn.setAttribute("aria-pressed", "true");
      } else {
        btn.removeAttribute("data-status");
        btn.setAttribute("aria-pressed", "false");
      }
      renderAll();
    }
    $("stagesList").addEventListener("click", function (e) {
      const collapseBtn = e.target.closest("[data-toggle-stage-collapse]");
      if (collapseBtn) {
        if (activeStageId !== "all") return;
        const stId = collapseBtn.getAttribute("data-toggle-stage-collapse");
        if (collapsedStages.has(stId)) collapsedStages.delete(stId);
        else collapsedStages.add(stId);
        renderStagesView();
        return;
      }
      handleArtistClick(e);
    });
    $("selectionList").addEventListener("click", function (e) {
      const collapseBtn = e.target.closest("[data-toggle-selection-collapse]");
      if (collapseBtn) {
        const stId = collapseBtn.getAttribute("data-toggle-selection-collapse");
        if (collapsedSelectionStages.has(stId)) collapsedSelectionStages.delete(stId);
        else collapsedSelectionStages.add(stId);
        renderSelectionView();
        return;
      }
      handleArtistClick(e);
    });

    // Roteiro: Toggle dias ativos (27/12 a 04/01)
    $("dayToggleRow").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-toggle-day]");
      if (!btn || !lineup) return;
      const dayId = btn.getAttribute("data-toggle-day");
      const allIds = lineup.days.map(function (d) { return d.id; });
      const ok = global.UP19Store.toggleDay(dayId, allIds);
      if (!ok) {
        showToast("Mantenha pelo menos 1 dia ativo no roteiro.");
        return;
      }
      renderScheduleView();
    });

    $("selectAllDaysBtn").addEventListener("click", function () {
      if (!lineup) return;
      global.UP19Store.selectAllDays(lineup.days.map(function (d) { return d.id; }));
      renderScheduleView();
      showToast("Todos os 9 dias exibidos!");
    });

    // Roteiro: Adicionar / Editar / Excluir bloco
    $("scheduleList").addEventListener("click", function (e) {
      const addBtn = e.target.closest("[data-add-block]");
      if (addBtn) {
        openBlockModal(addBtn.getAttribute("data-add-block"), null);
        return;
      }
      const editBtn = e.target.closest("[data-edit-block]");
      if (editBtn) {
        openBlockModal(editBtn.getAttribute("data-day-id"), editBtn.getAttribute("data-edit-block"));
        return;
      }
      const delBtn = e.target.closest("[data-delete-block]");
      if (delBtn) {
        global.UP19Store.deleteBlock(delBtn.getAttribute("data-day-id"), delBtn.getAttribute("data-delete-block"));
        renderScheduleView();
        showToast("Bloco removido.");
      }
    });

    // Block Editor Modal events
    $("periodChoices").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-pick-period]");
      if (!btn) return;
      editingBlock.period = btn.getAttribute("data-pick-period");
      renderBlockModalChoices();
    });

    function handleTargetPick(e) {
      const btn = e.target.closest("[data-pick-target]");
      if (!btn) return;
      editingBlock.targetType = btn.getAttribute("data-pick-target");
      editingBlock.targetId = btn.getAttribute("data-target-id");
      editingBlock.showAllSelectedArtists = false;
      renderBlockModalChoices();
    }
    $("stageTargetChoices").addEventListener("click", handleTargetPick);
    $("activityTargetChoices").addEventListener("click", handleTargetPick);

    $("toggleAllArtistsPickerBtn").addEventListener("click", function () {
      editingBlock.showAllSelectedArtists = !editingBlock.showAllSelectedArtists;
      renderBlockArtistPicker();
    });

    $("blockArtistPicker").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-toggle-block-artist]");
      if (!btn) return;
      const aid = btn.getAttribute("data-toggle-block-artist");
      const idx = editingBlock.artistIds.indexOf(aid);
      if (idx !== -1) {
        editingBlock.artistIds.splice(idx, 1);
      } else {
        editingBlock.artistIds.push(aid);
      }
      renderBlockArtistPicker();
    });

    $("saveBlockBtn").addEventListener("click", handleSaveBlock);
    $("cancelBlockBtn").addEventListener("click", closeBlockModal);
    $("closeBlockModalBtn").addEventListener("click", closeBlockModal);
    $("blockModal").addEventListener("click", function (e) {
      if (e.target === $("blockModal")) closeBlockModal();
    });

    // Clear Itinerary Modal
    $("clearItineraryBtn").addEventListener("click", openClearItineraryModal);
    $("cancelClearItineraryBtn").addEventListener("click", closeClearItineraryModal);
    $("closeClearItineraryBtn").addEventListener("click", closeClearItineraryModal);
    $("confirmClearItineraryBtn").addEventListener("click", function () {
      global.UP19Store.clearItinerary();
      closeClearItineraryModal();
      renderScheduleView();
      showToast("Roteiro limpo!");
    });
    $("clearItineraryModal").addEventListener("click", function (e) {
      if (e.target === $("clearItineraryModal")) closeClearItineraryModal();
    });

    // Clear Selection Modal
    $("clearSelectionBtn").addEventListener("click", openClearModal);
    $("cancelClearBtn").addEventListener("click", closeClearModal);
    $("closeClearModalBtn").addEventListener("click", closeClearModal);
    $("confirmClearBtn").addEventListener("click", function () {
      global.UP19Store.clearSelections();
      closeClearModal();
      renderAll();
      showToast("Seleção limpa!");
    });
    $("clearModal").addEventListener("click", function (e) {
      if (e.target === $("clearModal")) closeClearModal();
    });

    // Share Modal
    $("closeShareModalBtn").addEventListener("click", closeShareModal);
    $("shareModal").addEventListener("click", function (e) {
      if (e.target === $("shareModal")) closeShareModal();
    });

    let nameTimer = null;
    $("userNameInput").addEventListener("input", function (e) {
      global.UP19Store.setUserName(e.target.value);
      clearTimeout(nameTimer);
      nameTimer = setTimeout(refreshSharePreview, 180);
    });

    $("downloadPngBtn").addEventListener("click", handleDownloadImage);

    // Timeline events
    $("exitTimelineDemoBtn").addEventListener("click", function () {
      timelineDemoMode = false;
      timelineMyOnly = false;
      renderTimelineView();
      showToast("Modo prévia encerrado.");
    });

    $("timelineDayPills").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-tl-day]");
      if (!btn) return;
      timelineDayId = btn.getAttribute("data-tl-day");
      renderTimelineView();
    });

    $("timelineStagePills").addEventListener("click", function (e) {
      const btn = e.target.closest("[data-tl-stage]");
      if (!btn) return;
      const clicked = btn.getAttribute("data-tl-stage");
      timelineStageId = (clicked !== "all" && timelineStageId === clicked) ? "all" : clicked;
      renderTimelineView();
      const updated = $("timelineStagePills").querySelector('[data-tl-stage="' + timelineStageId + '"]');
      if (updated && updated.scrollIntoView) {
        updated.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    });

    $("timelineMyOnlyBtn").addEventListener("click", function () {
      timelineMyOnly = !timelineMyOnly;
      renderTimelineView();
    });

    $("timelineNowBtn").addEventListener("click", jumpToLiveNow);

    $("timelineList").addEventListener("click", function (e) {
      const routeBtn = e.target.closest("[data-tl-send-route]");
      if (routeBtn) {
        const artistId = routeBtn.getAttribute("data-tl-send-route");
        const dayId = routeBtn.getAttribute("data-tl-day");
        const stageId = routeBtn.getAttribute("data-tl-stage");
        const time = routeBtn.getAttribute("data-tl-time");
        const period = routeBtn.getAttribute("data-tl-period");

        // Garante que o artista também esteja marcado na seleção se ainda não estiver
        if (!global.UP19Store.getState().selections[artistId]) {
          global.UP19Store.setArtistStatus(artistId, "want");
        }
        // Garante que o dia esteja ativo no roteiro
        const state = global.UP19Store.getState();
        if (state.activeDays.indexOf(dayId) === -1 && lineup) {
          global.UP19Store.toggleDay(dayId, lineup.days.map(function (d) { return d.id; }));
        }
        global.UP19Store.saveBlock(dayId, {
          period: period,
          time: time,
          targetType: "stage",
          targetId: stageId,
          artistIds: [artistId],
          note: ""
        });
        renderAll();
        showToast("Set adicionado ao seu Roteiro!");
        return;
      }

      const toggleBtn = e.target.closest("[data-tl-toggle-artist]");
      if (toggleBtn) {
        const artistId = toggleBtn.getAttribute("data-tl-toggle-artist");
        global.UP19Store.cycleArtist(artistId);
        renderAll();
      }
    });

    // Atualiza indicador "Tocando Agora" a cada 60s enquanto a aba Timeline estiver aberta
    clearInterval(timelineTickTimer);
    timelineTickTimer = setInterval(function () {
      if (activeTab === "timeline") renderTimelineView();
    }, 60000);

    // Back-to-top
    const topBtn = $("scrollTopBtn");
    window.addEventListener("scroll", function () {
      topBtn.classList.toggle("visible", window.scrollY > 360);
    }, { passive: true });
    topBtn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Escape closes modals
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeShareModal();
        closeClearModal();
        closeBlockModal();
        closeClearItineraryModal();
        closeAutoGenModal();
      }
    });
  }

  async function init() {
    applyTheme(global.UP19Store.getState().theme);
    const verEl = $("appVersionBadge");
    if (verEl) verEl.textContent = "UP Planner Ed. 19 - V: " + APP_VERSION;
    bindEvents();
    initCarousels();
    initPWA();

    try {
      lineup = await loadLineupData();
      buildIndexes(lineup);
      renderAll();
      renderScheduleView();
    } catch (err) {
      $("stagesList").innerHTML =
        '<div class="empty-state">' +
        "<h3>Erro ao carregar o line-up</h3>" +
        "<p>Verifique se o arquivo <code>data/lineup.json</code> está disponível e recarregue a página.</p>" +
        "</div>";
      console.error(err);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
