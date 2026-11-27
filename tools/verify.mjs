#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skip = new Set([".scaffold", ".build", "docs", "tools", "node_modules"]);
const bad = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "pro" && dir.endsWith("content")) {
        bad.push(path.relative(root, file));
        continue;
      }
      walk(file);
    } else if (
      entry.name.endsWith(".enc") ||
      entry.name === "package-integrity.json"
    ) {
      bad.push(path.relative(root, file));
    }
  }
}
walk(root);
if (bad.length) {
  console.error("forbidden files:", bad.join(", "));
  process.exit(1);
}

for (const legacy of [
  "src/vendor/runtime.js",
  "src/vendor/runtime.d.ts",
  "addon/content/lib/agent.js",
  "addon/content/analyzer_worker_bin.js",
]) {
  if (fs.existsSync(path.join(root, legacy))) {
    console.error("legacy bundle still present in source tree:", legacy);
    process.exit(1);
  }
}

const businessModules = [
  "src/chat/ChatView.ts",
  "src/chat/ConversationStore.ts",
  "src/chat/Markdown.ts",
  "src/llm/OpenAIClient.ts",
  "src/zotero/ZoteroService.ts",
  "src/agent/ZoteroGPTPlainAgent.ts",
  "src/agent/tools.ts",
  "src/agent/Calculator.ts",
  "src/agent/TranslationDrafts.ts",
  "src/agent/TagSuggestionDrafts.ts",
  "src/agent/UndoJournal.ts",
  "src/models/ModelPicker.ts",
  "src/rag/EmbeddingIndex.ts",
  "src/citation/CitationService.ts",
  "src/vision/VisionService.ts",
  "src/memory/MemoryStore.ts",
  "src/literature/LiteratureService.ts",
  "src/web/WebPageService.ts",
  "src/zotero/LocalFileService.ts",
  "src/zotero/ResultSetStore.ts",
  "src/core/Meet.ts",
  "src/features/ChatFeature.ts",
  "src/features/MenuFeature.ts",
  "src/features/ReaderFeature.ts",
  "src/features/PreferencesPane.ts",
  "src/features/StandaloneWindow.ts",
];
for (const module of businessModules) {
  if (!fs.existsSync(path.join(root, module))) {
    console.error(`missing business module: ${module}`);
    process.exit(1);
  }
}
for (const dir of ["src/runtime", "src/agent/generated"]) {
  if (fs.existsSync(path.join(root, dir))) {
    console.error(`mechanical chunk directory still present: ${dir}`);
    process.exit(1);
  }
}

for (const sourceFile of fs
  .readdirSync(path.join(root, "src"), { recursive: true })
  .filter((name) => String(name).endsWith(".ts"))) {
  const source = fs.readFileSync(path.join(root, "src", sourceFile), "utf8");
  if (source.includes("@ts-nocheck")) {
    console.error(
      `generated source still suppresses type checking: src/${sourceFile}`,
    );
    process.exit(1);
  }
}

const mainPath = path.join(
  root,
  ".scaffold/build/addon/content/scripts/zoterogpt.js",
);
if (!fs.existsSync(mainPath)) {
  console.error("missing build output; run `npm run build` first");
  process.exit(1);
}
const main = fs.readFileSync(mainPath, "utf8");
if (
  fs.existsSync(path.join(root, ".scaffold/build/addon/content/lib/agent.js"))
) {
  console.error("stale agent bundle still in build output");
  process.exit(1);
}
if (
  fs.existsSync(
    path.join(root, ".scaffold/build/addon/content/analyzer_worker_bin.js"),
  )
) {
  console.error("stale precompiled analyzer worker still in build output");
  process.exit(1);
}
for (const token of [
  "ChatView",
  "OpenAIClient",
  "ZoteroService",
  "ToolRegistry",
  "EmbeddingIndex",
  "CitationService",
  "VisionService",
  "ModelPicker",
]) {
  if (!main.includes(token)) {
    console.error(`built bundle is missing business component: ${token}`);
    process.exit(1);
  }
}

for (const token of [
  "featureUsage",
  "feature-usage",
  "ethereal-usage",
  "tokenUsage",
  "X-Ethereal-Usage-Schema",
]) {
  const active = main
    .split("\n")
    .filter(
      (line) =>
        line.includes(token) &&
        !line.trimStart().startsWith("*") &&
        !line.trimStart().startsWith("//"),
    );
  if (active.length) {
    console.error("active telemetry reference:", token);
    process.exit(1);
  }
}

for (const marker of ["__ZOTEROGPT_PRO_ACTIONS__", "builtin-pro-actions"]) {
  if (!main.includes(marker)) {
    console.error("missing built-in action marker:", marker);
    process.exit(1);
  }
}
for (const marker of ["content/pro/", "pro-entry.js"]) {
  if (main.includes(marker)) {
    console.error("residual protected-module path:", marker);
    process.exit(1);
  }
}

const toolSource = fs.readFileSync(
  path.join(root, "src/agent/tools.ts"),
  "utf8",
);
const toolConstructors = [
  ...toolSource.matchAll(/this\.([A-Za-z0-9]+Tool)\(\)/g),
].map((match) => match[1]);
if (toolConstructors.length !== 52) {
  console.error(
    `expected 52 Agent tools, found ${toolConstructors.length}: ${toolConstructors.join(", ")}`,
  );
  process.exit(1);
}
for (const required of [
  "getAnchoredSelection",
  "getResultSetPage",
  "searchPdfText",
  "extractPdfPages",
  "getPdfEvidence",
  "analyzePdfPage",
  "hybridSearchLibrary",
  "searchRelatedLiterature",
  "addAnnotationsBatch",
  "undoAgentRun",
]) {
  if (!toolSource.includes(`"${required}"`)) {
    console.error(`missing required Agent tool: ${required}`);
    process.exit(1);
  }
}

const bootstrap = fs.readFileSync(
  path.join(root, "addon/bootstrap.js"),
  "utf8",
);
if (bootstrap.includes("scripts/vendor.js")) {
  console.error("bootstrap still preloads a second script");
  process.exit(1);
}
if ((bootstrap.match(/loadSubScriptWithOptions/g) ?? []).length !== 1) {
  console.error("bootstrap must load exactly one bundle");
  process.exit(1);
}

const prefs = fs.readFileSync(path.join(root, "addon/prefs.js"), "utf8");
for (const key of [
  "AIOutline.enable",
  "AIAnnotation.enable",
  "obsidianCanvas.enable",
  "noteSidePanel.enable",
  "readerSidePanel.enable",
  "reader.continuousSelection.enable",
  "UI.reader",
  "ZoteroGPTConnector.enable",
]) {
  if (prefs.includes(key)) {
    console.error("residual feature gate preference:", key);
    process.exit(1);
  }
}

const preferences = fs.readFileSync(
  path.join(root, "addon/content/preferences.xhtml"),
  "utf8",
);
for (const key of [
  "AIOutline.enable",
  "AIAnnotation.enable",
  "obsidianCanvas.enable",
  "noteSidePanel.enable",
  "readerSidePanel.enable",
  "reader.continuousSelection.enable",
  "UI.reader",
  "ZoteroGPTConnector.enable",
  "zotero-gpt-connector-enable",
]) {
  if (preferences.includes(key)) {
    console.error("residual feature gate switch:", key);
    process.exit(1);
  }
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "addon/manifest.json"), "utf8"),
);
if (manifest.applications?.zotero?.strict_min_version !== "10.0") {
  console.error("unexpected Zotero minimum version");
  process.exit(1);
}

for (const xpi of fs
  .readdirSync(path.join(root, ".scaffold/build"))
  .filter((name) => name.endsWith(".xpi"))) {
  const names = execFileSync(
    "unzip",
    ["-Z1", path.join(root, ".scaffold/build", xpi)],
    { encoding: "utf8" },
  ).split("\n");
  const forbidden = names.filter(
    (name) =>
      name.endsWith(".enc") ||
      name.endsWith("package-integrity.json") ||
      name.startsWith("addon/content/pro/"),
  );
  if (forbidden.length) {
    console.error("forbidden files in XPI:", forbidden.join(", "));
    process.exit(1);
  }
}

console.log("source verification: ok");
