/**
 * Gerador de Roteiro Dinâmico Automático — Universo Paralello #19 (v1.5.1).
 * - Agrupa sets consecutivos no mesmo palco em um único bloco contínuo (ex.: 16:00–23:30).
 * - Aloca artistas com data confirmada e horário a definir no dia certo conforme a vibe do palco.
 * - Desempata conflitos entre palcos por prioridade (★ > ✓ > ?) registrando a alternativa na nota.
 * - Insere pausas inteligentes de descanso/praia/alimentação em janelas livres longas (opcional).
 * - Lista atrações sem data na gaveta "Aguardando horário" ou sugere encaixe por vibe.
 */
(function (global) {
  "use strict";

  const PRIORITY_RANK = { must: 0, want: 1, maybe: 2 };

  const STAGE_VIBE_PERIOD = {
    "main-floor": "tarde",
    "303-stage": "madrugada",
    "tropikalien": "madrugada",
    "up-beach-club": "tarde",
    "artboat": "noite",
    "palco-paralello": "pordosol",
    "chill-out": "noite",
    "circulou": "tarde"
  };

  function formatMin(m, keep24) {
    if (keep24 && m === 1440) return "24:00";
    const norm = ((m % 1440) + 1440) % 1440;
    const hh = String(Math.floor(norm / 60)).padStart(2, "0");
    const mm = String(norm % 60).padStart(2, "0");
    return hh + ":" + mm;
  }

  function makeAutoId(seed) {
    return "auto_" + seed + "_" + Math.random().toString(36).slice(2, 6);
  }

  function getUndatedSelectedByStage(lineup, selections) {
    const groups = [];
    if (!lineup || !selections) return groups;
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      const items = [];
      for (let j = 0; j < st.artists.length; j++) {
        const art = st.artists[j];
        const status = selections[art.id];
        // Apenas quem ainda não tem nem a data definida
        if (status && !art.day) {
          items.push({ id: art.id, name: art.name, status: status });
        }
      }
      if (items.length > 0) {
        items.sort(function (a, b) {
          const ra = PRIORITY_RANK[a.status] ?? 9;
          const rb = PRIORITY_RANK[b.status] ?? 9;
          if (ra !== rb) return ra - rb;
          return a.name.localeCompare(b.name, "pt-BR");
        });
        groups.push({
          stageId: st.id,
          stageName: st.name,
          stageShort: st.shortName,
          stageColor: st.color,
          items: items
        });
      }
    }
    return groups;
  }

  function generate(lineup, state, opts) {
    const options = Object.assign(
      { includeBreaks: true, suggestUndated: false, keepManual: true },
      opts || {}
    );

    const selections = (state && state.selections) || {};
    const activeDays = Array.isArray(state && state.activeDays) && state.activeDays.length
      ? state.activeDays.slice()
      : lineup.days.map(function (d) { return d.id; });
    const activeSet = new Set(activeDays);

    const itineraryByDay = {};
    let conflictsResolved = 0;
    let breaksAdded = 0;
    let undatedSuggested = 0;
    let skippedInactiveDays = 0;
    let dateOnlyScheduled = 0;

    // 1. Coletar slots datados marcados na Minha Seleção (separando com horário vs. só data)
    const allSlots = global.UP19Timeline
      ? global.UP19Timeline.buildSlots(lineup, false)
      : [];

    const selectedTimedSlots = [];
    const selectedDateOnlySlots = [];

    for (let i = 0; i < allSlots.length; i++) {
      const sl = allSlots[i];
      if (sl.kind !== "artist" || sl.isContinuation) continue;
      const prio = selections[sl.artistId];
      if (!prio) continue;
      if (!activeSet.has(sl.dayId)) {
        skippedInactiveDays++;
        continue;
      }
      const enriched = Object.assign({}, sl, {
        prio: prio,
        prioRank: PRIORITY_RANK[prio] ?? 9,
        alternatives: []
      });
      if (sl.timePending) {
        selectedDateOnlySlots.push(enriched);
      } else {
        selectedTimedSlots.push(enriched);
      }
    }

    selectedTimedSlots.sort(function (a, b) {
      if (a.startMs !== b.startMs) return a.startMs - b.startMs;
      if (a.prioRank !== b.prioRank) return a.prioRank - b.prioRank;
      return a.artistName.localeCompare(b.artistName, "pt-BR");
    });

    // 2. Desempate automático de conflitos entre palcos (apenas sets com horário definido)
    const winners = [];
    for (let i = 0; i < selectedTimedSlots.length; i++) {
      const cand = selectedTimedSlots[i];
      let conflictIdx = -1;
      for (let w = winners.length - 1; w >= 0; w--) {
        const existing = winners[w];
        if (existing.endMs <= cand.startMs) continue;
        if (existing.stageId === cand.stageId) continue;
        if (existing.startMs < cand.endMs && cand.startMs < existing.endMs) {
          conflictIdx = w;
          break;
        }
      }

      if (conflictIdx === -1) {
        winners.push(cand);
      } else {
        conflictsResolved++;
        const existing = winners[conflictIdx];
        if (cand.prioRank < existing.prioRank) {
          cand.alternatives.push(existing.artistName + " (" + existing.stageShort + " " + existing.startTime + ")");
          if (existing.alternatives.length) {
            cand.alternatives = cand.alternatives.concat(existing.alternatives);
          }
          winners[conflictIdx] = cand;
        } else {
          existing.alternatives.push(cand.artistName + " (" + cand.stageShort + " " + cand.startTime + ")");
        }
      }
    }

    // 3. Agrupar vencedores com horário por dia e unir sequências contínuas no mesmo palco (intervalo <= 60 min)
    const winnersByDay = {};
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      if (!winnersByDay[w.dayId]) winnersByDay[w.dayId] = [];
      winnersByDay[w.dayId].push(w);
    }

    const dayMusicWindows = {};

    Object.keys(winnersByDay).forEach(function (dayId) {
      const daySlots = winnersByDay[dayId];
      daySlots.sort(function (a, b) { return a.startMin - b.startMin; });

      const grouped = [];
      for (let i = 0; i < daySlots.length; i++) {
        const sl = daySlots[i];
        const prev = grouped.length > 0 ? grouped[grouped.length - 1] : null;
        const canMerge =
          prev &&
          prev.stageId === sl.stageId &&
          !prev.crossesMidnight &&
          sl.startMin >= prev.endMin &&
          (sl.startMin - prev.endMin) <= 60;

        if (canMerge) {
          prev.endMin = sl.endMin;
          prev.endTime = sl.endTime;
          prev.hasOfficialEndTime = sl.hasOfficialEndTime;
          prev.crossesMidnight = sl.crossesMidnight;
          prev.artistIds.push(sl.artistId);
          if (sl.alternatives.length) {
            prev.alternatives = prev.alternatives.concat(sl.alternatives);
          }
        } else {
          grouped.push({
            stageId: sl.stageId,
            period: sl.period,
            startMin: sl.startMin,
            endMin: sl.endMin,
            startTime: sl.startTime,
            endTime: sl.endTime,
            hasOfficialEndTime: sl.hasOfficialEndTime,
            crossesMidnight: sl.crossesMidnight,
            artistIds: [sl.artistId],
            alternatives: sl.alternatives.slice()
          });
        }
      }

      if (!itineraryByDay[dayId]) itineraryByDay[dayId] = [];
      dayMusicWindows[dayId] = [];

      for (let g = 0; g < grouped.length; g++) {
        const grp = grouped[g];
        const noteText = grp.alternatives.length
          ? "⚡ Alternativa no horário: " + grp.alternatives.join(" • ")
          : "";
        const timeStr = grp.hasOfficialEndTime && grp.endTime
          ? (grp.startTime + "–" + grp.endTime)
          : grp.startTime;

        itineraryByDay[dayId].push({
          id: makeAutoId(dayId.replace(/-/g, "") + "_m" + g),
          period: grp.period,
          time: timeStr,
          targetType: "stage",
          targetId: grp.stageId,
          artistIds: grp.artistIds,
          note: noteText,
          autoGenerated: true
        });
        dayMusicWindows[dayId].push({
          startMin: grp.startMin,
          endMin: Math.min(grp.endMin, 1440),
          period: grp.period
        });
      }
    });

    // 3b. Agrupar artistas com data confirmada e horário a definir no dia certo (1 bloco por palco/dia)
    const dateOnlyGroups = {};
    for (let i = 0; i < selectedDateOnlySlots.length; i++) {
      const sl = selectedDateOnlySlots[i];
      const key = sl.dayId + "::" + sl.stageId;
      if (!dateOnlyGroups[key]) {
        dateOnlyGroups[key] = {
          dayId: sl.dayId,
          stageId: sl.stageId,
          items: []
        };
      }
      dateOnlyGroups[key].items.push(sl);
    }

    Object.keys(dateOnlyGroups).forEach(function (key, idx) {
      const grp = dateOnlyGroups[key];
      grp.items.sort(function (a, b) {
        if (a.prioRank !== b.prioRank) return a.prioRank - b.prioRank;
        return a.artistName.localeCompare(b.artistName, "pt-BR");
      });
      if (!itineraryByDay[grp.dayId]) itineraryByDay[grp.dayId] = [];
      itineraryByDay[grp.dayId].push({
        id: makeAutoId(grp.dayId.replace(/-/g, "") + "_d" + idx),
        period: STAGE_VIBE_PERIOD[grp.stageId] || "pordosol",
        time: "",
        targetType: "stage",
        targetId: grp.stageId,
        artistIds: grp.items.map(function (it) { return it.artistId; }),
        note: "Data confirmada (horário oficial a definir)",
        autoGenerated: true
      });
      dateOnlyScheduled += grp.items.length;
    });

    // 4. Pausas inteligentes de descanso/recuperação (janela livre >= 3h30 no dia)
    if (options.includeBreaks) {
      Object.keys(dayMusicWindows).forEach(function (dayId) {
        const windows = dayMusicWindows[dayId];
        if (!windows || windows.length < 2) return;

        const existingManual = options.keepManual
          ? ((state.itinerary && state.itinerary[dayId]) || []).filter(function (b) { return !b.autoGenerated; })
          : [];

        for (let i = 0; i < windows.length - 1; i++) {
          const gapStart = windows[i].endMin;
          const gapEnd = windows[i + 1].startMin;
          const gapLen = gapEnd - gapStart;
          if (gapLen < 210) continue;

          const mid = Math.round((gapStart + gapEnd) / 2);
          const period = global.UP19Timeline ? global.UP19Timeline.periodFromMinutes(gapStart) : "tarde";

          const alreadyHasManual = existingManual.some(function (m) {
            return m.targetType === "activity" && m.period === period;
          });
          if (alreadyHasManual) continue;

          let actId = "food";
          let note = "Janela livre para comer, hidratar e recarregar";

          if (dayId === "2026-12-31" && gapStart >= 1020 && gapEnd <= 1350) {
            actId = "rest";
            note = "Pausa Pré-Virada • Recarregue as energias para o Réveillon";
          } else if (mid < 810) {
            actId = "rest";
            note = "Janela ideal para dormir e recuperar o fôlego";
          } else if (mid >= 810 && mid < 1080) {
            actId = "beach";
            note = "Pausa livre para banho de mar, sombra e alimentação";
          }

          itineraryByDay[dayId].push({
            id: makeAutoId(dayId.replace(/-/g, "") + "_b" + i),
            period: period,
            time: formatMin(gapStart, false) + "–" + formatMin(gapEnd, true),
            targetType: "activity",
            targetId: actId,
            artistIds: [],
            note: note,
            autoGenerated: true
          });
          breaksAdded++;
        }
      });
    }

    // 5. Artistas marcados ainda sem data definida
    const undatedGroups = getUndatedSelectedByStage(lineup, selections);
    const undatedCount = undatedGroups.reduce(function (acc, g) { return acc + g.items.length; }, 0);

    if (options.suggestUndated && undatedGroups.length > 0 && activeDays.length > 0) {
      for (let u = 0; u < undatedGroups.length; u++) {
        const grp = undatedGroups[u];
        const targetPeriod = STAGE_VIBE_PERIOD[grp.stageId] || "tarde";

        let bestDay = activeDays[0];
        let bestScore = 9999;
        for (let d = 0; d < activeDays.length; d++) {
          const dId = activeDays[d];
          const curBlocks = itineraryByDay[dId] || [];
          const hasSamePeriod = curBlocks.some(function (b) { return b.period === targetPeriod; });
          const score = curBlocks.length * 10 + (hasSamePeriod ? 25 : 0);
          if (score < bestScore) {
            bestScore = score;
            bestDay = dId;
          }
        }

        if (!itineraryByDay[bestDay]) itineraryByDay[bestDay] = [];
        itineraryByDay[bestDay].push({
          id: makeAutoId(bestDay.replace(/-/g, "") + "_u" + u),
          period: targetPeriod,
          time: "",
          targetType: "stage",
          targetId: grp.stageId,
          artistIds: grp.items.map(function (it) { return it.id; }),
          note: "Sugestão pela vibe do palco (aguardando data e horário)",
          autoGenerated: true
        });
        undatedSuggested += grp.items.length;
      }
    }

    let blocksCreated = 0;
    Object.keys(itineraryByDay).forEach(function (k) {
      blocksCreated += itineraryByDay[k].length;
    });

    return {
      itineraryByDay: itineraryByDay,
      undatedGroups: undatedGroups,
      stats: {
        datedScheduled: winners.length + dateOnlyScheduled,
        timedScheduled: winners.length,
        dateOnlyScheduled: dateOnlyScheduled,
        blocksCreated: blocksCreated,
        conflictsResolved: conflictsResolved,
        breaksAdded: breaksAdded,
        undatedCount: undatedCount,
        undatedSuggested: undatedSuggested,
        skippedInactiveDays: skippedInactiveDays
      }
    };
  }

  global.UP19ItineraryGen = {
    generate: generate,
    getUndatedSelectedByStage: getUndatedSelectedByStage
  };
})(window);
