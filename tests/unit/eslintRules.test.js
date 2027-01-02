import assert from "node:assert/strict";
import { test } from "node:test";
import { Linter } from "eslint";
import localRules from "../../scripts/eslint-rules.js";

const lint = (code, rules) => {
  const linter = new Linter();
  return linter.verify(code, [
    {
      languageOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        parserOptions: {
          ecmaFeatures: { jsx: true },
        },
      },
      plugins: {
        local: localRules,
      },
      rules,
    },
  ]);
};

test("jsx-uses-vars marks components and member expressions as used", () => {
  const rules = {
    "no-unused-vars": "error",
    "local/jsx-uses-vars": "error",
  };

  assert.deepEqual(
    lint('import Foo from "./Foo"; export default () => <Foo />;', rules),
    []
  );

  assert.deepEqual(
    lint('import UI from "./UI"; export default () => <UI.Card.Header />;', rules),
    []
  );

  assert.deepEqual(
    lint("const ui = {}; export default () => <ui.Button />;", rules),
    []
  );

  assert.deepEqual(
    lint("export function App() { const Local = () => null; return <Local />; }", rules),
    []
  );
});

test("jsx-uses-vars skips lowercase HTML tags and leaves unused variables flagged", () => {
  const rules = {
    "no-unused-vars": "error",
    "local/jsx-uses-vars": "error",
  };

  const messages = lint("const div = 1; export default () => <div />;", rules);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].ruleId, "no-unused-vars");

  const unusedComponent = lint(
    'import Unused from "./Unused"; export default () => <span />;',
    rules
  );
  assert.equal(unusedComponent.length, 1);
  assert.equal(unusedComponent[0].ruleId, "no-unused-vars");
});

test("button-has-type allows button, submit, and reset types and ignores other elements", () => {
  const rules = {
    "local/button-has-type": "error",
  };

  assert.deepEqual(
    lint(
      'export default () => <><button type="button">A</button><button type="submit">B</button><button type="reset">C</button><Button /><input /></>;',
      rules
    ),
    []
  );
});

test("button-has-type reports missing, invalid, or non-string button types", () => {
  const rules = {
    "local/button-has-type": "error",
  };

  for (const code of [
    "export default () => <button>Save</button>;",
    'export default () => <button type="invalid">Save</button>;',
    "export default ({ kind }) => <button type={kind}>Save</button>;",
    "export default () => <button type>Save</button>;",
  ]) {
    const messages = lint(code, rules);
    assert.equal(messages.length, 1, `expected 1 error for: ${code}`);
    assert.equal(messages[0].ruleId, "local/button-has-type");
  }
});
