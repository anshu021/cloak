import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { steps } from "../src/types.ts";
import { inspectLog } from "../scripts/shift.mjs";

// In-memory unit test fixtures only. Never write them to a patrol log.
function fixture(minutes = 360) {
  const run = randomUUID();
  const rows = [];
  let cycle = 1;
  const add = (minute, step, message) => rows.push({
    run, time: new Date(minute * 60000).toISOString(), cycle, step, message,
  });
  const check = minute => steps.forEach((name, i) => {
    add(minute, i + 1, "START " + name);
    add(minute, i + 1, "DONE " + name);
  });
  add(0, 1, "Patrol started");
  check(0);
  for (let i = 1; i <= minutes; i++) add(i, 6, "Monitoring window active");
  cycle++;
  check(minutes);
  add(minutes, 6, "Patrol completed");
  return rows;
}
const encode = rows => rows.map(row => JSON.stringify(row) + "\n").join("");

test("shift export selects a single run and preserves its original lines", () => {
  const prior = fixture(1);
  const rows = fixture();
  const text = encode([...prior, ...rows]);
  const audit = inspectLog(text);
  assert.equal(audit.ready, true);
  assert.equal(audit.original, encode(rows));
  assert.equal(audit.cycles, 2);
  assert.equal(audit.heartbeats, 360);
  assert.equal(inspectLog(text, prior[0].run).ready, false);
});

test("a short, incomplete, interrupted or malformed shift cannot pass", () => {
  assert.equal(inspectLog(encode(fixture(359))).ready, false);
  const rows = fixture();
  assert.equal(inspectLog(encode(rows.slice(0, -1))).ready, false);
  const gap = rows.toSpliced(21, 5);
  assert.equal(inspectLog(encode(gap)).ready, false);
  assert.throws(() => inspectLog(encode(rows.toSpliced(5, 1))), /Unexpected/);
  assert.throws(() => inspectLog(encode(rows.toReversed())), /Missing patrol start/);
  assert.throws(() => inspectLog(encode([...rows, rows.at(-1)])), /after completion/);
  rows[12].time = "invalid";
  assert.throws(() => inspectLog(encode(rows)), /Invalid event time/);
});
