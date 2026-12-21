import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

import {
  getMatrixSelectionBounds,
  isMatrixCellInBounds,
  sumMatrixSelectionHours,
} from "../js/features/matrixSelection.js";

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("selected hours include day and night without leave codes or rounding noise", () => {
  const state = { dayHours: [7.2, 2, 0], nightHours: [0, 5, 0] };
  assert.equal(sumMatrixSelectionHours([
    { state, rowType: "day", index: 0 }, { state, rowType: "day", index: 1 },
    { state, rowType: "night", index: 1 }, { state, rowType: "day", index: 2 },
  ]), 14.2);
  assert.equal(sumMatrixSelectionHours([]), 0);
});
test("matrix selection creates a rectangle in either drag direction", () => {
  const bounds = getMatrixSelectionBounds(
    { rowIndex: 5, columnIndex: 8 },
    { rowIndex: 2, columnIndex: 3 },
  );

  assert.deepEqual(bounds, { minRow: 2, maxRow: 5, minColumn: 3, maxColumn: 8 });
  assert.equal(isMatrixCellInBounds({ rowIndex: 4, columnIndex: 6 }, bounds), true);
  assert.equal(isMatrixCellInBounds({ rowIndex: 6, columnIndex: 6 }, bounds), false);
});

test("admin matrix supports mouse range clearing without touching comments", async () => {
  const [admin, page, styles] = await Promise.all([
    read("js/admin.js"),
    read("admin.html"),
    read("styles/pages/admin.css"),
  ]);

  assert.match(admin, /function startMatrixSelection/);
  assert.match(admin, /event\.key !== "Delete" && event\.key !== "Backspace"/);
  assert.match(admin, /clearSelectedMatrixCells/);
  assert.match(admin, /scheduleSave\(\{ state \}\)/);
  assert.doesNotMatch(admin.match(/function clearSelectedMatrixCells\(\)[\s\S]*?\n\}/)?.[0] || "", /shiftComments/);
  assert.match(styles, /td\.matrix-cell-selected::after/);
});

test("range rendering touches the rectangle and its previous selection, never queries the whole grid", async () => {
  const source = await read("js/admin.js");
  const states = Array.from({ length: 120 }, () => ({ dayHours: Array(31).fill(8), nightHours: Array(31).fill(2), dayInputs: [], nightInputs: [] }));
  let lookups = 0, writes = 0;
  for (const [memberIndex, state] of states.entries()) for (const rowType of ["day", "night"]) {
    state[rowType === "day" ? "dayInputs" : "nightInputs"] = Array.from({ length: 31 }, (_, index) => {
      const classes = new Set(), input = { disabled: false, isConnected: true };
      input.context = { state, memberIndex, rowType, index, input, rowIndex: memberIndex * 2 + Number(rowType === "night"), columnIndex: index,
        cell: { classList: { add(name) { writes++; classes.add(name); }, remove(name) { writes++; classes.delete(name); } } } };
      return input;
    });
  }
  const badge = {};
  const context = vm.createContext({ getMatrixSelectionBounds, sumMatrixSelectionHours, matrixSelectionWasDragged: false,
    document: { getElementById: () => badge, querySelectorAll() { throw new Error("Full-grid query"); } },
    getMatrixRowContext(row) { const state = states[Math.floor(row / 2)]; return state ? { state, rowType: row % 2 ? "night" : "day" } : null; },
    getMatrixSelectionCell(input) { lookups++; return input.context; } });
  vm.runInContext(source.slice(source.indexOf("let matrixSelectedInputs ="), source.indexOf("function startMatrixSelection(")), context);
  vm.runInContext(source.match(/function selectedMatrixCells\(\) \{[\s\S]*?\n\}/)[0], context);
  const anchor = states[0].dayInputs[0].context, end = states[1].nightInputs[2].context;
  context.renderMatrixSelection(anchor, end);
  assert.equal(lookups, 12); assert.equal(writes, 12); assert.equal(context.selectedMatrixCells().length, 12);
  context.renderMatrixSelection(anchor, end);
  assert.equal(lookups, 12); assert.equal(writes, 12);
  states[1].nightInputs[2].disabled = true;
  assert.equal(context.selectedMatrixCells().length, 11);
  context.renderMatrixSelection(anchor, states[0].nightInputs[0].context);
  assert.equal(context.selectedMatrixCells().length, 2);
  assert.match(badge.textContent, /10/);
  context.clearMatrixSelection();assert.equal(context.selectedMatrixCells().length, 0);assert.equal(badge.hidden, true);
});

test("mobile focus coalesces viewport work while keeping the final selected day", async () => {
  const source = await read("js/admin.js");let queued = [], calls = [];
  const context = vm.createContext({ mobileSelectedIdx: 1, isMobileNow: () => true,
    requestAnimationFrame(callback) { queued.push(callback); return queued.length; },
    scrollTableToColumn(index) { calls.push(["scroll", index]); }, focusDayColumn(index) { calls.push(["highlight", index]); } });
  vm.runInContext('let mobileFocusRaf=0;\n'+source.match(/function requestMobileFocusSync\(\) \{[\s\S]*?\n\}/)[0], context);
  for (let i=0;i<20;i++) { context.mobileSelectedIdx=i;context.requestMobileFocusSync(); }
  assert.equal(queued.length, 1);queued.shift()();
  assert.deepEqual(calls, [["scroll", 19], ["highlight", 19]]);
  context.requestMobileFocusSync();assert.equal(queued.length, 1);
});
