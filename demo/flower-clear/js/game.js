/**
 * FlowerClear · Sort Streak 风格竖屏原型
 * 规则：任意位拖段 · 空绳任意 / 非空同色下接 · 满绳本色收盆
 */
(function () {
  const { colorById } = window.FlowerClearColors;
  const { LEVELS, makeLevelState, makeColumn } = window.FlowerClearLevels;
  const Rules = window.FlowerClearRules;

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
  const btnHint = document.getElementById("btn-hint");
  const btnUndo = document.getElementById("btn-undo");
  const btnAddRope = document.getElementById("btn-add-rope");
  const toastEl = document.getElementById("toast");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const progressFill = document.getElementById("progress-fill");

  const MAX_ROPES = 7;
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
  let introChecked = false;
  let pointerActive = null;
  let undoStack = [];
  let hintFx = null; /* { fromCol, startIndex, toCol, until } */
  let toastTimer = null;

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

  /** 固定容量绳长：始终画到最后一个槽位 */
  function ropeEndY(col) {
    const cap = col.capacity || (state && state.capacity) || 5;
    return slotY(cap - 1) + layout.flowerR + 14;
  }

  function visibleColor(flower) {
    if (flower.mystery && !flower.revealed) return "mystery";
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
        t: 0,
        duration: 0.35,
      });
    }
  }

  function canDropSegment(toCol, segment) {
    return Rules.canDropOnto(state.columns[toCol], segment);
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

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  function updateToolButtons() {
    if (btnUndo) btnUndo.disabled = !undoStack.length || busy || won || !!drag;
    if (btnAddRope) {
      const atMax = state && state.columns.length >= MAX_ROPES;
      btnAddRope.disabled = !state || atMax || busy || won || !!drag;
    }
    if (btnHint) btnHint.disabled = !state || busy || won || !!drag;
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

    ctx.beginPath();
    ctx.ellipse(0, -ph * 0.42, pw * 0.48, ph * 0.18, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(60,40,30,0.12)";
    ctx.fill();

    drawRoundRect(-pw / 2, -ph * 0.35, pw, ph, 7 * s);
    ctx.fillStyle = c.pot;
    ctx.fill();

    ctx.fillStyle = "rgba(255,255,255,0.4)";
    drawRoundRect(-pw / 2 + 4 * s, -ph * 0.28, pw * 0.38, ph * 0.28, 4 * s);
    ctx.fill();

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

  function drawEmptySlot(cx, sy) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, sy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(120,90,60,0.35)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, sy, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(120,90,60,0.28)";
    ctx.fill();
    ctx.restore();
  }

  function drawWoodenBox(x, topY, bottomY, openT, unlockLabel) {
    const w = 52;
    const h = bottomY - topY + 10;
    ctx.save();
    ctx.translate(x, topY - 4);
    const lid = openT || 0;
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

    if (lid > 0) ctx.globalAlpha = 1 - lid;
    ctx.restore();
  }

  /** 直绳，无摆动 */
  function drawRope(cx, potColor, endY) {
    const c = colorById(potColor);
    ctx.save();
    ctx.strokeStyle = c.rope;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx, layout.beamY + 12);
    ctx.lineTo(cx, endY);
    ctx.stroke();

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

  function drawHintGlow(now) {
    if (!hintFx || now > hintFx.until) {
      hintFx = null;
      return;
    }
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(now / 180));
    const fromCx = colCenterX(hintFx.fromCol);
    const toCx = colCenterX(hintFx.toCol);
    ctx.save();
    ctx.globalAlpha = 0.35 * pulse;
    ctx.strokeStyle = "#7cb342";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(fromCx, slotY(hintFx.startIndex), layout.flowerR + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(toCx, layout.potY, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.55 * pulse;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(fromCx, slotY(hintFx.startIndex));
    ctx.lineTo(toCx, layout.potY + 24);
    ctx.stroke();
    ctx.restore();
  }

  function drawBoard(now) {
    ctx.clearRect(0, 0, W, H);

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#faf6f0");
    bg.addColorStop(0.55, "#f3ebe2");
    bg.addColorStop(1, "#ebe1d6");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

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
      const slide = col.slideIn || 0;
      if (slide > 0) {
        cx += (1 - easeOutCubic(1 - slide)) * (W * 0.55);
      }

      const potAlpha = col._collectFade != null ? col._collectFade : 1;
      const potScale = col._collectScale != null ? col._collectScale : 1;
      const potId = col.pot || "white";

      if (col.pot && !animations.some((a) => a.kind === "flyPot" && a.col === ci)) {
        drawPot(cx, layout.potY, potId, potScale, potAlpha);
      } else if (!col.pot) {
        ctx.save();
        ctx.globalAlpha = 0.35;
        drawPot(cx, layout.potY, "white", 0.85, 1);
        ctx.restore();
      }
      drawPeg(cx);

      const endY = ropeEndY(col);
      drawRope(cx, potId, endY);

      /* 固定容量空槽珠：一眼看出还能挂几朵 */
      const cap = col.capacity;
      for (let si = 0; si < cap; si++) {
        if (si >= col.flowers.length) {
          drawEmptySlot(cx, slotY(si));
        }
      }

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

        const rev = animations.find((a) => a.kind === "reveal" && a.flowerId === fl.id);
        if (rev) {
          const rt = Math.min(1, rev.t);
          scale *= 0.85 + 0.15 * Math.sin(rt * Math.PI);
        }

        drawFlowerAt(cx, fy, fl, scale, alpha, 0);
      }

      if (col.locked) {
        const unlockLabel = col.unlockColor ? colorById(col.unlockColor).label : "?";
        drawWoodenBox(cx, layout.ropeTop - 8, endY, col.boxOpen || 0, unlockLabel);
      }
    }

    if (drag) {
      for (let i = 0; i < drag.segment.length; i++) {
        drawFlowerAt(drag.x, drag.y + i * layout.slotStep, drag.segment[i], 1.12, 1, 6);
      }
    }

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
        const cx = colCenterX(a.col);
        for (let si = 0; si < a.flowers.length; si++) {
          const fl = a.flowers[si];
          const y0 = slotY(si);
          const y1 = layout.potY;
          const e = easeInOut(Math.min(1, t * 1.2 - si * 0.05));
          if (e <= 0) drawFlowerAt(cx, y0, fl, 1, 1);
          else drawFlowerAt(cx, y0 + (y1 - y0) * e, fl, 1 - e * 0.5, 1 - e);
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
        const cx = colCenterX(a.toCol);
        const startIdx = a.startIndex;
        for (let i = 0; i < a.segment.length; i++) {
          const targetY = slotY(startIdx + i);
          const y = a.y0 + i * layout.slotStep + (targetY - (a.y0 + i * layout.slotStep)) * e;
          const x = a.x0 + (cx - a.x0) * e;
          drawFlowerAt(x, y, a.segment[i], 1, 1);
        }
      }
    }

    drawHintGlow(now);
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
    updateToolButtons();
  }

  function pushUndoSnapshot(kind) {
    undoStack.push({
      kind: kind || "move",
      columns: Rules.snapshotColumns(state.columns),
      collected: state.collected,
      shelf: state.shelf.slice(),
      refillQueue: state.refillQueue.map((c) => ({
        pot: c.pot,
        flowers: (c.flowers || []).slice(),
        locked: !!c.locked,
        unlockColor: c.unlockColor || null,
      })),
    });
    if (undoStack.length > 40) undoStack.shift();
    updateToolButtons();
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
    if (!col || col.cleared) return false;
    if (animations.some((a) => a.kind === "collect" && a.col === colIndex)) return false;
    busy = true;
    updateToolButtons();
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
    return true;
  }

  /**
   * 可靠收盆检测：每次成功落子 / 开局 / 收盆结束 / 滑入结束都调用。
   * busy 时若已有 collect 动画在跑则排队等结束后再扫；数据层完整则立即开启动画。
   */
  function checkAllClears() {
    if (won || !state) return;
    if (busy && animations.some((a) => a.kind === "collect" || a.kind === "slideIn")) return;

    const hits = Rules.findCompleteColumns(state.columns);
    if (!hits.length) {
      busy = false;
      updateToolButtons();
      return;
    }
    /* 一次只收一个，收完 afterCollect / slideIn 会再调 */
    startCollect(hits[0]);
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
    col._collectFade = null;
    col._collectScale = null;

    state.shelf.push(pot);
    state.collected += 1;
    updateHud();
    tryUnlockBoxes(pot);

    if (state.collected >= state.target) {
      busy = false;
      setTimeout(() => showWin(), 700);
      return;
    }

    if (state.refillQueue.length > 0) {
      const next = state.refillQueue.shift();
      setTimeout(() => slideInColumn(colIndex, next), 420);
    } else {
      col.cleared = false;
      col.pot = null;
      col._emptyBuffer = true;
      col.locked = false;
      busy = false;
      updateToolButtons();
      checkAllClears();
    }
  }

  function slideInColumn(colIndex, def) {
    const capacity = state.capacity;
    const fresh = makeColumn(def, capacity);
    fresh.slideIn = 1;
    state.columns[colIndex] = fresh;
    busy = true;
    animations.push({
      kind: "slideIn",
      col: colIndex,
      t: 0,
      duration: 0.5,
    });
    updateToolButtons();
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
    updateToolButtons();
  }

  function applyDrop(fromCol, startIndex, toCol, segment, dropX, dropY) {
    pushUndoSnapshot("move");

    const from = state.columns[fromCol];
    from.flowers.splice(startIndex, segment.length);

    const startIndexTo = state.columns[toCol].flowers.length;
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

    /* 数据已提交：立即检测 + 落定后再检（防竞态） */
    checkAllClears();
    updateToolButtons();
  }

  function bounceBack(fromCol, startIndex, segment, x0, y0) {
    const cx = colCenterX(fromCol);
    const y1 = slotY(startIndex);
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

  /* ---------- tools: hint / undo / add-rope ---------- */

  function doHint() {
    if (!state || busy || won || drag) return;
    const move = Rules.findHintMove(state.columns);
    if (!move) {
      showToast("没有可用的移动");
      return;
    }
    hintFx = {
      fromCol: move.fromCol,
      startIndex: move.startIndex,
      toCol: move.toCol,
      until: performance.now() + 2200,
    };
    showToast("高亮了一处合法移动");
  }

  function doUndo() {
    if (!state || !undoStack.length || busy || won || drag) return;
    const snap = undoStack.pop();
    Rules.restoreColumns(state.columns, snap.columns);
    state.collected = snap.collected;
    state.shelf = snap.shelf.slice();
    state.refillQueue = snap.refillQueue.map((c) => ({
      pot: c.pot,
      flowers: (c.flowers || []).slice(),
      locked: !!c.locked,
      unlockColor: c.unlockColor || null,
    }));
    animations = animations.filter((a) => a.kind === "reveal" || a.kind === "unlockBox");
    hintFx = null;
    busy = false;
    updateHud();
    showToast("已撤销");
    checkAllClears();
  }

  function doAddRope() {
    if (!state || busy || won || drag) return;
    if (state.columns.length >= MAX_ROPES) {
      showToast("绳位已满（最多 " + MAX_ROPES + "）");
      return;
    }
    pushUndoSnapshot("add-rope");
    const buffer = makeColumn({ pot: "white", flowers: [] }, state.capacity);
    buffer.pot = null;
    buffer._emptyBuffer = true;
    state.columns.push(buffer);
    syncLayout();
    updateHud();
    showToast("已添加空绳");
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
    };
    hintFx = null;
    canvas.classList.add("dragging");
    updateToolButtons();
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (pointerActive != null && e.pointerId !== pointerActive) return;
    e.preventDefault();
    const p = pointerPos(e);
    drag.x = p.x - drag.offsetX;
    drag.y = p.y - drag.offsetY;
  }

  function endDrag(e) {
    if (!drag) return;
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
      drag = null;
      bounceBack(fromCol, startIndex, segment, dropX, dropY);
      updateToolButtons();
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

  function tickAnimations(dt) {
    introT += dt;
    if (!introChecked && introT >= 0.9 && state && !won) {
      introChecked = true;
      checkAllClears();
    }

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
        if (col) {
          col._collectFade = 1;
          col._collectScale = 1 - Math.min(1, a.t) * 0.05;
        }
        if (a.t >= 1) {
          done.push(a);
          afterCollect(a.col);
        }
      } else if (a.kind === "dropSettle") {
        if (a.t >= 1) {
          done.push(a);
          /* 落定后再扫一次收盆（修复仅依赖 setTimeout 的竞态） */
          checkAllClears();
        }
      } else if (a.kind === "bounceBack") {
        if (a.t >= 1) done.push(a);
      } else if (a.kind === "flyPot") {
        if (a.t >= 1) done.push(a);
      } else if (a.kind === "reveal") {
        if (a.t >= 1) done.push(a);
      } else if (a.t >= 1) {
        done.push(a);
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
      tickAnimations(dt);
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
    introChecked = false;
    undoStack = [];
    hintFx = null;
    overlay.hidden = true;
    overlay.classList.add("hidden");
    screenSelect.classList.remove("active");
    screenPlay.classList.add("active");
    updateHud();
    state.columns.forEach(revealMysteries);
  }

  btnRestart.addEventListener("click", () => startLevel(levelIndex));
  btnBack.addEventListener("click", () => showSelect());
  btnAgain.addEventListener("click", () => startLevel(levelIndex));
  btnNext.addEventListener("click", () => {
    if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1);
  });
  if (btnHint) btnHint.addEventListener("click", doHint);
  if (btnUndo) btnUndo.addEventListener("click", doUndo);
  if (btnAddRope) btnAddRope.addEventListener("click", doAddRope);

  bindInput();
  renderLevelSelect();
  showSelect();
  requestAnimationFrame(frame);

  /* 暴露给调试 / 自动化 */
  window.FlowerClearDebug = {
    checkAllClears,
    getState: () => state,
    columnIsComplete: Rules.columnIsComplete,
    findCompleteColumns: Rules.findCompleteColumns,
  };
})();
