import type { TaskCounts } from './types';

export interface TaskLine {
  /** Line content after the checkbox, trimmed. */
  text: string;
  done: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})/;
const TASK = /^\s*[-*+]\s+\[([xX ])\](.*)$/;
const MAX_TEXT = 200;

/**
 * Classify checkbox task lines in tasks.md text, in document order. Lines
 * inside fenced code blocks are ignored. Pure and never throws.
 */
function classifyTaskLines(text: string): TaskLine[] {
  const lines: TaskLine[] = [];
  try {
    let fenceChar: string | null = null;
    let fenceLen = 0;
    for (const line of String(text ?? '').split(/\r\n|\r|\n/)) {
      const fence = FENCE.exec(line);
      if (fenceChar === null) {
        if (fence) {
          fenceChar = fence[1][0];
          fenceLen = fence[1].length;
          continue;
        }
      } else {
        // A closing fence uses the same char, is at least as long, and has no info string.
        if (
          fence &&
          fence[1][0] === fenceChar &&
          fence[1].length >= fenceLen &&
          line.trim() === fence[1][0].repeat(line.trim().length)
        ) {
          fenceChar = null;
        }
        continue;
      }
      const m = TASK.exec(line);
      if (m) lines.push({ text: m[2].trim(), done: m[1] !== ' ' });
    }
  } catch {
    // never throw; return whatever was classified
  }
  return lines;
}

/** Count checkbox tasks in tasks.md text. Pure and never throws. */
export function countTasks(text: string): TaskCounts {
  const lines = classifyTaskLines(text);
  const done = lines.reduce((n, l) => n + (l.done ? 1 : 0), 0);
  const open = lines.length - done;
  return { done, open, total: done + open };
}

/** Task lines in document order, text trimmed and truncated to 200 chars. Never throws. */
export function extractTaskLines(text: string): TaskLine[] {
  return classifyTaskLines(text).map((l) => ({
    text: l.text.slice(0, MAX_TEXT),
    done: l.done,
  }));
}
