/**
 * Regenerates the bundled demo snapshots in public/demo/{id}.json by running
 * the real ingestion pipeline against GitHub.
 *
 * Usage: npm run build-demo   (optionally set GITHUB_TOKEN to raise rate limits)
 *
 * The token is only passed to ingestRepo; it is never written to output.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEMO_REPOS } from "../src/core/errors";
import { serializeSnapshot } from "../src/core/snapshot";
import { ingestRepo } from "../src/data/ingestionService";

async function main(): Promise<void> {
  const token = process.env.GITHUB_TOKEN || undefined;
  const outDir = path.resolve(process.cwd(), "public", "demo");
  await mkdir(outDir, { recursive: true });

  for (const demo of DEMO_REPOS) {
    const input = `${demo.owner}/${demo.repo}`;
    console.log(`Ingesting ${input} ...`);
    const result = await ingestRepo(input, { token });
    if ("kind" in result && "message" in result) {
      console.error(`Failed to ingest ${input}: ${result.message}`);
      process.exit(1);
    }
    const file = path.join(outDir, `${demo.id}.json`);
    await writeFile(file, serializeSnapshot(result), "utf8");
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  }
}

main().catch((err: unknown) => {
  console.error(`build-demo failed: ${err instanceof Error ? err.message : "unknown error"}`);
  process.exit(1);
});
