import { expect } from "@playwright/test";
import findAndClick from "../lib/findAndClick.js";

const expandToggle = (page, name) =>
  page
    .locator("tr.collection-row", { has: page.getByTestId(`${name}-name`) })
    .locator("button")
    .first();

const addCollection = async (page, name) => {
  await findAndClick(page, "new-collection-button");
  const input = page.locator('.crystal-input[aria-label="Collection Name"]');
  await expect(input).toBeVisible();
  await input.fill(name);
  await input.press("Enter");
  await expect(page.getByText(name)).toBeVisible();
  // A new collection opens straight away, showing its quick add actions
  const row = page.locator("tr.collection-row", { has: page.getByTestId(`${name}-name`) });
  await expect(expandToggle(page, name)).toHaveAttribute("aria-expanded", "true");
  // The expanded details are the row that follows it
  const detail = row.locator("xpath=following-sibling::tr[1]");
  await expect(detail.getByText("This collection has no addresses yet.")).toBeVisible();
  for (const suffix of ["add-address", "add-extended-key", "add-descriptor"]) {
    await expect(page.getByTestId(`${name}-empty-${suffix}`)).toBeVisible();
  }
  console.log(`Created collection: ${name}`);
};

const getCollectionNames = async (page) => {
  // Get all collection name elements in order, excluding table headers
  const elements = await page
    .locator('tr.collection-row [data-testid$="-name"]')
    .all();
  const names = await Promise.all(elements.map((el) => el.textContent()));
  console.log("Current collection order:", names);
  return names;
};

const storedExpandedStates = (page) =>
  page.evaluate(() =>
    JSON.parse(window.localStorage.getItem("bitwatch_expanded_collections") || "{}")
  );

// New collections start open, so one click saves the collapsed state
const saveCollapsedState = async (page, name) => {
  const toggle = expandToggle(page, name);
  if ((await toggle.getAttribute("aria-expanded")) === "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
};

// On a phone the New Collection actions must not scroll off-screen (issue #238)
const checkNewCollectionFitsPhone = async (page) => {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 375, height: 812 });
  await findAndClick(page, "new-collection-button");
  for (const name of ["Add Collection", "Cancel Collection"]) {
    await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole("button", { name: "Cancel Collection" }).click();
  await page.setViewportSize(viewport);
};

export default async (page) => {
  // Navigate to addresses page
  await findAndClick(page, "watch-list-button");
  console.log("Navigated to addresses page");

  // Add first collection
  await addCollection(page, "Donations Collection");
  console.log("Verified first collection was added");

  // Add two more collections
  await addCollection(page, "Test 42");
  await addCollection(page, "Test 2");
  console.log("Added additional test collections");
  await checkNewCollectionFitsPhone(page);

  // Verify all collections are visible
  await expect(page.getByTestId("Donations Collection-name")).toBeVisible();
  await expect(page.getByTestId("Test 42-name")).toBeVisible();
  await expect(page.getByTestId("Test 2-name")).toBeVisible();

  // Test sorting by name ascending (need to click twice since it starts descending)
  await findAndClick(page, "sort-by-name");
  console.log("Clicked sort by name first time (descending)");

  // Verify descending sort order first
  await expect.poll(() => getCollectionNames(page)).toEqual(["Test 42", "Test 2", "Donations Collection"]);
  console.log("Verified descending sort order");

  // Click again for ascending
  await findAndClick(page, "sort-by-name");
  console.log("Clicked sort by name second time (ascending)");

  // Verify ascending sort order
  await expect.poll(() => getCollectionNames(page)).toEqual(["Donations Collection", "Test 2", "Test 42"]);
  console.log("Verified ascending sort order");

  // Test sorting by name back to descending
  await findAndClick(page, "sort-by-name");
  console.log("Clicked sort by name third time (back to descending)");

  // Verify back to descending sort order
  await expect.poll(() => getCollectionNames(page)).toEqual(["Test 42", "Test 2", "Donations Collection"]);
  console.log("Verified back to descending sort order");

  await saveCollapsedState(page, "Test 42");
  await saveCollapsedState(page, "Donations Collection");
  const saved = (await storedExpandedStates(page))["Donations Collection"];
  expect(typeof saved).toBe("boolean");

  // Delete Test 42 collection
  await findAndClick(page, "Test 42-delete-button");
  await expect(
    page.locator('[data-testid="delete-confirmation-dialog"]')
  ).toBeVisible();
  await findAndClick(page, "delete-confirmation-confirm", {
    allowOverlay: true,
  });
  await expect(page.getByTestId("Test 42-name")).not.toBeVisible();
  await expect
    .poll(async () => Object.keys(await storedExpandedStates(page)))
    .not.toContain("Test 42");
  console.log("Deleted Test 42 collection");

  // Delete Test 2 collection
  await findAndClick(page, "Test 2-delete-button");
  await expect(
    page.locator('[data-testid="delete-confirmation-dialog"]')
  ).toBeVisible();
  await findAndClick(page, "delete-confirmation-confirm", {
    allowOverlay: true,
  });
  await expect(page.getByTestId("Test 2-name")).not.toBeVisible();
  console.log("Deleted Test 2 collection");

  // Verify only Donations Collection remains
  await expect(page.getByTestId("Test 42-name")).not.toBeVisible();
  await expect(page.getByTestId("Test 2-name")).not.toBeVisible();
  await expect(page.getByTestId("Donations Collection-name")).toBeVisible();
  console.log("Verified only Donations Collection remains");

  // Edit the remaining collection name using the save button first
  await findAndClick(page, "Donations Collection-edit");
  console.log("Clicked edit collection button");

  // Wait for the edit input to be visible and fill in new name
  const editInput = page.getByTestId("Donations Collection-edit-input");
  await expect(editInput).toBeVisible({ timeout: 10000 });
  // Typing and cancelling leaves the saved state alone
  const before = await storedExpandedStates(page);
  await editInput.fill("Never saved");
  await editInput.press("Escape");
  expect(await storedExpandedStates(page)).toEqual(before);
  // The Cancel button does the same for touch users (issue #238)
  await findAndClick(page, "Donations Collection-edit");
  await editInput.fill("Never saved");
  await findAndClick(page, "Donations Collection-cancel");
  await expect(editInput).not.toBeVisible();
  expect(await storedExpandedStates(page)).toEqual(before);
  await findAndClick(page, "Donations Collection-edit");
  await expect(editInput).toHaveValue("Donations Collection");
  await editInput.fill("Donations Clicked");
  console.log("Filled in new collection name: Donations Clicked");

  // Click the save button and wait for the notification
  await findAndClick(page, "Donations Collection-save");
  console.log("Clicked save button");

  // Wait for success notification
  let notification = page.getByTestId("notification");
  await expect(notification).toBeVisible();
  await expect(notification).toHaveAttribute("data-severity", "success");
  console.log("Verified success notification");

  // Wait for the name to update
  await expect(page.getByTestId("Donations Collection-name")).not.toBeVisible();
  await expect(page.getByTestId("Donations Clicked-name")).toBeVisible();
  await expect
    .poll(() => storedExpandedStates(page))
    .toEqual({ "Donations Clicked": saved });
  console.log("Verified collection was renamed to: Donations Clicked");

  // Now edit again and use Enter key
  await findAndClick(page, "Donations Clicked-edit");
  console.log("Clicked edit collection button again");

  // Wait for the edit input and fill in final name
  const finalEditInput = page.getByTestId("Donations Clicked-edit-input");
  await expect(finalEditInput).toBeVisible({ timeout: 10000 });
  await finalEditInput.fill("Donations");
  await finalEditInput.press("Enter");
  console.log("Filled in new collection name: Donations and pressed Enter");

  // Wait for success notification
  notification = page.getByTestId("notification");
  await expect(notification).toBeVisible();
  await expect(notification).toHaveAttribute("data-severity", "success");
  console.log("Verified success notification");

  // Wait for the name to update to final name
  await expect(page.getByTestId("Donations Clicked-name")).not.toBeVisible();
  await expect(page.getByTestId("Donations-name")).toBeVisible();
  await expect
    .poll(() => storedExpandedStates(page))
    .toEqual({ Donations: saved });
  console.log("Verified collection was renamed to: Donations");

  // Later sequences expect this collection to be open. A click can be lost
  // while the renamed row settles, so retry until it is saved as open.
  await expect(async () => {
    if (!(await storedExpandedStates(page)).Donations) {
      await expandToggle(page, "Donations").click();
    }
    expect((await storedExpandedStates(page)).Donations).toBe(true);
  }).toPass({ timeout: 10000 });

  // Set a per-collection Telegram notification chat ID (issue #20)
  await findAndClick(page, "Donations-notify-button");
  await expect(
    page.locator('[data-testid="Donations-notify-dialog"]')
  ).toBeVisible();
  await page.getByTestId("Donations-notify-chatid-input").fill("collection-chat-1");
  await findAndClick(page, "Donations-notify-save", { allowOverlay: true });
  notification = page.getByTestId("notification");
  await expect(notification).toBeVisible();
  await expect(notification).toHaveAttribute("data-severity", "success");
  console.log("Set collection notification chat ID");

  // Reopen the dialog and verify the saved chat ID round-tripped from the server
  await findAndClick(page, "Donations-notify-button");
  await expect(
    page.getByTestId("Donations-notify-chatid-input")
  ).toHaveValue("collection-chat-1");

  // A cancelled draft is discarded, whether by Cancel or Escape (issue #217)
  const chatIdInput = page.getByTestId("Donations-notify-chatid-input");
  await chatIdInput.fill("99999");
  await findAndClick(page, "Donations-notify-cancel", { allowOverlay: true });
  await findAndClick(page, "Donations-notify-button");
  await expect(chatIdInput).toHaveValue("collection-chat-1");
  await chatIdInput.fill("99999");
  await chatIdInput.press("Escape");
  await findAndClick(page, "Donations-notify-button");
  await expect(chatIdInput).toHaveValue("collection-chat-1");

  // Clear it again to leave the collection on the global default
  await page.getByTestId("Donations-notify-chatid-input").fill("");
  await findAndClick(page, "Donations-notify-save", { allowOverlay: true });
  await expect(page.getByTestId("notification")).toBeVisible();
  console.log("Verified collection notification chat ID round-trip and clear");

  // A rename the server rejects is not offered again (issue #217)
  await addCollection(page, "Test 217");
  await findAndClick(page, "Test 217-edit");
  const rejectedInput = page.getByTestId("Test 217-edit-input");
  await rejectedInput.fill("Donations");
  await rejectedInput.press("Enter");
  await expect(page.getByTestId("notification")).toHaveAttribute("data-severity", "error");
  await findAndClick(page, "Test 217-edit");
  await expect(rejectedInput).toHaveValue("Test 217");
  await rejectedInput.press("Escape");
  await findAndClick(page, "Test 217-delete-button");
  await findAndClick(page, "delete-confirmation-confirm", {
    allowOverlay: true,
  });
  await expect(page.getByTestId("Test 217-name")).not.toBeVisible();
  console.log("Verified a rejected rename is discarded");
};
