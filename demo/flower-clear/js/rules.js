/**
 * FlowerClear · 纯规则（可被游戏与 smoke 测试共用）
 */
(function (global) {
  function matchColor(flower) {
    if (!flower) return null;
    if (flower.mystery && !flower.revealed) return null;
    return flower.color;
  }

  function canDropOnto(toCol, segment) {
    if (!toCol || !segment || !segment.length) return false;
    if (toCol.locked || toCol.cleared) return false;
    if (toCol.flowers.length + segment.length > toCol.capacity) return false;

    const head = segment[0];
    const headMatch = matchColor(head);
    const hasHidden = segment.some((f) => f.mystery && !f.revealed);
    if (hasHidden && toCol.flowers.length > 0) return false;
    if (!headMatch && toCol.flowers.length > 0) return false;
    if (toCol.flowers.length === 0) return true;

    const bottom = toCol.flowers[toCol.flowers.length - 1];
    const bottomMatch = matchColor(bottom);
    if (!bottomMatch || !headMatch) return false;
    return bottomMatch === headMatch;
  }

  /**
   * 满容量且全部为本色（已揭晓）→ 应收盆
   */
  function columnIsComplete(col) {
    if (!col || !col.pot || col.locked || col.cleared || col._emptyBuffer) return false;
    if (col.flowers.length !== col.capacity) return false;
    for (let i = 0; i < col.flowers.length; i++) {
      const f = col.flowers[i];
      if (f.mystery && !f.revealed) return false;
      if (f.color !== col.pot) return false;
    }
    return true;
  }

  function findCompleteColumns(columns) {
    const out = [];
    for (let i = 0; i < columns.length; i++) {
      if (columnIsComplete(columns[i])) out.push(i);
    }
    return out;
  }

  /**
   * 找一步合法移动：{ fromCol, startIndex, toCol, segment }
   */
  function findHintMove(columns) {
    for (let from = 0; from < columns.length; from++) {
      const src = columns[from];
      if (!src || src.locked || src.cleared || !src.flowers.length) continue;
      for (let start = 0; start < src.flowers.length; start++) {
        const segment = src.flowers.slice(start);
        /* 同色连续段更优：若中间变色，仍允许从任意位带下段（规则如此） */
        for (let to = 0; to < columns.length; to++) {
          if (to === from) continue;
          if (canDropOnto(columns[to], segment)) {
            return { fromCol: from, startIndex: start, toCol: to, segment: segment.slice() };
          }
        }
      }
    }
    return null;
  }

  function cloneFlowers(flowers) {
    return flowers.map((f) => ({
      id: f.id,
      color: f.color,
      mystery: !!f.mystery,
      revealed: !!f.revealed,
    }));
  }

  function snapshotColumns(columns) {
    return columns.map((c) => ({
      pot: c.pot,
      flowers: cloneFlowers(c.flowers),
      capacity: c.capacity,
      locked: !!c.locked,
      unlockColor: c.unlockColor,
      cleared: !!c.cleared,
      _emptyBuffer: !!c._emptyBuffer,
      boxOpen: c.boxOpen || 0,
      slideIn: 0,
    }));
  }

  function restoreColumns(target, snap) {
    target.length = 0;
    for (let i = 0; i < snap.length; i++) {
      const s = snap[i];
      target.push({
        pot: s.pot,
        flowers: cloneFlowers(s.flowers),
        capacity: s.capacity,
        locked: s.locked,
        unlockColor: s.unlockColor,
        cleared: s.cleared,
        _emptyBuffer: s._emptyBuffer,
        boxOpen: s.boxOpen || 0,
        slideIn: 0,
        _hideFlowers: false,
        _collectFade: null,
        _collectScale: null,
      });
    }
  }

  global.FlowerClearRules = {
    matchColor,
    canDropOnto,
    columnIsComplete,
    findCompleteColumns,
    findHintMove,
    snapshotColumns,
    restoreColumns,
    cloneFlowers,
  };
})(typeof window !== "undefined" ? window : globalThis);
