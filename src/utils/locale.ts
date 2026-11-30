import { config } from "../../package.json";
import type { FluentMessageId } from "../../typings/i10n";

export { initLocale, getString, getLocaleID };

interface Pattern {
  value: string | null;
  attributes: Array<{ name: string; value: string }> | null;
}

interface LocaleOptions {
  branch?: string;
  args?: Record<string, unknown>;
}

function localization(): {
  formatMessagesSync(
    messages: Array<{ id: string; args?: Record<string, unknown> }>,
  ): Pattern[];
} {
  return addon.data.locale?.current as unknown as {
    formatMessagesSync(
      messages: Array<{ id: string; args?: Record<string, unknown> }>,
    ): Pattern[];
  };
}

function initLocale(): void {
  const l10n = new (
    typeof Localization === "undefined"
      ? ztoolkit.getGlobal("Localization")
      : Localization
  )(
    [`${config.addonRef}-addon.ftl`, `${config.addonRef}-preferences.ftl`],
    true,
  );
  addon.data.locale = { current: l10n };
}

function getString(localString: FluentMessageId): string;
function getString(localString: FluentMessageId, branch: string): string;
function getString(
  localString: FluentMessageId,
  options: LocaleOptions,
): string;
function getString(
  localString: FluentMessageId,
  optionsOrBranch?: string | LocaleOptions,
): string {
  const localStringWithPrefix = `${config.addonRef}-${localString}`;
  const options: LocaleOptions =
    typeof optionsOrBranch === "string"
      ? { branch: optionsOrBranch }
      : (optionsOrBranch ?? {});
  const pattern = localization().formatMessagesSync([
    { id: localStringWithPrefix, args: options.args },
  ])[0];
  if (!pattern) return localStringWithPrefix;
  if (options.branch && pattern.attributes) {
    return (
      pattern.attributes.find((attr) => attr.name === options.branch)?.value ||
      localStringWithPrefix
    );
  }
  return pattern.value || localStringWithPrefix;
}

function getLocaleID(id: FluentMessageId): string {
  return `${config.addonRef}-${id}`;
}
