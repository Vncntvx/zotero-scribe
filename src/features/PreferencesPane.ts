import { config } from "../../package.json";
import { getPref, setPref } from "../utils/prefs";
import { OpenAIClient } from "../llm/OpenAIClient";

interface PromptEntry {
  name: string;
  text: string;
}

const PREF_PREFIX = config.prefsPrefix;

/**
 * Binds the static preference pane to the preference store. Core text fields
 * use Firefox/Zotero's `preference` binding; this controller handles tabs,
 * structured prompt data, connectivity checks and storage status.
 */
export async function registerPreferences(win: Window): Promise<void> {
  addon.data.prefs = { window: win };
  const doc = win.document;
  bindTabs(doc);
  bindPreferenceFields(doc);
  bindAdvancedToggle(doc);
  bindPromptTable(doc);
  bindConnectivity(doc);
  bindStorage(doc);
  refreshStatus(doc);
}

function bindTabs(doc: Document): void {
  const contents = doc.querySelectorAll<HTMLElement>(".gpt-tab-content");
  const buttons = doc.querySelectorAll<HTMLButtonElement>(".gpt-tab-btn");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const target = button.dataset.target;
      if (!target) return;
      for (const content of contents) {
        content.hidden = content.id !== target;
        content.style.display = content.id === target ? "block" : "none";
      }
      for (const other of buttons) {
        other.dataset.active = String(other === button);
      }
    });
  }
  const first = buttons[0];
  if (
    first &&
    ![...buttons].some((button) => button.dataset.active === "true")
  ) {
    first.click();
  }
}

function bindPreferenceFields(doc: Document): void {
  const fields = doc.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >("[data-pref], [preference]");
  for (const field of fields) {
    const pref = prefKey(field);
    if (!pref) continue;
    const stored = Zotero.Prefs.get(pref, true);
    if (field instanceof HTMLInputElement && field.type === "checkbox") {
      field.checked = Boolean(stored);
    } else if (field instanceof HTMLSelectElement) {
      field.value = String(stored ?? field.value);
    } else {
      field.value = String(stored ?? field.value ?? "");
    }
    const event = field instanceof HTMLSelectElement ? "change" : "input";
    field.addEventListener(event, () => {
      if (field instanceof HTMLInputElement && field.type === "checkbox") {
        setPrefRaw(pref, field.checked);
      } else {
        setPrefRaw(pref, field.value);
      }
    });
  }
}

function bindAdvancedToggle(doc: Document): void {
  const toggle = doc.querySelector<HTMLElement>(
    "#gpt-advanced-settings-toggle",
  );
  const content = doc.querySelector<HTMLElement>(
    "#gpt-advanced-settings-content",
  );
  if (!toggle || !content) return;
  toggle.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
    content.hidden = expanded;
  });
}

function bindPromptTable(doc: Document): void {
  const container = doc.querySelector<HTMLElement>(
    "#zoterogpt-table-container",
  );
  if (!container) return;
  const render = () => {
    const entries = readPrompts();
    container.replaceChildren();
    const table = doc.createElement("table");
    table.style.width = "100%";
    table.style.borderCollapse = "collapse";
    for (const [index, entry] of entries.entries()) {
      const row = doc.createElement("tr");
      const name = doc.createElement("td");
      name.textContent = entry.name;
      name.style.padding = "5px 8px";
      const text = doc.createElement("td");
      text.textContent = entry.text.slice(0, 100);
      text.style.padding = "5px 8px";
      text.style.color = "var(--fill-secondary)";
      row.append(name, text);
      row.addEventListener("dblclick", () => {
        const value = doc.defaultView?.prompt("编辑 Prompt 文本", entry.text);
        if (value == null) return;
        entry.text = value;
        writePrompts(entries);
        render();
      });
      table.appendChild(row);
      void index;
    }
    container.appendChild(table);
  };
  doc.querySelector("#add-prompt")?.addEventListener("click", () => {
    const name = doc.defaultView?.prompt("Prompt 名称");
    if (!name) return;
    const text = doc.defaultView?.prompt("Prompt 内容");
    if (!text) return;
    const entries = readPrompts();
    entries.push({ name, text });
    writePrompts(entries);
    render();
  });
  doc.querySelector("#edit-prompt")?.addEventListener("click", () => {
    const first = readPrompts()[0];
    if (!first) return;
    const text = doc.defaultView?.prompt("编辑 Prompt 文本", first.text);
    if (text == null) return;
    const entries = readPrompts();
    entries[0].text = text;
    writePrompts(entries);
    render();
  });
  doc.querySelector("#move-up-prompt")?.addEventListener("click", () => {
    const entries = readPrompts();
    const first = entries.shift();
    if (first) entries.unshift(first);
    writePrompts(entries);
    render();
  });
  doc.querySelector("#move-down-prompt")?.addEventListener("click", () => {
    const entries = readPrompts();
    const first = entries.shift();
    if (first) entries.push(first);
    writePrompts(entries);
    render();
  });
  render();
}

function bindConnectivity(doc: Document): void {
  const button = doc.querySelector<HTMLButtonElement>("#test-connectivity");
  const result = doc.querySelector<HTMLElement>("#connectivity-result");
  if (!button || !result) return;
  button.addEventListener("click", async () => {
    button.disabled = true;
    result.textContent = "正在测试…";
    try {
      const client = new OpenAIClient();
      const answer = await client.complete([
        { role: "user", content: "Reply with exactly: OK" },
      ]);
      result.textContent = `连接成功：${answer.slice(0, 120)}`;
    } catch (error) {
      result.textContent = `连接失败：${
        error instanceof Error ? error.message : String(error)
      }`;
    } finally {
      button.disabled = false;
    }
  });
}

function bindStorage(doc: Document): void {
  const directory = doc.querySelector<HTMLInputElement>(
    "#gpt-chat-storage-directory",
  );
  const choose = doc.querySelector<HTMLButtonElement>(
    "#gpt-chat-storage-choose",
  );
  if (directory) {
    directory.value = String(getPref("storage.directory") ?? "");
    directory.addEventListener("change", () =>
      setPref("storage.directory", directory.value),
    );
  }
  choose?.addEventListener("click", () => {
    const value = doc.defaultView?.prompt("聊天记录存储目录");
    if (value == null) return;
    setPref("storage.directory", value);
    if (directory) directory.value = value;
    refreshStatus(doc);
  });
  doc
    .querySelector("#gpt-chat-storage-reset")
    ?.addEventListener("click", () => {
      setPref("storage.directory", "");
      if (directory) directory.value = "";
      refreshStatus(doc);
    });
}

function refreshStatus(doc: Document): void {
  const status = doc.querySelector<HTMLElement>("#gpt-chat-storage-status");
  if (status) {
    const dir = String(getPref("storage.directory") || "Zotero 数据目录");
    status.textContent = `当前：${dir}`;
  }
  const connector = doc.querySelector<HTMLElement>(
    "#zoterogpt-connector-status",
  );
  if (connector) connector.textContent = "内置运行时（无需外部 Connector）";
}

function prefKey(field: HTMLElement): string | undefined {
  const dataPref = field.dataset.pref;
  if (dataPref) {
    if (dataPref.startsWith("zoterogpt.")) {
      return `${PREF_PREFIX}.${dataPref.slice("zoterogpt.".length)}`;
    }
    return dataPref;
  }
  const preference = field.getAttribute("preference");
  return preference ?? undefined;
}

function setPrefRaw(key: string, value: string | number | boolean): void {
  if (key === `${PREF_PREFIX}.chatTitle`) return;
  Zotero.Prefs.set(key, value, true);
}

function readPrompts(): PromptEntry[] {
  const raw = String(getPref("prompt.text") ?? "[]");
  try {
    const parsed = JSON.parse(raw) as PromptEntry[];
    if (Array.isArray(parsed)) {
      return parsed
        .filter((entry) => entry && typeof entry.name === "string")
        .map((entry) => ({
          name: entry.name,
          text: String(entry.text ?? ""),
        }));
    }
  } catch {
    return [];
  }
  return [];
}

function writePrompts(entries: PromptEntry[]): void {
  setPref("prompt.text", JSON.stringify(entries, null, 2));
}
