import { defineConfig } from "zotero-plugin-scaffold";
import pkg from "./package.json";

export default defineConfig({
  updateURL:
    "https://github.com/Vncntvx/zotero-scribe/releases/download/update/update.json",
  release: {
    github: {
      updater: "update",
    },
  },
  source: ["src", "addon"],
  dist: ".scaffold/build",
  name: pkg.config.addonName,
  id: pkg.config.addonID,
  namespace: pkg.config.addonRef,
  // This is an independent project. The scaffold derives a release channel
  // from the new repository, so it never points at the previous project's
  // update manifest. Zotero also requires a non-empty update_url to accept
  // a manifest, even though no release exists yet.
  build: {
    assets: ["addon/**/*.*"],
    define: {
      ...pkg.config,
      author: pkg.author,
      description: pkg.description,
      homepage: pkg.homepage,
      buildVersion: pkg.version,
      buildTime: "{{buildTime}}",
    },
    esbuildOptions: [
      {
        entryPoints: ["src/index.ts"],
        define: {
          __env__: `"${process.env.NODE_ENV}"`,
        },
        bundle: true,
        target: "firefox115",
        outfile: `.scaffold/build/addon/content/scripts/${pkg.config.addonRef}.js`,
      },
    ],
  },

  server: {
    startArgs: ["--new-instance"],
  },

  test: {
    startupDelay: 1500,
    waitForPlugin: `() => Zotero.${pkg.config.addonInstance}?.data?.initialized`,
  },
});
