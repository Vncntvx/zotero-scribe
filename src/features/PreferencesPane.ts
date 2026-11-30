import { config } from "../../package.json";
import { getPref, setPref } from "../utils/prefs";
import { OpenAIClient } from "../llm/OpenAIClient";
import { getString } from "../utils/locale";

const PREF_PREFIX = config.prefsPrefix;

interface PromptEntry {
  name: string;
  text: string;
}

/**
 * Registers the pane with a stable id, so Zotero can remember the selected
 * preferences pane across restarts. `defaultXUL` keeps the XUL/HTML fragment
 * layout intact when the pane is embedded in the preferences window.
 */
export async function registerPreferencePane(): Promise<void> {
  await Zotero.PreferencePanes.register({
    pluginID: config.addonID,
    id: `zotero-prefpane-${config.addonRef}`,
    src: "content/preferences.xhtml",
    label: config.addonName,
    image: "content/icons/favicon.png",
    defaultXUL: true,
  });
}

/**
 * Binds the controls that are actually implemented by the runtime. Controls
 * intentionally removed from the pane (connector, embeddings, Obsidian,
 * reader sidebars, legacy Pro gates) have no corresponding preferences here.
 */
export async function registerPreferences(win: Window): Promise<void> {
  addon.data.prefs = { window: win };
  bindPreferenceFields(win.document);
  bindStorage(win);
  bindPromptEditor(win);
  bindConnectivity(win);
  refreshStatus(win.document);
}

function bindPreferenceFields(doc: Document): void {
  const fields = doc.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >("[data-pref]");
  for (const field of fields) {
    const pref = prefKey(field);
    if (!pref) continue;
    const stored = Zotero.Prefs.get(pref, true);
    const tag = field.localName.toLowerCase();
    const isCheckbox =
      tag === "input" && field.getAttribute("type") === "checkbox";
    const isSelect = tag === "select";
    if (isCheckbox) {
      (field as HTMLInputElement).checked =
        stored === undefined
          ? (field as HTMLInputElement).checked
          : Boolean(stored);
    } else {
      field.value = String(stored ?? field.value ?? "");
    }
    const event = isSelect ? "change" : "input";
    field.addEventListener(event, () => {
      if (isCheckbox) {
        setPrefRaw(pref, (field as HTMLInputElement).checked);
      } else {
        setPrefRaw(pref, field.value);
      }
    });
  }
}

function bindStorage(win: Window): void {
  const doc = win.document;
  const directory = doc.querySelector<HTMLInputElement>("#zs-storage");
  doc.querySelector("#zs-storage-reset")?.addEventListener("click", () => {
    setPref("storage.directory", "");
    if (directory) directory.value = "";
    refreshStatus(doc);
  });
}

function bindConnectivity(win: Window): void {
  const doc = win.document;
  const button = doc.querySelector<HTMLButtonElement>("#zs-test-connection");
  const result = doc.querySelector<HTMLElement>("#zs-connection-status");
  if (!button || !result) return;
  button.addEventListener("click", async () => {
    button.disabled = true;
    result.textContent = getString("pref-status-testing");
    try {
      const client = new OpenAIClient();
      const answer = await client.complete([
        { role: "user", content: "Reply with exactly: OK" },
      ]);
      result.textContent = getString("pref-status-connection-ok", {
        args: { message: answer.slice(0, 120) },
      });
    } catch (error) {
      result.textContent = getString("pref-status-connection-failed", {
        args: {
          message: error instanceof Error ? error.message : String(error),
        },
      });
    } finally {
      button.disabled = false;
    }
  });
}

function refreshStatus(doc: Document): void {
  const status = doc.querySelector<HTMLElement>("#zs-storage-status");
  if (!status) return;
  const directory = String(getPref("storage.directory") || "").trim();
  status.textContent = directory
    ? getString("pref-status-current", { args: { path: directory } })
    : getString("pref-status-default-storage");
}

function bindPromptEditor(win: Window): void {
  const doc = win.document;
  const list = doc.querySelector<HTMLSelectElement>("#zs-prompt-list");
  if (!list) return;

  const render = () => {
    const prompts = readPrompts();
    const selected = Number(list.value);
    list.replaceChildren();
    prompts.forEach((prompt, index) => {
      const option = doc.createElement("option");
      option.value = String(index);
      option.textContent = `${prompt.name} — ${prompt.text.slice(0, 72)}`;
      list.appendChild(option);
    });
    if (prompts.length) {
      list.value = String(Math.min(Math.max(0, selected), prompts.length - 1));
    }
  };

  const selectedIndex = () => {
    const index = Number(list.value);
    return Number.isInteger(index) && index >= 0 ? index : -1;
  };

  const edit = (index: number) => {
    const prompts = readPrompts();
    const entry = prompts[index];
    if (!entry) return;
    const name = win.prompt(getString("pref-prompt-name"), entry.name);
    if (name == null) return;
    const text = win.prompt(getString("pref-prompt-text"), entry.text);
    if (text == null) return;
    prompts[index] = { name: name.trim() || entry.name, text };
    writePrompts(prompts);
    render();
    list.value = String(index);
  };

  doc.querySelector("#zs-add-prompt")?.addEventListener("click", () => {
    const name = win.prompt(getString("pref-prompt-name"));
    if (name == null) return;
    const text = win.prompt(getString("pref-prompt-text"), "");
    if (text == null) return;
    const prompts = readPrompts();
    prompts.push({
      name: name.trim() || getString("pref-prompt-default-name"),
      text,
    });
    writePrompts(prompts);
    render();
    list.value = String(prompts.length - 1);
  });
  doc.querySelector("#zs-edit-prompt")?.addEventListener("click", () => {
    const index = selectedIndex();
    if (index >= 0) edit(index);
  });
  list.addEventListener("dblclick", () => {
    const index = selectedIndex();
    if (index >= 0) edit(index);
  });
  doc.querySelector("#zs-delete-prompt")?.addEventListener("click", () => {
    const index = selectedIndex();
    if (index < 0) return;
    const prompts = readPrompts();
    prompts.splice(index, 1);
    writePrompts(prompts);
    render();
  });
  doc.querySelector("#zs-up-prompt")?.addEventListener("click", () => {
    const index = selectedIndex();
    if (index <= 0) return;
    const prompts = readPrompts();
    [prompts[index - 1], prompts[index]] = [prompts[index], prompts[index - 1]];
    writePrompts(prompts);
    render();
    list.value = String(index - 1);
  });
  doc.querySelector("#zs-down-prompt")?.addEventListener("click", () => {
    const index = selectedIndex();
    const prompts = readPrompts();
    if (index < 0 || index >= prompts.length - 1) return;
    [prompts[index], prompts[index + 1]] = [prompts[index + 1], prompts[index]];
    writePrompts(prompts);
    render();
    list.value = String(index + 1);
  });

  render();
}

function prefKey(field: HTMLElement): string | undefined {
  const dataPref = field.dataset.pref;
  if (!dataPref) return undefined;
  if (dataPref.startsWith("zoteroscribe.")) {
    return `${PREF_PREFIX}.${dataPref.slice("zoteroscribe.".length)}`;
  }
  return dataPref;
}

function setPrefRaw(key: string, value: string | number | boolean): void {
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
