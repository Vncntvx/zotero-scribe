#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const addonDir = path.join(root, ".scaffold/build/addon");
const outputName = `${pkg.name}-${pkg.version}.xpi`;
const outputPath = path.join(root, outputName);
const scaffoldXpi = path.join(root, `.scaffold/build/${pkg.name}.xpi`);

if (!fs.existsSync(path.join(addonDir, "manifest.json"))) {
  console.error("missing build output; run zotero-plugin build first");
  process.exit(1);
}
for (const file of [outputPath, scaffoldXpi]) {
  fs.rmSync(file, { force: true });
}
execFileSync("zip", ["-r", "-X", "-q", outputPath, ".", "-x", "*.DS_Store"], {
  cwd: addonDir,
});
fs.copyFileSync(outputPath, scaffoldXpi);
console.log(
  `packaged ${outputName} (${(fs.statSync(outputPath).size / 1024).toFixed(0)} KB)`,
);
