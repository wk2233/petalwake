/**
 * Regression smoke: full matching rope must be detected as collectible.
 * Run: node test/smoke-collect.mjs
 */
import { createRequire } from "module";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import vm from "vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function loadIife(path, sandbox) {
  const code = readFileSync(path, "utf8");
  vm.runInNewContext(code, sandbox, { filename: path });
}

const sandbox = { console, globalThis: {} };
sandbox.window = sandbox;
sandbox.global = sandbox;
sandbox.globalThis = sandbox;
loadIife(join(root, "js/colors.js"), sandbox);
loadIife(join(root, "js/rules.js"), sandbox);
loadIife(join(root, "js/levels.js"), sandbox);

const { columnIsComplete, findCompleteColumns, canDropOnto, findHintMove } =
  sandbox.FlowerClearRules;
const { makeLevelState, makeColumn, LEVELS } = sandbox.FlowerClearLevels;

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log("OK:", msg);
}

/* --- complete detection --- */
{
  const col = makeColumn({ pot: "pink", flowers: ["pink", "pink", "pink"] }, 3);
  assert(columnIsComplete(col) === true, "full matching pink rope is complete");
}

{
  const col = makeColumn({ pot: "pink", flowers: ["pink", "blue", "pink"] }, 3);
  assert(columnIsComplete(col) === false, "mismatched rope not complete");
}

{
  const col = makeColumn({ pot: "blue", flowers: ["blue", "blue"] }, 3);
  assert(columnIsComplete(col) === false, "under-capacity not complete");
}

{
  const col = makeColumn(
    { pot: "white", flowers: ["white", { color: "white", mystery: true }, "white"] },
    3
  );
  /* mystery unrevealed */
  assert(columnIsComplete(col) === false, "unrevealed mystery blocks collect");
  col.flowers[1].revealed = true;
  assert(columnIsComplete(col) === true, "revealed matching mystery allows collect");
}

{
  const col = makeColumn({ pot: "orange", flowers: [] }, 3);
  col.pot = null;
  col._emptyBuffer = true;
  assert(columnIsComplete(col) === false, "empty buffer never collects");
}

/* --- after simulated drop, findCompleteColumns --- */
{
  const state = makeLevelState(LEVELS[0]);
  /* Build a complete blue column by hand */
  const blueCol = state.columns.find((c) => c.pot === "blue");
  blueCol.flowers = [
    { id: "a", color: "blue", mystery: false, revealed: true },
    { id: "b", color: "blue", mystery: false, revealed: true },
    { id: "c", color: "blue", mystery: false, revealed: true },
  ];
  const hits = findCompleteColumns(state.columns);
  assert(hits.length === 1, "exactly one complete column after fill");
  assert(state.columns[hits[0]].pot === "blue", "complete column is blue pot");
}

/* --- canDropOnto + hint --- */
{
  const empty = makeColumn({ pot: "orange", flowers: [] }, 3);
  const seg = [{ id: "1", color: "pink", mystery: false, revealed: true }];
  assert(canDropOnto(empty, seg) === true, "empty accepts any");
  const pinkish = makeColumn({ pot: "pink", flowers: ["blue"] }, 3);
  assert(canDropOnto(pinkish, seg) === false, "mismatch blocked");
  const blueBottom = makeColumn({ pot: "pink", flowers: ["blue"] }, 3);
  const blueSeg = [{ id: "2", color: "blue", mystery: false, revealed: true }];
  assert(canDropOnto(blueBottom, blueSeg) === true, "same-color attach ok");
}

{
  const state = makeLevelState(LEVELS[0]);
  const hint = findHintMove(state.columns);
  assert(hint !== null, "level 1 has at least one legal hint move");
}

console.log("\nALL COLLECT SMOKE TESTS PASSED");
