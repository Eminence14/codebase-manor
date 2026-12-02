/**
 * Checks that every bundled demo snapshot in public/demo/*.json still parses
 * with parseSnapshot and still builds a HauntingModel and a ManorPlan.
 *
 * Usage: npm run check-demo
 * Exits 1 and names the file and the parser message on the first failure.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { buildHauntingModel } from "../src/core/hauntings";
import { buildManorPlan } from "../src/core/plan";
import { parseSnapshot } from "../src/core/snapshot";

async function main(): Promise<void> {
  const dir = path.resolve(process.cwd(), "public", "demo");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) {
    console.error("check-demo: no snapshots found in public/demo");
    process.exit(1);
  }
  let failed = false;
  for (const file of files) {
    const parsed = parseSnapshot(await readFile(path.join(dir, file), "utf8"));
    if ("kind" in parsed && "demoRepos" in parsed) {
      console.error(`FAIL ${file}: ${parsed.message}`);
      failed = true;
      continue;
    }
    const model = buildHauntingModel(parsed);
    const plan = buildManorPlan(parsed, model);
    console.log(
      `ok   ${file}: ${parsed.entries.length} entries, ${model.rooms.length} rooms, ${model.ghosts.length} ghosts, ${plan.placements.length} placements`,
    );
  }
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(`check-demo failed: ${err instanceof Error ? err.message : "unknown error"}`);
  process.exit(1);
});
