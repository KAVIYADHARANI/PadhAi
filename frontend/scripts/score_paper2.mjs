/**
 * Scores looking-away study files with the app's own detector code. From frontend/:
 *
 *     npm run score:paper2 -- --out D:/Paper2/report D:/Paper2/files
 *
 * Files from the authors' rehearsal or with made-up numbers need --not-results.
 * Keep the files and the report outside the repository: it is public.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string" }, "not-results": { type: "boolean", default: false } },
});

if (!values.out || positionals.length === 0) {
  console.error("Usage: npm run score:paper2 -- --out <new folder> [--not-results] <folder or file.json> ...");
  process.exit(1);
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: "custom",
});

try {
  const { checkStudyFile } = await server.ssrLoadModule("/src/study/protocol.ts");
  const { buildReport } = await server.ssrLoadModule("/src/study/score.ts");
  const names = positionals.flatMap((name) =>
    statSync(name).isDirectory()
      ? readdirSync(name).filter((f) => f.endsWith(".json")).map((f) => path.join(name, f))
      : [name]
  );
  const files = names.map((name) => checkStudyFile(JSON.parse(readFileSync(name, "utf8")), path.basename(name)));
  if (!values["not-results"] && files.some((f) => f.purpose !== "participant")) {
    throw new Error("Some files are not from participants. Add --not-results to test the script with them.");
  }
  if (existsSync(values.out)) throw new Error(`${values.out} already exists. Choose a new folder.`);

  const commit = git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain") ? " with uncommitted changes" : "");
  const report = buildReport(files, commit);
  mkdirSync(values.out, { recursive: true });
  writeFileSync(path.join(values.out, "report.md"), report.markdown);
  writeFileSync(path.join(values.out, "trials.csv"), report.trialsCsv);
  writeFileSync(path.join(values.out, "people.json"), JSON.stringify(report.people, null, 2));
  console.log(`Scored ${files.length} file(s). Report: ${path.resolve(values.out, "report.md")}`);
} catch (error) {
  console.error(`Not scored. ${error.message}`);
  process.exitCode = 1;
} finally {
  await server.close();
}
