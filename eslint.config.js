import eslint from "@eslint/js";
import reactPlugin from "eslint-plugin-react";
import reactHooksPlugin from "eslint-plugin-react-hooks";

export default [
  {
    ignores: [
      "client/build/**",
      "client/.dev/**",
      "test-results/**",
      "playwright-report/**",
    ],
  },
  eslint.configs.recommended,
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        process: "readonly",
        window: "readonly",
        console: "readonly",
        Buffer: "readonly",
        document: "readonly",
        test: "readonly",
        expect: "readonly",
        describe: "readonly",
        beforeAll: "readonly",
        afterAll: "readonly",
        beforeEach: "readonly",
        afterEach: "readonly",
        URL: "readonly",
        WebSocket: "readonly",
        fetch: "readonly",
        FormData: "readonly",
        AbortController: "readonly",
        AbortSignal: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        // Browser globals
        navigator: "readonly",
        Blob: "readonly",
        FileReader: "readonly",
      },
    },
    plugins: {
      react: reactPlugin,
      "react-hooks": reactHooksPlugin,
    },
    rules: {
      // React rules
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "react/jsx-uses-vars": "error",
      // Without a type, a button submits the form around it
      "react/button-has-type": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",

      // General rules
      "no-console": ["warn", { allow: ["warn", "error", "log"] }],
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^(_|React$)",
        },
      ],
      "no-empty-pattern": "off",
    },
    settings: {
      react: {
        version: "detect",
      },
    },
  },
  // The Docker image installs without development dependencies, so a server
  // import of one would pass every test and only fail there
  {
    files: ["server/**/*.js"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["bip32", "bitcoinjs-lib", "bs58check"].map((name) => ({
            name,
            message: "Use server/lib/bitcoin.js. This is only a test dependency.",
          })),
        },
      ],
    },
  },
  // Override rules for test files
  {
    files: ["**/*.test.js", "**/test-*.js", "tests/**/*.js", "**/api.mock.js"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
      "no-console": "off",
      "no-unused-vars": "off",
    },
  },
];
