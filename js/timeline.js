/**
 * Módulo de Timeline por Palco — Universo Paralello #19 (v1.5.1).
 * - Lê automaticamente day/startTime/endTime e scheduleExtras (INTERVALO/TBC) de data/lineup.json.
 * - Suporta atrações com data confirmada e horário ainda a definir (day preenchido, startTime null).
 * - Suporta "24:00", formatos "YYYY-MM-DD" ou "DD/MM" e sets que atravessam a meia-noite.
 * - Detecta conflitos de horário entre palcos para atrações marcadas com horário definido.
 * - Destaca "Tocando Agora" 100% offline usando o relógio do dispositivo.
 */
(function (global) {
  "use strict";

  const DEFAULT_DURATION_MIN = 90;

  const STAGE_DEFAULT_PERIOD = {
    "main-floor": "tarde",
    "303-stage": "madrugada",
    "tropikalien": "madrugada",
    "up-beach-club": "tarde",
    "artboat": "noite",
    "palco-paralello": "pordosol",
    "chill-out": "noite",
    "circulou": "tarde"
  };

  const DEMO_SLOTS = [
    { id: "main-floor::ekanta", day: "2026-12-31", startTime: "18:00", endTime: "19:30" },
    { id: "main-floor::alok-b2b-vintage-culture", day: "2026-12-31", startTime: "22:30", endTime: "00:30" },
    { id: "303-stage::phaxe-vs-querox", day: "2026-12-31", startTime: "22:30", endTime: "24:00" }
  ];

  const DEMO_NOW_MS = new Date(2026, 11, 31, 23, 15, 0).getTime();

  function resolveDayId(rawDay, daysList) {
    if (!rawDay) return null;
    const clean = String(rawDay).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    if (/^\d{2}\/\d{2}$/.test(clean) && Array.isArray(daysList)) {
      const found = daysList.find(function (d) { return d.label === clean; });
      if (found) return found.id;
    }
    return null;
  }

  function nextDayId(dayId, daysList) {
    if (!Array.isArray(daysList)) return null;
    const idx = daysList.findIndex(function (d) { return d.id === dayId; });
    if (idx !== -1 && idx + 1 < daysList.length) {
      return daysList[idx + 1].id;
    }
    return null;
  }

  function formatDayShort(dayId, daysList) {
    if (!dayId) return "";
    if (Array.isArray(daysList)) {
      const found = daysList.find(function (d) { return d.id === dayId; });
      if (found) return found.label;
    }
    const parts = String(dayId).split("-");
    if (parts.length === 3) return parts[2] + "/" + parts[1];
    return String(dayId);
  }

  function parseTimeToMinutes(timeStr) {
    if (!timeStr) return null;
    const m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh === 24 && mm === 0) return 1440;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function formatMinutes(totalMin, keep24) {
    if (keep24 && totalMin === 1440) return "24:00";
    const norm = ((totalMin % 1440) + 1440) % 1440;
    const hh = String(Math.floor(norm / 60)).padStart(2, "0");
    const mm = String(norm % 60).padStart(2, "0");
    return hh + ":" + mm;
  }

  function dayIdToLocalMidnightMs(dayId) {
    const parts = String(dayId).split("-");
    if (parts.length !== 3) return null;
    return new Date(
      parseInt(parts[0], 10),
      parseInt(parts[1], 10) - 1,
      parseInt(parts[2], 10),
      0, 0, 0, 0
    ).getTime();
  }

  function periodFromMinutes(startMin) {
    const norm = startMin % 1440;
    if (norm < 360) return "madrugada"; // 00:00 - 05:59
    if (norm < 720) return "manha";     // 06:00 - 11:59
    if (norm < 1020) return "tarde";    // 12:00 - 16:59
    if (norm < 1140) return "pordosol"; // 17:00 - 18:59
    return "noite";                     // 19:00 - 23:59
  }

  function hasRealTimetable(lineup) {
    if (!lineup || !Array.isArray(lineup.stages)) return false;
    for (let i = 0; i < lineup.stages.length; i++) {
      const artists = lineup.stages[i].artists || [];
      for (let j = 0; j < artists.length; j++) {
        if (artists[j].day) return true;
      }
    }
    return false;
  }

  function getStagesWithSchedule(lineup) {
    const withSched = [];
    const pending = [];
    if (!lineup || !Array.isArray(lineup.stages)) return { ready: withSched, pending: pending };
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      const hasAny = (st.artists || []).some(function (a) { return Boolean(a.day); });
      if (hasAny) withSched.push(st);
      else pending.push(st);
    }
    return { ready: withSched, pending: pending };
  }

  function buildSlots(lineup, useDemo) {
    const slots = [];
    if (!lineup || !Array.isArray(lineup.stages)) return slots;

    const demoMap = {};
    if (useDemo) {
      for (let i = 0; i < DEMO_SLOTS.length; i++) {
        demoMap[DEMO_SLOTS[i].id] = DEMO_SLOTS[i];
      }
    }

    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];

      // 1. Artistas com data (com ou sem horário exato)
      for (let j = 0; j < st.artists.length; j++) {
        const art = st.artists[j];
        const source = useDemo ? demoMap[art.id] : art;
        if (!source || !source.day) continue;

        const dayId = resolveDayId(source.day, lineup.days);
        if (!dayId) continue;

        const baseMs = dayIdToLocalMidnightMs(dayId);
        if (baseMs === null) continue;

        const startMin = parseTimeToMinutes(source.startTime);

        // Caso A: Data confirmada, mas horário ainda a definir (ex.: Palco Paralello, Marcello Paulista, Ota Blind)
        if (startMin === null) {
          slots.push({
            kind: "artist",
            timePending: true,
            isContinuation: false,
            artistId: art.id,
            artistName: art.name,
            stageId: st.id,
            stageName: st.name,
            stageShort: st.shortName,
            stageColor: st.color,
            dayId: dayId,
            startTime: "",
            endTime: "",
            hasOfficialEndTime: false,
            displayRange: "Horário a definir",
            startMin: 9999,
            endMin: 9999,
            durationMin: 0,
            crossesMidnight: false,
            startMs: null,
            endMs: null,
            sortMs: baseMs + 25 * 3600000,
            period: STAGE_DEFAULT_PERIOD[st.id] || "tarde"
          });
          continue;
        }

        // Caso B: Data e horário de início definidos
        let endMin = parseTimeToMinutes(source.endTime);
        const hasOfficialEndTime = endMin !== null;
        let crossesMidnight = false;
        if (endMin === null) {
          endMin = startMin + DEFAULT_DURATION_MIN;
          if (endMin > 1440) crossesMidnight = true;
        } else if (endMin <= startMin) {
          endMin += 1440;
          if (endMin > 1440) crossesMidnight = true;
        }

        const startMs = baseMs + startMin * 60000;
        const endMs = baseMs + endMin * 60000;
        const startLabel = formatMinutes(startMin, false);
        const endLabel = formatMinutes(endMin, true);
        const displayRange = hasOfficialEndTime ? (startLabel + " – " + endLabel) : startLabel;

        slots.push({
          kind: "artist",
          timePending: false,
          isContinuation: false,
          artistId: art.id,
          artistName: art.name,
          stageId: st.id,
          stageName: st.name,
          stageShort: st.shortName,
          stageColor: st.color,
          dayId: dayId,
          startTime: startLabel,
          endTime: hasOfficialEndTime ? endLabel : "",
          hasOfficialEndTime: hasOfficialEndTime,
          displayRange: displayRange,
          startMin: startMin,
          endMin: endMin,
          durationMin: endMin - startMin,
          crossesMidnight: crossesMidnight,
          startMs: startMs,
          endMs: endMs,
          sortMs: startMs,
          period: periodFromMinutes(startMin)
        });

        // Se o set com término oficial atravessar a meia-noite, gera cartão de continuação
        if (hasOfficialEndTime && crossesMidnight && endMin > 1440) {
          const nxtDay = nextDayId(dayId, lineup.days);
          if (nxtDay) {
            const nxtMidnight = dayIdToLocalMidnightMs(nxtDay);
            const contEndLabel = formatMinutes(endMin - 1440, false);
            slots.push({
              kind: "artist",
              timePending: false,
              isContinuation: true,
              continuationFrom: formatDayShort(dayId, lineup.days),
              artistId: art.id,
              artistName: art.name,
              stageId: st.id,
              stageName: st.name,
              stageShort: st.shortName,
              stageColor: st.color,
              dayId: nxtDay,
              startTime: "00:00",
              endTime: contEndLabel,
              hasOfficialEndTime: true,
              displayRange: "00:00 – " + contEndLabel,
              startMin: 0,
              endMin: endMin - 1440,
              durationMin: endMin - 1440,
              crossesMidnight: false,
              startMs: startMs,
              endMs: endMs,
              sortMs: nxtMidnight,
              period: "madrugada"
            });
          }
        }
      }

      // 2. Extras do palco (INTERVALO / TBC)
      if (!useDemo && Array.isArray(st.scheduleExtras)) {
        for (let e = 0; e < st.scheduleExtras.length; e++) {
          const ex = st.scheduleExtras[e];
          const dayId = resolveDayId(ex.day, lineup.days);
          const startMin = parseTimeToMinutes(ex.startTime);
          let endMin = parseTimeToMinutes(ex.endTime);
          if (!dayId || startMin === null || endMin === null) continue;
          if (endMin <= startMin) endMin += 1440;
          const baseMs = dayIdToLocalMidnightMs(dayId);
          if (baseMs === null) continue;
          const startMs = baseMs + startMin * 60000;
          const endMs = baseMs + endMin * 60000;
          slots.push({
            kind: ex.type === "tbc" ? "tbc" : "break",
            timePending: false,
            isContinuation: false,
            artistId: null,
            artistName: ex.label || (ex.type === "tbc" ? "TBC" : "INTERVALO"),
            stageId: st.id,
            stageName: st.name,
            stageShort: st.shortName,
            stageColor: st.color,
            dayId: dayId,
            startTime: formatMinutes(startMin, false),
            endTime: formatMinutes(endMin, true),
            hasOfficialEndTime: true,
            displayRange: formatMinutes(startMin, false) + " – " + formatMinutes(endMin, true),
            startMin: startMin,
            endMin: endMin,
            durationMin: endMin - startMin,
            crossesMidnight: false,
            startMs: startMs,
            endMs: endMs,
            sortMs: startMs,
            period: periodFromMinutes(startMin)
          });
        }
      }
    }

    slots.sort(function (a, b) {
      if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
      if (a.stageName !== b.stageName) return a.stageName.localeCompare(b.stageName, "pt-BR");
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return String(a.artistName || "").localeCompare(String(b.artistName || ""), "pt-BR");
    });

    return slots;
  }

  function detectConflicts(slots, selections) {
    const conflictsByArtist = {};
    if (!selections) return conflictsByArtist;

    const marked = slots.filter(function (s) {
      return s.kind === "artist" && !s.isContinuation && !s.timePending && s.startMs !== null && Boolean(selections[s.artistId]);
    });
    marked.sort(function (a, b) { return a.startMs - b.startMs; });

    for (let i = 0; i < marked.length; i++) {
      const a = marked[i];
      for (let j = i + 1; j < marked.length; j++) {
        const b = marked[j];
        if (b.startMs >= a.endMs) break;
        if (a.stageId === b.stageId) continue;
        if (a.startMs < b.endMs && b.startMs < a.endMs) {
          if (!conflictsByArtist[a.artistId]) conflictsByArtist[a.artistId] = [];
          if (!conflictsByArtist[b.artistId]) conflictsByArtist[b.artistId] = [];
          conflictsByArtist[a.artistId].push({
            artistId: b.artistId,
            artistName: b.artistName,
            stageShort: b.stageShort,
            stageColor: b.stageColor,
            startTime: b.startTime,
            endTime: b.endTime
          });
          conflictsByArtist[b.artistId].push({
            artistId: a.artistId,
            artistName: a.artistName,
            stageShort: a.stageShort,
            stageColor: a.stageColor,
            startTime: a.startTime,
            endTime: a.endTime
          });
        }
      }
    }
    return conflictsByArtist;
  }

  function getNowMs(useDemo) {
    return useDemo ? DEMO_NOW_MS : Date.now();
  }

  function getTodayFestivalDayId(lineup, useDemo) {
    const now = new Date(getNowMs(useDemo));
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    const iso = y + "-" + m + "-" + d;
    if (lineup && Array.isArray(lineup.days)) {
      const match = lineup.days.find(function (day) { return day.id === iso; });
      if (match) return match.id;
    }
    return null;
  }

  global.UP19Timeline = {
    DEMO_NOW_MS: DEMO_NOW_MS,
    hasRealTimetable: hasRealTimetable,
    getStagesWithSchedule: getStagesWithSchedule,
    formatDayShort: formatDayShort,
    buildSlots: buildSlots,
    detectConflicts: detectConflicts,
    getNowMs: getNowMs,
    getTodayFestivalDayId: getTodayFestivalDayId,
    periodFromMinutes: periodFromMinutes
  };
})(window);
