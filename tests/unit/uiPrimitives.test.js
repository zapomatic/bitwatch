import assert from "node:assert/strict";
import { test } from "node:test";
import { renderClient, skip } from "./helpers/renderClient.js";

// What each control renders before anyone touches it. How they behave (focus,
// keys, outside clicks) needs a browser: see tests/e2e/uiPrimitives.spec.js

const attribute = (html, name) => html.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
const tag = (html, name) => html.match(new RegExp(`<${name}[ >][^>]*>?`))?.[0];

test("an icon is hidden unless it has a name", { skip }, () => {
  const imports = 'import { Check } from "./components/icons.js";';
  const plain = renderClient(imports, "<Check />");
  assert.equal(attribute(plain, "aria-hidden"), "true");
  assert.equal(attribute(plain, "role"), undefined);
  assert.doesNotMatch(plain, /<title>/);

  const titled = renderClient(
    imports,
    '<Check titleAccess="Balances match" className="extra" data-testid="icon" />'
  );
  assert.equal(attribute(titled, "role"), "img");
  assert.equal(attribute(titled, "aria-hidden"), undefined);
  assert.equal(attribute(titled, "class"), "crystal-svg-icon extra");
  assert.equal(attribute(titled, "data-testid"), "icon");
  assert.match(titled, /<title>Balances match<\/title>/);

  const labelled = renderClient(imports, '<Check aria-label="Queued" />');
  assert.equal(attribute(labelled, "role"), "img");
  assert.equal(attribute(labelled, "aria-label"), "Queued");
  assert.equal(attribute(labelled, "aria-hidden"), undefined);
});

test("a switch is a labelled checkbox", { skip }, () => {
  const imports = 'import Switch from "./components/ui/Switch.js";';
  const html = renderClient(
    imports,
    '<Switch label="Debug" checked onChange={() => {}} aria-describedby="help" data-testid="debug" />'
  );
  const input = tag(html, "input");
  assert.equal(attribute(input, "type"), "checkbox");
  assert.equal(attribute(input, "role"), "switch");
  assert.equal(attribute(input, "aria-describedby"), "help");
  assert.equal(attribute(input, "data-testid"), "debug");
  assert.match(input, / checked=""/);
  assert.match(html, /^<label[^>]*>.*Debug.*<\/label>$/);

  const off = renderClient(
    imports,
    '<Switch label="Debug" checked={false} disabled onChange={() => {}} />'
  );
  assert.doesNotMatch(tag(off, "input"), / checked=/);
  assert.match(tag(off, "input"), / disabled=""/);
});

test("an alert states its severity and closes only when it can", { skip }, () => {
  const imports = 'import Alert from "./components/ui/Alert.js";';
  for (const severity of ["success", "info", "warning", "error"]) {
    const html = renderClient(imports, `<Alert severity="${severity}">Text</Alert>`);
    assert.equal(attribute(html, "role"), "alert");
    assert.equal(attribute(html, "data-severity"), severity);
    assert.match(html, /<svg[^>]* aria-hidden="true"/);
    assert.match(html, /Text/);
    assert.equal(tag(html, "button"), undefined);
  }
  const closable = renderClient(
    imports,
    '<Alert severity="error" onClose={() => {}}>Text</Alert>'
  );
  assert.equal(attribute(tag(closable, "button"), "aria-label"), "Close");
  assert.equal(attribute(tag(closable, "button"), "type"), "button");
});

test("a text field ties its label and help to the input", { skip }, () => {
  const html = renderClient(
    'import TextField from "./components/ui/TextField.js";',
    '<TextField label="Gap Limit" helperText="Unused addresses" type="number" min={0} value="2" onChange={() => {}} data-testid="gap" />'
  );
  const input = tag(html, "input");
  const id = attribute(input, "id");
  assert.ok(id);
  assert.equal(attribute(tag(html, "label"), "for"), id);
  assert.equal(attribute(tag(html, "p"), "id"), attribute(input, "aria-describedby"));
  assert.equal(attribute(input, "min"), "0");
  assert.equal(attribute(input, "data-testid"), "gap");
  assert.match(html, /Unused addresses/);
});

test("a select shows its value and starts closed", { skip }, () => {
  const html = renderClient(
    'import Select from "./components/ui/Select.js";',
    `<Select label="Chain In" value="auto" onChange={() => {}} data-testid="chain-in"
      options={[{ value: "alert", label: "Alert" }, { value: "auto", label: "Auto Accept" }]} />`
  );
  const box = html.match(/<div[^>]*role="combobox"[^>]*>(.*?)<svg/);
  assert.equal(box[1], "Auto Accept");
  assert.equal(attribute(box[0], "aria-expanded"), "false");
  assert.equal(attribute(box[0], "aria-haspopup"), "listbox");
  assert.equal(attribute(box[0], "tabindex"), "0");
  assert.ok(html.includes(`id="${attribute(box[0], "aria-labelledby")}"`));
  assert.equal(attribute(tag(html, "input"), "value"), "auto");
  assert.doesNotMatch(html, /role="listbox"/);
});

test("a combobox starts closed and offers Clear only with a value", { skip }, () => {
  const imports = 'import Combobox from "./components/ui/Combobox.js";';
  const render = (value) =>
    renderClient(
      imports,
      `<Combobox label="Path" value="${value}" onChange={() => {}} helperText="Pick one"
        options={[{ value: "m/0", label: "Receive" }]} data-testid="path" />`
    );
  const html = render("m/7");
  const input = tag(html, "input");
  assert.equal(attribute(input, "role"), "combobox");
  assert.equal(attribute(input, "value"), "m/7");
  assert.equal(attribute(input, "aria-expanded"), "false");
  assert.equal(attribute(input, "aria-autocomplete"), "list");
  assert.equal(attribute(tag(html, "label"), "for"), attribute(input, "id"));
  assert.equal(attribute(tag(html, "p"), "id"), attribute(input, "aria-describedby"));
  assert.doesNotMatch(html, /role="listbox"/);
  assert.match(html, /aria-label="Clear Path"/);
  // Enter presses a form's first submit button, so neither may be one
  assert.equal(html.match(/<button/g).length, 2);
  assert.equal(html.match(/<button type="button"/g).length, 2);

  assert.doesNotMatch(render(""), /aria-label="Clear Path"/);
});

test("a closed dialog or notification renders nothing", { skip }, () => {
  const dialog = (open) =>
    renderClient(
      'import { Dialog, DialogTitle } from "./components/ui/Dialog.js";',
      `<Dialog open={${open}} onClose={() => {}} data-testid="dialog"><DialogTitle>Edit</DialogTitle></Dialog>`
    );
  assert.equal(dialog(false), "");
  const open = dialog(true);
  assert.equal(attribute(tag(open, "dialog"), "data-testid"), "dialog");
  assert.equal(
    attribute(tag(open, "dialog"), "aria-labelledby"),
    attribute(tag(open, "h2"), "id")
  );

  const notification = (isOpen) =>
    renderClient(
      'import CrystalNotification from "./components/CrystalNotification.js";',
      `<CrystalNotification open={${isOpen}} onClose={() => {}} message="Saved" severity="success" />`
    );
  assert.equal(notification(false), "");
  assert.match(notification(true), /data-severity="success"/);
  assert.match(notification(true), /data-testid="notification"/);
});

test("a tooltip leaves its child alone until it opens", { skip }, () => {
  const render = (props) =>
    renderClient(
      'import Tooltip from "./components/ui/Tooltip.js";',
      `<Tooltip title="More detail" ${props}><button type="button" aria-label="Copy">x</button></Tooltip>`
    );
  assert.equal(render(""), '<button type="button" aria-label="Copy">x</button>');
  // A description has to be there before the tooltip shows
  assert.equal(attribute(render("describeChild"), "title"), "More detail");
});
