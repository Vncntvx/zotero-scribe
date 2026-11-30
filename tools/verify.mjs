#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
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
  "src/agent/ZoteroScribePlainAgent.ts",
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
  ".scaffold/build/addon/content/scripts",
  `${pkg.config.addonRef}.js`,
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

for (const marker of ["__ZOTEROSCRIBE_BUILTIN_ACTIONS__", "builtin-actions"]) {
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
if (/\u200b|\u200c|\u200d|\ufeff/.test(prefs)) {
  console.error("prefs.js contains invisible characters in a preference key");
  process.exit(1);
}
for (const stale of ["gpt-3.5-turbo", "updates.muisedestiny.xyz"]) {
  if (prefs.includes(stale)) {
    console.error("prefs.js contains stale default:", stale);
    process.exit(1);
  }
}
for (const key of [
  "AIOutline.enable",
  "AIAnnotation.enable",
  "obsidianCanvas.enable",
  "noteSidePanel.enable",
  "readerSidePanel.enable",
  "reader.continuousSelection.enable",
  "UI.reader",
  "ZoteroScribeConnector.enable",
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
for (const oldControl of [
  "gpt-chat-storage-directory",
  "zoteroscribe-table-container",
  "test-connectivity",
  'id="add-prompt"',
  'id="edit-prompt"',
  'id="move-up-prompt"',
  'id="move-down-prompt"',
]) {
  if (preferences.includes(oldControl)) {
    console.error(
      "preferences UI still contains a dead control id:",
      oldControl,
    );
    process.exit(1);
  }
}
if (!preferences.includes('href="zoteroscribe-preferences.ftl"')) {
  console.error("preferences pane is not linked to its Fluent catalog");
  process.exit(1);
}
for (const key of [
  "AIOutline.enable",
  "AIAnnotation.enable",
  "obsidianCanvas.enable",
  "noteSidePanel.enable",
  "readerSidePanel.enable",
  "reader.continuousSelection.enable",
  "UI.reader",
  "ZoteroScribeConnector.enable",
  "zotero-scribe-connector-enable",
]) {
  if (preferences.includes(key)) {
    console.error("residual feature gate switch:", key);
    process.exit(1);
  }
}

if (/rebuild|polygon/i.test(pkg.config.addonID)) {
  console.error("addon ID still contains the previous project identity");
  process.exit(1);
}
if (/rebuild/i.test(pkg.config.addonName)) {
  console.error("addon name still contains the previous project identity");
  process.exit(1);
}
for (const legacy of [
  "GPT Pro",
  "MuiseDestiny",
  "muisedestiny",
  "gitee.com/MuiseDestiny",
  "plugins.muisedestiny.xyz",
  "zoterogpt",
]) {
  const files = fs
    .readdirSync(root, { recursive: true })
    .filter((name) => typeof name === "string")
    .filter((name) => /\.(js|ts|xhtml|ftl|md)$/.test(name))
    .filter(
      (name) =>
        !name.startsWith(".scaffold/") && !name.startsWith("node_modules/"),
    );
  for (const file of files) {
    const pathName = path.join(root, file);
    if (fs.readFileSync(pathName, "utf8").includes(legacy)) {
      console.error(`legacy project identity remains: ${legacy} in ${file}`);
      process.exit(1);
    }
  }
}
if (fs.existsSync(path.join(root, "addon/content/icons/gpt.png"))) {
  console.error("legacy GPT icon is still packaged");
  process.exit(1);
}
if (!fs.existsSync(path.join(root, "LICENSE"))) {
  console.error("LICENSE is missing from the repository root");
  process.exit(1);
}
for (const locale of fs.readdirSync(path.join(root, "addon/locale"))) {
  if (!["en-US", "zh-CN"].includes(locale)) {
    console.error("unexpected locale left in the package:", locale);
    process.exit(1);
  }
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "addon/manifest.json"), "utf8"),
);
const builtManifestPath = path.join(
  root,
  ".scaffold/build/addon/manifest.json",
);
if (fs.existsSync(builtManifestPath)) {
  const builtManifest = JSON.parse(fs.readFileSync(builtManifestPath, "utf8"));
  const zoteroManifest = builtManifest.applications?.zotero;
  if (zoteroManifest?.id !== pkg.config.addonID) {
    console.error("built manifest has the wrong addon ID");
    process.exit(1);
  }
  const updateUrl = zoteroManifest?.update_url;
  if (!updateUrl) {
    console.error("built manifest must declare a non-empty update_url");
    process.exit(1);
  }
  if (/polygon\.org|rebuild|zoterogpt/i.test(updateUrl)) {
    console.error(
      "built manifest still points at the previous project:",
      updateUrl,
    );
    process.exit(1);
  }
}
if (manifest.applications?.zotero?.strict_min_version !== "10.0") {
  console.error("unexpected Zotero minimum version");
  process.exit(1);
}

const xpiPaths = fs
  .readdirSync(path.join(root, ".scaffold/build"))
  .filter((name) => name.endsWith(".xpi"))
  .map((name) => path.join(root, ".scaffold/build", name));
const rootXpiPath = path.join(root, `${pkg.name}-${pkg.version}.xpi`);
if (fs.existsSync(rootXpiPath)) xpiPaths.push(rootXpiPath);

for (const xpi of xpiPaths) {
  const names = execFileSync("unzip", ["-Z1", xpi], { encoding: "utf8" }).split(
    "\n",
  );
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
  const xpiManifest = JSON.parse(
    execFileSync("unzip", ["-p", xpi, "manifest.json"], {
      encoding: "utf8",
    }),
  );
  if (xpiManifest.applications?.zotero?.id !== pkg.config.addonID) {
    console.error("XPI manifest has the wrong addon ID:", xpi);
    process.exit(1);
  }
  const xpiUpdateUrl = xpiManifest.applications?.zotero?.update_url;
  if (!xpiUpdateUrl) {
    console.error("XPI manifest must declare a non-empty update_url:", xpi);
    process.exit(1);
  }
  if (/polygon\.org|rebuild|zoterogpt/i.test(xpiUpdateUrl)) {
    console.error("XPI manifest still points at the previous project:", xpi);
    process.exit(1);
  }
}

console.log("source verification: ok");
