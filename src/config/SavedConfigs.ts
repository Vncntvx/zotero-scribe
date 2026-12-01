import { config } from "../../package.json";
import { getPref, setPref } from "../utils/prefs";

export interface SavedConfig {
  id: string;
  name: string;
  createdAt: number;
  values: Record<string, unknown>;
}

/**
 * Preferences that together describe one usable model configuration. The
 * prompt table and chat history are intentionally excluded: they are content,
 * not connection settings.
 */
export const SAVED_CONFIG_KEYS = [
  "api",
  "api.urlMode",
  "api.protocol",
  "secretKey",
  "model",
  "headers.temperature",
  "headers.maxTokens",
  "headers.reasoningEffort",
  "temperature",
  "maxTokens",
  "reasoningEffort",
  "extraParams",
  "embeddings.api",
  "embeddings.secretKey",
  "embeddings.model",
  "embeddings.batchSize",
  "relatedNumber",
  "rag.strategy",
  "chatNumber",
  "chatNumber.enabled",
  "prompt.system",
] as const;

const STORAGE_KEY = "savedSettings";

export function readSavedConfigs(): SavedConfig[] {
  const raw = String(getPref(STORAGE_KEY) ?? "[]");
  try {
    const parsed = JSON.parse(raw) as SavedConfig[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry) =>
        entry &&
        typeof entry.id === "string" &&
        typeof entry.name === "string" &&
        entry.values &&
        typeof entry.values === "object",
    );
  } catch {
    return [];
  }
}

export function writeSavedConfigs(configs: SavedConfig[]): void {
  setPref(STORAGE_KEY, JSON.stringify(configs, null, 2));
}

export function captureCurrentConfig(name: string): SavedConfig {
  const values: Record<string, unknown> = {};
  for (const key of SAVED_CONFIG_KEYS) {
    values[key] = rawPref(key);
  }
  return {
    id: `cfg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || new Date().toLocaleString(),
    createdAt: Date.now(),
    values,
  };
}

export function saveCurrentConfig(name: string): SavedConfig {
  const entry = captureCurrentConfig(name);
  const configs = readSavedConfigs();
  writeSavedConfigs([...configs, entry]);
  return entry;
}

export function applySavedConfig(id: string): SavedConfig | undefined {
  const entry = readSavedConfigs().find((candidate) => candidate.id === id);
  if (!entry) return undefined;
  for (const [key, value] of Object.entries(entry.values)) {
    if (!(SAVED_CONFIG_KEYS as readonly string[]).includes(key)) continue;
    if (value !== undefined && value !== null) rawSetPref(key, value);
  }
  return entry;
}

export function deleteSavedConfig(id: string): boolean {
  const configs = readSavedConfigs();
  const next = configs.filter((entry) => entry.id !== id);
  if (next.length === configs.length) return false;
  writeSavedConfigs(next);
  return true;
}

export function renameSavedConfig(id: string, name: string): boolean {
  const configs = readSavedConfigs();
  const entry = configs.find((candidate) => candidate.id === id);
  if (!entry) return false;
  entry.name = name.trim() || entry.name;
  writeSavedConfigs(configs);
  return true;
}

function fullKey(key: string): string {
  return `${config.prefsPrefix}.${key}`;
}

function rawPref(key: string): unknown {
  return Zotero.Prefs.get(fullKey(key), true);
}

function rawSetPref(key: string, value: unknown): void {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    Zotero.Prefs.set(fullKey(key), value, true);
  }
}
