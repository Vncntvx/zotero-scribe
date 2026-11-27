// @ts-check
import zotero from "@zotero-plugin/eslint-config";

export default [
  {
    ignores: [".scaffold/**"],
  },
  {
    files: ["tools/**/*.mjs"],
    languageOptions: {
      globals: { console: "readonly", process: "readonly" },
    },
  },
  ...zotero({
    overrides: [
      {
        files: ["**/*.ts"],
        rules: {
          "@typescript-eslint/no-unused-vars": "off",
        },
      },
    ],
  }),
];
