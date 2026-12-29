import { test, expect } from "./test-environment.js";

// Browsers send no change event when the same file is picked twice, but
// setInputFiles always does, so the cleared input value is what we assert.
const pick = (page, content) =>
  page.locator("#import-file").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });

test("import reports a malformed file and lets it be picked again", async ({
  page,
}) => {
  await page.goto("/");
  const input = page.locator("#import-file");
  const dialog = page.getByRole("dialog");

  for (const [content, message] of [
    ['{"collections": {', "This file is not valid JSON."],
    ['{"collections": {}}', "This will overwrite all existing collections."],
  ]) {
    await pick(page, content);
    await expect(dialog).toContainText(message);
    await expect(input).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  }
});
