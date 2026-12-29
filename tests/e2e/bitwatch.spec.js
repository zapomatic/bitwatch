import { test, expect } from "@playwright/test";
import testData from "../../test-data/keys.json" with { type: 'json' };
import findAndClick from "./lib/findAndClick.js";
import loadApp from "./sequences/loadApp.js";
import toolbarLayout from "./sequences/toolbarLayout.js";
import configurationPage from "./sequences/configurationPage.js";
import integrationsPage from "./sequences/integrationsPage.js";
import manageCollections from "./sequences/manageCollections.js";
import singleAddress from "./sequences/singleAddress.js";
import mempoolWebsocket from "./sequences/mempoolWebsocket.js";
import extendedKeys from "./sequences/extendedKeys.js";
import settings from "./lib/settings.js";
import descriptors from "./sequences/descriptors.js";
import collectionRefresh from "./sequences/collectionRefresh.js";
import ensureCollapsed from "./lib/ensureCollapsed.js";
import ensureExpanded from "./lib/ensureExpanded.js";
test.describe("Bitwatch", () => {
  test("Back, Forward and reload keep the page", async ({ page }) => {
    const expectPage = async (path, heading) => {
      await expect(page).toHaveURL(path);
      await expect(
        page.getByRole("heading", { name: heading, exact: true }).first()
      ).toBeVisible();
    };

    await page.goto("/");
    await findAndClick(page, "integrations-button");
    await expectPage("/integrations", "Integrations");
    await findAndClick(page, "settings-button");
    await expectPage("/config", "Configuration");
    await page.reload();
    await expectPage("/config", "Configuration");
    await page.goBack();
    await expectPage("/integrations", "Integrations");
    await page.reload();
    await expectPage("/integrations", "Integrations");
    await page.goBack();
    await expectPage("/", "Watch List");
    await page.goForward();
    await expectPage("/integrations", "Integrations");
    await page.goto("/Config");
    await expectPage("/Config", "Configuration");
    await page.goto("/config?x=1#y");
    await findAndClick(page, "settings-button");
    await expectPage("/config", "Configuration");
  });

  // NOTE: we put all of the sequences of events in a single test to make the tests faster
  // we don't need to load the page fresh, we want to navigate around it like a real user
  // otherwise we might be masking issues that happen when we move around the app
  test("Bitwatch full test suite", async ({ page }) => {
    // Everything the app logs, with object arguments expanded
    const logged = [];
    page.on("console", (message) => {
      if (message.type() === "error") return;
      logged.push(
        Promise.all(
          message.args().map((arg) => arg.jsonValue().catch(() => ""))
        ).then((values) => JSON.stringify(values))
      );
    });
    await loadApp(page);
    await toolbarLayout(page);
    await configurationPage(page);
    await integrationsPage(page);
    await manageCollections(page);
    await singleAddress(page);
    await mempoolWebsocket(page);
    await collectionRefresh(page);
    await extendedKeys(page);
    await descriptors(page);
    // Now that we've verified all balances, let's verify monitor settings update
    console.log("Testing monitor settings update...");

    // Navigate to configuration page
    await findAndClick(page, "settings-button");
    console.log("Settings opened");

    // Wait for configuration page to be fully loaded
    await page.waitForSelector('[data-testid="config-update-all-addresses"]', { state: 'visible' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500); // Small delay to ensure UI is stable

    // Set all monitor settings to alert
    await page.click('[data-testid="address-monitor-chain-in"]');
    await page.waitForSelector('[data-testid="address-monitor-chain-in-auto-accept"]', { state: 'visible' });
    await page.click('[data-testid="address-monitor-chain-in-auto-accept"]');
    await page.waitForTimeout(100); // Small delay to let animations complete

    await page.click('[data-testid="address-monitor-chain-out"]');
    await page.waitForSelector('[data-testid="address-monitor-chain-out-auto-accept"]', { state: 'visible' });
    await page.click('[data-testid="address-monitor-chain-out-auto-accept"]');
    await page.waitForTimeout(100);

    await page.click('[data-testid="address-monitor-mempool-in"]');
    await page.waitForSelector('[data-testid="address-monitor-mempool-in-auto-accept"]', { state: 'visible' });
    await page.click('[data-testid="address-monitor-mempool-in-auto-accept"]');
    await page.waitForTimeout(100);

    await page.click('[data-testid="address-monitor-mempool-out"]');
    await page.waitForSelector('[data-testid="address-monitor-mempool-out-alert"]', { state: 'visible' });
    await page.click('[data-testid="address-monitor-mempool-out-alert"]');
    await page.waitForTimeout(100);
    
    // Enable update all addresses
    await page.waitForSelector('[data-testid="config-update-all-addresses"]', { state: 'visible' });
    // A forced click can miss on a busy machine, so retry until it is checked
    await expect(async () => {
      await page
        .getByTestId("config-update-all-addresses")
        .setChecked(true, { force: true, timeout: 2000 });
    }).toPass({ timeout: 10000 });
    
    // Save configuration
    await findAndClick(page, "save-configuration");
    
    // Verify success notification
    await expect(page.getByTestId("config-notification")).toContainText(
      "Configuration saved successfully and all addresses updated"
    );
    console.log("Monitor settings updated");

    // Dismiss the notification if it exists
    // const notification = page.getByTestId("config-notification");
    // if (await notification.isVisible()) {
    //   await notification.getByRole("button", { name: "Close" }).click();
    //   await expect(notification).not.toBeVisible();
    // }

    // Navigate back to addresses page and wait for it to be ready
    await findAndClick(page, "watch-list-button");
    
    // Wait for navigation to complete and page to be ready
    await page.waitForLoadState('networkidle');
    // Wait for the collection row to be visible instead of watch-list
    await page.waitForSelector('tr.collection-row', { state: 'visible', timeout: 10000 });
    console.log("Navigated to addresses page");

    // Wait for state to load
    const zapAddress = testData.plain.zapomatic;

    // Verify single address monitor settings
    await expect(page.locator(`[data-testid="${zapAddress}-chain-in-auto-accept-icon"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="${zapAddress}-chain-out-auto-accept-icon"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="${zapAddress}-mempool-in-auto-accept-icon"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="${zapAddress}-mempool-out-alert-icon"]`)).toBeVisible();
    console.log("Single address monitor settings verified");

    const extKeys = Object.entries(testData.extendedKeys).map(([id, key]) => ({
      name: `Test ${key.type}`,  // Base name, index will be added by server
      key: key.key,
      keyId: id,
      derivationPath: key.derivationPath,
      ...settings,
      monitor: {
        chain_in: "auto-accept",
        chain_out: "auto-accept",
        mempool_in: "auto-accept",
        mempool_out: "alert"
      }
    }));
    // Verify extended key address monitor settings (using the first extended key from earlier)
    await ensureExpanded(page, extKeys[0].key);
    const extendedKeyRows = page.locator(`[data-testid="${extKeys[0].key}-address-list"] tr.address-row`);
    // wait for the initial rows to render before taking a snapshot of the list
    await expect(extendedKeyRows.nth(settings.initialAddresses - 1)).toBeVisible();
    const extendedKeyAddresses = await extendedKeyRows.all();
    for (let i = 0; i < extendedKeyAddresses.length; i++) {
      const addressIndex = i + extKeys[0].skip; // Use the skip value from the extended key
      const address = testData.extendedKeys[extKeys[0].keyId].addresses[addressIndex].address;
      await expect(page.locator(`[data-testid="${address}-chain-in-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-chain-out-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-mempool-in-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-mempool-out-alert-icon"]`)).toBeVisible();
    }
    await ensureCollapsed(page, extKeys[0].key);
    console.log("Extended key address monitor settings verified");

     const descKeys = Object.entries(testData.descriptors).map(([id, desc]) => ({
      name: id,
      descriptor: desc.key,
      derivationPath: desc.derivationPath,
      ...settings,
      monitor: {
        chain_in: "auto-accept",
        chain_out: "auto-accept",
        mempool_in: "auto-accept",
        mempool_out: "alert"
      }
    }));
    const firstDescriptor = descKeys[1];
    // Verify descriptor address monitor settings (using the first descriptor from earlier)
    await ensureExpanded(page, firstDescriptor.descriptor);
    const descriptorRows = page.locator(`[data-testid="${firstDescriptor.descriptor}-address-list"] tr.address-row`);
    // wait for the initial rows to render before taking a snapshot of the list
    await expect(descriptorRows.nth(settings.initialAddresses - 1)).toBeVisible();
    const descriptorAddresses = await descriptorRows.all();
    for (let i = 0; i < descriptorAddresses.length; i++) {
      const address = testData.descriptors[firstDescriptor.name].addresses[i].address;
      await expect(page.locator(`[data-testid="${address}-chain-in-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-chain-out-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-mempool-in-auto-accept-icon"]`)).toBeVisible();
      await expect(page.locator(`[data-testid="${address}-mempool-out-alert-icon"]`)).toBeVisible();
    }
    await ensureCollapsed(page, firstDescriptor.descriptor);
    console.log("Descriptor address monitor settings verified");

    // scroll to the top of the page
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    // Verify new address dialog defaults
    await findAndClick(page, "Donations-add-address");
    await expect(page.locator('[data-testid="address-dialog"]')).toBeVisible();
    await expect(page.locator('[data-testid="address-input"]')).toBeEnabled();
    
    // Check monitor settings in dialog
    await expect(page.locator('[data-testid="address-monitor-chain-in"] .MuiSelect-select')).toHaveText('Auto Accept');
    await expect(page.locator('[data-testid="address-monitor-chain-out"] .MuiSelect-select')).toHaveText('Auto Accept');
    await expect(page.locator('[data-testid="address-monitor-mempool-in"] .MuiSelect-select')).toHaveText('Auto Accept');
    await expect(page.locator('[data-testid="address-monitor-mempool-out"] .MuiSelect-select')).toHaveText('Alert');
    
    // Close dialog
    await findAndClick(page, "address-dialog-cancel", { allowOverlay: true });
    console.log("New address dialog defaults verified");

    // Editing an address keeps its identifier read-only and explains how to change it
    await findAndClick(page, `${testData.plain.zapomatic}-edit-button`);
    await expect(page.locator('[data-testid="address-dialog"]')).toBeVisible();
    await expect(page.locator('[data-testid="address-input"]')).toBeDisabled();
    await expect(page.getByText("To change the address, delete and re-add it.")).toBeVisible();
    await findAndClick(page, "address-dialog-cancel", { allowOverlay: true });
    console.log("Edit address dialog verified");

    // Now that we've verified all monitor settings, we can delete everything in a structured way
    console.log("Starting deletion sequence...");

    // 1. Delete a single address from the collection
    await findAndClick(page, `${testData.plain.zapomatic}-delete-button`);
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
    await expect(page.getByText(/Remove address .* from collection ".*"\?/)).toBeVisible();
    await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();
    await expect(page.getByTestId(`${testData.plain.zapomatic}-delete-button`)).not.toBeVisible();
    console.log("Deleted single address from collection");

    // 2. Delete a single address from the first extended key
    const firstExtendedKey = extKeys[0];
    await ensureExpanded(page, firstExtendedKey.key);
    // get the second address row and scroll it into view
    const addressIndex = 1 + firstExtendedKey.skip;
    const addressToDelete = testData.extendedKeys[firstExtendedKey.keyId].addresses[addressIndex].address;
    await findAndClick(page, `${addressToDelete}-delete-button`);
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
    await expect(page.getByText(/Remove address .* from extended key ".*"\?/)).toBeVisible();
    await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();
    await expect(page.getByTestId(`${addressToDelete}-delete-button`)).not.toBeVisible();
    console.log("Deleted single address from extended key");
    await ensureCollapsed(page, firstExtendedKey.key);
    for (const key of extKeys) {
      await findAndClick(page, `${key.key}-delete-button`);
      await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
      await expect(page.getByText(/Delete extended key ".*" and all its derived addresses\?/)).toBeVisible();
      await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
      await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();
    }
    // collapse all descriptors except the first one
    for (const descriptor of descKeys) {
      await ensureCollapsed(page, descriptor.descriptor);
      // console.log(`Collapsed ${descriptor.name} section`);
    }
    // open the first descriptor
    await ensureExpanded(page, firstDescriptor.descriptor);
    // console.log(`Expanded ${firstDescriptor.name} section`);

    // 3. Delete a single address from the first descriptor
    // scroll first descriptor address row into view
    const descriptorRow = page.getByTestId(`${firstDescriptor.descriptor}-row`);
    await descriptorRow.scrollIntoViewIfNeeded();
    const descriptorAddressToDelete = testData.descriptors[firstDescriptor.name].addresses[1].address;
    await findAndClick(page, `${descriptorAddressToDelete}-delete-button`);
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
    await expect(page.getByText(/Remove address .* from descriptor ".*"\?/)).toBeVisible();
    await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();
    await expect(page.getByTestId(`${descriptorAddressToDelete}-delete-button`)).not.toBeVisible();
    console.log("Deleted single address from descriptor");
    await ensureCollapsed(page, firstDescriptor.descriptor);
    console.log(`Collapsed ${firstDescriptor.name} section`);
    // delete all descriptors
    for (const descriptor of descKeys) {
      await findAndClick(page, `${descriptor.descriptor}-delete-button`);
      await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
      await expect(page.getByText(/Delete descriptor ".*" and all its derived addresses\?/)).toBeVisible();
      await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
      await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();
    }

    // 4. Delete the whole collection
    await findAndClick(page, `Donations-delete-button`);
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).toBeVisible();
    await expect(page.getByText(/Delete collection ".*" and all its addresses\?/)).toBeVisible();
    await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
    await expect(page.locator('[data-testid="delete-confirmation-dialog"]')).not.toBeVisible();

    // No keys, addresses or integration settings in the browser console
    const output = (await Promise.all(logged)).join("\n");
    expect(output).toContain("Connecting to WebSocket"); // capture works
    const secrets = [
      "ABCdefGHIjklMNOpqrsTUVwxyz",
      "test-chat-id",
      testData.plain.zapomatic,
      ...Object.values(testData.extendedKeys).map((k) => k.key),
    ];
    for (const secret of secrets) {
      expect(secret).toBeTruthy();
      expect(output).not.toContain(secret);
    }
  });
});
