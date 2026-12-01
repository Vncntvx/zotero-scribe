import { config } from "../../package.json";
import { getPref, setPref } from "../utils/prefs";
import { OpenAIClient } from "../llm/OpenAIClient";
import { EmbeddingClient } from "../rag/EmbeddingClient";
import {
  SAVED_CONFIG_KEYS,
  applySavedConfig,
  captureCurrentConfig,
  deleteSavedConfig,
  readSavedConfigs,
  renameSavedConfig,
  saveCurrentConfig,
} from "../config/SavedConfigs";
import { chooseDirectory } from "../utils/directoryPicker";
import { getConnectorService } from "../connector/ConnectorService";

const PREF_PREFIX = config.prefsPrefix;

interface PromptEntry {
  name: string;
  text: string;
}

interface BoundField {
  field: Element;
  pref: string;
  checkbox: boolean;
  select: boolean;
  range: boolean;
}

/**
 * Registers the pane with a stable id, so Zotero can remember the selected
 * preferences pane across restarts. `defaultXUL` keeps the XUL/HTML fragment
 * layout intact when the pane is embedded in the preferences window.
 */
export async function registerPreferencePane(): Promise<void> {
  await Zotero.PreferencePanes.register({
    pluginID: config.addonID,
    label: config.addonName,
    image: "content/icons/favicon.png",
    src: "content/preferences.xhtml",
    id: `zotero-prefpane-${config.addonRef}`,
    defaultXUL: true,
  });
}

/**
 * Binds the controls in the original section/tab layout. Every visible control
 * below either writes a preference consumed by runtime code, or invokes an
 * implemented operation (test, directory picker, prompt CRUD, saved-config
 * activation). There are no decorative Pro placeholders.
 */
export async function registerPreferences(win: Window): Promise<void> {
  addon.data.prefs = { window: win };
  const doc = win.document;
  bindTabs(doc);
  bindPreferenceFields(doc);
  bindApiControls(win);
  bindAdvancedSettings(win);
  bindStorage(win);
  bindSavedConfigs(win);
  bindConnectivity(win);
  bindPrompts(win);
  bindAgentSettings(win);
  bindConnectorSettings(win);
  bindObsidianSettings(win);
  refreshUsage(doc);
  syncPreferenceFields(doc);
  win.setTimeout(() => syncPreferenceFields(doc), 0);
}

/* -------------------------------------------------------------------------- */
/* Tabs                                                                        */
/* -------------------------------------------------------------------------- */

function bindTabs(doc: Document): void {
  const navs = doc.querySelectorAll<HTMLElement>(".gpt-tabs-nav");
  for (const nav of navs) {
    const buttons = [
      ...(nav as HTMLElement).querySelectorAll(".gpt-tab-btn"),
    ] as HTMLButtonElement[];
    const prefKey = nav.getAttribute("data-pref-key");
    const targets = buttons
      .map((button) => button.getAttribute("data-target") ?? "")
      .filter(Boolean);
    let preferred = prefKey ? String(readRawPref(prefKey) ?? "") : "";
    if (!targets.includes(preferred)) {
      preferred =
        buttons
          .find((button) => button.getAttribute("data-active") === "true")
          ?.getAttribute("data-target") ??
        targets[0] ??
        "";
    }
    if (preferred) activateTab(nav, preferred);
    for (const button of buttons) {
      button.addEventListener("click", () => {
        const target = button.getAttribute("data-target");
        if (!target) return;
        activateTab(nav, target);
        if (prefKey) setRawPref(prefKey, target);
      });
    }
    const parent = nav.parentElement as HTMLElement | null;
    const prev = parent?.querySelector(".gpt-tab-prev") as HTMLElement | null;
    const next = parent?.querySelector(".gpt-tab-next") as HTMLElement | null;
    const updateArrows = () => {
      if (!parent) return;
      const overflow = nav.scrollWidth > nav.clientWidth + 1;
      if (parent) {
        if (overflow) parent.setAttribute("data-overflow", "true");
        else parent.removeAttribute("data-overflow");
      }
      if (prev)
        prev.toggleAttribute("disabled", !overflow || nav.scrollLeft <= 0);
      if (next) {
        next.toggleAttribute(
          "disabled",
          !overflow || nav.scrollLeft >= nav.scrollWidth - nav.clientWidth - 1,
        );
      }
    };
    prev?.addEventListener("click", () =>
      nav.scrollBy({ left: -160, behavior: "smooth" }),
    );
    next?.addEventListener("click", () =>
      nav.scrollBy({ left: 160, behavior: "smooth" }),
    );
    nav.addEventListener("scroll", updateArrows, { passive: true });
    nav.ownerDocument.defaultView?.addEventListener("resize", updateArrows);
    updateArrows();
    nav.ownerDocument.defaultView?.setTimeout(updateArrows, 0);
  }
}

function activateTab(nav: HTMLElement, target: string): void {
  const buttons = [...nav.querySelectorAll<HTMLButtonElement>(".gpt-tab-btn")];
  for (const button of buttons) {
    const active = button.getAttribute("data-target") === target;
    if (active) button.setAttribute("data-active", "true");
    else button.removeAttribute("data-active");
    button.setAttribute("aria-selected", String(active));
  }
  const panelHost = (nav.closest(".gpt-card-pad") ??
    nav
      .closest(".gpt-card")
      ?.querySelector(".gpt-card-pad")) as HTMLElement | null;
  const panels = panelHost
    ? [...panelHost.querySelectorAll<HTMLElement>(".gpt-tab-content")]
    : ([
        ...(nav.ownerDocument as Document).querySelectorAll(".gpt-tab-content"),
      ] as HTMLElement[]);
  for (const panel of panels) {
    const active = panel.id === target;
    panel.hidden = !active;
    panel.style.display = active ? "block" : "none";
  }
  const indicator = nav.querySelector<HTMLElement>(".gpt-tab-indicator");
  const button = nav.querySelector<HTMLButtonElement>(
    `.gpt-tab-btn[data-target="${target.replace(/"/g, '\\"')}"]`,
  );
  if (indicator && button) {
    indicator.style.width = `${button.getBoundingClientRect().width}px`;
    indicator.style.transform = `translateX(${button.offsetLeft}px)`;
  }
}

/* -------------------------------------------------------------------------- */
/* Generic preference fields                                                   */
/* -------------------------------------------------------------------------- */

function bindPreferenceFields(doc: Document): void {
  const controls = [
    ...doc.querySelectorAll<Element>("[data-pref], [preference]"),
  ];
  const bound: BoundField[] = [];
  for (const element of controls) {
    const local = element.localName.toLowerCase();
    if (local === "label" || local === "description") continue;
    const pref = prefKey(element);
    if (!pref) continue;
    const type = (element.getAttribute("type") ?? "").toLowerCase();
    const entry: BoundField = {
      field: element,
      pref,
      checkbox: local === "checkbox" || type === "checkbox",
      select: local === "select" || local === "menulist",
      range: type === "range" || type === "number",
    };
    bound.push(entry);
    const primaryEvent = entry.checkbox
      ? local === "checkbox"
        ? "command"
        : "change"
      : entry.select
        ? "change"
        : "input";
    element.addEventListener(primaryEvent, () => writeField(entry));
    if (entry.checkbox && local !== "checkbox") {
      element.addEventListener("command", () => writeField(entry));
    } else if (!entry.checkbox && !entry.select) {
      element.addEventListener("change", () => writeField(entry));
    }
  }
  (doc as Document & { __zsBoundFields?: BoundField[] }).__zsBoundFields =
    bound;
}

function writeField(entry: BoundField): void {
  const value = controlValue(entry);
  if (value === undefined) return;
  setRawPref(entry.pref, value);
  syncFieldLabel(entry.field.ownerDocument as Document, entry.pref);
}

function controlValue(
  entry: BoundField,
): string | number | boolean | undefined {
  const key = prefSuffix(entry.pref);
  if (key === "api.urlMode") return isChecked(entry.field) ? "full" : "base";
  if (key === "reasoningEffort") {
    const index = Number((entry.field as HTMLInputElement).value);
    return REASONING_LEVELS[clampIndex(index, 0, REASONING_LEVELS.length - 1)];
  }
  if (entry.checkbox) return isChecked(entry.field);
  if (entry.select) {
    return (entry.field as HTMLSelectElement | { value: string }).value;
  }
  const value = (entry.field as HTMLInputElement | HTMLTextAreaElement).value;
  if (entry.range || isNumericPref(key)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : value;
  }
  return value;
}

function syncPreferenceFields(doc: Document): void {
  const fields = (doc as Document & { __zsBoundFields?: BoundField[] })
    .__zsBoundFields;
  if (!fields) return;
  for (const entry of fields) {
    const stored = readRawPref(entry.pref);
    const key = prefSuffix(entry.pref);
    if (entry.checkbox) {
      const checked =
        key === "api.urlMode"
          ? stored !== "base"
          : stored === undefined
            ? isChecked(entry.field)
            : Boolean(stored);
      setChecked(entry.field, checked);
    } else if (key === "reasoningEffort") {
      const level = String(stored ?? "medium");
      const index = Math.max(0, REASONING_LEVELS.indexOf(level));
      (entry.field as HTMLInputElement).value = String(index);
    } else if (entry.select) {
      (entry.field as HTMLSelectElement | { value: string }).value = String(
        stored ?? (entry.field as HTMLSelectElement).value ?? "",
      );
    } else if (key === "api.protocol") {
      (entry.field as HTMLInputElement).value = "openai-chat";
    } else {
      (entry.field as HTMLInputElement | HTMLTextAreaElement).value = String(
        stored ?? (entry.field as HTMLInputElement).value ?? "",
      );
    }
    syncFieldLabel(doc, entry.pref);
  }
}

function syncFieldLabel(doc: Document, fullKey: string): void {
  const value = readRawPref(fullKey);
  for (const label of doc.querySelectorAll<HTMLElement>("label[preference]")) {
    if (label.getAttribute("preference") !== fullKey) continue;
    label.textContent = String(value ?? "");
  }
  const key = prefSuffix(fullKey);
  if (key === "reasoningEffort") {
    const output = doc.querySelector<HTMLElement>(
      "#gpt-reasoning-effort-value",
    );
    if (output) output.textContent = String(value ?? "medium");
  }
  if (key === "temperature") {
    const output = doc.querySelector<HTMLElement>("#gpt-temperature-value");
    if (output) output.textContent = String(value ?? "0.7");
  }
  if (key === "embeddings.batchSize") {
    const output = doc.querySelector<HTMLElement>(
      "#gpt-embedding-batch-size-value",
    );
    if (output) output.textContent = String(value ?? "50");
  }
  if (key === "relatedNumber") {
    const output = doc.querySelector<HTMLElement>("#gpt-related-number-value");
    if (output) output.textContent = String(value ?? "15");
  }
  if (
    key === "maxTokens" ||
    key === "chatNumber" ||
    key === "relatedNumber" ||
    key === "embeddings.batchSize"
  ) {
    const slider = doc.querySelector<HTMLInputElement>(
      `input[type="range"][preference="${fullKey}"]`,
    );
    const numbers = doc.querySelectorAll<HTMLInputElement>(
      `input[type="text"][preference="${fullKey}"]`,
    );
    for (const input of numbers) input.value = String(value ?? "");
    if (slider) slider.value = String(value ?? "");
  }
}

/* -------------------------------------------------------------------------- */
/* API endpoint and advanced settings                                          */
/* -------------------------------------------------------------------------- */

function bindApiControls(win: Window): void {
  const doc = win.document;
  const api = doc.querySelector<HTMLInputElement>("#gpt-api-input");
  const mode = doc.querySelector<HTMLInputElement>("#gpt-api-full-url");
  const preview = doc.querySelector<HTMLElement>("#gpt-api-final-url");
  const previewBlock = preview?.parentElement as HTMLElement | undefined;
  const update = () => {
    const raw = (api?.value ?? "").trim();
    const full =
      String(getPref("api.urlMode") ?? "full").toLowerCase() !== "base";
    if (preview && previewBlock) {
      previewBlock.hidden = !raw;
      preview.textContent = raw
        ? normalizeEndpoint(raw, full ? "full" : "base")
        : "";
    }
    const label = doc.querySelector<HTMLElement>("#gpt-api-url-label");
    if (label) label.textContent = full ? "Full URL" : "API Base URL";
    if (mode) {
      mode.checked = full;
      mode.toggleAttribute("checked", full);
      mode.toggleAttribute("data-checked", full);
      mode.setAttribute("aria-checked", String(full));
    }
  };
  api?.addEventListener("input", update);
  mode?.addEventListener("command", update);
  mode?.addEventListener("change", update);
  update();

  doc.querySelector("#api-store")?.addEventListener("click", () => {
    Zotero.launchURL("https://platform.openai.com/api-keys");
  });

  doc.querySelector("#edit-system-prompt")?.addEventListener("click", () => {
    const current = String(getPref("prompt.system") ?? "");
    const value = win.prompt("System Prompt", current);
    if (value == null) return;
    setPref("prompt.system", value);
  });
  doc.querySelector("#edit-extra-params")?.addEventListener("click", () => {
    const current = String(getPref("extraParams") ?? "{}");
    const value = win.prompt("Extra Params (JSON)", current);
    if (value == null) return;
    try {
      JSON.parse(value);
      setPref("extraParams", value);
    } catch {
      win.alert("Extra Params must be valid JSON.");
    }
  });
}

function normalizeEndpoint(raw: string, mode: "full" | "base"): string {
  const base = raw.replace(/\/+$/, "");
  if (!base) return "";
  if (mode === "full") {
    if (/\/chat\/completions(?:\?|$)/.test(base)) return base;
    if (/\/v1$/.test(base)) return `${base}/chat/completions`;
    return `${base}/v1/chat/completions`;
  }
  if (/\/chat\/completions(?:\?|$)/.test(base)) return base;
  if (/\/v1$/.test(base)) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

function bindAdvancedSettings(win: Window): void {
  const doc = win.document;
  const toggle = doc.querySelector<HTMLButtonElement>(
    "#gpt-advanced-settings-toggle",
  );
  const content = doc.querySelector<HTMLElement>(
    "#gpt-advanced-settings-content",
  );
  toggle?.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
    if (content) content.hidden = expanded;
    toggle.toggleAttribute("data-expanded", !expanded);
  });
}

/* -------------------------------------------------------------------------- */
/* Storage                                                                     */
/* -------------------------------------------------------------------------- */

function bindStorage(win: Window): void {
  const doc = win.document;
  const directory = doc.querySelector<HTMLInputElement>(
    "#gpt-chat-storage-directory",
  );
  const reset = doc.querySelector<HTMLButtonElement>("#gpt-chat-storage-reset");
  const status = doc.querySelector<HTMLElement>("#gpt-chat-storage-status");
  const choose = doc.querySelector<HTMLButtonElement>(
    "#gpt-chat-storage-choose",
  );
  const render = () => {
    const value = String(getPref("storage.directory") || "");
    if (directory) directory.value = value;
    if (reset) {
      reset.hidden = !value;
      reset.style.display = value ? "" : "none";
    }
    if (status) {
      status.textContent = value
        ? `当前目录：${value}`
        : "默认存储：Zotero 数据目录";
      status.hidden = false;
    }
  };
  choose?.addEventListener("click", async () => {
    const selected = await chooseDirectory(win, "选择聊天记录存储目录");
    if (!selected) return;
    setPref("storage.directory", selected);
    render();
  });
  reset?.addEventListener("click", () => {
    setPref("storage.directory", "");
    render();
  });
  render();
}

/* -------------------------------------------------------------------------- */
/* Saved configurations                                                       */
/* -------------------------------------------------------------------------- */

function bindSavedConfigs(win: Window): void {
  const doc = win.document;
  const list = doc.querySelector<HTMLElement>("#saved-settings-list");
  const save = doc.querySelector<HTMLButtonElement>("#save-setting");
  const testAll = doc.querySelector<HTMLButtonElement>(
    "#test-all-connectivity",
  );
  const render = () => {
    if (!list) return;
    const configs = readSavedConfigs();
    list.replaceChildren();
    if (!configs.length) {
      const empty = doc.createElement("div");
      empty.className = "gpt-config-empty";
      empty.textContent = "尚未保存配置";
      list.appendChild(empty);
      return;
    }
    const active = String(getPref("savedSettings.active") || "");
    for (const entry of configs) {
      const row = doc.createElement("div");
      row.className = "gpt-config-item";
      row.dataset.active = String(entry.id === active);
      row.dataset.configId = entry.id;

      const activate = doc.createElement("button");
      activate.type = "button";
      activate.className = "gpt-config-activate";
      const check = doc.createElement("span");
      check.className = "gpt-config-check";
      check.textContent = "✓";
      const name = doc.createElement("span");
      name.className = "gpt-config-name";
      name.textContent = entry.name;
      activate.append(check, name);
      activate.addEventListener("click", () => {
        const applied = applySavedConfig(entry.id);
        if (!applied) return;
        setPref("savedSettings.active", entry.id);
        syncPreferenceFields(doc);
        render();
      });
      activate.addEventListener("dblclick", () => {
        const next = win.prompt("重命名配置", entry.name);
        if (next == null) return;
        renameSavedConfig(entry.id, next);
        render();
      });

      const remove = doc.createElement("button");
      remove.type = "button";
      remove.className = "gpt-config-menu";
      remove.title = "删除配置";
      remove.textContent = "×";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!win.confirm(`删除配置「${entry.name}」？`)) return;
        deleteSavedConfig(entry.id);
        if (active === entry.id) setPref("savedSettings.active", "");
        render();
      });

      row.append(activate, remove);
      list.appendChild(row);
    }
  };
  save?.addEventListener("click", () => {
    const name = win.prompt(
      "保存当前配置",
      `配置 ${readSavedConfigs().length + 1}`,
    );
    if (name == null) return;
    const entry = saveCurrentConfig(name);
    setPref("savedSettings.active", entry.id);
    render();
  });
  testAll?.addEventListener("click", () => void testAllConfigs(win));
  render();
}

async function testAllConfigs(win: Window): Promise<void> {
  const doc = win.document;
  const result = doc.querySelector<HTMLElement>("#connectivity-result");
  const button = doc.querySelector<HTMLButtonElement>("#test-all-connectivity");
  if (!result || !button) return;
  button.disabled = true;
  result.replaceChildren();
  const configs = readSavedConfigs();
  const current = captureCurrentConfig("__current__");
  const targets = configs.length ? configs : [current];
  for (const entry of targets) {
    appendTestLine(result, `配置：${entry.name}`, "muted");
    if (entry === current) {
      for (const [key, value] of Object.entries(current.values)) {
        if (!(SAVED_CONFIG_KEYS as readonly string[]).includes(key)) continue;
        setRawPref(`${PREF_PREFIX}.${key}`, value as string | number | boolean);
      }
    } else {
      applySavedConfig(entry.id);
    }
    try {
      const answer = await new OpenAIClient().complete([
        { role: "user", content: "Reply with exactly: OK" },
      ]);
      appendTestLine(
        result,
        `  对话：${answer.trim().slice(0, 80) || "OK"}`,
        "ok",
      );
    } catch (error) {
      appendTestLine(result, `  对话：${errorText(error)}`, "error");
    }
    try {
      const answer = await new EmbeddingClient().test();
      appendTestLine(result, `  向量：${answer}`, "ok");
    } catch (error) {
      appendTestLine(result, `  向量：${errorText(error)}`, "muted");
    }
  }
  for (const [key, value] of Object.entries(current.values)) {
    if (!(SAVED_CONFIG_KEYS as readonly string[]).includes(key)) continue;
    setRawPref(`${PREF_PREFIX}.${key}`, value as string | number | boolean);
  }
  syncPreferenceFields(doc);
  button.disabled = false;
}

/* -------------------------------------------------------------------------- */
/* Connectivity test                                                          */
/* -------------------------------------------------------------------------- */

function bindConnectivity(win: Window): void {
  const doc = win.document;
  const button = doc.querySelector<HTMLButtonElement>("#test-connectivity");
  const result = doc.querySelector<HTMLElement>("#connectivity-result");
  const scopeToggle = doc.querySelector<HTMLButtonElement>(
    "#connectivity-scope-toggle",
  );
  const scopePopup = doc.querySelector<HTMLElement>("#connectivity-scope");
  if (!button || !result) return;
  const activeGeneral = doc.querySelector<HTMLElement>(
    '.gpt-tabs-nav[data-pref-key$="activeTab.general"] .gpt-tab-btn[data-active]',
  );
  let scope =
    activeGeneral?.getAttribute("data-target") === "gpt-tab-embeddings"
      ? "embedding"
      : "chat";
  const syncLabel = () => {
    button.textContent =
      scope === "embedding"
        ? "Test vector"
        : scope === "all"
          ? "Test all"
          : "Test chat";
    button.dataset.scope = scope;
  };
  syncLabel();
  for (const item of doc.querySelectorAll<HTMLElement>(
    "#connectivity-scope menuitem",
  )) {
    item.addEventListener("command", () => {
      scope = item.getAttribute("data-scope") ?? "chat";
      for (const other of doc.querySelectorAll<HTMLElement>(
        "#connectivity-scope menuitem",
      )) {
        other.setAttribute("checked", String(other === item));
      }
      syncLabel();
      (scopePopup as HTMLElement & { hidePopup?: () => void })?.hidePopup?.();
    });
  }
  const generalNav = doc.querySelector<HTMLElement>(
    '.gpt-tabs-nav[data-pref-key$="activeTab.general"]',
  );
  for (const tab of generalNav?.querySelectorAll<HTMLElement>(".gpt-tab-btn") ??
    []) {
    tab.addEventListener("click", () => {
      scope =
        tab.getAttribute("data-target") === "gpt-tab-embeddings"
          ? "embedding"
          : "chat";
      syncLabel();
    });
  }
  scopeToggle?.addEventListener("click", () => {
    (
      scopePopup as HTMLElement & {
        openPopup?: (anchor: Element) => void;
      }
    )?.openPopup?.(scopeToggle);
  });
  button.addEventListener("click", async () => {
    button.disabled = true;
    result.replaceChildren();
    appendTestLine(result, "开始测试…", "muted");
    if (scope === "chat" || scope === "all") {
      try {
        const answer = await new OpenAIClient().complete([
          { role: "user", content: "Reply with exactly: OK" },
        ]);
        appendTestLine(
          result,
          `对话模型：${answer.trim().slice(0, 120) || "OK"}`,
          "ok",
        );
      } catch (error) {
        appendTestLine(result, `对话模型：${errorText(error)}`, "error");
      }
    }
    if (scope === "embedding" || scope === "all") {
      try {
        const answer = await new EmbeddingClient().test();
        appendTestLine(result, `向量模型：${answer}`, "ok");
      } catch (error) {
        appendTestLine(result, `向量模型：${errorText(error)}`, "error");
      }
    }
    button.disabled = false;
  });
  doc.querySelector("#test-help")?.addEventListener("click", () => {
    Zotero.launchURL("https://github.com/Vncntvx/zotero-scribe#设置");
  });
}

function appendTestLine(
  result: HTMLElement,
  text: string,
  tone: "muted" | "ok" | "error",
): void {
  const line = (result.ownerDocument as Document).createElement("div");
  line.className = `gpt-test-line gpt-test-line--${tone}`;
  line.textContent = text;
  result.appendChild(line);
  result.scrollTop = result.scrollHeight;
}

/* -------------------------------------------------------------------------- */
/* Prompts                                                                     */
/* -------------------------------------------------------------------------- */

function bindPrompts(win: Window): void {
  const doc = win.document;
  const container = doc.querySelector<HTMLElement>(
    "#zoteroscribe-table-container",
  );
  if (!container) return;
  let selected = 0;
  const render = () => {
    const prompts = readPrompts();
    selected = Math.min(selected, Math.max(0, prompts.length - 1));
    container.replaceChildren();
    if (!prompts.length) {
      const empty = doc.createElement("div");
      empty.className = "gpt-config-empty";
      empty.textContent = "尚未添加快捷 Prompt";
      container.appendChild(empty);
      return;
    }
    const table = doc.createElement("table");
    table.className = "zs-prompt-table";
    const head = doc.createElement("thead");
    const headRow = doc.createElement("tr");
    for (const title of ["名称", "Prompt", "操作"]) {
      const cell = doc.createElement("th");
      cell.textContent = title;
      headRow.appendChild(cell);
    }
    head.appendChild(headRow);
    table.appendChild(head);
    const body = doc.createElement("tbody");
    prompts.forEach((entry, index) => {
      const row = doc.createElement("tr");
      row.dataset.active = String(index === selected);
      row.addEventListener("click", () => {
        selected = index;
        render();
      });
      const name = doc.createElement("td");
      name.textContent = entry.name;
      const text = doc.createElement("td");
      text.textContent = entry.text.slice(0, 180);
      const actions = doc.createElement("td");
      const edit = doc.createElement("button");
      edit.type = "button";
      edit.textContent = "编辑";
      edit.addEventListener("click", (event) => {
        event.stopPropagation();
        editPrompt(win, index, render);
      });
      const remove = doc.createElement("button");
      remove.type = "button";
      remove.textContent = "删除";
      remove.addEventListener("click", (event) => {
        event.stopPropagation();
        const prompts = readPrompts();
        prompts.splice(index, 1);
        writePrompts(prompts);
        selected = Math.max(0, Math.min(selected, prompts.length - 1));
        render();
      });
      actions.append(edit, remove);
      row.append(name, text, actions);
      body.appendChild(row);
    });
    table.appendChild(body);
    container.appendChild(table);
  };
  doc.querySelector("#add-prompt")?.addEventListener("click", () => {
    const name = win.prompt("Prompt 名称");
    if (name == null) return;
    const text = win.prompt("Prompt 文本", "");
    if (text == null) return;
    const prompts = readPrompts();
    prompts.push({ name: name.trim() || `Prompt ${prompts.length + 1}`, text });
    writePrompts(prompts);
    selected = prompts.length - 1;
    render();
  });
  doc.querySelector("#edit-prompt")?.addEventListener("click", () => {
    editPrompt(win, selected, render);
  });
  doc.querySelector("#move-up-prompt")?.addEventListener("click", () => {
    if (selected <= 0) return;
    const prompts = readPrompts();
    [prompts[selected - 1], prompts[selected]] = [
      prompts[selected],
      prompts[selected - 1],
    ];
    writePrompts(prompts);
    selected -= 1;
    render();
  });
  doc.querySelector("#move-down-prompt")?.addEventListener("click", () => {
    const prompts = readPrompts();
    if (selected >= prompts.length - 1) return;
    [prompts[selected], prompts[selected + 1]] = [
      prompts[selected + 1],
      prompts[selected],
    ];
    writePrompts(prompts);
    selected += 1;
    render();
  });
  render();
}

function editPrompt(win: Window, index: number, done: () => void): void {
  const prompts = readPrompts();
  const entry = prompts[index];
  if (!entry) return;
  const name = win.prompt("Prompt 名称", entry.name);
  if (name == null) return;
  const text = win.prompt("Prompt 文本", entry.text);
  if (text == null) return;
  prompts[index] = { name: name.trim() || entry.name, text };
  writePrompts(prompts);
  done();
}

/* -------------------------------------------------------------------------- */
/* Agent / connector / Obsidian                                                */
/* -------------------------------------------------------------------------- */

function bindAgentSettings(win: Window): void {
  const doc = win.document;
  const permission = doc.querySelector<HTMLSelectElement>(
    "#zs-agent-permission",
  );
  const history = doc.querySelector<HTMLInputElement>(
    "#zs-agent-history-limit",
  );
  const historyValue = doc.querySelector<HTMLElement>(
    "#zs-agent-history-value",
  );
  if (permission) {
    permission.value = String(
      getPref("agent.permissionMode") ?? "confirm-writes",
    );
    permission.addEventListener("change", () => {
      setPref("agent.permissionMode", permission.value);
    });
  }
  if (history) {
    const render = () => {
      const value = Number(getPref("agent.historyLimit") ?? 50);
      history.value = String(value);
      if (historyValue) historyValue.textContent = String(value);
    };
    history.addEventListener("input", () => {
      const value = Math.max(1, Math.min(100, Number(history.value) || 50));
      setPref("agent.historyLimit", value);
      if (historyValue) historyValue.textContent = String(value);
    });
    render();
  }
}

function bindConnectorSettings(win: Window): void {
  const doc = win.document;
  const status = doc.querySelector<HTMLElement>("#zotero-gpt-connector-status");
  const detail = doc.querySelector<HTMLElement>(
    "#zotero-gpt-connector-version",
  );
  const toggle = doc.querySelector<HTMLInputElement>(
    "#zotero-gpt-connector-enable",
  );
  const primary = doc.querySelector<HTMLButtonElement>(
    "#zotero-gpt-connector-primary-action",
  );
  const guide = doc.querySelector<HTMLButtonElement>(
    "#help-zotero-gpt-connector",
  );
  const dot = doc.querySelector<HTMLElement>("#zotero-gpt-connector-live-dot");
  const modeButtons = [
    ...doc.querySelectorAll<HTMLButtonElement>(
      '[id^="zotero-gpt-connector-mode-"]',
    ),
  ];
  const service = getConnectorService();
  const setMode = (mode: string) => {
    setPref("ZoteroScribeConnector.mode", mode);
    for (const button of modeButtons) {
      button.setAttribute(
        "aria-pressed",
        String(button.getAttribute("data-mode") === mode),
      );
    }
  };
  for (const button of modeButtons) {
    button.addEventListener("click", () => {
      const mode = button.getAttribute("data-mode");
      if (mode) setMode(mode);
    });
  }
  const currentMode = String(
    getPref("ZoteroScribeConnector.mode") ?? "userscript",
  );
  for (const button of modeButtons) {
    button.setAttribute(
      "aria-pressed",
      String(button.getAttribute("data-mode") === currentMode),
    );
  }
  const setStatus = () => {
    const snapshot = service.snapshot();
    if (!snapshot.enabled) {
      if (status) status.textContent = "Connector disabled";
      if (detail)
        detail.textContent =
          "Enable the connector to use a browser AI session.";
      if (dot) dot.dataset.status = "idle";
      return;
    }
    if (snapshot.mode !== "userscript") {
      if (status) status.textContent = "Browser extension mode";
      if (detail) {
        detail.textContent =
          "This build exposes the local userscript endpoint; switch to Userscript mode.";
      }
      if (dot) dot.dataset.status = "idle";
      return;
    }
    if (!snapshot.connected) {
      if (status) status.textContent = "Waiting for browser AI";
      if (detail) {
        detail.textContent =
          "Open a supported AI website with the userscript; the connector will appear here.";
      }
      if (dot) dot.dataset.status = "idle";
      return;
    }
    if (status) status.textContent = `Connected · ${snapshot.ai}`;
    if (detail) {
      const host = snapshot.url
        ? (() => {
            try {
              return new URL(snapshot.url).host;
            } catch {
              return snapshot.url;
            }
          })()
        : "";
      detail.textContent = [
        snapshot.client,
        snapshot.version && snapshot.version !== "unknown"
          ? `v${snapshot.version}`
          : "",
        host,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    if (dot) dot.dataset.status = "running";
  };
  const unsubscribe = service.subscribe(setStatus);
  win.addEventListener("unload", unsubscribe, { once: true });
  toggle?.addEventListener("command", setStatus);
  toggle?.addEventListener("change", setStatus);
  primary?.addEventListener("click", () => {
    Zotero.launchURL(
      "https://raw.githubusercontent.com/Vncntvx/zotero-scribe/main/connector/Zotero-Scribe-Connector.user.js",
    );
  });
  guide?.addEventListener("click", () => {
    Zotero.launchURL("https://github.com/Vncntvx/zotero-scribe#connector");
  });
  setStatus();
}

function bindObsidianSettings(win: Window): void {
  const doc = win.document;
  const detect = doc.querySelector<HTMLButtonElement>("#detect-obsidian-vault");
  detect?.addEventListener("click", async () => {
    const candidate = await detectObsidianVault();
    if (candidate) {
      setPref("obsidian.dir", candidate);
      const input = doc.querySelector<HTMLInputElement>("#obsidian-vault-path");
      if (input) input.value = candidate;
    } else {
      win.alert("未找到 Obsidian vault，请手动填写 Vault 路径。");
    }
  });
  doc
    .querySelector("#edit-obsidianCanvas-prompt")
    ?.addEventListener("click", () => {
      const current = String(getPref("obsidianCanvas.prompt") ?? "");
      const value = win.prompt("Obsidian Canvas Prompt", current);
      if (value != null) setPref("obsidianCanvas.prompt", value);
    });
}

async function detectObsidianVault(): Promise<string | undefined> {
  const global = globalThis as unknown as {
    OS?: { Constants?: { Path?: { homeDir?: string } } };
  };
  const home = global.OS?.Constants?.Path?.homeDir ?? "";
  if (!home) return undefined;
  const candidates = [
    `${home}/Documents/Obsidian`,
    `${home}/Obsidian`,
    `${home}/Library/Mobile Documents/iCloud~md~obsidian/Documents`,
  ];
  for (const candidate of candidates) {
    try {
      if (await IOUtils.exists(candidate)) return candidate;
    } catch {
      // Continue looking.
    }
  }
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* Usage                                                                       */
/* -------------------------------------------------------------------------- */

function refreshUsage(doc: Document): void {
  const panel = doc.querySelector<HTMLElement>("#gpt-tab-usage-api");
  if (!panel) return;
  const raw = String(getPref("usageStats") ?? "{}");
  let stats: {
    requests?: number;
    inputTokens?: number;
    outputTokens?: number;
  } = {};
  try {
    stats = JSON.parse(raw) as typeof stats;
  } catch {
    stats = {};
  }
  panel.replaceChildren();
  const card = doc.createElement("div");
  card.className = "gpt-usage-stats";
  for (const [label, value] of [
    ["Requests", stats.requests ?? 0],
    ["Input tokens", stats.inputTokens ?? 0],
    ["Output tokens", stats.outputTokens ?? 0],
  ] as Array<[string, number]>) {
    const item = doc.createElement("div");
    item.className = "gpt-usage-stat";
    const name = doc.createElement("span");
    name.textContent = label;
    const amount = doc.createElement("strong");
    amount.textContent = String(Number(value) || 0);
    item.append(name, amount);
    card.appendChild(item);
  }
  panel.appendChild(card);
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function prefKey(element: Element): string | undefined {
  const dataPref = element.getAttribute("data-pref");
  if (dataPref) {
    if (dataPref.startsWith("extensions.zotero.")) return dataPref;
    if (dataPref.startsWith("zoteroscribe.")) {
      return `${PREF_PREFIX}.${dataPref.slice("zoteroscribe.".length)}`;
    }
    return `${PREF_PREFIX}.${dataPref}`;
  }
  return element.getAttribute("preference") ?? undefined;
}

function prefSuffix(fullKey: string): string {
  return fullKey.startsWith(`${PREF_PREFIX}.`)
    ? fullKey.slice(PREF_PREFIX.length + 1)
    : fullKey;
}

function readRawPref(key: string): unknown {
  return Zotero.Prefs.get(key, true);
}

function setRawPref(key: string, value: string | number | boolean): void {
  Zotero.Prefs.set(key, value, true);
}

function isChecked(element: Element): boolean {
  return Boolean((element as HTMLInputElement).checked);
}

function setChecked(element: Element, checked: boolean): void {
  const target = element as HTMLInputElement;
  target.checked = checked;
  if (checked) element.setAttribute("checked", "true");
  else element.removeAttribute("checked");
  element.setAttribute("aria-checked", String(checked));
  const toggle = element.closest(".gpt-full-url-toggle");
  if (toggle) toggle.setAttribute("data-checked", String(checked));
}

function isNumericPref(key: string): boolean {
  return [
    "maxTokens",
    "chatNumber",
    "relatedNumber",
    "embeddings.batchSize",
    "agent.historyLimit",
  ].includes(key);
}

const REASONING_LEVELS = [
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "maximum",
];

function clampIndex(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readPrompts(): PromptEntry[] {
  const raw = String(getPref("prompt.text") ?? "[]");
  try {
    const parsed = JSON.parse(raw) as PromptEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.name === "string")
      .map((entry) => ({ name: entry.name, text: String(entry.text ?? "") }));
  } catch {
    return [];
  }
}

function writePrompts(entries: PromptEntry[]): void {
  setPref("prompt.text", JSON.stringify(entries, null, 2));
}
