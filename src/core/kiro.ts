import type { TaskCounts } from './types';

const FENCE = /^\s*(`{3,}|~{3,})/;
const TASK = /^\s*[-*+]\s+\[([xX ])\]/;

/**
 * Count checkbox tasks in tasks.md text. Lines inside fenced code blocks are
 * ignored. Pure and never throws.
 */
export function countTasks(text: string): TaskCounts {
  let done = 0;
  let open = 0;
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
      if (m) {
        if (m[1] === ' ') open++;
        else done++;
      }
    }
  } catch {
    // never throw; return whatever was counted
  }
  return { done, open, total: done + open };
}
