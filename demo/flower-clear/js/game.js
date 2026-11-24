/**
 * FlowerClear · Sort Streak 风格竖屏原型
 * 规则：任意位拖段 · 空绳任意 / 非空同色下接 · 满绳本色收盆
 */
(function () {
  const { colorById, MYSTERY } = window.FlowerClearColors;
  const { LEVELS, SLOT_COUNT, makeLevelState, makeColumn } = window.FlowerClearLevels;

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const screenSelect = document.getElementById("screen-select");
  const screenPlay = document.getElementById("screen-play");
  const levelGrid = document.getElementById("level-grid");
  const shelfEl = document.getElementById("shelf");
  const elCollected = document.getElementById("collected");
  const elTarget = document.getElementById("target");
  const elLevel = document.getElementById("level-title");
  const elCoins = document.getElementById("coins");
  const btnRestart = document.getElementById("btn-restart");
  const btnBack = document.getElementById("btn-back");
  const btnAgain = document.getElementById("btn-again");
  const btnNext = document.getElementById("btn-next");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const progressFill = document.getElementById("progress-fill");

  const DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  const W = 390;
  const H = 640;

  canvas.width = W * DPR;
  canvas.height = H * DPR;
  canvas.style.width = "100%";
  canvas.style.maxWidth = W + "px";
  canvas.style.aspectRatio = W + " / " + H;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  /** @type {ReturnType<typeof makeLevelState>|null} */
  let state = null;
  let levelIndex = 0;
  let clearedLevels = loadCleared();
  let drag = null;
  let animations = [];
  let won = false;
  let busy = false;
  let introT = 0;
  let shakeCol = -1;
  let shakeUntil = 0;
  let pointerActive = null;

  const layout = {
    beamY: 92,
    potY: 62,
    ropeTop: 118,
    slotStep: 58,
    flowerR: 20,
    potW: 46,
    potH: 30,
  };

  function syncLayout() {
    const cap = state && state.capacity ? state.capacity : 5;
    const avail = H - layout.ropeTop - 70;
    layout.slotStep = Math.min(62, Math.max(42, avail / Math.max(cap, 1)));
    layout.flowerR = cap <= 3 ? 22 : cap <= 4 ? 20 : 18;
  }

  function loadCleared() {
    try {
      return JSON.parse(localStorage.getItem("fc_cleared") || "[]");
    } catch (_e) {
      return [];
    }
  }

  function saveCleared() {
    try {
      localStorage.setItem("fc_cleared", JSON.stringify(clearedLevels));
    } catch (_e) {
      /* ignore */
    }
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function colCount() {
    return state ? state.columns.length : 0;
  }

  function colW() {
    return W / Math.max(colCount(), 1);
  }

  function colCenterX(i) {
    return colW() * (i + 0.5);
  }

  function slotY(slotIndex) {
    return layout.ropeTop + slotIndex * layout.slotStep;
  }

  function flowerBottomY(col) {
    const n = Math.max(col.flowers.length, 1);
    return slotY(Math.max(n - 1, 0)) + layout.flowerR + 14;
  }

  function visibleColor(flower) {
    if (flower.mystery && !flower.revealed) return "mystery";
    return flower.color;
  }

  function matchColor(flower) {
    if (flower.mystery && !flower.revealed) return null;
    return flower.color;
  }

  function revealMysteries(col) {
    if (!col.flowers.length) return;
    const bottom = col.flowers[col.flowers.length - 1];
    if (bottom.mystery && !bottom.revealed) {
      bottom.revealed = true;
      animations.push({
        kind: "reveal",
        flowerId: bottom.id,
        colIndex: state.columns.indexOf(col),
        t: 0,
        duration: 0.35,
      });
    }
  }

  function canDropSegment(toCol, segment) {
    if (!segment.length) return false;
    const to = state.columns[toCol];
    if (to.locked || to.cleared) return false;
    if (to.flowers.length + segment.length > to.capacity) return false;

    const head = segment[0];
    const headMatch = matchColor(head);

    /* 未揭晓问号：只能进空绳 */
    const hasHidden = segment.some((f) => f.mystery && !f.revealed);
    if (hasHidden && to.flowers.length > 0) return false;
    if (!headMatch && to.flowers.length > 0) return false;

    if (to.flowers.length === 0) return true;

    const bottom = to.flowers[to.flowers.length - 1];
    const bottomMatch = matchColor(bottom);
    if (!bottomMatch || !headMatch) return false;
    return bottomMatch === headMatch;
  }

  function pickColumn(px) {
    const n = colCount();
    const i = Math.floor(px / colW());
    return i >= 0 && i < n ? i : -1;
  }

  function hitFlowerIndex(col, px, py) {
    const cx = colCenterX(state.columns.indexOf(col));
    for (let i = 0; i < col.flowers.length; i++) {
      const fy = slotY(i);
      if (Math.hypot(px - cx, py - fy) <= layout.flowerR * 1.55) return i;
    }
    return -1;
  }

  /* ---------- drawing ---------- */

  function drawRoundRect(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawPot(x, y, potId, scale, alpha) {
    const c = colorById(potId);
    const s = scale || 1;
    const pw = layout.potW * s;
    const ph = layout.potH * s;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(x, y);

    /* rim */
    ctx.beginPath();
    ctx.ellipse(0, -ph * 0.42, pw * 0.48, ph * 0.18, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(60,40,30,0.12)";
    ctx.fill();

    drawRoundRect(-pw / 2, -ph * 0.35, pw, ph, 7 * s);
    ctx.fillStyle = c.pot;
    ctx.fill();

    /* gloss */
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    drawRoundRect(-pw / 2 + 4 * s, -ph * 0.28, pw * 0.38, ph * 0.28, 4 * s);
    ctx.fill();

    /* emblem */
    ctx.beginPath();
    ctx.arc(0, ph * 0.05, 5 * s, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fill();

    ctx.restore();
  }

  function drawFlowerAt(x, y, flower, scale, alpha, lift) {
    const vid = visibleColor(flower);
    const c = colorById(vid);
    const r = layout.flowerR * (scale || 1);
    const liftY = lift || 0;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(x, y - liftY);

    /* soft shadow */
    ctx.beginPath();
    ctx.ellipse(0, r * 0.55, r * 0.7, r * 0.22, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(80,50,30,0.14)";
    ctx.fill();

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * r * 0.52;
      const py = Math.sin(a) * r * 0.52;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.5, 0, Math.PI * 2);
      const g = ctx.createRadialGradient(px - 2, py - 2, 1, px, py, r * 0.5);
      g.addColorStop(0, c.petal || c.flower);
      g.addColorStop(1, c.dark || c.flower);
      ctx.fillStyle = g;
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = vid === "mystery" ? "#d0d0d0" : "#ffd56a";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-r * 0.08, -r * 0.08, r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fill();

    if (vid === "mystery") {
      ctx.fillStyle = "#5a5a5a";
      ctx.font = "bold " + Math.round(r * 0.9) + "px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("?", 0, 1);
    }

    ctx.restore();
  }

  function drawWoodenBox(x, topY, bottomY, openT, unlockLabel) {
    const w = 52;
    const h = bottomY - topY + 10;
    ctx.save();
    ctx.translate(x, topY - 4);
    const lid = openT || 0;
    /* body */
    drawRoundRect(-w / 2, 0, w, h, 6);
    const wood = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    wood.addColorStop(0, "#c49a62");
    wood.addColorStop(0.5, "#e0b878");
    wood.addColorStop(1, "#b88848");
    ctx.fillStyle = wood;
    ctx.fill();
    ctx.strokeStyle = "rgba(80,50,20,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();

    /* slats */
    ctx.strokeStyle = "rgba(90,55,25,0.25)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const yy = (h * i) / 4;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 4, yy);
      ctx.lineTo(w / 2 - 4, yy);
      ctx.stroke();
    }

    if (lid < 0.85) {
      ctx.fillStyle = "#f0d060";
      drawRoundRect(-12, h * 0.4, 24, 20, 4);
      ctx.fill();
      ctx.strokeStyle = "#c09020";
      ctx.stroke();
      ctx.fillStyle = "#8a6010";
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(unlockLabel || "?", 0, h * 0.4 + 10);
    }

    if (lid > 0) {
      ctx.globalAlpha = 1 - lid;
    }

    ctx.restore();
  }

  function drawRope(cx, potColor, endY, sway) {
    const c = colorById(potColor);
    ctx.save();
    ctx.strokeStyle = c.rope;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    const mid = (layout.beamY + 14 + endY) / 2;
    ctx.beginPath();
    ctx.moveTo(cx, layout.beamY + 12);
    ctx.quadraticCurveTo(cx + (sway || 0), mid, cx, endY);
    ctx.stroke();

    /* knot */
    ctx.fillStyle = c.rope;
    ctx.beginPath();
    ctx.arc(cx, endY + 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBeam() {
    const margin = 10;
    const beamH = 16;
    const grad = ctx.createLinearGradient(0, layout.beamY, 0, layout.beamY + beamH);
    grad.addColorStop(0, "#e0b888");
    grad.addColorStop(0.5, "#c9945e");
    grad.addColorStop(1, "#a87040");
    drawRoundRect(margin, layout.beamY, W - margin * 2, beamH, 6);
    ctx.fillStyle = grad;
    ctx.fill();
    /* top highlight */
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    drawRoundRect(margin + 4, layout.beamY + 2, W - margin * 2 - 8, 4, 2);
    ctx.fill();
  }

  function drawPeg(cx) {
    ctx.beginPath();
    ctx.arc(cx, layout.beamY + 8, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#f5f0ea";
    ctx.fill();
    ctx.strokeStyle = "rgba(80,50,30,0.25)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function isDraggingFlower(flowerId) {
    return drag && drag.segment.some((f) => f.id === flowerId);
  }

  function drawBoard(now) {
    ctx.clearRect(0, 0, W, H);

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#faf6f0");
    bg.addColorStop(0.55, "#f3ebe2");
    bg.addColorStop(1, "#ebe1d6");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    /* soft vignette */
    const vg = ctx.createRadialGradient(W / 2, H * 0.4, 40, W / 2, H * 0.45, H * 0.7);
    vg.addColorStop(0, "rgba(255,255,255,0)");
    vg.addColorStop(1, "rgba(180,150,120,0.08)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    if (!state) return;

    drawBeam();

    const introProgress = Math.min(1, introT / 0.9);

    for (let ci = 0; ci < state.columns.length; ci++) {
      const col = state.columns[ci];
      if (col.cleared && !animations.some((a) => a.kind === "collect" && a.col === ci)) continue;

      let cx = colCenterX(ci);
      let slide = col.slideIn || 0;
      if (slide > 0) {
        cx += (1 - easeOutCubic(1 - slide)) * (W * 0.55);
      }

      let shakeX = 0;
      if (shakeCol === ci && now < shakeUntil) {
        shakeX = Math.sin((shakeUntil - now) * 0.05) * 6;
      }
      cx += shakeX;

      const potAlpha = col._collectFade != null ? col._collectFade : 1;
      const potScale = col._collectScale != null ? col._collectScale : 1;

      const potId = col.pot || "white";
      if (col.pot && !animations.some((a) => a.kind === "flyPot" && a.col === ci)) {
        drawPot(cx, layout.potY, potId, potScale, potAlpha);
      } else if (!col.pot) {
        /* empty transfer peg */
        ctx.save();
        ctx.globalAlpha = 0.35;
        drawPot(cx, layout.potY, "white", 0.85, 1);
        ctx.restore();
      }
      drawPeg(cx);

      const endY = flowerBottomY(col);
      const sway = drag && drag.fromCol === ci ? (drag.x - colCenterX(ci)) * 0.08 : 0;
      drawRope(cx, potId, endY, sway);

      /* flowers */
      for (let si = 0; si < col.flowers.length; si++) {
        const fl = col.flowers[si];
        if (isDraggingFlower(fl.id)) continue;
        if (col._hideFlowers) continue;
        if (
          animations.some(
            (a) =>
              (a.kind === "dropSettle" || a.kind === "bounceBack") &&
              a.segment.some((s) => s.id === fl.id)
          )
        ) {
          continue;
        }

        let fy = slotY(si);
        let scale = 1;
        let alpha = 1;
        let lift = 0;

        /* intro hang */
        if (introProgress < 1) {
          const delay = (ci * 0.08 + si * 0.06) / 0.9;
          const t = Math.max(0, Math.min(1, (introProgress - delay) / 0.35));
          if (t <= 0) {
            alpha = 0;
          } else {
            const e = easeOutBack(t);
            fy = layout.ropeTop - 40 + (slotY(si) - (layout.ropeTop - 40)) * e;
            scale = 0.6 + 0.4 * e;
            alpha = Math.min(1, t * 1.4);
          }
        }

        /* reveal flip */
        const rev = animations.find((a) => a.kind === "reveal" && a.flowerId === fl.id);
        if (rev) {
          const rt = Math.min(1, rev.t);
          scale *= 0.85 + 0.15 * Math.sin(rt * Math.PI);
        }

        drawFlowerAt(cx, fy, fl, scale, alpha, lift);
      }

      if (col.locked) {
        const unlockLabel = col.unlockColor ? colorById(col.unlockColor).label : "?";
        drawWoodenBox(cx, layout.ropeTop - 8, endY, col.boxOpen || 0, unlockLabel);
      }
    }

    /* drag ghost segment */
    if (drag) {
      const n = drag.segment.length;
      for (let i = 0; i < n; i++) {
        const fl = drag.segment[i];
        const fy = drag.y + i * layout.slotStep;
        drawFlowerAt(drag.x, fy, fl, 1.12, 1, 6);
      }
    }

    /* animations overlays */
    for (const a of animations) {
      if (a.kind === "flyPot") {
        const t = Math.min(1, a.t);
        const e = easeInOut(t);
        const x = a.x0 + (a.x1 - a.x0) * e;
        const y = a.y0 + (a.y1 - a.y0) * e - Math.sin(e * Math.PI) * 40;
        drawPot(x, y, a.pot, 0.55 + 0.45 * (1 - e * 0.4), 1 - e * 0.15);
      }
      if (a.kind === "collect") {
        const t = Math.min(1, a.t);
        const col = state.columns[a.col];
        if (!col) continue;
        const cx = colCenterX(a.col);
        for (let si = 0; si < a.flowers.length; si++) {
          const fl = a.flowers[si];
          const y0 = slotY(si);
          const y1 = layout.potY;
          const e = easeInOut(Math.min(1, t * 1.2 - si * 0.05));
          if (e <= 0) {
            drawFlowerAt(cx, y0, fl, 1, 1);
          } else {
            drawFlowerAt(cx, y0 + (y1 - y0) * e, fl, 1 - e * 0.5, 1 - e);
          }
        }
      }
      if (a.kind === "bounceBack") {
        const t = Math.min(1, a.t);
        const e = easeOutCubic(t);
        for (let i = 0; i < a.segment.length; i++) {
          const x = a.x0 + (a.x1 - a.x0) * e;
          const y = a.y0 + (a.y1 - a.y0) * e + i * layout.slotStep;
          drawFlowerAt(x, y, a.segment[i], 1.05, 1);
        }
      }
      if (a.kind === "dropSettle") {
        const t = Math.min(1, a.t);
        const e = easeOutBack(t);
        const col = state.columns[a.toCol];
        const cx = colCenterX(a.toCol);
        const startIdx = a.startIndex;
        for (let i = 0; i < a.segment.length; i++) {
          const targetY = slotY(startIdx + i);
          const y = a.y0 + i * layout.slotStep + (targetY - (a.y0 + i * layout.slotStep)) * e;
          const x = a.x0 + (cx - a.x0) * e;
          if (!col.flowers.some((f) => f.id === a.segment[i].id) || t < 0.95) {
            drawFlowerAt(x, y, a.segment[i], 1, 1);
          }
        }
      }
    }
  }

  /* ---------- game logic ---------- */

  function updateShelfDom() {
    shelfEl.innerHTML = "";
    const slots = Math.max(state.target, 8);
    for (let i = 0; i < slots; i++) {
      const div = document.createElement("div");
      if (i < state.shelf.length) {
        const potId = state.shelf[i];
        div.className = "shelf-pot filled";
        div.style.background = colorById(potId).pot;
        div.title = colorById(potId).label;
      } else {
        div.className = "shelf-pot empty";
      }
      shelfEl.appendChild(div);
    }
  }

  function updateHud() {
    if (!state) return;
    elCollected.textContent = String(state.collected);
    elTarget.textContent = String(state.target);
    elLevel.textContent = state.name;
    elCoins.textContent = String(state.coins + state.collected * 15);
    const pct = Math.min(100, (state.collected / state.target) * 100);
    progressFill.style.width = pct + "%";
    updateShelfDom();
  }

  function tryUnlockBoxes(collectedPot) {
    for (const col of state.columns) {
      if (col.locked && col.unlockColor === collectedPot) {
        animations.push({
          kind: "unlockBox",
          col,
          t: 0,
          duration: 0.45,
        });
      }
    }
  }

  function startCollect(colIndex) {
    const col = state.columns[colIndex];
    if (col.cleared || busy) return;
    busy = true;
    const flowers = col.flowers.slice();
    col._hideFlowers = true;
    animations.push({
      kind: "collect",
      col: colIndex,
      flowers,
      pot: col.pot,
      t: 0,
      duration: 0.45,
    });
  }

  function afterCollect(colIndex) {
    const col = state.columns[colIndex];
    const pot = col.pot;
    const cx = colCenterX(colIndex);

    animations.push({
      kind: "flyPot",
      col: colIndex,
      pot,
      x0: cx,
      y0: layout.potY,
      x1: W * 0.5,
      y1: -30,
      t: 0,
      duration: 0.55,
    });

    col.cleared = true;
    col.flowers = [];
    col._hideFlowers = false;

    state.shelf.push(pot);
    state.collected += 1;
    updateHud();
    tryUnlockBoxes(pot);

    if (state.collected >= state.target) {
      setTimeout(() => showWin(), 700);
      return;
    }

    /* slide in refill from right if queue has items; else leave empty transfer rope */
    if (state.refillQueue.length > 0) {
      const next = state.refillQueue.shift();
      setTimeout(() => slideInColumn(colIndex, next), 420);
    } else {
      col.cleared = false;
      col.pot = null;
      col._emptyBuffer = true;
      col.locked = false;
      busy = false;
      checkAllClears();
    }
  }

  function slideInColumn(colIndex, def) {
    const capacity = state.capacity;
    const fresh = makeColumn(def, capacity);
    fresh.slideIn = 1;
    state.columns[colIndex] = fresh;
    animations.push({
      kind: "slideIn",
      col: colIndex,
      t: 0,
      duration: 0.5,
    });
  }

  function columnIsComplete(col) {
    if (!col.pot || col.locked || col.cleared || col._emptyBuffer) return false;
    if (col.flowers.length !== col.capacity) return false;
    for (const f of col.flowers) {
      if (f.mystery && !f.revealed) return false;
      if (f.color !== col.pot) return false;
    }
    return true;
  }

  function checkAllClears() {
    if (won || busy) return;
    for (let i = 0; i < state.columns.length; i++) {
      if (columnIsComplete(state.columns[i])) {
        startCollect(i);
        return;
      }
    }
  }

  function showWin() {
    won = true;
    busy = false;
    if (!clearedLevels.includes(levelIndex)) {
      clearedLevels.push(levelIndex);
      saveCleared();
    }
    overlay.hidden = false;
    overlay.classList.remove("hidden");
    overlayTitle.textContent = "恭喜过关";
    overlayDesc.textContent = "已收集 " + state.collected + " / " + state.target + " 个花盆";
    btnNext.hidden = levelIndex >= LEVELS.length - 1;
    renderLevelSelect();
  }

  function applyDrop(fromCol, startIndex, toCol, segment, dropX, dropY) {
    const from = state.columns[fromCol];
    from.flowers.splice(startIndex, segment.length);

    const startIndexTo = state.columns[toCol].flowers.length;
    /* animate settle then commit visually — commit data now, hide during settle */
    state.columns[toCol].flowers.push(...segment);

    revealMysteries(state.columns[fromCol]);
    revealMysteries(state.columns[toCol]);

    animations.push({
      kind: "dropSettle",
      toCol,
      segment,
      startIndex: startIndexTo,
      x0: dropX,
      y0: dropY,
      t: 0,
      duration: 0.28,
    });

    setTimeout(() => {
      checkAllClears();
    }, 300);
  }

  function bounceBack(fromCol, startIndex, segment, x0, y0) {
    const cx = colCenterX(fromCol);
    const y1 = slotY(startIndex);
    shakeCol = fromCol;
    shakeUntil = performance.now() + 280;
    animations.push({
      kind: "bounceBack",
      fromCol,
      startIndex,
      segment,
      x0,
      y0,
      x1: cx,
      y1,
      t: 0,
      duration: 0.28,
    });
  }

  /* ---------- input ---------- */

  function pointerPos(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    let clientX;
    let clientY;
    if (e.touches && e.touches.length) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else if (e.changedTouches && e.changedTouches.length) {
      clientX = e.changedTouches[0].clientX;
      clientY = e.changedTouches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  }

  function onPointerDown(e) {
    if (won || busy || drag || introT < 0.85) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const p = pointerPos(e);
    const ci = pickColumn(p.x);
    if (ci < 0) return;
    const col = state.columns[ci];
    if (col.locked || col.cleared) return;
    const fi = hitFlowerIndex(col, p.x, p.y);
    if (fi < 0) return;

    const segment = col.flowers.slice(fi);
    pointerActive = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_err) {
      /* ok */
    }

    drag = {
      fromCol: ci,
      startIndex: fi,
      segment,
      x: colCenterX(ci),
      y: slotY(fi),
      offsetX: p.x - colCenterX(ci),
      offsetY: p.y - slotY(fi),
      pickup: 0,
    };
    canvas.classList.add("dragging");
  }

  function onPointerMove(e) {
    if (!drag || drag.ghostOnly) return;
    if (pointerActive != null && e.pointerId !== pointerActive) return;
    e.preventDefault();
    const p = pointerPos(e);
    drag.x = p.x - drag.offsetX;
    drag.y = p.y - drag.offsetY;
    drag.pickup = Math.min(1, (drag.pickup || 0) + 0.15);
  }

  function endDrag(e) {
    if (!drag || drag.ghostOnly) return;
    if (pointerActive != null && e.pointerId !== pointerActive) return;
    e.preventDefault();
    const p = pointerPos(e);
    const toCol = pickColumn(p.x);
    const { fromCol, startIndex, segment } = drag;
    const dropX = drag.x;
    const dropY = drag.y;

    let ok = false;
    if (toCol >= 0 && toCol !== fromCol && canDropSegment(toCol, segment)) {
      ok = true;
    }

    canvas.classList.remove("dragging");
    pointerActive = null;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch (_err) {
      /* ok */
    }

    if (ok) {
      drag = null;
      applyDrop(fromCol, startIndex, toCol, segment, dropX, dropY);
    } else {
      const returning = drag;
      drag = null;
      bounceBack(fromCol, startIndex, segment, dropX, dropY);
      void returning;
    }
  }

  function bindInput() {
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", onPointerDown, { passive: false });
    canvas.addEventListener("pointermove", onPointerMove, { passive: false });
    canvas.addEventListener("pointerup", endDrag, { passive: false });
    canvas.addEventListener("pointercancel", endDrag, { passive: false });
  }

  /* ---------- animations tick ---------- */

  function tickAnimations(dt, now) {
    introT += dt;
    const done = [];
    for (const a of animations) {
      a.t += dt / a.duration;
      if (a.kind === "unlockBox") {
        a.col.boxOpen = Math.min(1, a.t);
        if (a.t >= 1) {
          a.col.locked = false;
          done.push(a);
        }
      } else if (a.kind === "slideIn") {
        const col = state.columns[a.col];
        col.slideIn = Math.max(0, 1 - a.t);
        if (a.t >= 1) {
          col.slideIn = 0;
          busy = false;
          revealMysteries(col);
          done.push(a);
          checkAllClears();
        }
      } else if (a.kind === "collect") {
        const col = state.columns[a.col];
        col._collectFade = 1;
        col._collectScale = 1 - Math.min(1, a.t) * 0.05;
        if (a.t >= 1) {
          done.push(a);
          afterCollect(a.col);
        }
      } else if (a.kind === "flyPot") {
        if (a.t >= 1) done.push(a);
      } else if (a.kind === "dropSettle") {
        if (a.t >= 1) done.push(a);
      } else if (a.kind === "bounceBack") {
        if (a.t >= 1) done.push(a);
      } else if (a.kind === "reveal") {
        if (a.t >= 1) done.push(a);
      } else {
        if (a.t >= 1) done.push(a);
      }
    }
    for (const a of done) {
      const i = animations.indexOf(a);
      if (i >= 0) animations.splice(i, 1);
    }
  }

  let lastTs = 0;
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (screenPlay.classList.contains("active")) {
      tickAnimations(dt, ts);
      drawBoard(ts);
    }
    requestAnimationFrame(frame);
  }

  /* ---------- screens ---------- */

  function renderLevelSelect() {
    levelGrid.innerHTML = "";
    LEVELS.forEach((lv, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const unlocked = i === 0 || clearedLevels.includes(i - 1);
      const cleared = clearedLevels.includes(i);
      btn.className = "level-btn" + (unlocked ? " lit" : " locked") + (cleared ? " cleared" : "");
      btn.disabled = !unlocked;
      btn.innerHTML =
        '<span class="lv-num">' +
        lv.id +
        "</span>" +
        '<span class="lv-name">' +
        lv.name +
        "</span>" +
        (cleared ? '<span class="lv-star">★</span>' : unlocked ? '<span class="lv-dot"></span>' : '<span class="lv-lock">🔒</span>');
      btn.addEventListener("click", () => {
        if (!unlocked) return;
        startLevel(i);
      });
      levelGrid.appendChild(btn);
    });
  }

  function showSelect() {
    screenSelect.classList.add("active");
    screenPlay.classList.remove("active");
    overlay.hidden = true;
    overlay.classList.add("hidden");
    renderLevelSelect();
  }

  function startLevel(index) {
    levelIndex = index;
    const def = LEVELS[index];
    state = makeLevelState(def);
    syncLayout();
    won = false;
    busy = false;
    drag = null;
    animations = [];
    introT = 0;
    shakeCol = -1;
    overlay.hidden = true;
    overlay.classList.add("hidden");
    screenSelect.classList.remove("active");
    screenPlay.classList.add("active");
    updateHud();

    /* reveal any already-at-bottom mysteries */
    state.columns.forEach(revealMysteries);
  }

  btnRestart.addEventListener("click", () => startLevel(levelIndex));
  btnBack.addEventListener("click", () => showSelect());
  btnAgain.addEventListener("click", () => startLevel(levelIndex));
  btnNext.addEventListener("click", () => {
    if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1);
  });

  bindInput();
  renderLevelSelect();
  showSelect();
  requestAnimationFrame(frame);
})();
