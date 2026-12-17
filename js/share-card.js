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
   * Constrói o baralho de cards "1 arquivo PNG por dia":
   * - Um card separado para cada dia que tiver blocos no Roteiro OU artistas selecionados com data.
   * - Se houver artistas selecionados em palcos ainda sem horário (e não alocados em nenhum dia),
   *   gera um card extra "Sem data" no final, ordenado por palco e ordem alfabética (A–Z).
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

    // Rastrear artistas já alocados em algum bloco do roteiro
    const scheduledArtistIds = new Set();
    Object.keys(itinerary).forEach(function (dId) {
      const list = itinerary[dId];
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const ids = list[i].artistIds || [];
        for (let k = 0; k < ids.length; k++) scheduledArtistIds.add(ids[k]);
      }
    });

    // Agrupar artistas marcados por dayIso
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
            name: info.stageName,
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

    // Montar 1 entrada do baralho para cada dia do festival que tiver conteúdo
    for (let d = 0; d < daysList.length; d++) {
      const day = daysList[d];
      const blocks = Array.isArray(itinerary[day.id]) ? itinerary[day.id] : [];
      const dayArtists = (selectedByDay[day.id] || []).slice();

      const entries = [];
      const coveredInDay = new Set();

      // 1. Blocos do Roteiro deste dia (se existirem)
      for (let b = 0; b < blocks.length; b++) {
        const blk = blocks[b];
        const stObj = blk.targetType === "stage" ? stageMap[blk.targetId] : null;
        const targetLabel = stObj ? stObj.name : (ACTIVITY_LABELS[blk.targetId] || "Atividade");
        const color = stObj ? stObj.color : (ACTIVITY_COLORS[blk.targetId] || "#94a3b8");
        const when = blk.time ? blk.time : (PERIOD_LABELS[blk.period] || "Dia");
        const sortMin = blk.time ? extractTimeStartMin(blk.time) : (PERIOD_SORT_MIN[blk.period] || 900);

        const linkedItems = [];
        const ids = blk.artistIds || [];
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

        entries.push({
          entryKind: "block",
          sortMin: sortMin,
          when: when,
          title: targetLabel,
          color: color,
          linkedItems: linkedItems,
          note: blk.note || ""
        });
      }

      // 2. Artistas selecionados com data neste dia que ainda não estejam em um bloco
      dayArtists.sort(function (a, b) {
        if (a.startMin !== b.startMin) return a.startMin - b.startMin;
        return a.name.localeCompare(b.name, "pt-BR");
      });

      for (let a = 0; a < dayArtists.length; a++) {
        const art = dayArtists[a];
        if (coveredInDay.has(art.id)) continue;
        const clockRange = art.startTime
          ? (art.endTime ? art.startTime + "–" + art.endTime : art.startTime)
          : "A definir";
        entries.push({
          entryKind: "artist",
          sortMin: art.startMin,
          when: clockRange,
          title: art.name,
          stageShort: art.stageShort,
          color: art.stageColor,
          status: art.status,
          linkedItems: [],
          note: ""
        });
      }

      if (entries.length === 0) continue;

      entries.sort(function (a, b) {
        if (a.sortMin !== b.sortMin) return a.sortMin - b.sortMin;
        return String(a.title || "").localeCompare(String(b.title || ""), "pt-BR");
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
        entries: entries,
        count: entries.length
      });
    }

    // 3. Card extra "Aguardando horários" (artistas sem data em ordem alfabética A–Z)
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
   * Renderiza 1 card PNG de alta resolução exclusivo para um único dia do baralho.
   */
  function generateSingleDayCardCanvas(lineup, state, deckCard, deckIndex, deckTotal) {
    // Se for o card "Sem data", reutiliza o visual por palco em ordem alfabética (A–Z)
    if (deckCard && deckCard.kind === "undated") {
      return generateUndatedCardCanvas(state, deckCard, deckIndex, deckTotal);
    }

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

    // Fundo gradiente tropical noturno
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
    const rawUser = ((state && state.userName) || "").trim();
    const headerTop = 64;

    if (!deckCard) {
      drawRoundedRect(ctx, padX, 340, W - padX * 2, 260, 24);
      ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
      ctx.stroke();
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "800 32px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Nenhum dia com atrações ainda", W / 2, 445);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("Marque seus DJs ou monte seu Roteiro para gerar 1 imagem por dia!", W / 2, 495);
      ctx.textAlign = "left";
      return { canvas: canvas, ratio: chosenRatio, filename: "up19-roteiro.png" };
    }

    // Badge edição + posição no baralho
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

    // Título gigante do Dia
    ctx.fillStyle = "#f8fafc";
    ctx.font = "900 54px system-ui, -apple-system, sans-serif";
    const dayHeading = deckCard.dayLabel + " • " + deckCard.weekdayFull;
    ctx.fillText(truncateText(ctx, dayHeading, W - padX * 2), padX, headerTop + 88);

    // Subtítulo com @handle e contagem
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 23px system-ui, -apple-system, sans-serif";
    const ownerPart = rawUser ? ("Roteiro de " + rawUser) : "Praia de Pratigi, Bahia";
    const countPart = deckCard.count + (deckCard.count === 1 ? " item" : " itens");
    ctx.fillText(truncateText(ctx, ownerPart + "  •  " + countPart, W - padX * 2), padX, headerTop + 136);

    // Legenda compacta
    ctx.font = "700 19px system-ui, -apple-system, sans-serif";
    let lx = padX;
    const ly = headerTop + 174;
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

    const headerH = 274;
    const footerH = 92;
    const availH = H - headerH - footerH;
    const availW = W - padX * 2;
    const entries = deckCard.entries || [];

    const scales = [1.18, 1.08, 1.0, 0.92, 0.85, 0.78, 0.72, 0.66, 0.60, 0.54];
    const colOptions = entries.length > 13 ? [1, 2] : [1];

    function simulateDay(cols, scale) {
      const colGap = 22;
      const rowGap = Math.round(12 * scale);
      const colW = cols === 1 ? availW : (availW - colGap) / 2;
      const timeSize = Math.round(22 * scale);
      const titleSize = Math.round(25 * scale);
      const subSize = Math.round(19 * scale);
      const lineStep = Math.round(26 * scale);
      const padV = Math.round(16 * scale);

      const measured = [];
      const colHeights = new Array(cols).fill(0);

      for (let i = 0; i < entries.length; i++) {
        const en = entries[i];
        let subLines = [];
        let noteLines = [];

        if (en.entryKind === "block") {
          const djStr = (en.linkedItems || []).map(function (it) {
            const sym = it.status ? (PRIORITY_SYMBOL[it.status] + " ") : "";
            return sym + it.name + (it.time ? " (" + it.time + ")" : "");
          }).join("  •  ");

          if (djStr) {
            ctx.font = "600 " + subSize + "px system-ui, -apple-system, sans-serif";
            subLines = wrapLines(ctx, djStr, colW - 44, cols === 1 ? 4 : 3);
          }
          if (en.note) {
            ctx.font = "500 " + Math.max(12, Math.round(subSize * 0.92)) + "px system-ui, -apple-system, sans-serif";
            noteLines = wrapLines(ctx, "📝 " + en.note, colW - 44, 2);
          }
        }

        const topH = Math.round(34 * scale);
        const bodyH = (subLines.length + noteLines.length) * lineStep;
        const cardH = topH + bodyH + padV * 2 - (bodyH > 0 ? Math.round(4 * scale) : Math.round(10 * scale));

        measured.push({ entry: en, subLines: subLines, noteLines: noteLines, h: cardH });
      }

      // Distribuição sequencial (coluna 1 de cima pra baixo, depois coluna 2) para manter ordem cronológica clara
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
        cols: cols,
        scale: scale,
        timeSize: timeSize,
        titleSize: titleSize,
        subSize: subSize,
        lineStep: lineStep,
        padV: padV,
        placements: placements
      };
    }

    let best = null;
    for (let cIdx = 0; cIdx < colOptions.length; cIdx++) {
      for (let sIdx = 0; sIdx < scales.length; sIdx++) {
        if (colOptions[cIdx] === 1 && scales[sIdx] < 0.72 && colOptions.indexOf(2) !== -1) break;
        const res = simulateDay(colOptions[cIdx], scales[sIdx]);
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
      const m = p.m;
      const en = m.entry;

      drawRoundedRect(ctx, p.x, p.y, p.w, m.h, 16);
      ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Barra lateral com cor oficial do palco/atividade
      drawRoundedRect(ctx, p.x, p.y, 8, m.h, 4);
      ctx.fillStyle = en.color;
      ctx.fill();

      const topY = p.y + best.padV + Math.round(14 * best.scale);

      if (en.entryKind === "artist") {
        // Linha cronológica direta de artista selecionado
        let curX = p.x + 22;

        // Símbolo prioridade
        ctx.fillStyle = PRIORITY_COLOR[en.status] || "#34d399";
        ctx.font = "900 " + best.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(PRIORITY_SYMBOL[en.status] || "✓", curX, topY);
        curX += Math.round(best.titleSize * 1.25);

        // Horário
        ctx.fillStyle = "#6ee7b7";
        ctx.font = "800 " + best.timeSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(en.when, curX, topY);
        curX += ctx.measureText(en.when).width + Math.round(16 * best.scale);

        // Palco à direita (pill discreta)
        let rightLimit = p.x + p.w - 18;
        if (en.stageShort) {
          const stFont = Math.max(12, Math.round(best.timeSize * 0.78));
          ctx.font = "800 " + stFont + "px system-ui, -apple-system, sans-serif";
          const stW = ctx.measureText(en.stageShort).width + 20;
          const stH = Math.round(28 * best.scale);
          const stX = rightLimit - stW;
          drawRoundedRect(ctx, stX, topY - stH / 2, stW, stH, stH / 2);
          ctx.fillStyle = "rgba(2, 6, 23, 0.65)";
          ctx.fill();
          ctx.strokeStyle = en.color;
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = "#e2e8f0";
          ctx.fillText(en.stageShort, stX + 10, topY + 1);
          rightLimit = stX - 12;
        }

        // Nome do DJ
        ctx.fillStyle = en.status === "must" ? "#fef3c7" : "#f8fafc";
        ctx.font = (en.status === "must" ? "800 " : "700 ") + best.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(truncateText(ctx, en.title, rightLimit - curX), curX, topY);
      } else {
        // Bloco de Roteiro (horário + palco/atividade + DJs vinculados + nota)
        let curX = p.x + 22;
        ctx.fillStyle = "#6ee7b7";
        ctx.font = "800 " + best.timeSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(en.when, curX, topY);
        curX += ctx.measureText(en.when).width + Math.round(14 * best.scale);

        ctx.fillStyle = "#f8fafc";
        ctx.font = "800 " + best.titleSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillText(truncateText(ctx, en.title, (p.x + p.w - 18) - curX), curX, topY);

        let subY = topY + Math.round(30 * best.scale);
        ctx.font = "600 " + best.subSize + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#cbd5e1";
        for (let l = 0; l < m.subLines.length; l++) {
          ctx.fillText(m.subLines[l], p.x + 22, subY);
          subY += best.lineStep;
        }

        ctx.font = "500 " + Math.max(12, Math.round(best.subSize * 0.92)) + "px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#94a3b8";
        for (let n = 0; n < m.noteLines.length; n++) {
          ctx.fillText(m.noteLines[n], p.x + 22, subY);
          subY += best.lineStep;
        }
      }
    }
    ctx.restore();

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

    const badgeRight = deckCard.dayLabel + "  •  " + (chosenRatio === "9:16" ? "9:16" : "4:5");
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
    const headerTop = 64;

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

    const headerH = 236;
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
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      drawRoundedRect(ctx, p.x, p.y, 8, p.h, 4);
      ctx.fillStyle = g.color;
      ctx.fill();

      ctx.fillStyle = g.color;
      ctx.font = "800 " + layout.titleSize + "px system-ui, -apple-system, sans-serif";
      ctx.fillText(truncateText(ctx, g.name.toUpperCase(), p.w - 80), p.x + 22, p.y + layout.headH * 0.56);

      const countTxt = String(g.items.length);
      ctx.font = "800 " + Math.max(14, layout.titleSize - 6) + "px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#94a3b8";
      const cw = ctx.measureText(countTxt).width;
      ctx.fillText(countTxt, p.x + p.w - cw - 18, p.y + layout.headH * 0.56);

      ctx.beginPath();
      ctx.moveTo(p.x + 20, p.y + layout.headH);
      ctx.lineTo(p.x + p.w - 18, p.y + layout.headH);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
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
    generateSingleDayCardCanvas: generateSingleDayCardCanvas,
    generateItineraryCardCanvas: generateItineraryCardCanvas,
    collectItineraryGroups: collectItineraryGroups,
    generateCardCanvas: generateCardCanvas,
    buildPlainText: buildPlainText,
    collectSelectedGroups: collectSelectedGroups
  };
})(window);
