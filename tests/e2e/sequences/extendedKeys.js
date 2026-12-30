import { expect } from "@playwright/test";
import testData from "../../../test-data/keys.json" with { type: "json" };
import settings from "../lib/settings.js";
import findAndClick from "../lib/findAndClick.js";
import setMonitoring from "../lib/setMonitoring.js";
import refreshBalance from "../lib/refreshBalance.js";
import verifyBalance from "../lib/verifyBalance.js";
import ensureExpanded from "../lib/ensureExpanded.js";
import ensureCollapsed from "../lib/ensureCollapsed.js";
const addExtendedKey = async (
  page,
  collection,
  { name, key, derivationPath, skip, gapLimit, initialAddresses, monitor }
) => {
  await findAndClick(page, `${collection}-add-extended-key`);

  // Wait for dialog to be visible
  await page.waitForSelector('[data-testid="extended-key-dialog"]', {
    state: "visible",
    timeout: 2000,
  });

  // Fill in the form fields
  await page.fill('[data-testid="extended-key-name-input"]', name);
  await page.fill('[data-testid="extended-key-key-input"]', key);
  
  // Handle derivation path with Autocomplete
  const pathInput = page.getByTestId("extended-key-path-input");
  await pathInput.click();
  await pathInput.fill(derivationPath);
  await page.keyboard.press('Enter');
  
  await page.fill('[data-testid="extended-key-skip-input"]', skip.toString());
  await page.fill(
    '[data-testid="extended-key-gap-input"]',
    gapLimit.toString()
  );
  await page.fill(
    '[data-testid="extended-key-initial-input"]',
    initialAddresses.toString()
  );

  // Set monitoring options if provided
  if (monitor) {
    await setMonitoring(page, monitor);
  }

  // Click the Add button - allow clicking in overlay since it's in a dialog
  await findAndClick(page, "extended-key-submit-button", {
    allowOverlay: true,
  });

  // Wait for the dialog to disappear
  await page.waitForSelector('[data-testid="extended-key-dialog"]', {
    state: "hidden",
    timeout: 2000,
  });
};

export default async (page) => {
    const extendedKeys = Object.entries(testData.extendedKeys).map(([id, key]) => ({
      name: `Test ${key.type}`,  // Base name, index will be added by server
      key: key.key,
      keyId: id,
      derivationPath: key.derivationPath,
      ...settings,
      monitor: id === 'xpub1' ? {
        chain_in: "alert",
        chain_out: "alert",
        mempool_in: "alert",
        mempool_out: "alert"
      } : {
        chain_in: "auto-accept",
        chain_out: "alert",
        mempool_in: "auto-accept",
        mempool_out: "alert"
      }
    }));

    for (const key of extendedKeys) {
      console.log(`Adding extended key ${key.name} with monitor settings: chain: ${key.monitor.chain_in}/${key.monitor.chain_out}, mempool: ${key.monitor.mempool_in}/${key.monitor.mempool_out}`);
      await addExtendedKey(page, "Donations", key);
      console.log(`Added ${key.name}`);

      // Find the extended key row
      const keyRow = page.getByTestId(`${key.key}-row`);
      // scroll to the key row
      await keyRow.scrollIntoViewIfNeeded();
      // Verify extended key information
      await expect(keyRow.locator('td').nth(0)).toContainText(key.name);
      await expect(keyRow.locator('td').nth(1)).toContainText(key.key.slice(0, 15));
      await expect(keyRow.locator('td').nth(2)).toContainText(`${key.initialAddresses}`);
      // Verify balance cells exist
      await expect(keyRow.locator('td').nth(3)).toHaveClass(/crystal-table-cell/);
      await expect(keyRow.locator('td').nth(4)).toHaveClass(/crystal-table-cell/);

      // Initially we should see just the initial addresses
      const addressRows = page.locator(`[data-testid="${key.key}-address-list"] tr.address-row`);
      await expect(addressRows).toHaveCount(key.initialAddresses);

      // when we add an extended key, it should be expanded by default
      const addressList = page.locator(`[data-testid="${key.key}-address-list"]`);
      console.log(`Checking if address list exists for ${key.name}:`, await addressList.count() > 0);
      console.log(`Address list visibility for ${key.name}:`, await addressList.isVisible());
      await expect(addressList).toBeVisible();

      // Get all address rows
      const addresses = await page.locator(`[data-testid="${key.key}-address-list"] tr.address-row`).all();
      console.log(`Found ${addresses.length} address rows for ${key.name}`);
      // Verify we have the expected number of addresses
      expect(addresses.length).toBe(key.initialAddresses);

      // Verify each address has appropriate icons based on monitoring settings
      for (let i = 0; i < addresses.length; i++) {
        const addressIndex = i + key.skip; // Keep it 0-based with skip
        const expectedAddress = testData.extendedKeys[key.keyId].addresses[addressIndex].address;
        console.log(`Checking icons for ${key.name} address ${addressIndex} with monitor settings: chain: ${key.monitor.chain_in}/${key.monitor.chain_out}, mempool: ${key.monitor.mempool_in}/${key.monitor.mempool_out}`);

        await expect(page.locator(`[data-testid="${expectedAddress}-chain-in-${key.monitor.chain_in}-icon"]`)).toBeVisible();
        await expect(page.locator(`[data-testid="${expectedAddress}-chain-out-${key.monitor.chain_out}-icon"]`)).toBeVisible();
        await expect(page.locator(`[data-testid="${expectedAddress}-mempool-in-${key.monitor.mempool_in}-icon"]`)).toBeVisible();
        await expect(page.locator(`[data-testid="${expectedAddress}-mempool-out-${key.monitor.mempool_out}-icon"]`)).toBeVisible();

        const addressCell = page.locator(`[data-testid="${expectedAddress}-row"] td:nth-child(2)`);
        await expect(addressCell).toContainText(expectedAddress.slice(0, 15));

        // Verify the name shows the correct index
        const nameCell = page.locator(`[data-testid="${expectedAddress}-name"]`);
        await expect(nameCell).toContainText(`${key.name} ${addressIndex}`);
      }
      // Exercise refresh, editing and gap-limit derivation on the xpub fixture.
      if (key.keyId === "xpub1") {
        const fixtureAddresses = testData.extendedKeys[key.keyId].addresses;
        const firstAddressIndex = key.skip;
        const firstExpectedAddress = fixtureAddresses[firstAddressIndex].address;
        // Test single address refresh using helper (should show 0 balances)
        await refreshBalance(page, firstExpectedAddress, {
          chain_in: "0.00000000 ₿",
          chain_out: "0.00000000 ₿",
          mempool_in: "0.00000000 ₿",
          mempool_out: "0.00000000 ₿"
        }, key.key);
        console.log(`Verified initial zero balance for ${key.name} address ${firstAddressIndex}`);

        // Test mempool input state
        await refreshBalance(page, firstExpectedAddress, {
          chain_in: "0.00000000 ₿",
          chain_out: "0.00000000 ₿",
          mempool_in: "0.00010000 ₿",
          mempool_out: "0.00000000 ₿"
        }, key.key);
        console.log(`Verified mempool input for ${key.name} address ${firstAddressIndex}`);

        // Then test full row refresh
        await findAndClick(page, `${key.key}-refresh-all-button`);
        await expect(page.getByText("All addresses queued for refresh")).toBeVisible();
        console.log("Queued balance refresh for the extended key");

        // Verify we have the expected number of addresses (just initial addresses)
        await expect(addressRows).toHaveCount(key.initialAddresses);

        await verifyBalance(page, firstExpectedAddress, {
          mempool_in: "0.00010000 ₿"
        });

        // Verify balances for all other addresses
        for (let i = firstAddressIndex + 1; i < key.initialAddresses + key.skip; i++) {
          const addr = fixtureAddresses[i].address;
          await verifyBalance(page, addr, {
            chain_in: "0.00000000 ₿",
            chain_out: "0.00000000 ₿",
            mempool_in: "0.00000000 ₿",
            mempool_out: "0.00000000 ₿"
          });
        }
        // Edit the first derived address
        await findAndClick(page, `${firstExpectedAddress}-edit-button`);
        // Wait for the dialog to be visible
        await expect(page.locator('[data-testid="address-dialog"]')).toBeVisible();
        await expect(page.getByTestId("address-name-input")).toHaveValue(`${key.name} ${firstAddressIndex}`);
        // Change the name
        await page.getByTestId("address-name-input").fill(`${key.name} ${firstAddressIndex} Edited`);
        await findAndClick(page, "address-dialog-save", { allowOverlay: true });
        // Verify the dialog closed and name was updated
        await page.waitForSelector('[data-testid="address-dialog"]', { state: "hidden", timeout: 2000 });
        await expect(page.getByText("Address updated successfully")).toBeVisible();
        await expect(page.getByTestId(`${firstExpectedAddress}-name`)).toContainText(`${key.name} ${firstAddressIndex} Edited`);
        console.log(`Edited address name in ${key.name}`);

        // Trigger update on second address so we the backend has a reason
        // to derive more addresses (to ensure the gap is respected)
        const secondAddressIndex = firstAddressIndex + 1;
        const secondExpectedAddress = fixtureAddresses[secondAddressIndex].address;
        await refreshBalance(page, secondExpectedAddress, {
          chain_in: "0.00000000 ₿",
          chain_out: "0.00000000 ₿",
          mempool_in: "0.00010000 ₿",
          mempool_out: "0.00000000 ₿"
        }, key.key);
        console.log(`trigger activity update for ${key.name} address ${secondAddressIndex}`);
        await expect(addressRows).toHaveCount(key.initialAddresses + 1);

        // Now test editing the extended key itself
        await findAndClick(page, `${key.key}-edit-button`);
        // Wait for the dialog to be visible
        await expect(page.locator('[data-testid="extended-key-dialog"]')).toBeVisible();
        // Verify the dialog shows the correct values
        await expect(page.getByTestId("extended-key-name-input")).toHaveValue(key.name);
        await expect(page.getByTestId("extended-key-key-input")).toHaveValue(key.key);
        await expect(page.getByTestId("extended-key-skip-input")).toHaveValue(key.skip.toString());
        await expect(page.getByTestId("extended-key-initial-input")).toHaveValue(key.initialAddresses.toString());
        const newSkip = 3;
        await page.getByTestId("extended-key-skip-input").fill(String(newSkip));
        await findAndClick(page, "extended-key-submit-button", { allowOverlay: true });
        await expect(page.getByTestId("extended-key-dialog")).not.toBeVisible();
        await expect(page.getByText("Extended key updated successfully")).toBeVisible();
        await ensureExpanded(page, key.key);

        const addressName = (index) => page.getByTestId(`${fixtureAddresses[index].address}-name`);
        const lastInitialIndex = newSkip + key.initialAddresses - 1;
        const nextIndex = lastInitialIndex + 1;
        for (let index = newSkip; index <= lastInitialIndex; index++) {
          await expect(addressName(index)).toHaveText(`${key.name} ${index}`);
        }
        await expect(addressName(firstAddressIndex)).not.toBeVisible();
        await expect(addressName(nextIndex)).not.toBeVisible();
        await expect(addressRows).toHaveCount(key.initialAddresses);
        console.log(`Verified extended key edit with Skip ${newSkip}`);

        console.log("Testing gap limit behavior after finding activity");
        await refreshBalance(page, fixtureAddresses[lastInitialIndex].address, {
          chain_in: "0.00010000 ₿"
        }, key.key);
        await expect(addressName(nextIndex)).toHaveText(`${key.name} ${nextIndex}`);
        await expect(addressRows).toHaveCount(key.initialAddresses + 1);
        console.log("Verified gap limit behavior after finding activity");
        // Test raw extended key handling
        console.log("Testing raw extended key handling");
        // Add a raw zpub key without descriptor wrapper
        await addExtendedKey(page, "Donations", {
          name: "Raw ZPUB Test",
          key: testData.extendedKeys.zpub1.key,
          derivationPath: testData.extendedKeys.zpub1.derivationPath,
          skip: 0,
          gapLimit: 2,
          initialAddresses: 3,
          monitor: {
            chain_in: "auto-accept",
            chain_out: "alert",
            mempool_in: "auto-accept",
            mempool_out: "alert"
          }
        });
        // Verify the key was properly wrapped in wpkh() format
        const rawZpubRow = page.getByTestId(`${testData.extendedKeys.zpub1.key}-row`);
        await expect(rawZpubRow).toBeVisible();
        // Verify addresses were derived correctly
        const rawZpubAddresses = page.locator(`[data-testid="${testData.extendedKeys.zpub1.key}-address-list"] tr.address-row`);
        await expect(rawZpubAddresses).toHaveCount(3);
        // Verify first address matches expected native segwit address
        const firstZpubAddress = testData.extendedKeys.zpub1.addresses[0].address;
        const firstAddress = page.locator(`[data-testid="${firstZpubAddress}-row"] td:nth-child(2)`);
        await expect(firstAddress).toContainText(firstZpubAddress.slice(0, 15));
        console.log("Verified raw extended key handling");
        // The loop adds this key and path again later, which would be rejected
        await findAndClick(page, `${testData.extendedKeys.zpub1.key}-delete-button`);
        await findAndClick(page, "delete-confirmation-confirm", { allowOverlay: true });
        await expect(rawZpubRow).not.toBeVisible();
        // Later steps use the original derived addresses.
        await findAndClick(page, `${key.key}-edit-button`);
        await expect(page.getByTestId("extended-key-skip-input")).toHaveValue(String(newSkip));
        await page.getByTestId("extended-key-skip-input").fill(String(key.skip));
        await findAndClick(page, "extended-key-submit-button", { allowOverlay: true });
        await expect(page.getByTestId("extended-key-dialog")).not.toBeVisible();
        await ensureExpanded(page, key.key);
        await expect(addressName(firstAddressIndex)).toHaveText(`${key.name} ${firstAddressIndex}`);
      }
      // Collapse the extended key section after testing
      await ensureCollapsed(page, key.key);
      console.log(`Collapsed ${key.name} section`);
    }
};
