import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { Run } from "./types.ts";
import { logFile } from "./paths.ts";

export function atomicText(file: string, text: string) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID() + ".tmp";
  const fd = openSync(temp, "wx", 0o600);
  try {
    writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, file);
  const directory = openSync(dir, "r");
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
}
export function save(file: string, data: unknown) {
  atomicText(file, JSON.stringify(data, null, 2) + "\n");
}
export function read<T>(file: string): T | undefined {
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as T)
    : undefined;
}
export function log(
  run: Run,
  message: string,
  step = run.next,
  file = logFile,
) {
  mkdirSync(dirname(file), { recursive: true });
  const entry = JSON.stringify({
    time: new Date().toISOString(),
    run: run.id,
    cycle: run.cycle,
    step,
    message,
  });
  const fd = openSync(file, "a", 0o600);
  try {
    writeFileSync(fd, entry + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  console.log(entry);
}
