/**
 * FlowerClear · 关卡定义
 * flowers 数组：自绳顶（近盆）→ 绳底；mystery:true 为问号灰花；locked+unlockColor 为木盒
 */
(function (global) {
  const { POT_COLORS, colorById } = global.FlowerClearColors;

  /**
   * columns[].flowers: string | { color, mystery? }
   * refillQueue: 收盆后右侧滑入的新列（中后期）
   */
  const LEVELS = [
    {
      id: 1,
      name: "第1关",
      target: 2,
      coins: 100,
      capacity: 3,
      refillQueue: [],
      columns: [
        { pot: "pink", flowers: ["blue", "pink", "blue"] },
        { pot: "blue", flowers: ["pink", "blue"] },
        { pot: "orange", flowers: [] },
        { pot: "pink", flowers: ["pink"] },
      ],
    },
    {
      id: 2,
      name: "第2关",
      target: 4,
      coins: 180,
      capacity: 4,
      refillQueue: [],
      columns: [
        { pot: "white", flowers: ["purple", "purple", "red", "white"] },
        { pot: "pink", flowers: ["pink", "pink", "blue"] },
        { pot: "blue", flowers: ["blue", "white", "white"] },
        { pot: "purple", flowers: ["red", "red", "purple"] },
        { pot: "red", flowers: [] },
        { pot: "orange", flowers: ["orange", "orange", "blue", "pink"] },
      ],
    },
    {
      id: 3,
      name: "第3关",
      target: 6,
      coins: 260,
      capacity: 4,
      refillQueue: [
        { pot: "green", flowers: ["green", "yellow", "red"] },
        { pot: "yellow", flowers: ["yellow", "green", "blue"] },
        { pot: "red", flowers: ["blue", "red", "yellow"] },
        { pot: "blue", flowers: ["green", "blue"] },
      ],
      columns: [
        { pot: "pink", flowers: ["orange", "pink", "purple"] },
        { pot: "blue", flowers: ["blue", "pink"] },
        { pot: "purple", flowers: ["purple", "orange", "blue"] },
        { pot: "red", flowers: [] },
        { pot: "orange", flowers: ["red", "orange"] },
        {
          pot: "white",
          flowers: ["white", { color: "pink", mystery: true }, "white"],
          locked: true,
          unlockColor: "pink",
        },
      ],
    },
  ];

  let _fid = 1;
  function nextFlowerId() {
    return "f" + _fid++;
  }

  function normalizeFlower(item) {
    if (typeof item === "string") {
      return { id: nextFlowerId(), color: item, mystery: false, revealed: true };
    }
    const mystery = !!item.mystery;
    return {
      id: nextFlowerId(),
      color: item.color,
      mystery,
      revealed: !mystery,
    };
  }

  function makeColumn(def, capacity) {
    const flowers = (def.flowers || []).slice(0, capacity).map(normalizeFlower);
    return {
      pot: def.pot,
      flowers,
      capacity: capacity || 5,
      locked: !!def.locked,
      unlockColor: def.unlockColor || null,
      cleared: false,
      slideIn: 0,
      boxOpen: 0,
    };
  }

  function makeLevelState(levelDef) {
    _fid = 1;
    const capacity = levelDef.capacity || 5;
    return {
      level: levelDef.id,
      name: levelDef.name,
      target: levelDef.target,
      coins: levelDef.coins,
      capacity,
      columns: levelDef.columns.map((c) => makeColumn(c, capacity)),
      refillQueue: (levelDef.refillQueue || []).map((c) => ({
        pot: c.pot,
        flowers: (c.flowers || []).slice(),
        locked: !!c.locked,
        unlockColor: c.unlockColor || null,
      })),
      collected: 0,
      shelf: [],
    };
  }

  global.FlowerClearLevels = {
    SLOT_COUNT: 5,
    POT_COLORS,
    LEVELS,
    colorById,
    makeLevelState,
    makeColumn,
    normalizeFlower,
    nextFlowerId,
  };
})(typeof window !== "undefined" ? window : globalThis);
