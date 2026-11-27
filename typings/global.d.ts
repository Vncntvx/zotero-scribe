import type Addon from "../src/addon";

type ZToolkit = {
  log: (...args: unknown[]) => void;
  getGlobal: (name: string) => any;
  unregisterAll: () => void;
  [key: string]: any;
};

declare global {
  const _globalThis: Record<string, unknown> & { addon: Addon };
  let addon: Addon;
  const ztoolkit: ZToolkit;
  const __env__: "development" | "production";
}

export {};
