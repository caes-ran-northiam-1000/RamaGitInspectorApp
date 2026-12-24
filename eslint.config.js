import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "src-tauri/target", "target", "tests/e2e/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["scripts/**/*.{js,mjs,cjs}", "*.config.{js,mjs,cjs,ts}", "vite.config.ts", "vitest.config.ts", "playwright.config.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      // Keep the two stable correctness rules mandatory. React Compiler checks are
      // not enabled until the codebase explicitly adopts their constraints.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // Legacy any annotations remain visible as warnings while strict TypeScript
      // checks the actual value flow and is incrementally reducing unsafe edges.
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
);
