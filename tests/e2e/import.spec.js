import { test, expect } from "@playwright/test";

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
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto("/");
  const input = page.locator("#import-file");
  const dialog = page.getByRole("dialog");

  for (const [content, message] of [
    ['{"collections": {', "This file is not valid JSON."],
    ['{"collections": {}}', "This will overwrite all existing collections."],
    ['{"collections": []}', "Invalid file format. Expected a collections object."],
    [
      '{"collections": {"Bad": {"addresses": [], "extendedKeys": {}}}}',
      "Invalid collection structure for Bad",
    ],
    [
      '{"collections": {"Bad": {"addresses": [], "descriptors": {}}}}',
      "Invalid collection structure for Bad",
    ],
  ]) {
    await pick(page, content);
    await expect(dialog).toContainText(message);
    await expect(input).toHaveValue("");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  }

  expect(
    consoleErrors.filter((text) => text.includes("validateDOMNesting"))
  ).toEqual([]);
});

test("successful import prunes expanded state for replaced collections", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "bitwatch_expanded_collections",
      JSON.stringify({ Retained: true, Replaced: false })
    );
  });
  await page.goto("/");
  await pick(
    page,
    JSON.stringify({ collections: { Retained: { addresses: [] } } })
  );

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          window.localStorage.getItem("bitwatch_expanded_collections")
        )
      )
    )
    .toEqual({ Retained: true });
});

test("failed import leaves expanded state unchanged", async ({ page }) => {
  const original = { Retained: true, Replaced: false };
  await page.addInitScript((state) => {
    window.localStorage.setItem(
      "bitwatch_expanded_collections",
      JSON.stringify(state)
    );
  }, original);
  await page.goto("/");
  await pick(
    page,
    JSON.stringify({
      collections: { Invalid: { addresses: [], descriptors: [{}] } },
    })
  );

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(
    page.getByText("Invalid descriptor structure in collection Invalid")
  ).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          window.localStorage.getItem("bitwatch_expanded_collections")
        )
      )
    )
    .toEqual(original);
});
