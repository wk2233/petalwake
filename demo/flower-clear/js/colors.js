/**
 * FlowerClear · 花盆 / 花朵 / 绳配色（对齐 Sort Streak 软彩）
 */
(function (global) {
  const POT_COLORS = [
    { id: "white", pot: "#f2f0f5", flower: "#ece8f2", rope: "#d8d4e0", label: "白", petal: "#e8e4f0", dark: "#c8c4d4" },
    { id: "pink", pot: "#f5a8c8", flower: "#ff6eb0", rope: "#f090b8", label: "粉", petal: "#ff8cc4", dark: "#e05090" },
    { id: "blue", pot: "#5eb8f0", flower: "#2a9aef", rope: "#4aa8e8", label: "蓝", petal: "#4ab0f5", dark: "#1a78c8" },
    { id: "purple", pot: "#b898f0", flower: "#9a68e8", rope: "#a888e0", label: "紫", petal: "#b080f0", dark: "#7848c8" },
    { id: "red", pot: "#f07070", flower: "#ef4040", rope: "#e88080", label: "红", petal: "#f06060", dark: "#c82828" },
    { id: "orange", pot: "#ffb050", flower: "#ff9020", rope: "#f0a040", label: "橙", petal: "#ffa040", dark: "#e07010" },
    { id: "green", pot: "#7ecf6a", flower: "#4caf50", rope: "#6bbb58", label: "绿", petal: "#6bc45a", dark: "#388e3c" },
    { id: "yellow", pot: "#f5d060", flower: "#f0c020", rope: "#e8c048", label: "黄", petal: "#f5d040", dark: "#d0a010" },
  ];

  const MYSTERY = {
    id: "mystery",
    pot: "#9a9a9a",
    flower: "#a8a8a8",
    rope: "#8a8a8a",
    label: "?",
    petal: "#b0b0b0",
    dark: "#707070",
  };

  function colorById(id) {
    if (id === "mystery") return MYSTERY;
    return POT_COLORS.find((c) => c.id === id) || POT_COLORS[0];
  }

  function potByIndex(index) {
    return POT_COLORS[index % POT_COLORS.length];
  }

  global.FlowerClearColors = {
    POT_COLORS,
    MYSTERY,
    colorById,
    potByIndex,
  };
})(typeof window !== "undefined" ? window : globalThis);
