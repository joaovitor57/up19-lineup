/**
 * Gerador de Card PNG em alta resolução (1080x1350 [4:5] ou 1080x1920 [9:16]).
 * - Ordena atrações por dia e horário (cronológico) e coloca atrações sem data no final em ordem alfabética (A–Z).
 * - Suporta assinatura personalizada (@instagram / nome), layout inteligente sem colunas vazias
 *   e renderização em <img> para compatibilidade total em navegadores internos (Instagram/WhatsApp).
 */
(function (global) {
  "use strict";

  const PRIORITY_ORDER = { must: 0, want: 1, maybe: 2 };
  const PRIORITY_SYMBOL = { must: "★", want: "✓", maybe: "?" };
  const PRIORITY_COLOR = { must: "#fbbf24", want: "#34d399", maybe: "#38bdf8" };

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function truncateText(ctx, text, maxWidth) {
    if (maxWidth <= 20) return "";
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 3 && ctx.measureText(out + "…").width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + "…";
  }

  function resolveDayIso(rawDay, daysList) {
    if (!rawDay) return null;
    const clean = String(rawDay).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    if (/^\d{2}\/\d{2}$/.test(clean) && Array.isArray(daysList)) {
      const found = daysList.find(function (d) { return d.label === clean; });
      if (found) return found.id;
    }
    return null;
  }

  function formatShortDay(rawDay, daysList) {
    if (!rawDay) return "";
    const iso = resolveDayIso(rawDay, daysList);
    if (iso) return iso.slice(8, 10) + "/" + iso.slice(5, 7);
    return String(rawDay).trim();
  }

  function parseTimeMinutes(timeStr) {
    if (!timeStr) return 9999;
    const m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return 9999;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh === 24 && mm === 0) return 1440;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return 9999;
    return hh * 60 + mm;
  }

  function compareSelectedItems(a, b) {
    const aHasDate = Boolean(a.dayIso);
    const bHasDate = Boolean(b.dayIso);

    // 1. Quem tem data vem antes de quem não tem data
    if (aHasDate && !bHasDate) return -1;
    if (!aHasDate && bHasDate) return 1;

    // 2. Ambos têm data: ordenar por dia e depois por horário de início
    if (aHasDate && bHasDate) {
      if (a.dayIso !== b.dayIso) {
        return a.dayIso < b.dayIso ? -1 : 1;
      }
      if (a.startMin !== b.startMin) {
        return a.startMin - b.startMin;
      }
      const pa = PRIORITY_ORDER[a.status] ?? 9;
      const pb = PRIORITY_ORDER[b.status] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, "pt-BR");
    }

    // 3. Nenhum tem data: ordenar no final por ordem alfabética (A–Z)
    return a.name.localeCompare(b.name, "pt-BR");
  }

  function collectSelectedGroups(lineup, selections) {
    const groups = [];
    const daysList = (lineup && lineup.days) || [];

    for (let i = 0; i < lineup.stages.length; i++) {
      const stage = lineup.stages[i];
      const items = [];
      for (let j = 0; j < stage.artists.length; j++) {
        const artist = stage.artists[j];
        const status = selections[artist.id];
        if (status) {
          const dayIso = resolveDayIso(artist.day, daysList);
          items.push({
            id: artist.id,
            name: artist.name,
            status: status,
            day: artist.day,
            dayIso: dayIso,
            shortDay: formatShortDay(artist.day, daysList),
            startTime: artist.startTime,
            endTime: artist.endTime,
            startMin: parseTimeMinutes(artist.startTime)
          });
        }
      }
      if (items.length > 0) {
        items.sort(compareSelectedItems);
        const hasDated = items.some(function (it) { return Boolean(it.dayIso); });
        groups.push({
          stageIndex: i,
          name: stage.name,
          color: stage.color,
          hasDated: hasDated,
          earliestDayIso: hasDated ? items[0].dayIso : null,
          earliestStartMin: hasDated ? items[0].startMin : 9999,
          items: items
        });
      }
    }

    // Palcos com datas definidas aparecem primeiro; palcos sem data ficam no final em ordem alfabética
    groups.sort(function (a, b) {
      if (a.hasDated && !b.hasDated) return -1;
      if (!a.hasDated && b.hasDated) return 1;
      if (a.hasDated && b.hasDated) {
        return a.stageIndex - b.stageIndex;
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });

    return groups;
  }

  function computeLayout(groups, canvasW, canvasH, headerH, footerH, padX) {
    const availH = canvasH - headerH - footerH;
    const availW = canvasW - padX * 2;
    const colGap = 24;
    const cardGap = 18;
    const totalArtists = groups.reduce(function (acc, g) { return acc + g.items.length; }, 0);
    const scales = [1.0, 0.94, 0.88, 0.82, 0.76, 0.70, 0.64, 0.58, 0.52];

    // Caso especial: apenas 1 palco selecionado -> card sempre ocupa largura total (sem metade vazia)
    // Se tiver muitos artistas para 1 coluna interna, divide os itens em 2 colunas internas dentro do card.
    if (groups.length === 1) {
      const g = groups[0];
      const innerColOptions = g.items.length > 26 ? [1, 2] : [1];
      let bestSingle = null;

      function simulateSingle(innerCols, scale) {
        const titleSize = Math.round(25 * scale);
        const itemSize = Math.round(21 * scale);
        const lineH = Math.round(31 * scale);
        const headH = Math.round(50 * scale);
        const padV = Math.round(20 * scale);
        const rowsPerCol = Math.ceil(g.items.length / innerCols);
        const cardH = headH + rowsPerCol * lineH + padV;
        return {
          fits: cardH <= availH,
          maxUsed: cardH,
          cols: 1,
          innerCols: innerCols,
          scale: scale,
          titleSize: titleSize,
          itemSize: itemSize,
          lineH: lineH,
          headH: headH,
          placements: [{ group: g, x: padX, y: headerH, w: availW, h: cardH, innerCols: innerCols }]
        };
      }

      // Tenta primeiro 1 coluna com fontes boas (>= 0.82); se não couber, usa 2 colunas internas em fonte grande
      for (let sIdx = 0; sIdx < scales.length; sIdx++) {
        if (scales[sIdx] < 0.82 && innerColOptions.indexOf(2) !== -1) break;
        const res = simulateSingle(1, scales[sIdx]);
        if (!bestSingle || res.maxUsed < bestSingle.maxUsed) bestSingle = res;
        if (res.fits) return res;
      }
      if (innerColOptions.indexOf(2) !== -1) {
        for (let sIdx = 0; sIdx < scales.length; sIdx++) {
          const res = simulateSingle(2, scales[sIdx]);
          if (!bestSingle || res.maxUsed < bestSingle.maxUsed) bestSingle = res;
          if (res.fits) return res;
        }
      }
      for (let sIdx = 0; sIdx < scales.length; sIdx++) {
        const res = simulateSingle(1, scales[sIdx]);
        if (!bestSingle || res.maxUsed < bestSingle.maxUsed) bestSingle = res;
        if (res.fits) return res;
      }
      return bestSingle;
    }

    const colOptions = totalArtists > 14 || groups.length > 3 ? [2, 1] : [1, 2];

    function simulate(cols, scale) {
      const colW = cols === 1 ? availW : (availW - colGap) / 2;
      const titleSize = Math.round(25 * scale);
      const itemSize = Math.round(21 * scale);
      const lineH = Math.round(30 * scale);
      const headH = Math.round(48 * scale);
      const padV = Math.round(18 * scale);

      const colHeights = new Array(cols).fill(0);
      const placements = [];

      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const cardH = headH + g.items.length * lineH + padV;
        let targetCol = 0;
        for (let c = 1; c < cols; c++) {
          if (colHeights[c] < colHeights[targetCol]) targetCol = c;
        }
        const x = padX + targetCol * (colW + colGap);
        const y = headerH + colHeights[targetCol];
        placements.push({ group: g, x: x, y: y, w: colW, h: cardH, innerCols: 1 });
        colHeights[targetCol] += cardH + cardGap;
      }

      const maxUsed = Math.max.apply(null, colHeights) - cardGap;
      return {
        fits: maxUsed <= availH,
        maxUsed: maxUsed,
        cols: cols,
        innerCols: 1,
        scale: scale,
        titleSize: titleSize,
        itemSize: itemSize,
        lineH: lineH,
        headH: headH,
        placements: placements
      };
    }

    let best = null;
    for (let cIdx = 0; cIdx < colOptions.length; cIdx++) {
      for (let sIdx = 0; sIdx < scales.length; sIdx++) {
        const res = simulate(colOptions[cIdx], scales[sIdx]);
        if (!best || res.maxUsed < best.maxUsed) best = res;
        if (res.fits) return res;
      }
    }
    return best;
  }

  function drawArtistRow(ctx, item, rowX, rowY, rowW, itemSize) {
    // Símbolo de prioridade
    ctx.fillStyle = PRIORITY_COLOR[item.status] || "#34d399";
    ctx.font = "900 " + itemSize + "px system-ui, -apple-system, sans-serif";
    ctx.fillText(PRIORITY_SYMBOL[item.status] || "✓", rowX, rowY);

    let textX = rowX + Math.round(itemSize * 1.25);

    // Se tiver data/horário, mostra antes do nome em destaque sutil para facilitar leitura cronológica
    const timeTag = item.shortDay
      ? (item.startTime ? item.shortDay + " " + item.startTime : item.shortDay)
      : (item.startTime || "");

    if (timeTag) {
      const tagSize = Math.max(12, Math.round(itemSize * 0.88));
      ctx.fillStyle = "#6ee7b7";
      ctx.font = "700 " + tagSize + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(timeTag, textX, rowY);
      const tagW = ctx.measureText(timeTag).width;
      textX += tagW + Math.round(itemSize * 0.55);
    }

    // Nome do artista
    ctx.fillStyle = item.status === "must" ? "#fef3c7" : "#f1f5f9";
    ctx.font = (item.status === "must" ? "700 " : "600 ") + itemSize + "px system-ui, -apple-system, sans-serif";
    const maxNameW = (rowX + rowW) - textX;
    ctx.fillText(truncateText(ctx, item.name, maxNameW), textX, rowY);
  }

  function generateCardCanvas(lineup, state) {
    const groups = collectSelectedGroups(lineup, state.selections);
    const totalCount = groups.reduce(function (acc, g) { return acc + g.items.length; }, 0);

    // Determinar proporção
    let chosenRatio = "auto";
    if (chosenRatio === "auto") {
      chosenRatio = totalCount > 22 || groups.length > 4 ? "9:16" : "4:5";
    }

    const W = 1080;
    const H = chosenRatio === "9:16" ? 1920 : 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // Fundo gradiente tropical noturno
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Brilhos sutis de ambiente
    const glow1 = ctx.createRadialGradient(140, 120, 20, 140, 120, 480);
    glow1.addColorStop(0, "rgba(16, 185, 129, 0.22)");
    glow1.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(W - 120, H - 160, 20, W - 120, H - 160, 520);
    glow2.addColorStop(0, "rgba(245, 158, 11, 0.18)");
    glow2.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    // Moldura externa sutil
    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = "rgba(45, 212, 191, 0.24)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cabeçalho
    const padX = 56;
    const rawUser = (state.userName || "").trim();
    const headerTop = 64;

    // Badge edição
    const pillText = "UNIVERSO PARALELLO #19  •  PRATIGI - BA";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(16, 185, 129, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#6ee7b7";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    // Título principal personalizado
    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 46px system-ui, -apple-system, sans-serif";
    const heading = rawUser ? "ROTEIRO DE " + rawUser.toUpperCase() : "MEU LINE-UP";
    ctx.fillText(truncateText(ctx, heading, W - padX * 2), padX, headerTop + 82);

    // Subtítulo + Contadores
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const summaryLine =
      "27/12/2026 a 04/01/2027  •  " +
      totalCount + (totalCount === 1 ? " atração" : " atrações") +
      " em " + groups.length + (groups.length === 1 ? " palco" : " palcos");
    ctx.fillText(summaryLine, padX, headerTop + 126);

    // Legenda compacta no topo
    ctx.font = "700 19px system-ui, -apple-system, sans-serif";
    let lx = padX;
    const ly = headerTop + 162;
    const legends = [
      { sym: "★ Imperdível", col: "#fbbf24" },
      { sym: "✓ Quero ver", col: "#34d399" },
      { sym: "? Se der", col: "#38bdf8" }
    ];
    for (let i = 0; i < legends.length; i++) {
      ctx.fillStyle = legends[i].col;
      ctx.fillText(legends[i].sym, lx, ly);
      lx += ctx.measureText(legends[i].sym).width + 26;
    }

    const headerH = 262;
    const footerH = 92;

    if (groups.length === 0) {
      drawRoundedRect(ctx, padX, headerH + 80, W - padX * 2, 220, 24);
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
      ctx.stroke();

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "800 30px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Nenhum artista selecionado ainda", W / 2, headerH + 172);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("Marque seus DJs e atrações favoritas para gerar o card!", W / 2, headerH + 216);
      ctx.textAlign = "left";
    } else {
      const layout = computeLayout(groups, W, H, headerH, footerH, padX);
      const clipBottom = H - footerH;

      ctx.save();
      ctx.beginPath();
      ctx.rect(padX - 4, headerH - 4, W - (padX - 4) * 2, clipBottom - headerH + 4);
      ctx.clip();

      for (let i = 0; i < layout.placements.length; i++) {
        const p = layout.placements[i];
        const g = p.group;
        const innerCols = p.innerCols || 1;

        // Card do palco
        drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 20);
        ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Barra lateral colorida do palco
        drawRoundedRect(ctx, p.x, p.y, 8, p.h, 4);
        ctx.fillStyle = g.color;
        ctx.fill();

        // Cabeçalho do palco
        ctx.fillStyle = g.color;
        ctx.font = "800 " + layout.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(truncateText(ctx, g.name.toUpperCase(), p.w - 80), p.x + 22, p.y + layout.headH * 0.56);

        // Contador do palco
        const countTxt = String(g.items.length);
        ctx.font = "800 " + Math.max(14, layout.titleSize - 6) + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#94a3b8";
        const cw = ctx.measureText(countTxt).width;
        ctx.fillText(countTxt, p.x + p.w - cw - 18, p.y + layout.headH * 0.56);

        // Divisor horizontal do cabeçalho
        ctx.beginPath();
        ctx.moveTo(p.x + 20, p.y + layout.headH);
        ctx.lineTo(p.x + p.w - 18, p.y + layout.headH);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Lista de artistas (1 ou 2 colunas internas)
        const rowsPerCol = Math.ceil(g.items.length / innerCols);
        const innerGap = 28;
        const innerAreaW = p.w - 40;
        const singleColW = innerCols === 1 ? innerAreaW : (innerAreaW - innerGap) / 2;

        if (innerCols === 2) {
          const midX = p.x + 22 + singleColW + innerGap / 2;
          ctx.beginPath();
          ctx.moveTo(midX, p.y + layout.headH + 10);
          ctx.lineTo(midX, p.y + p.h - 14);
          ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        for (let k = 0; k < g.items.length; k++) {
          const item = g.items[k];
          const cIdx = innerCols === 1 ? 0 : Math.floor(k / rowsPerCol);
          const rIdx = innerCols === 1 ? k : (k % rowsPerCol);
          const rowX = p.x + 22 + cIdx * (singleColW + innerGap);
          const rowY = p.y + layout.headH + rIdx * layout.lineH + layout.lineH * 0.62;

          // Linha divisória sutil quando muda de dia ou passa de datados para sem data (mesma coluna)
          if (rIdx > 0 && k > 0) {
            const prev = g.items[k - 1];
            const switchedToUndated = prev.dayIso && !item.dayIso;
            const switchedDay = prev.dayIso && item.dayIso && prev.dayIso !== item.dayIso;
            if (switchedToUndated || switchedDay) {
              const sepY = p.y + layout.headH + rIdx * layout.lineH + 2;
              ctx.beginPath();
              ctx.moveTo(rowX, sepY);
              ctx.lineTo(rowX + singleColW - 6, sepY);
              ctx.strokeStyle = switchedToUndated ? "rgba(245, 158, 11, 0.25)" : "rgba(148, 163, 184, 0.12)";
              ctx.lineWidth = 1;
              ctx.stroke();
            }
          }

          drawArtistRow(ctx, item, rowX, rowY, singleColW - 4, layout.itemSize);
        }
      }
      ctx.restore();
    }

    // Rodapé
    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const ratioBadge = chosenRatio === "9:16" ? "STORIES 9:16" : "FEED 4:5";
    ctx.font = "700 17px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(ratioBadge).width;
    ctx.fillStyle = "#34d399";
    ctx.fillText(ratioBadge, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, totalCount: totalCount };
  }

  const PERIOD_LABELS = {
    manha: "Manhã",
    tarde: "Tarde",
    pordosol: "Pôr do Sol",
    noite: "Noite",
    madrugada: "Madrugada"
  };

  const ACTIVITY_LABELS = {
    rest: "🛌 Descanso / Sono",
    beach: "🏖️ Praia / Mar",
    food: "🍔 Comida / Acampamento",
    meetup: "📍 Ponto de Encontro",
    other: "✨ Atividade Livre"
  };

  function buildArtistLookup(lineup) {
    const map = {};
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      for (let j = 0; j < st.artists.length; j++) {
        map[st.artists[j].id] = st.artists[j].name;
      }
    }
    return map;
  }

  function buildPlainText(lineup, state) {
    const groups = collectSelectedGroups(lineup, state.selections);
    const rawUser = (state.userName || "").trim();
    const lines = [];
    lines.push("🌴 *UNIVERSO PARALELLO #19 — PRATIGI/BA*");
    if (rawUser) {
      lines.push("🎧 Roteiro de *" + rawUser + "*");
    }
    lines.push("📅 27/12/2026 a 04/01/2027");
    lines.push("");

    if (groups.length === 0) {
      lines.push("Nenhum artista selecionado ainda.");
    } else {
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        lines.push("*" + g.name.toUpperCase() + "* (" + g.items.length + ")");
        for (let k = 0; k < g.items.length; k++) {
          const it = g.items[k];
          const clock = it.startTime ? (it.endTime ? it.startTime + "–" + it.endTime : it.startTime) : "";
          const when = [it.shortDay, clock].filter(Boolean).join(" ");
          if (when) {
            lines.push("  " + (PRIORITY_SYMBOL[it.status] || "✓") + " " + when + " • " + it.name);
          } else {
            lines.push("  " + (PRIORITY_SYMBOL[it.status] || "✓") + " " + it.name);
          }
        }
        lines.push("");
      }
    }

    // Incluir blocos do roteiro dinâmico (apenas dias ativos com blocos)
    const itinerary = state.itinerary || {};
    const activeDaysSet = new Set(Array.isArray(state.activeDays) ? state.activeDays : []);
    const stageMap = {};
    for (let s = 0; s < lineup.stages.length; s++) {
      stageMap[lineup.stages[s].id] = lineup.stages[s].name;
    }
    const artistLookup = buildArtistLookup(lineup);

    const itineraryLines = [];
    for (let d = 0; d < lineup.days.length; d++) {
      const day = lineup.days[d];
      if (activeDaysSet.size > 0 && !activeDaysSet.has(day.id)) continue;
      const blocks = itinerary[day.id];
      if (!Array.isArray(blocks) || blocks.length === 0) continue;

      itineraryLines.push("*" + day.label + " (" + day.weekday + ")*");
      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        const when = (PERIOD_LABELS[blk.period] || "Dia") + (blk.time ? " " + blk.time : "");
        const target =
          blk.targetType === "stage"
            ? (stageMap[blk.targetId] || "Palco")
            : (ACTIVITY_LABELS[blk.targetId] || "Atividade");
        const linkedNames = (blk.artistIds || [])
          .map(function (aid) { return artistLookup[aid]; })
          .filter(Boolean);
        let row = "  • " + when + " — " + target;
        if (linkedNames.length > 0) {
          row += " [" + linkedNames.join(", ") + "]";
        }
        if (blk.note) {
          row += " (" + blk.note.replace(/\n+/g, " ") + ")";
        }
        itineraryLines.push(row);
      }
    }

    if (itineraryLines.length > 0) {
      lines.push("🗓️ *MEU ROTEIRO*");
      for (let n = 0; n < itineraryLines.length; n++) lines.push(itineraryLines[n]);
      lines.push("");
    }

    lines.push("★ Imperdível  |  ✓ Quero ver  |  ? Se der");
    lines.push("🔗 Monte o seu roteiro: https://joaovitor57.github.io/up19-lineup");
    return lines.join("\n");
  }


  const ACTIVITY_COLORS = {
    rest: "#64748b",
    beach: "#0ea5e9",
    food: "#eab308",
    meetup: "#ec4899",
    other: "#94a3b8"
  };

  function collectItineraryGroups(lineup, state, dayFilter) {
    const itinerary = (state && state.itinerary) || {};
    const activeSet = new Set(Array.isArray(state && state.activeDays) ? state.activeDays : []);
    const stageMap = {};
    const artistMap = {};
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      stageMap[st.id] = st;
      for (let j = 0; j < st.artists.length; j++) {
        artistMap[st.artists[j].id] = st.artists[j].name;
      }
    }

    const groups = [];
    for (let d = 0; d < lineup.days.length; d++) {
      const day = lineup.days[d];
      if (dayFilter && dayFilter !== "all" && day.id !== dayFilter) continue;
      if ((!dayFilter || dayFilter === "all") && activeSet.size > 0 && !activeSet.has(day.id)) continue;

      const blocks = Array.isArray(itinerary[day.id]) ? itinerary[day.id] : [];
      if (blocks.length === 0) continue;

      const rows = [];
      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        const when = blk.time ? blk.time : (PERIOD_LABELS[blk.period] || "Dia");
        const stObj = blk.targetType === "stage" ? stageMap[blk.targetId] : null;
        const targetLabel = stObj ? stObj.name : (ACTIVITY_LABELS[blk.targetId] || "Atividade");
        const color = stObj ? stObj.color : (ACTIVITY_COLORS[blk.targetId] || "#94a3b8");
        const linked = (blk.artistIds || []).map(function (aid) {
          const prio = (state.selections && state.selections[aid]) || "";
          const sym = prio ? (PRIORITY_SYMBOL[prio] + " ") : "";
          return artistMap[aid] ? (sym + artistMap[aid]) : null;
        }).filter(Boolean);

        rows.push({
          when: when,
          periodLabel: PERIOD_LABELS[blk.period] || "",
          target: targetLabel,
          color: color,
          linkedText: linked.join("  •  "),
          linkedArr: linked,
          note: blk.note || ""
        });
      }

      groups.push({
        dayId: day.id,
        title: day.label + " • " + day.weekday.toUpperCase(),
        color: "#10b981",
        rows: rows
      });
    }
    return groups;
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    if (!text) return [];
    const words = String(text).split(/\s+/);
    const lines = [];
    let current = "";
    for (let i = 0; i < words.length; i++) {
      const test = current ? (current + " " + words[i]) : words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = words[i];
        if (lines.length >= maxLines) break;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    } else if (current && lines.length === maxLines) {
      lines[maxLines - 1] = truncateText(ctx, lines[maxLines - 1] + " " + current, maxWidth);
    }
    if (lines.length > 0) {
      lines[lines.length - 1] = truncateText(ctx, lines[lines.length - 1], maxWidth);
    }
    return lines;
  }

  function generateItineraryCardCanvas(lineup, state, dayFilter) {
    const filter = dayFilter || "all";
    const groups = collectItineraryGroups(lineup, state, filter);
    const totalBlocks = groups.reduce(function (acc, g) { return acc + g.rows.length; }, 0);

    let chosenRatio = "auto";
    if (chosenRatio === "auto") {
      chosenRatio = "9:16";
    }

    const W = 1080;
    const H = chosenRatio === "9:16" ? 1920 : 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(140, 120, 20, 140, 120, 480);
    glow1.addColorStop(0, "rgba(16, 185, 129, 0.22)");
    glow1.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(W - 120, H - 160, 20, W - 120, H - 160, 520);
    glow2.addColorStop(0, "rgba(245, 158, 11, 0.18)");
    glow2.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = "rgba(45, 212, 191, 0.24)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = 56;
    const rawUser = (state.userName || "").trim();
    const headerTop = 64;

    const pillText = filter !== "all" && groups.length === 1
      ? "ROTEIRO DO DIA  •  " + groups[0].title
      : "UNIVERSO PARALELLO #19  •  ROTEIRO POR DIA";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(16, 185, 129, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#6ee7b7";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 46px system-ui, -apple-system, sans-serif";
    const heading = rawUser ? "ROTEIRO DE " + rawUser.toUpperCase() : "MEU ROTEIRO UP #19";
    ctx.fillText(truncateText(ctx, heading, W - padX * 2), padX, headerTop + 84);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const subLine =
      "Praia de Pratigi, Bahia  •  " +
      totalBlocks + (totalBlocks === 1 ? " bloco" : " blocos") +
      " em " + groups.length + (groups.length === 1 ? " dia" : " dias");
    ctx.fillText(subLine, padX, headerTop + 128);

    const headerH = 232;
    const footerH = 92;
    const availH = H - headerH - footerH;
    const availW = W - padX * 2;

    if (groups.length === 0) {
      drawRoundedRect(ctx, padX, headerH + 80, availW, 240, 24);
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
      ctx.stroke();

      ctx.fillStyle = "#e2e8f0";
      ctx.font = "800 30px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Nenhum bloco no roteiro ainda", W / 2, headerH + 174);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("Use 'Gerar pela Seleção' na aba Roteiro para montar!", W / 2, headerH + 220);
      ctx.textAlign = "left";
    } else {
      const singleDayMode = groups.length === 1;
      const colOptions = singleDayMode ? [1] : (groups.length > 3 || totalBlocks > 9 ? [2, 1] : [1, 2]);
      const scales = singleDayMode
        ? [1.18, 1.08, 1.0, 0.92, 0.84, 0.76, 0.68, 0.60]
        : [1.0, 0.92, 0.84, 0.76, 0.68, 0.60, 0.54, 0.48];
      const colGap = 22;
      const cardGap = 16;

      function simulateItin(cols, scale) {
        const colW = cols === 1 ? availW : (availW - colGap) / 2;
        const headH = Math.round(48 * scale);
        const titleSize = Math.round(24 * scale);
        const targetSize = Math.round(21 * scale);
        const subSize = Math.round(17 * scale);
        const lineStep = Math.round(23 * scale);
        const rowPad = Math.round(14 * scale);
        const maxSubLines = singleDayMode ? 4 : 2;

        const colHeights = new Array(cols).fill(0);
        const placements = [];

        for (let i = 0; i < groups.length; i++) {
          const g = groups[i];
          const measuredRows = [];
          let cardBodyH = Math.round(12 * scale);

          for (let r = 0; r < g.rows.length; r++) {
            const row = g.rows[r];
            ctx.font = "500 " + subSize + "px system-ui, -apple-system, sans-serif";
            const djLines = row.linkedText ? wrapLines(ctx, row.linkedText, colW - 56, maxSubLines) : [];
            const noteLines = (!djLines.length && row.note)
              ? wrapLines(ctx, row.note, colW - 56, 1)
              : (singleDayMode && row.note ? wrapLines(ctx, "📝 " + row.note, colW - 56, 1) : []);

            const rowH = Math.round(30 * scale) + (djLines.length + noteLines.length) * lineStep + rowPad;
            measuredRows.push({ row: row, djLines: djLines, noteLines: noteLines, h: rowH });
            cardBodyH += rowH + Math.round(8 * scale);
          }

          const cardH = headH + cardBodyH + Math.round(6 * scale);
          let targetCol = 0;
          for (let c = 1; c < cols; c++) {
            if (colHeights[c] < colHeights[targetCol]) targetCol = c;
          }
          const x = padX + targetCol * (colW + colGap);
          const y = headerH + colHeights[targetCol];
          placements.push({ group: g, x: x, y: y, w: colW, h: cardH, measuredRows: measuredRows });
          colHeights[targetCol] += cardH + cardGap;
        }

        const maxUsed = Math.max.apply(null, colHeights) - cardGap;
        return {
          fits: maxUsed <= availH,
          maxUsed: maxUsed,
          scale: scale,
          headH: headH,
          titleSize: titleSize,
          targetSize: targetSize,
          subSize: subSize,
          lineStep: lineStep,
          placements: placements
        };
      }

      let best = null;
      for (let cIdx = 0; cIdx < colOptions.length; cIdx++) {
        for (let sIdx = 0; sIdx < scales.length; sIdx++) {
          const res = simulateItin(colOptions[cIdx], scales[sIdx]);
          if (!best || res.maxUsed < best.maxUsed) best = res;
          if (res.fits) {
            best = res;
            cIdx = colOptions.length;
            break;
          }
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(padX - 4, headerH - 4, availW + 8, availH + 4);
      ctx.clip();

      for (let i = 0; i < best.placements.length; i++) {
        const p = best.placements[i];
        const g = p.group;

        drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 20);
        ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = "#34d399";
        ctx.font = "900 " + best.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(g.title, p.x + 20, p.y + best.headH * 0.56);

        const bCount = g.rows.length + (g.rows.length === 1 ? " bloco" : " blocos");
        ctx.font = "700 " + Math.max(13, Math.round(best.titleSize * 0.68)) + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#94a3b8";
        const bw = ctx.measureText(bCount).width;
        ctx.fillText(bCount, p.x + p.w - bw - 18, p.y + best.headH * 0.56);

        ctx.beginPath();
        ctx.moveTo(p.x + 18, p.y + best.headH);
        ctx.lineTo(p.x + p.w - 18, p.y + best.headH);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();

        let curY = p.y + best.headH + Math.round(12 * best.scale);
        for (let r = 0; r < p.measuredRows.length; r++) {
          const mr = p.measuredRows[r];
          const row = mr.row;

          drawRoundedRect(ctx, p.x + 14, curY, p.w - 28, mr.h, 12);
          ctx.fillStyle = "rgba(2, 6, 23, 0.58)";
          ctx.fill();

          drawRoundedRect(ctx, p.x + 14, curY, 6, mr.h, 3);
          ctx.fillStyle = row.color;
          ctx.fill();

          const topLineY = curY + Math.round(20 * best.scale);
          ctx.font = "800 " + Math.max(13, Math.round(best.targetSize * 0.86)) + "px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#6ee7b7";
          ctx.fillText(row.when, p.x + 30, topLineY);
          const ww = ctx.measureText(row.when).width;

          ctx.font = "800 " + best.targetSize + "px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#f8fafc";
          const targetX = p.x + 30 + ww + Math.round(12 * best.scale);
          ctx.fillText(truncateText(ctx, row.target, (p.x + p.w - 24) - targetX), targetX, topLineY);

          let subY = topLineY + Math.round(24 * best.scale);
          ctx.font = "600 " + best.subSize + "px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#cbd5e1";
          for (let l = 0; l < mr.djLines.length; l++) {
            ctx.fillText(mr.djLines[l], p.x + 30, subY);
            subY += best.lineStep;
          }

          ctx.font = "500 " + Math.max(12, Math.round(best.subSize * 0.92)) + "px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#94a3b8";
          for (let n = 0; n < mr.noteLines.length; n++) {
            ctx.fillText(mr.noteLines[n], p.x + 30, subY);
            subY += best.lineStep;
          }

          curY += mr.h + Math.round(8 * best.scale);
        }
      }
      ctx.restore();
    }

    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const ratioBadge = chosenRatio === "9:16" ? "PAPEL DE PAREDE 9:16" : "FEED 4:5";
    ctx.font = "700 17px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(ratioBadge).width;
    ctx.fillStyle = "#34d399";
    ctx.fillText(ratioBadge, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, totalCount: totalBlocks, daysCount: groups.length };
  }


  const WEEKDAY_FULL = {
    Dom: "DOMINGO",
    Seg: "SEGUNDA-FEIRA",
    Ter: "TERÇA-FEIRA",
    Qua: "QUARTA-FEIRA",
    Qui: "QUINTA-FEIRA",
    Sex: "SEXTA-FEIRA",
    "Sáb": "SÁBADO"
  };

  const PRIORITY_DECK_META = [
    { id: "must", symbol: "★", label: "Imperdível", fullTitle: "★ IMPERDÍVEIS", pillLabel: "★ Imperdível", color: "#f59e0b", fileSlug: "imperdiveis" },
    { id: "want", symbol: "✓", label: "Quero ver", fullTitle: "✓ QUERO VER", pillLabel: "✓ Quero ver", color: "#10b981", fileSlug: "quero-ver" },
    { id: "maybe", symbol: "?", label: "Se der", fullTitle: "? SE DER", pillLabel: "? Se der", color: "#38bdf8", fileSlug: "se-der" }
  ];

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "").replace("#", "").trim();
    let r = 16, g = 185, b = 129;
    if (clean.length === 3) {
      r = parseInt(clean[0] + clean[0], 16);
      g = parseInt(clean[1] + clean[1], 16);
      b = parseInt(clean[2] + clean[2], 16);
    } else if (clean.length === 6) {
      r = parseInt(clean.slice(0, 2), 16);
      g = parseInt(clean.slice(2, 4), 16);
      b = parseInt(clean.slice(4, 6), 16);
    }
    if (isNaN(r) || isNaN(g) || isNaN(b)) {
      return "rgba(16, 185, 129, " + alpha + ")";
    }
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  function slugAscii(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function extractTimeStartMin(timeStr) {
    if (!timeStr) return 9999;
    const m = String(timeStr).trim().match(/(\d{1,2}):(\d{2})/);
    if (!m) return 9999;
    const hh = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    if (hh === 24 && mm === 0) return 1440;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return 9999;
    return hh * 60 + mm;
  }

  const PERIOD_SORT_MIN = {
    manha: 540,
    tarde: 840,
    pordosol: 1050,
    noite: 1260,
    madrugada: 1500
  };

  /**
   * Constrói o baralho de cards "1 arquivo PNG por dia" (v1.5.7+):
   * - Separa em cada dia:
   *   1) timedEntries: sets e blocos com horário definido em ordem cronológica.
   *   2) pendingStageGroups: atrações com data confirmada e horário a definir, agrupadas por palco.
   *   3) stageSummary: resumo de palcos daquele dia com contagem para pílulas no cabeçalho.
   * - Gera também o card final "Sem data" para atrações ainda sem data confirmada (A–Z por palco).
   */
  function buildDailyCardsDeck(lineup, state) {
    const deck = [];
    if (!lineup) return deck;

    const selections = (state && state.selections) || {};
    const itinerary = (state && state.itinerary) || {};
    const daysList = lineup.days || [];

    const stageMap = {};
    const artistMap = {};
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      stageMap[st.id] = st;
      for (let j = 0; j < st.artists.length; j++) {
        const a = st.artists[j];
        artistMap[a.id] = {
          id: a.id,
          name: a.name,
          stageId: st.id,
          stageName: st.name,
          stageShort: st.shortName,
          stageColor: st.color,
          dayIso: resolveDayIso(a.day, daysList),
          startTime: a.startTime,
          endTime: a.endTime,
          startMin: parseTimeMinutes(a.startTime)
        };
      }
    }

    const scheduledArtistIds = new Set();
    Object.keys(itinerary).forEach(function (dId) {
      const list = itinerary[dId];
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const ids = list[i].artistIds || [];
        for (let k = 0; k < ids.length; k++) scheduledArtistIds.add(ids[k]);
      }
    });

    const selectedByDay = {};
    const undatedSelectedByStage = {};
    const selKeys = Object.keys(selections);
    for (let i = 0; i < selKeys.length; i++) {
      const aid = selKeys[i];
      const status = selections[aid];
      const info = artistMap[aid];
      if (!status || !info) continue;

      if (info.dayIso) {
        if (!selectedByDay[info.dayIso]) selectedByDay[info.dayIso] = [];
        selectedByDay[info.dayIso].push(Object.assign({}, info, { status: status }));
      } else if (!scheduledArtistIds.has(aid)) {
        if (!undatedSelectedByStage[info.stageId]) {
          undatedSelectedByStage[info.stageId] = {
            id: info.stageId,
            name: info.stageName,
            shortName: info.stageShort,
            color: info.stageColor,
            items: []
          };
        }
        undatedSelectedByStage[info.stageId].items.push({
          id: info.id,
          name: info.name,
          status: status,
          day: null,
          dayIso: null,
          shortDay: "",
          startTime: null,
          endTime: null,
          startMin: 9999
        });
      }
    }

    for (let d = 0; d < daysList.length; d++) {
      const day = daysList[d];
      const blocks = Array.isArray(itinerary[day.id]) ? itinerary[day.id] : [];
      const dayArtists = (selectedByDay[day.id] || []).slice();

      const timedEntries = [];
      const pendingByStage = {};
      const stageCounts = {};
      const coveredInDay = new Set();

      function addStageCount(stObj, qty) {
        if (!stObj) return;
        const n = qty || 1;
        if (!stageCounts[stObj.id]) {
          stageCounts[stObj.id] = {
            id: stObj.id,
            name: stObj.name,
            shortName: stObj.shortName,
            color: stObj.color,
            count: 0
          };
        }
        stageCounts[stObj.id].count += n;
      }

      function addPendingArtist(artInfo, status) {
        if (!pendingByStage[artInfo.stageId]) {
          pendingByStage[artInfo.stageId] = {
            id: artInfo.stageId,
            name: artInfo.stageName,
            shortName: artInfo.stageShort,
            color: artInfo.stageColor,
            items: []
          };
        }
        pendingByStage[artInfo.stageId].items.push({
          id: artInfo.id,
          name: artInfo.name,
          status: status || "want"
        });
        addStageCount(stageMap[artInfo.stageId], 1);
      }

      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        const stObj = blk.targetType === "stage" ? stageMap[blk.targetId] : null;
        const ids = blk.artistIds || [];
        const isGenericPendingNote = !blk.note || blk.note.indexOf("Data confirmada") === 0 || blk.note.indexOf("Sugestão pela vibe") === 0;

        if (!blk.time && stObj && ids.length > 0 && isGenericPendingNote) {
          for (let k = 0; k < ids.length; k++) {
            const aid = ids[k];
            if (coveredInDay.has(aid)) continue;
            coveredInDay.add(aid);
            const aInfo = artistMap[aid];
            if (aInfo) {
              addPendingArtist(aInfo, selections[aid] || "want");
            }
          }
          continue;
        }

        const targetLabel = stObj ? stObj.name : (ACTIVITY_LABELS[blk.targetId] || "Atividade");
        const stageShort = stObj ? stObj.shortName : "";
        const color = stObj ? stObj.color : (ACTIVITY_COLORS[blk.targetId] || "#94a3b8");
        const when = blk.time ? blk.time : (PERIOD_LABELS[blk.period] || "Dia");
        const sortMin = blk.time ? extractTimeStartMin(blk.time) : (PERIOD_SORT_MIN[blk.period] || 900);

        const linkedItems = [];
        for (let k = 0; k < ids.length; k++) {
          const aid = ids[k];
          coveredInDay.add(aid);
          const aInfo = artistMap[aid];
          if (!aInfo) continue;
          const prio = selections[aid] || "";
          const clockTxt = aInfo.startTime ? aInfo.startTime : "";
          linkedItems.push({
            name: aInfo.name,
            status: prio,
            time: clockTxt
          });
        }

        if (stObj) {
          addStageCount(stObj, Math.max(1, linkedItems.length));
        }

        timedEntries.push({
          entryKind: "block",
          sortMin: sortMin,
          when: when,
          title: targetLabel,
          stageShort: stageShort,
          color: color,
          linkedItems: linkedItems,
          note: blk.note || ""
        });
      }

      dayArtists.sort(function (a, b) {
        if (a.startMin !== b.startMin) return a.startMin - b.startMin;
        return a.name.localeCompare(b.name, "pt-BR");
      });

      for (let a = 0; a < dayArtists.length; a++) {
        const art = dayArtists[a];
        if (coveredInDay.has(art.id)) continue;
        coveredInDay.add(art.id);

        if (art.startTime) {
          const clockRange = art.endTime ? (art.startTime + "–" + art.endTime) : art.startTime;
          timedEntries.push({
            entryKind: "artist",
            sortMin: art.startMin,
            when: clockRange,
            title: art.name,
            stageId: art.stageId,
            stageShort: art.stageShort,
            color: art.stageColor,
            status: art.status,
            linkedItems: [],
            note: ""
          });
          addStageCount(stageMap[art.stageId], 1);
        } else {
          addPendingArtist(art, art.status);
        }
      }

      const pendingStageGroups = Object.keys(pendingByStage)
        .map(function (stId) {
          const g = pendingByStage[stId];
          g.items.sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });
          return g;
        })
        .sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });

      const pendingCount = pendingStageGroups.reduce(function (acc, g) { return acc + g.items.length; }, 0);
      const totalDayCount = timedEntries.length + pendingCount;
      if (totalDayCount === 0) continue;

      timedEntries.sort(function (a, b) {
        if (a.sortMin !== b.sortMin) return a.sortMin - b.sortMin;
        return String(a.title || "").localeCompare(String(b.title || ""), "pt-BR");
      });

      const stageSummary = Object.keys(stageCounts)
        .map(function (k) { return stageCounts[k]; })
        .sort(function (a, b) {
          if (b.count !== a.count) return b.count - a.count;
          return a.name.localeCompare(b.name, "pt-BR");
        });

      const daySlug = day.label.replace("/", "-") + "-" + slugAscii(day.weekday);
      deck.push({
        id: day.id,
        kind: "day",
        dayLabel: day.label,
        weekday: day.weekday,
        weekdayFull: WEEKDAY_FULL[day.weekday] || day.weekday.toUpperCase(),
        pillLabel: day.label + " " + day.weekday,
        filename: "up19-" + daySlug + ".png",
        entries: timedEntries,
        timedEntries: timedEntries,
        pendingStageGroups: pendingStageGroups,
        pendingCount: pendingCount,
        stageSummary: stageSummary,
        count: totalDayCount
      });
    }

    const undatedGroups = Object.keys(undatedSelectedByStage)
      .map(function (stId) {
        const g = undatedSelectedByStage[stId];
        g.items.sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });
        return g;
      })
      .sort(function (a, b) { return a.name.localeCompare(b.name, "pt-BR"); });

    if (undatedGroups.length > 0) {
      const undatedTotal = undatedGroups.reduce(function (acc, g) { return acc + g.items.length; }, 0);
      deck.push({
        id: "undated",
        kind: "undated",
        dayLabel: "Sem data",
        weekday: "A–Z",
        weekdayFull: "AGUARDANDO HORÁRIOS",
        pillLabel: "⏳ Sem data",
        filename: "up19-sem-data.png",
        undatedGroups: undatedGroups,
        count: undatedTotal
      });
    }

    return deck;
  }

  /**
   * Constrói o baralho "1 arquivo PNG por palco selecionado" (v1.5.11).
   */
  function buildStageCardsDeck(lineup, state) {
    const deck = [];
    if (!lineup) return deck;
    const selections = (state && state.selections) || {};
    const daysList = lineup.days || [];

    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      const items = [];
      for (let j = 0; j < st.artists.length; j++) {
        const artist = st.artists[j];
        const status = selections[artist.id];
        if (!status) continue;
        const dayIso = resolveDayIso(artist.day, daysList);
        items.push({
          id: artist.id,
          name: artist.name,
          status: status,
          day: artist.day,
          dayIso: dayIso,
          shortDay: formatShortDay(artist.day, daysList),
          startTime: artist.startTime,
          endTime: artist.endTime,
          startMin: parseTimeMinutes(artist.startTime)
        });
      }
      if (items.length === 0) continue;
      items.sort(compareSelectedItems);

      deck.push({
        id: st.id,
        kind: "stage",
        dayLabel: st.shortName,
        stageName: st.name,
        stageShort: st.shortName,
        vibe: st.vibe,
        color: st.color,
        pillLabel: st.shortName,
        filename: "up19-palco-" + slugAscii(st.shortName || st.name) + ".png",
        items: items,
        count: items.length
      });
    }

    return deck;
  }

  /**
   * Constrói o baralho "1 arquivo PNG por prioridade" (★ Imperdível, ✓ Quero ver, ? Se der) (v1.5.11).
   */
  function buildPriorityCardsDeck(lineup, state) {
    const deck = [];
    if (!lineup) return deck;
    const selections = (state && state.selections) || {};
    const daysList = lineup.days || [];

    const byPrio = { must: [], want: [], maybe: [] };
    for (let i = 0; i < lineup.stages.length; i++) {
      const st = lineup.stages[i];
      for (let j = 0; j < st.artists.length; j++) {
        const artist = st.artists[j];
        const status = selections[artist.id];
        if (!status || !byPrio[status]) continue;
        const dayIso = resolveDayIso(artist.day, daysList);
        byPrio[status].push({
          id: artist.id,
          name: artist.name,
          status: status,
          stageId: st.id,
          stageName: st.name,
          stageShort: st.shortName,
          stageColor: st.color,
          day: artist.day,
          dayIso: dayIso,
          shortDay: formatShortDay(artist.day, daysList),
          startTime: artist.startTime,
          endTime: artist.endTime,
          startMin: parseTimeMinutes(artist.startTime)
        });
      }
    }

    for (let pIdx = 0; pIdx < PRIORITY_DECK_META.length; pIdx++) {
      const meta = PRIORITY_DECK_META[pIdx];
      const list = byPrio[meta.id] || [];
      if (list.length === 0) continue;

      list.sort(function (a, b) {
        const aHas = Boolean(a.dayIso);
        const bHas = Boolean(b.dayIso);
        if (aHas && !bHas) return -1;
        if (!aHas && bHas) return 1;
        if (aHas && bHas) {
          if (a.dayIso !== b.dayIso) return a.dayIso < b.dayIso ? -1 : 1;
          if (a.startMin !== b.startMin) return a.startMin - b.startMin;
          return a.name.localeCompare(b.name, "pt-BR");
        }
        return a.name.localeCompare(b.name, "pt-BR");
      });

      const stageCounts = {};
      for (let k = 0; k < list.length; k++) {
        const it = list[k];
        if (!stageCounts[it.stageId]) {
          stageCounts[it.stageId] = {
            id: it.stageId,
            name: it.stageName,
            shortName: it.stageShort,
            color: it.stageColor,
            count: 0
          };
        }
        stageCounts[it.stageId].count++;
      }
      const stageSummary = Object.keys(stageCounts)
        .map(function (k) { return stageCounts[k]; })
        .sort(function (a, b) {
          if (b.count !== a.count) return b.count - a.count;
          return a.name.localeCompare(b.name, "pt-BR");
        });

      deck.push({
        id: meta.id,
        kind: "priority",
        priorityId: meta.id,
        dayLabel: meta.label,
        fullTitle: meta.fullTitle,
        pillLabel: meta.pillLabel,
        color: meta.color,
        filename: "up19-" + meta.fileSlug + ".png",
        items: list,
        stageSummary: stageSummary,
        count: list.length
      });
    }

    return deck;
  }

  /**
   * Desenha pílula de palco preenchida com cor oficial + ponto luminoso + texto em alto contraste.
   */
  function drawStagePill(ctx, label, color, rightX, centerY, fontSize, pillH) {
    ctx.font = "800 " + fontSize + "px system-ui, -apple-system, sans-serif";
    const textW = ctx.measureText(label).width;
    const dotR = Math.max(4, Math.round(fontSize * 0.25));
    const padL = Math.round(12 * (fontSize / 17));
    const padR = Math.round(13 * (fontSize / 17));
    const dotGap = Math.round(8 * (fontSize / 17));
    const pillW = padL + dotR * 2 + dotGap + textW + padR;
    const pillX = rightX - pillW;
    const pillY = centerY - pillH / 2;

    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = hexToRgba(color, 0.24);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(color, 0.88);
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pillX + padL + dotR, centerY, dotR, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.fillStyle = "#f8fafc";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pillX + padL + dotR * 2 + dotGap, centerY + 0.5);

    return pillW;
  }

  function drawStageSummaryPills(ctx, stageSummary, padX, canvasW, startY) {
    if (!Array.isArray(stageSummary) || stageSummary.length === 0) return startY;
    let curY = startY;
    let sx = padX;
    const sumPillH = 34;
    const sumGapX = 10;
    const sumGapY = 10;
    let rowsUsed = 1;

    for (let i = 0; i < stageSummary.length; i++) {
      const st = stageSummary[i];
      const label = st.shortName + " (" + st.count + ")";
      ctx.font = "700 17px system-ui, -apple-system, sans-serif";
      const tw = ctx.measureText(label).width;
      const pw = 12 + 10 + 7 + tw + 13;

      if (sx > padX && sx + pw > canvasW - padX) {
        if (rowsUsed >= 2) break;
        sx = padX;
        curY += sumPillH + sumGapY;
        rowsUsed++;
      }

      drawRoundedRect(ctx, sx, curY, pw, sumPillH, sumPillH / 2);
      ctx.fillStyle = hexToRgba(st.color, 0.20);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(st.color, 0.78);
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(sx + 17, curY + sumPillH / 2, 5, 0, Math.PI * 2);
      ctx.fillStyle = st.color;
      ctx.fill();

      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(label, sx + 29, curY + sumPillH / 2 + 0.5);

      sx += pw + sumGapX;
    }

    return curY + sumPillH + 14;
  }

  /**
   * Renderiza 1 card PNG de um único palco selecionado (v1.5.11).
   */
  function generateSingleStageCardCanvas(state, deckCard, deckIndex, deckTotal) {
    const items = (deckCard && deckCard.items) || [];
    const totalCount = items.length;
    const chosenRatio = totalCount > 24 ? "9:16" : "4:5";
    const W = 1080;
    const H = chosenRatio === "9:16" ? 1920 : 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const stageCol = (deckCard && deckCard.color) || "#10b981";
    const glow = ctx.createRadialGradient(160, 120, 20, 160, 120, 520);
    glow.addColorStop(0, hexToRgba(stageCol, 0.25));
    glow.addColorStop(1, hexToRgba(stageCol, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = hexToRgba(stageCol, 0.34);
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = 56;
    const availW = W - padX * 2;
    const rawUser = ((state && state.userName) || "").trim();
    const headerTop = 62;

    const stepTxt = deckTotal > 1 ? ("  •  PALCO " + (deckIndex + 1) + "/" + deckTotal) : "";
    const pillText = "UNIVERSO PARALELLO #19" + stepTxt;
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = hexToRgba(stageCol, 0.18);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(stageCol, 0.72);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 50px system-ui, -apple-system, sans-serif";
    ctx.fillText(truncateText(ctx, ((deckCard && deckCard.stageName) || "PALCO").toUpperCase(), availW), padX, headerTop + 86);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const subParts = [];
    if (rawUser) subParts.push("Seleção de " + rawUser);
    if (deckCard && deckCard.vibe) subParts.push(deckCard.vibe);
    subParts.push(totalCount + (totalCount === 1 ? " marcado" : " marcados"));
    ctx.fillText(truncateText(ctx, subParts.join("  •  "), availW), padX, headerTop + 130);

    ctx.font = "700 19px system-ui, -apple-system, sans-serif";
    let lx = padX;
    const ly = headerTop + 166;
    const legends = [
      { sym: "★ Imperdível", col: "#fbbf24" },
      { sym: "✓ Quero ver", col: "#34d399" },
      { sym: "? Se der", col: "#38bdf8" }
    ];
    for (let i = 0; i < legends.length; i++) {
      ctx.fillStyle = legends[i].col;
      ctx.fillText(legends[i].sym, lx, ly);
      lx += ctx.measureText(legends[i].sym).width + 26;
    }

    const headerH = 262;
    const footerH = 92;
    const availH = H - headerH - footerH;
    const groupObj = {
      name: (deckCard && deckCard.stageName) || "Palco",
      color: stageCol,
      items: items
    };
    const layout = computeLayout([groupObj], W, H, headerH, footerH, padX);
    const p = layout.placements[0];
    const innerCols = p.innerCols || 1;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX - 4, headerH - 4, availW + 8, availH + 6);
    ctx.clip();

    drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 20);
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fill();
    ctx.strokeStyle = hexToRgba(stageCol, 0.36);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    drawRoundedRect(ctx, p.x, p.y, 10, p.h, 5);
    ctx.fillStyle = stageCol;
    ctx.fill();

    ctx.fillStyle = stageCol;
    ctx.font = "800 " + layout.titleSize + "px system-ui, -apple-system, sans-serif";
    ctx.fillText(truncateText(ctx, groupObj.name.toUpperCase(), p.w - 84), p.x + 24, p.y + layout.headH * 0.56);

    const countTxt = String(items.length);
    ctx.font = "800 " + Math.max(14, layout.titleSize - 6) + "px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#94a3b8";
    const cw = ctx.measureText(countTxt).width;
    ctx.fillText(countTxt, p.x + p.w - cw - 18, p.y + layout.headH * 0.56);

    ctx.beginPath();
    ctx.moveTo(p.x + 20, p.y + layout.headH);
    ctx.lineTo(p.x + p.w - 18, p.y + layout.headH);
    ctx.strokeStyle = hexToRgba(stageCol, 0.24);
    ctx.lineWidth = 1;
    ctx.stroke();

    const rowsPerCol = Math.ceil(items.length / innerCols);
    const innerGap = 28;
    const innerAreaW = p.w - 42;
    const singleColW = innerCols === 1 ? innerAreaW : (innerAreaW - innerGap) / 2;

    if (innerCols === 2) {
      const midX = p.x + 24 + singleColW + innerGap / 2;
      ctx.beginPath();
      ctx.moveTo(midX, p.y + layout.headH + 10);
      ctx.lineTo(midX, p.y + p.h - 14);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (let k = 0; k < items.length; k++) {
      const item = items[k];
      const cIdx = innerCols === 1 ? 0 : Math.floor(k / rowsPerCol);
      const rIdx = innerCols === 1 ? k : (k % rowsPerCol);
      const rowX = p.x + 24 + cIdx * (singleColW + innerGap);
      const rowY = p.y + layout.headH + rIdx * layout.lineH + layout.lineH * 0.62;

      if (rIdx > 0 && k > 0) {
        const prev = items[k - 1];
        const switchedToUndated = prev.dayIso && !item.dayIso;
        const switchedDay = prev.dayIso && item.dayIso && prev.dayIso !== item.dayIso;
        if (switchedToUndated || switchedDay) {
          const sepY = p.y + layout.headH + rIdx * layout.lineH + 2;
          ctx.beginPath();
          ctx.moveTo(rowX, sepY);
          ctx.lineTo(rowX + singleColW - 6, sepY);
          ctx.strokeStyle = switchedToUndated ? "rgba(245, 158, 11, 0.28)" : "rgba(148, 163, 184, 0.14)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      if (item.status === "must") {
        const hlH = Math.max(20, layout.lineH - 4);
        drawRoundedRect(ctx, rowX - 6, rowY - hlH / 2, singleColW + 6, hlH, 8);
        ctx.fillStyle = "rgba(245, 158, 11, 0.10)";
        ctx.fill();
      }

      drawArtistRow(ctx, item, rowX, rowY, singleColW - 4, layout.itemSize);
    }

    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const badgeRight = (deckCard.stageShort || "PALCO").toUpperCase() + "  •  " + (chosenRatio === "9:16" ? "9:16" : "4:5");
    ctx.font = "700 17px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(badgeRight).width;
    ctx.fillStyle = stageCol;
    ctx.fillText(badgeRight, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, filename: deckCard.filename };
  }

  /**
   * Renderiza 1 card PNG por tipo de prioridade (★ Imperdível, ✓ Quero ver, ? Se der) (v1.5.11).
   */
  function generateSinglePriorityCardCanvas(state, deckCard, deckIndex, deckTotal) {
    const items = (deckCard && deckCard.items) || [];
    const totalCount = items.length;
    const chosenRatio = totalCount > 22 ? "9:16" : "4:5";
    const W = 1080;
    const H = chosenRatio === "9:16" ? 1920 : 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const prioCol = (deckCard && deckCard.color) || "#f59e0b";
    const glow = ctx.createRadialGradient(160, 120, 20, 160, 120, 520);
    glow.addColorStop(0, hexToRgba(prioCol, 0.24));
    glow.addColorStop(1, hexToRgba(prioCol, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = hexToRgba(prioCol, 0.34);
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = 56;
    const availW = W - padX * 2;
    const rawUser = ((state && state.userName) || "").trim();
    const headerTop = 62;

    const stepTxt = deckTotal > 1 ? ("  •  PRIORIDADE " + (deckIndex + 1) + "/" + deckTotal) : "";
    const pillText = "UNIVERSO PARALELLO #19" + stepTxt;
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = hexToRgba(prioCol, 0.18);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(prioCol, 0.72);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = prioCol;
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 50px system-ui, -apple-system, sans-serif";
    ctx.fillText(truncateText(ctx, (deckCard && deckCard.fullTitle) || "PRIORIDADE", availW), padX, headerTop + 86);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const ownerPart = rawUser ? ("Seleção de " + rawUser) : "Praia de Pratigi, Bahia";
    const stCount = (deckCard && deckCard.stageSummary && deckCard.stageSummary.length) || 0;
    const countPart = totalCount + (totalCount === 1 ? " atração" : " atrações") + " em " + stCount + (stCount === 1 ? " palco" : " palcos");
    ctx.fillText(truncateText(ctx, ownerPart + "  •  " + countPart, availW), padX, headerTop + 130);

    const headerH = drawStageSummaryPills(ctx, (deckCard && deckCard.stageSummary) || [], padX, W, headerTop + 158) + 12;
    const footerH = 92;
    const availH = H - headerH - footerH;

    const scales = totalCount <= 7
      ? [1.24, 1.16, 1.08, 1.00, 0.92, 0.84, 0.76, 0.68, 0.60, 0.54]
      : [1.12, 1.04, 0.96, 0.89, 0.82, 0.76, 0.70, 0.64, 0.58, 0.52];
    const colOpts = totalCount > 14 ? [2, 1] : [1, 2];

    function simPrio(cols, scale) {
      const colGap = 22;
      const rowGap = Math.round(12 * scale);
      const colW = cols === 1 ? availW : (availW - colGap) / 2;
      const timeSize = Math.round(18 * scale);
      const nameSize = Math.round(23 * scale);
      const lineH = Math.round(30 * scale);
      const pillFont = Math.max(13, Math.round(16.5 * scale));
      const pillH = Math.round(30 * scale);
      const padV = Math.round(14 * scale);

      const measured = [];
      const colHeights = new Array(cols).fill(0);

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        ctx.font = "800 " + pillFont + "px system-ui, -apple-system, sans-serif";
        const stTag = it.stageShort || "";
        const stW = stTag ? (12 + 10 + 6 + ctx.measureText(stTag).width + 13 + 12) : 0;
        const whenStr = it.shortDay ? (it.startTime ? (it.shortDay + " " + it.startTime) : it.shortDay) : (it.startTime || "");
        ctx.font = "700 " + timeSize + "px system-ui, -apple-system, sans-serif";
        const whenW = whenStr ? (ctx.measureText(whenStr).width + 12) : 0;
        const maxNameW = Math.max(110, colW - 24 - whenW - stW - 14);

        ctx.font = (it.status === "must" ? "800 " : "700 ") + nameSize + "px system-ui, -apple-system, sans-serif";
        const lines = wrapLines(ctx, it.name, maxNameW, 2);
        const h = Math.max(pillH, lines.length * lineH) + padV * 2 - Math.round(4 * scale);
        measured.push({ item: it, whenStr: whenStr, lines: lines, h: h });
      }

      const placements = [];
      const splitIdx = cols === 2 ? Math.ceil(measured.length / 2) : measured.length;
      for (let i = 0; i < measured.length; i++) {
        const cIdx = cols === 2 && i >= splitIdx ? 1 : 0;
        const x = padX + cIdx * (colW + colGap);
        const y = headerH + colHeights[cIdx];
        placements.push({ m: measured[i], x: x, y: y, w: colW });
        colHeights[cIdx] += measured[i].h + rowGap;
      }

      const maxUsed = Math.max.apply(null, colHeights) - rowGap;
      return {
        fits: maxUsed <= availH,
        maxUsed: maxUsed,
        scale: scale,
        timeSize: timeSize,
        nameSize: nameSize,
        lineH: lineH,
        pillFont: pillFont,
        pillH: pillH,
        padV: padV,
        placements: placements
      };
    }

    let best = null;
    for (let cIdx = 0; cIdx < colOpts.length; cIdx++) {
      for (let sIdx = 0; sIdx < scales.length; sIdx++) {
        const res = simPrio(colOpts[cIdx], scales[sIdx]);
        if (!best || res.maxUsed < best.maxUsed) best = res;
        if (res.fits) {
          best = res;
          cIdx = colOpts.length;
          break;
        }
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX - 4, headerH - 4, availW + 8, availH + 6);
    ctx.clip();

    for (let i = 0; i < best.placements.length; i++) {
      const p = best.placements[i];
      const m = p.m;
      const it = m.item;

      drawRoundedRect(ctx, p.x, p.y, p.w, m.h, 15);
      ctx.fillStyle = it.status === "must" ? "rgba(30, 27, 24, 0.90)" : "rgba(15, 23, 42, 0.85)";
      ctx.fill();
      ctx.strokeStyle = hexToRgba(it.stageColor || prioCol, 0.34);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawRoundedRect(ctx, p.x, p.y, 9, m.h, 4.5);
      ctx.fillStyle = it.stageColor || prioCol;
      ctx.fill();

      const centerY = p.y + m.h / 2;
      let curX = p.x + 22;

      if (it.stageShort) {
        ctx.font = "800 " + best.pillFont + "px system-ui, -apple-system, sans-serif";
        const sLabel = it.stageShort;
        const tw = ctx.measureText(sLabel).width;
        const dotR = Math.max(4, Math.round(best.pillFont * 0.25));
        const pw = 10 + dotR * 2 + 7 + tw + 11;
        const ph = best.pillH;
        drawRoundedRect(ctx, curX, centerY - ph / 2, pw, ph, ph / 2);
        ctx.fillStyle = hexToRgba(it.stageColor, 0.22);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(it.stageColor, 0.85);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(curX + 10 + dotR, centerY, dotR, 0, Math.PI * 2);
        ctx.fillStyle = it.stageColor;
        ctx.fill();
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(sLabel, curX + 10 + dotR * 2 + 7, centerY + 0.5);
        curX += pw + Math.round(12 * best.scale);
      }

      if (m.whenStr) {
        ctx.font = "700 " + best.timeSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#6ee7b7";
        ctx.fillText(m.whenStr, curX, centerY + 0.5);
        curX += ctx.measureText(m.whenStr).width + Math.round(12 * best.scale);
      }

      ctx.fillStyle = it.status === "must" ? "#fef3c7" : "#f8fafc";
      ctx.font = (it.status === "must" ? "800 " : "700 ") + best.nameSize + "px system-ui, -apple-system, sans-serif";
      const totalTextH = m.lines.length * best.lineH;
      let lineY = centerY - totalTextH / 2 + best.lineH / 2;
      for (let l = 0; l < m.lines.length; l++) {
        ctx.fillText(truncateText(ctx, m.lines[l], (p.x + p.w - 16) - curX), curX, lineY);
        lineY += best.lineH;
      }
    }

    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const badgeRight = (deckCard.dayLabel || "PRIORIDADE").toUpperCase() + "  •  " + (chosenRatio === "9:16" ? "9:16" : "4:5");
    ctx.font = "700 17px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(badgeRight).width;
    ctx.fillStyle = prioCol;
    ctx.fillText(badgeRight, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, filename: deckCard.filename };
  }

  /**
   * Renderiza 1 card PNG de alta resolução exclusivo para um único dia do baralho (v1.5.7+):
   * - Resumo visual de palcos no cabeçalho (pílulas coloridas).
   * - Programação com horário em ordem cronológica com coluna de horário alinhada, selos coloridos e quebra em até 2 linhas.
   * - Seção "⏳ HORÁRIO A DEFINIR • POR PALCO" agrupada em cartões por palco abaixo.
   * - Destaque dourado sutil para ★ Imperdível e fontes maiores em dias leves.
   */
  function generateSingleDayCardCanvas(lineup, state, deckCard, deckIndex, deckTotal) {
    if (deckCard && deckCard.kind === "undated") {
      return generateUndatedCardCanvas(state, deckCard, deckIndex, deckTotal);
    }
    if (deckCard && deckCard.kind === "stage") {
      return generateSingleStageCardCanvas(state, deckCard, deckIndex, deckTotal);
    }
    if (deckCard && deckCard.kind === "priority") {
      return generateSinglePriorityCardCanvas(state, deckCard, deckIndex, deckTotal);
    }

    const chosenRatio = "9:16";
    const W = 1080;
    const H = 1920;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(140, 120, 20, 140, 120, 480);
    glow1.addColorStop(0, "rgba(16, 185, 129, 0.24)");
    glow1.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(W - 120, H - 160, 20, W - 120, H - 160, 520);
    glow2.addColorStop(0, "rgba(245, 158, 11, 0.20)");
    glow2.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = "rgba(45, 212, 191, 0.26)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = 56;
    const availW = W - padX * 2;
    const rawUser = ((state && state.userName) || "").trim();
    const headerTop = 62;

    if (!deckCard) {
      drawRoundedRect(ctx, padX, 340, availW, 260, 24);
      ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
      ctx.stroke();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "800 32px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Nenhuma atração encontrada neste formato", W / 2, 445);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("Marque seus DJs ou monte seu Roteiro para exportar seus cards!", W / 2, 495);
      ctx.textAlign = "left";
      return { canvas: canvas, ratio: chosenRatio, filename: "up19-roteiro.png" };
    }

    const stepTxt = deckTotal > 1 ? ("  •  CARD " + (deckIndex + 1) + "/" + deckTotal) : "";
    const pillText = "UNIVERSO PARALELLO #19" + stepTxt;
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(16, 185, 129, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#6ee7b7";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 54px system-ui, -apple-system, sans-serif";
    const dayHeading = deckCard.dayLabel + " • " + deckCard.weekdayFull;
    ctx.fillText(truncateText(ctx, dayHeading, availW), padX, headerTop + 88);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 23px system-ui, -apple-system, sans-serif";
    const ownerPart = rawUser ? ("Roteiro de " + rawUser) : "Praia de Pratigi, Bahia";
    const countPart = deckCard.count + (deckCard.count === 1 ? " atração" : " atrações");
    ctx.fillText(truncateText(ctx, ownerPart + "  •  " + countPart, availW), padX, headerTop + 134);

    let curHeaderY = drawStageSummaryPills(ctx, deckCard.stageSummary || [], padX, W, headerTop + 160);

    ctx.font = "700 19px system-ui, -apple-system, sans-serif";
    let lx = padX;
    const ly = curHeaderY + 12;
    const legends = [
      { sym: "★ Imperdível", col: "#fbbf24" },
      { sym: "✓ Quero ver", col: "#34d399" },
      { sym: "? Se der", col: "#38bdf8" }
    ];
    for (let i = 0; i < legends.length; i++) {
      ctx.fillStyle = legends[i].col;
      ctx.fillText(legends[i].sym, lx, ly);
      lx += ctx.measureText(legends[i].sym).width + 26;
    }

    const headerH = ly + 36;
    const footerH = 92;
    const availH = H - headerH - footerH;

    const timedEntries = deckCard.timedEntries || [];
    const pendingGroups = deckCard.pendingStageGroups || [];
    const hasTimed = timedEntries.length > 0;
    const hasPending = pendingGroups.length > 0;
    const totalItems = deckCard.count || (timedEntries.length + (deckCard.pendingCount || 0));

    const scales = totalItems <= 6
      ? [1.26, 1.18, 1.10, 1.02, 0.94, 0.86, 0.78, 0.70, 0.62, 0.56]
      : [1.14, 1.06, 0.98, 0.91, 0.84, 0.78, 0.72, 0.66, 0.60, 0.54];

    const timedColOpts = timedEntries.length > 15 ? [1, 2] : [1];
    const pendingColOpts = pendingGroups.length <= 1
      ? [1]
      : (pendingGroups.length === 2 && (deckCard.pendingCount || 0) <= 5 ? [1, 2] : [2, 1]);

    function simulateDayLayout(scale, tCols, pCols) {
      const colGap = 22;
      const rowGap = Math.round(13 * scale);
      const timeSize = Math.round(22 * scale);
      const titleSize = Math.round(25 * scale);
      const titleLineH = Math.round(31 * scale);
      const subSize = Math.round(19 * scale);
      const subLineH = Math.round(25 * scale);
      const pillFontSize = Math.max(13, Math.round(17.5 * scale));
      const pillH = Math.round(32 * scale);
      const padV = Math.round(17 * scale);
      const iconColW = Math.round(titleSize * 1.32);

      let cursorY = headerH;
      const timedPlacements = [];
      let fixedTimeColW = 0;
      let timedSectionHeaderY = null;

      if (hasTimed) {
        if (hasPending) {
          timedSectionHeaderY = cursorY + Math.round(12 * scale);
          cursorY += Math.round(34 * scale);
        }

        const tColW = tCols === 1 ? availW : (availW - colGap) / 2;

        ctx.font = "800 " + timeSize + "px system-ui, -apple-system, sans-serif";
        const minRefW = ctx.measureText("00:00–00:00").width;
        let maxClockW = 0;
        for (let i = 0; i < timedEntries.length; i++) {
          const w = ctx.measureText(timedEntries[i].when || "").width;
          if (w > maxClockW) maxClockW = w;
        }
        fixedTimeColW = Math.max(maxClockW, timedEntries.some(function (e) { return (e.when || "").indexOf("–") !== -1; }) ? minRefW : maxClockW) + Math.round(18 * scale);

        const measuredTimed = [];
        for (let i = 0; i < timedEntries.length; i++) {
          const en = timedEntries[i];
          let stPillReserve = 0;
          if (en.stageShort) {
            ctx.font = "800 " + pillFontSize + "px system-ui, -apple-system, sans-serif";
            const dotR = Math.max(4, Math.round(pillFontSize * 0.25));
            const padL = Math.round(12 * (pillFontSize / 17));
            const padR = Math.round(13 * (pillFontSize / 17));
            const dotGap = Math.round(8 * (pillFontSize / 17));
            stPillReserve = padL + dotR * 2 + dotGap + ctx.measureText(en.stageShort).width + padR + 18;
          }

          if (en.entryKind === "artist") {
            const nameStartOffset = 24 + iconColW + fixedTimeColW;
            const maxNameW = Math.max(120, tColW - nameStartOffset - stPillReserve - 16);
            ctx.font = (en.status === "must" ? "800 " : "700 ") + titleSize + "px system-ui, -apple-system, sans-serif";
            const nameLines = wrapLines(ctx, en.title, maxNameW, 2);
            const contentH = Math.max(pillH, nameLines.length * titleLineH);
            const cardH = contentH + padV * 2 - Math.round(4 * scale);
            measuredTimed.push({
              entry: en,
              nameLines: nameLines,
              subLines: [],
              noteLines: [],
              h: cardH
            });
          } else {
            const titleStartOffset = 24 + fixedTimeColW;
            const maxTitleW = Math.max(120, tColW - titleStartOffset - 22);
            ctx.font = "800 " + titleSize + "px system-ui, -apple-system, sans-serif";
            const titleLines = wrapLines(ctx, en.title, maxTitleW, 2);

            let subLines = [];
            let noteLines = [];
            const djStr = (en.linkedItems || []).map(function (it) {
              const sym = it.status ? (PRIORITY_SYMBOL[it.status] + " ") : "";
              return sym + it.name + (it.time ? " (" + it.time + ")" : "");
            }).join("  •  ");
            if (djStr) {
              ctx.font = "600 " + subSize + "px system-ui, -apple-system, sans-serif";
              subLines = wrapLines(ctx, djStr, tColW - 44, tCols === 1 ? 4 : 3);
            }
            if (en.note) {
              ctx.font = "500 " + Math.max(12, Math.round(subSize * 0.92)) + "px system-ui, -apple-system, sans-serif";
              noteLines = wrapLines(ctx, "📝 " + en.note, tColW - 44, 2);
            }
            const topH = titleLines.length * titleLineH;
            const bodyH = (subLines.length + noteLines.length) * subLineH + (subLines.length + noteLines.length > 0 ? Math.round(8 * scale) : 0);
            const cardH = topH + bodyH + padV * 2 - Math.round(6 * scale);
            measuredTimed.push({
              entry: en,
              nameLines: titleLines,
              subLines: subLines,
              noteLines: noteLines,
              h: cardH
            });
          }
        }

        const tColHeights = new Array(tCols).fill(0);
        const splitIdx = tCols === 2 ? Math.ceil(measuredTimed.length / 2) : measuredTimed.length;
        for (let i = 0; i < measuredTimed.length; i++) {
          const cIdx = tCols === 2 && i >= splitIdx ? 1 : 0;
          const x = padX + cIdx * (tColW + colGap);
          const y = cursorY + tColHeights[cIdx];
          timedPlacements.push({ m: measuredTimed[i], x: x, y: y, w: tColW });
          tColHeights[cIdx] += measuredTimed[i].h + rowGap;
        }

        const timedUsedH = Math.max.apply(null, tColHeights) - rowGap;
        cursorY += timedUsedH;
      }

      const pendingPlacements = [];
      let pendingHeaderY = null;
      const pTitleSize = Math.round(23 * scale);
      const pItemSize = Math.round(22 * scale);
      const pItemLineH = Math.round(28 * scale);
      const pHeadH = Math.round(48 * scale);
      const pItemGap = Math.round(9 * scale);
      const pCardGap = Math.round(16 * scale);

      if (hasPending) {
        if (hasTimed) {
          cursorY += Math.round(22 * scale);
        }
        pendingHeaderY = cursorY + Math.round(14 * scale);
        cursorY += Math.round(40 * scale);

        const pColW = pCols === 1 ? availW : (availW - colGap) / 2;
        const pColHeights = new Array(pCols).fill(0);

        for (let gIdx = 0; gIdx < pendingGroups.length; gIdx++) {
          const grp = pendingGroups[gIdx];
          const measuredItems = [];
          let bodyH = Math.round(12 * scale);
          const maxItemTextW = Math.max(100, pColW - 26 - iconColW - 18);

          for (let k = 0; k < grp.items.length; k++) {
            const it = grp.items[k];
            ctx.font = (it.status === "must" ? "800 " : "700 ") + pItemSize + "px system-ui, -apple-system, sans-serif";
            const lines = wrapLines(ctx, it.name, maxItemTextW, 2);
            const rowH = lines.length * pItemLineH + Math.round(10 * scale);
            measuredItems.push({ item: it, lines: lines, h: rowH });
            bodyH += rowH + pItemGap;
          }
          bodyH = bodyH - pItemGap + Math.round(14 * scale);
          const cardH = pHeadH + bodyH;

          let targetCol = 0;
          for (let c = 1; c < pCols; c++) {
            if (pColHeights[c] < pColHeights[targetCol]) targetCol = c;
          }
          const x = padX + targetCol * (pColW + colGap);
          const y = cursorY + pColHeights[targetCol];
          pendingPlacements.push({
            group: grp,
            items: measuredItems,
            x: x,
            y: y,
            w: pColW,
            h: cardH
          });
          pColHeights[targetCol] += cardH + pCardGap;
        }

        const pendingUsedH = Math.max.apply(null, pColHeights) - pCardGap;
        cursorY += pendingUsedH;
      }

      const totalUsedH = cursorY - headerH;
      return {
        fits: totalUsedH <= availH,
        totalUsedH: totalUsedH,
        scale: scale,
        tCols: tCols,
        pCols: pCols,
        timeSize: timeSize,
        titleSize: titleSize,
        titleLineH: titleLineH,
        subSize: subSize,
        subLineH: subLineH,
        pillFontSize: pillFontSize,
        pillH: pillH,
        padV: padV,
        iconColW: iconColW,
        fixedTimeColW: fixedTimeColW,
        timedSectionHeaderY: timedSectionHeaderY,
        timedPlacements: timedPlacements,
        pendingHeaderY: pendingHeaderY,
        pendingPlacements: pendingPlacements,
        pTitleSize: pTitleSize,
        pItemSize: pItemSize,
        pItemLineH: pItemLineH,
        pHeadH: pHeadH,
        pItemGap: pItemGap
      };
    }

    let best = null;
    let foundFit = false;
    for (let sIdx = 0; sIdx < scales.length && !foundFit; sIdx++) {
      for (let tc = 0; tc < timedColOpts.length && !foundFit; tc++) {
        for (let pc = 0; pc < pendingColOpts.length && !foundFit; pc++) {
          if (timedColOpts[tc] === 2 && scales[sIdx] > 0.78) continue;
          const res = simulateDayLayout(scales[sIdx], timedColOpts[tc], pendingColOpts[pc]);
          if (!best || res.totalUsedH < best.totalUsedH) best = res;
          if (res.fits) {
            best = res;
            foundFit = true;
          }
        }
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX - 4, headerH - 4, availW + 8, availH + 6);
    ctx.clip();

    if (best.timedSectionHeaderY !== null) {
      ctx.font = "800 " + Math.max(14, Math.round(16 * best.scale)) + "px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#6ee7b7";
      ctx.fillText("🕒 PROGRAMAÇÃO COM HORÁRIO", padX, best.timedSectionHeaderY);
    }

    for (let i = 0; i < best.timedPlacements.length; i++) {
      const p = best.timedPlacements[i];
      const m = p.m;
      const en = m.entry;
      const isMust = en.entryKind === "artist" && en.status === "must";
      const isMaybe = en.entryKind === "artist" && en.status === "maybe";

      drawRoundedRect(ctx, p.x, p.y, p.w, m.h, 16);
      if (isMust) {
        ctx.fillStyle = "rgba(30, 27, 24, 0.92)";
        ctx.fill();
        drawRoundedRect(ctx, p.x, p.y, p.w, m.h, 16);
        ctx.fillStyle = "rgba(245, 158, 11, 0.10)";
        ctx.fill();
        ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (isMaybe) {
        ctx.fillStyle = "rgba(15, 23, 42, 0.68)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      drawRoundedRect(ctx, p.x, p.y, 10, m.h, 5);
      ctx.fillStyle = en.color;
      ctx.fill();

      if (en.entryKind === "artist") {
        const centerY = p.y + m.h / 2;
        const iconX = p.x + 24;
        const timeX = iconX + best.iconColW;
        const nameX = timeX + best.fixedTimeColW;

        ctx.fillStyle = PRIORITY_COLOR[en.status] || "#34d399";
        ctx.font = "900 " + best.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(PRIORITY_SYMBOL[en.status] || "✓", iconX, centerY + 1);

        ctx.fillStyle = isMust ? "#fde68a" : (isMaybe ? "#5eead4" : "#6ee7b7");
        ctx.font = "800 " + best.timeSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(en.when, timeX, centerY + 0.5);

        if (en.stageShort) {
          drawStagePill(ctx, en.stageShort, en.color, p.x + p.w - 16, centerY, best.pillFontSize, best.pillH);
        }

        ctx.fillStyle = isMust ? "#fef3c7" : (isMaybe ? "#cbd5e1" : "#f8fafc");
        ctx.font = (isMust ? "800 " : (isMaybe ? "600 " : "700 ")) + best.titleSize + "px system-ui, -apple-system, sans-serif";
        const totalTextH = m.nameLines.length * best.titleLineH;
        let lineY = centerY - totalTextH / 2 + best.titleLineH / 2;
        for (let l = 0; l < m.nameLines.length; l++) {
          ctx.fillText(m.nameLines[l], nameX, lineY);
          lineY += best.titleLineH;
        }
      } else {
        const firstLineY = p.y + best.padV + best.titleLineH * 0.45;
        const timeX = p.x + 24;
        const titleX = timeX + best.fixedTimeColW;

        ctx.fillStyle = "#6ee7b7";
        ctx.font = "800 " + best.timeSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(en.when, timeX, firstLineY);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 " + best.titleSize + "px system-ui, -apple-system, sans-serif";
        let ty = firstLineY;
        for (let l = 0; l < m.nameLines.length; l++) {
          ctx.fillText(m.nameLines[l], titleX, ty);
          ty += best.titleLineH;
        }

        let subY = ty + Math.round(4 * best.scale);
        ctx.font = "600 " + best.subSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#cbd5e1";
        for (let l = 0; l < m.subLines.length; l++) {
          ctx.fillText(m.subLines[l], p.x + 24, subY);
          subY += best.subLineH;
        }

        ctx.font = "500 " + Math.max(12, Math.round(best.subSize * 0.92)) + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#94a3b8";
        for (let n = 0; n < m.noteLines.length; n++) {
          ctx.fillText(m.noteLines[n], p.x + 24, subY);
          subY += best.subLineH;
        }
      }
    }

    if (best.pendingHeaderY !== null) {
      if (hasTimed) {
        const divY = best.pendingHeaderY - Math.round(22 * best.scale);
        ctx.beginPath();
        ctx.moveTo(padX, divY);
        ctx.lineTo(W - padX, divY);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.font = "800 " + Math.max(14, Math.round(16.5 * best.scale)) + "px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#fcd34d";
      ctx.fillText("⏳ HORÁRIO A DEFINIR  •  POR PALCO", padX, best.pendingHeaderY);
    }

    for (let i = 0; i < best.pendingPlacements.length; i++) {
      const p = best.pendingPlacements[i];
      const g = p.group;

      drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 18);
      ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
      ctx.fill();
      ctx.strokeStyle = hexToRgba(g.color, 0.42);
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.save();
      drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 18);
      ctx.clip();
      ctx.fillStyle = hexToRgba(g.color, 0.16);
      ctx.fillRect(p.x, p.y, p.w, best.pHeadH);
      ctx.restore();

      drawRoundedRect(ctx, p.x, p.y, 10, p.h, 5);
      ctx.fillStyle = g.color;
      ctx.fill();

      const headCenterY = p.y + best.pHeadH * 0.52;
      ctx.fillStyle = g.color;
      ctx.font = "900 " + best.pTitleSize + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(truncateText(ctx, g.name.toUpperCase(), p.w - 86), p.x + 24, headCenterY);

      const cTxt = String(g.items.length);
      ctx.font = "800 " + Math.max(14, Math.round(best.pTitleSize * 0.78)) + "px system-ui, -apple-system, sans-serif";
      const cw = ctx.measureText(cTxt).width;
      const badgeW = cw + 18;
      const badgeH = Math.round(26 * best.scale);
      const badgeX = p.x + p.w - badgeW - 14;
      drawRoundedRect(ctx, badgeX, headCenterY - badgeH / 2, badgeW, badgeH, badgeH / 2);
      ctx.fillStyle = hexToRgba(g.color, 0.22);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(cTxt, badgeX + 9, headCenterY + 0.5);

      ctx.beginPath();
      ctx.moveTo(p.x + 14, p.y + best.pHeadH);
      ctx.lineTo(p.x + p.w - 14, p.y + best.pHeadH);
      ctx.strokeStyle = hexToRgba(g.color, 0.25);
      ctx.lineWidth = 1;
      ctx.stroke();

      let itemY = p.y + best.pHeadH + Math.round(12 * best.scale);
      for (let k = 0; k < p.items.length; k++) {
        const mi = p.items[k];
        const it = mi.item;
        const isMust = it.status === "must";
        const isMaybe = it.status === "maybe";

        if (isMust) {
          drawRoundedRect(ctx, p.x + 18, itemY, p.w - 30, mi.h, 10);
          ctx.fillStyle = "rgba(245, 158, 11, 0.11)";
          ctx.fill();
          ctx.strokeStyle = "rgba(251, 191, 36, 0.30)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const firstY = itemY + Math.round(5 * best.scale) + best.pItemLineH * 0.5;
        ctx.fillStyle = PRIORITY_COLOR[it.status] || "#34d399";
        ctx.font = "900 " + best.pItemSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(PRIORITY_SYMBOL[it.status] || "✓", p.x + 26, firstY + 0.5);

        ctx.fillStyle = isMust ? "#fef3c7" : (isMaybe ? "#cbd5e1" : "#f8fafc");
        ctx.font = (isMust ? "800 " : (isMaybe ? "600 " : "700 ")) + best.pItemSize + "px system-ui, -apple-system, sans-serif";
        let lyItem = firstY;
        for (let l = 0; l < mi.lines.length; l++) {
          ctx.fillText(mi.lines[l], p.x + 26 + best.iconColW, lyItem);
          lyItem += best.pItemLineH;
        }

        itemY += mi.h + best.pItemGap;
      }
    }

    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const badgeRight = deckCard.dayLabel + "  •  9:16";
    ctx.font = "700 18px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(badgeRight).width;
    ctx.fillStyle = "#34d399";
    ctx.fillText(badgeRight, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, filename: deckCard.filename };
  }

  function generateUndatedCardCanvas(state, deckCard, deckIndex, deckTotal) {
    const groups = deckCard.undatedGroups || [];
    const totalCount = deckCard.count || 0;

    let chosenRatio = "auto";
    if (chosenRatio === "auto") {
      chosenRatio = totalCount > 22 || groups.length > 4 ? "9:16" : "4:5";
    }

    const W = 1080;
    const H = chosenRatio === "9:16" ? 1920 : 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, "#05191d");
    bgGrad.addColorStop(0.5, "#060b14");
    bgGrad.addColorStop(1, "#0d0919");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow1 = ctx.createRadialGradient(140, 120, 20, 140, 120, 480);
    glow1.addColorStop(0, "rgba(16, 185, 129, 0.20)");
    glow1.addColorStop(1, "rgba(16, 185, 129, 0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, H);

    const glow2 = ctx.createRadialGradient(W - 120, H - 160, 20, W - 120, H - 160, 520);
    glow2.addColorStop(0, "rgba(245, 158, 11, 0.20)");
    glow2.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, W, H);

    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 32);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const padX = 56;
    const rawUser = ((state && state.userName) || "").trim();
    const headerTop = 62;

    const stepTxt = deckTotal > 1 ? ("  •  CARD " + (deckIndex + 1) + "/" + deckTotal) : "";
    const pillText = "UNIVERSO PARALELLO #19" + stepTxt;
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    const pillW = ctx.measureText(pillText).width + 40;
    drawRoundedRect(ctx, padX, headerTop, pillW, 40, 20);
    ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#fcd34d";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, padX + 20, headerTop + 21);

    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 46px system-ui, -apple-system, sans-serif";
    ctx.fillText("AGUARDANDO HORÁRIOS (A–Z)", padX, headerTop + 84);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    const ownerPart = rawUser ? ("Seleção de " + rawUser) : "Praia de Pratigi, Bahia";
    const countPart = totalCount + (totalCount === 1 ? " atração" : " atrações") + " em " + groups.length + (groups.length === 1 ? " palco" : " palcos");
    ctx.fillText(truncateText(ctx, ownerPart + "  •  " + countPart, W - padX * 2), padX, headerTop + 128);

    ctx.font = "700 19px system-ui, -apple-system, sans-serif";
    let lx = padX;
    const ly = headerTop + 164;
    const legends = [
      { sym: "★ Imperdível", col: "#fbbf24" },
      { sym: "✓ Quero ver", col: "#34d399" },
      { sym: "? Se der", col: "#38bdf8" }
    ];
    for (let i = 0; i < legends.length; i++) {
      ctx.fillStyle = legends[i].col;
      ctx.fillText(legends[i].sym, lx, ly);
      lx += ctx.measureText(legends[i].sym).width + 26;
    }

    const headerH = 262;
    const footerH = 92;
    const layout = computeLayout(groups, W, H, headerH, footerH, padX);
    const clipBottom = H - footerH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(padX - 4, headerH - 4, W - (padX - 4) * 2, clipBottom - headerH + 4);
    ctx.clip();

    for (let i = 0; i < layout.placements.length; i++) {
      const p = layout.placements[i];
      const g = p.group;
      const innerCols = p.innerCols || 1;

      drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 20);
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fill();
      ctx.strokeStyle = hexToRgba(g.color, 0.36);
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.save();
      drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 20);
      ctx.clip();
      ctx.fillStyle = hexToRgba(g.color, 0.14);
      ctx.fillRect(p.x, p.y, p.w, layout.headH);
      ctx.restore();

      drawRoundedRect(ctx, p.x, p.y, 9, p.h, 4.5);
      ctx.fillStyle = g.color;
      ctx.fill();

      ctx.fillStyle = g.color;
      ctx.font = "800 " + layout.titleSize + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(truncateText(ctx, g.name.toUpperCase(), p.w - 84), p.x + 22, p.y + layout.headH * 0.54);

      const countTxt = String(g.items.length);
      ctx.font = "800 " + Math.max(14, layout.titleSize - 6) + "px system-ui, -apple-system, sans-serif";
      const cw = ctx.measureText(countTxt).width;
      const bW = cw + 16;
      const bH = Math.max(22, Math.round(layout.headH * 0.52));
      const bX = p.x + p.w - bW - 14;
      drawRoundedRect(ctx, bX, p.y + layout.headH * 0.54 - bH / 2, bW, bH, bH / 2);
      ctx.fillStyle = hexToRgba(g.color, 0.22);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(countTxt, bX + 8, p.y + layout.headH * 0.54 + 0.5);

      ctx.beginPath();
      ctx.moveTo(p.x + 14, p.y + layout.headH);
      ctx.lineTo(p.x + p.w - 14, p.y + layout.headH);
      ctx.strokeStyle = hexToRgba(g.color, 0.24);
      ctx.lineWidth = 1;
      ctx.stroke();

      const rowsPerCol = Math.ceil(g.items.length / innerCols);
      const innerGap = 28;
      const innerAreaW = p.w - 40;
      const singleColW = innerCols === 1 ? innerAreaW : (innerAreaW - innerGap) / 2;

      for (let k = 0; k < g.items.length; k++) {
        const item = g.items[k];
        const cIdx = innerCols === 1 ? 0 : Math.floor(k / rowsPerCol);
        const rIdx = innerCols === 1 ? k : (k % rowsPerCol);
        const rowX = p.x + 22 + cIdx * (singleColW + innerGap);
        const rowY = p.y + layout.headH + rIdx * layout.lineH + layout.lineH * 0.62;

        if (item.status === "must") {
          const hlH = Math.max(20, layout.lineH - 4);
          drawRoundedRect(ctx, rowX - 6, rowY - hlH / 2, singleColW + 6, hlH, 8);
          ctx.fillStyle = "rgba(245, 158, 11, 0.10)";
          ctx.fill();
        }
        drawArtistRow(ctx, item, rowX, rowY, singleColW - 4, layout.itemSize);
      }
    }
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(padX, H - footerH + 14);
    ctx.lineTo(W - padX, H - footerH + 14);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 19px system-ui, -apple-system, sans-serif";
    ctx.fillText("Monte o seu em: joaovitor57.github.io/up19-lineup", padX, H - 46);

    const ratioBadge = "SEM DATA  •  " + (chosenRatio === "9:16" ? "9:16" : "4:5");
    ctx.font = "700 17px system-ui, -apple-system, sans-serif";
    const rw = ctx.measureText(ratioBadge).width;
    ctx.fillStyle = "#fcd34d";
    ctx.fillText(ratioBadge, W - padX - rw, H - 46);

    return { canvas: canvas, ratio: chosenRatio, filename: deckCard.filename };
  }


  global.UP19Share = {
    buildDailyCardsDeck: buildDailyCardsDeck,
    buildStageCardsDeck: buildStageCardsDeck,
    buildPriorityCardsDeck: buildPriorityCardsDeck,
    generateSingleDayCardCanvas: generateSingleDayCardCanvas,
    generateSingleStageCardCanvas: generateSingleStageCardCanvas,
    generateSinglePriorityCardCanvas: generateSinglePriorityCardCanvas,
    generateItineraryCardCanvas: generateItineraryCardCanvas,
    collectItineraryGroups: collectItineraryGroups,
    generateCardCanvas: generateCardCanvas,
    buildPlainText: buildPlainText,
    collectSelectedGroups: collectSelectedGroups
  };
})(window);
