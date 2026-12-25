import js from "@eslint/js";
import typescript from "typescript-eslint";

export default typescript.config({ ignores: ["dist/**", "site-dist/**", "coverage/**"] }, js.configs.recommended, ...typescript.configs.recommended, {
  languageOptions: { globals: { process: "readonly", console: "readonly", URL: "readonly", Buffer: "readonly" } },
  rules: {
    "@typescript-eslint/no-unused-expressions": "off",
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "no-undef": "off",
  },
});
