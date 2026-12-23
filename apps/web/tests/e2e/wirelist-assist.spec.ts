import { expect, test } from "@playwright/test";
import {
  apiAsPageUser, createHarnessOnProjectPage, createProjectAndOpenProjectPage,
  ingestReviewedLibraryItems, putPartRelationship, registerAndSignIn, uniqueToken
} from "./helpers";

test("User Assist builds a verified patchcord and remembers assisted fields across saves", async ({ page, request }) => {
  test.setTimeout(120_000);
  const prefix = `assist-${uniqueToken()}`;
  const modules = [`${prefix}-M1`, `${prefix}-M2`];
  const contacts = [`${prefix}-C1`, `${prefix}-C2`];
  const common = { family: prefix, isActive: true, isReviewed: false, stockStatus: "in_stock" };
  await ingestReviewedLibraryItems(request, [
    ...modules.map(id => ({
      ...common, id, category: "module", partNumber: id, description: "Module", partType: "MODULE",
      attributes: { pinCount: 1, pinIds: ["1"] }
    })),
    ...contacts.map((id, i) => ({
      ...common, id, category: "contact", partNumber: id, description: "Contact",
      attributes: { acceptedGauges: ["20", "24"], acceptedFamilies: [prefix], contactCode: i ? "672" : "671" }
    })),
    ...["20", "24"].map(awg => ({
      ...common, id: prefix + awg, category: "wire", partNumber: prefix + awg, description: "Single wire",
      attributes: { awg, construction: "single", color: "White", overallDia: 0.06, patchcordCode: "6" + awg }
    }))
  ]);
  for (const [i, parentPartId] of modules.entries()) {
    await putPartRelationship(request, {
      parentPartId, compatibleParts: [contacts[i]], relationshipType: "CONTACT_ALLOWED",
      parentPositions: ["1"], status: "allowed"
    });
  }
  await registerAndSignIn(page, { username: prefix, email: `${prefix}@example.com` });
  await createProjectAndOpenProjectPage(page, prefix);
  await createHarnessOnProjectPage(page, prefix);
  const harnessId = page.url().split("/").at(-2);
  const harness = await (await apiAsPageUser(page, `/v1/harnesses/${harnessId}`)).json();
  const revisionPath = `/v1/revisions/${harness.currentRevisionId}`;
  const initial = await (await apiAsPageUser(page, revisionPath)).json();
  const saved = await apiAsPageUser(page, revisionPath + "/snapshot", { method: "PATCH", data: {
    expectedSnapshotHash: initial.snapshotHash,
    snapshot: {
      ...initial.snapshot,
      connectors: modules.map((id, i) => ({
        id, reference: "J" + (i + 1), partNumber: id, libraryComponentId: id, pins: [{ id: "1", number: "1" }]
      })),
      paths: [{ id: "cable", pathType: "cable", fromConnectorId: modules[0], toConnectorId: modules[1], length: 12 }]
    }
  } });
  expect(saved.ok()).toBeTruthy();
  // The canvas may have cached the empty harness before the API seeded its connectors.
  await page.evaluate(id => localStorage.removeItem(`cable-canvas-draft:${id}`), harness.currentRevisionId);
  await page.goto(`/harnesses/${harnessId}/wirelist`);
  const field = (key: string) => page.locator(`[data-cell-key="${key}"]`).first();
  const assist = page.getByText("User Assist", { exact: true });
  const preference = page.getByRole("button", { name: "AWG preference" });
  await assist.click();
  const table = field("wireAwg").locator("xpath=ancestor::table");
  const checkHints = async (preference: "Largest" | "Smallest") => {
    const label = `Autofilled\n[${preference}]`;
    const entryHeight = await field("wireAwg").locator("..").evaluate(cell => cell.getBoundingClientRect().height);
    for (const section of ["thead", "tfoot"]) {
      const hint = table.locator(section).getByText(label, { exact: true });
      await expect(hint).toHaveCSS("background-color", "rgb(229, 231, 235)");
      expect(await hint.innerText()).toBe(label);
      const height = await hint.evaluate(cell => cell.getBoundingClientRect().height);
      expect(Math.abs(height - entryHeight * 1.5)).toBeLessThan(1);
    }
  };
  await checkHints("Largest");
  await expect(field("wireAwg").locator("..")).toHaveCSS("background-color", "rgb(233, 234, 237)");
  await field("fromLocation").fill("J1 - 1");
  await field("toLocation").fill("J2 - 1");
  await expect(field("wirePartNumber")).toHaveValue("7-671620672-012");
  await expect(field("labelPartNumber")).toHaveValue("");
  await field("labelText").pressSequentially("A");
  await expect(field("labelPartNumber")).toHaveValue("424120");
  await field("labelText").pressSequentially("BC1234");
  await expect(field("labelText")).toHaveValue("ABC123");
  await expect(field("wireColor")).toHaveValue("White");
  await expect(field("length")).toHaveValue("-");
  await expect(field("fromContact")).toHaveValue(`(${contacts[0]})`);
  await expect(field("toContact")).toHaveValue(`(${contacts[1]})`);
  await expect(field("fromContact").locator("..")).toHaveCSS("background-color", "rgb(209, 213, 219)");
  await page.getByText("Verifier Toggle").click();
  await expect(field("labelPartNumber").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("labelText").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("fromContact").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("toContact").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("wirePartNumber").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("wireAwg")).toHaveAttribute("title", /Pass .*patchcord wire code 620/);
  await expect(field("wireColor").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect(field("wireColor")).toHaveAttribute("title", /Pass .*Expected White .*patchcord wire code 620/);
  await preference.click();
  const menu = page.getByRole("group", { name: "AWG preference" });
  await expect(menu).toBeVisible();
  for (const width of [390, 641, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const [box, heading, largest, smallest] = await menu.evaluate(element =>
      [element, ...element.querySelectorAll("legend, label")].map(item => item.getBoundingClientRect().toJSON())
    );
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(largest.top).toBeGreaterThanOrEqual(heading.bottom);
    expect(smallest.top).toBeGreaterThanOrEqual(largest.bottom);
    for (const option of [largest, smallest]) {
      expect(option.left).toBeGreaterThanOrEqual(box.left);
      expect(option.right).toBeLessThanOrEqual(box.right);
      expect(option.bottom).toBeLessThanOrEqual(box.bottom);
    }
  }
  await page.getByRole("radio", { name: /Smallest compatible/ }).check();
  await checkHints("Smallest");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await checkHints("Smallest");
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(field("wireAwg")).toHaveValue("20");
  await expect(page.getByTestId("wirelist-save-status")).toContainText("Saved at", { timeout: 15000 });
  const bom = await (await apiAsPageUser(page, revisionPath + "/bom")).json();
  const purchased = bom.lines.filter((line: { category: string }) => ["wire", "contact"].includes(line.category));
  expect(purchased).toMatchObject([{ partNumber: "7-671620672-012", resolution: "resolved", quantity: 1, unit: "ea" }]);
  await page.reload();
  await expect(field("labelPartNumber")).toHaveValue("424120");
  await expect(field("labelText")).toHaveValue("ABC123");
  await expect(field("wirePartNumber")).toHaveValue("7-671620672-012");
  await expect(field("fromContact").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await page.getByText("Verifier Toggle").click();
  await expect(field("wireColor")).not.toHaveAttribute("title");
  await expect(field("fromContact").locator("..")).toHaveCSS("background-color", "rgb(209, 213, 219)");
  await expect(field("toContact").locator("..")).toHaveCSS("background-color", "rgb(209, 213, 219)");
  await assist.click();
  await preference.click();
  await expect(page.getByRole("radio", { name: /Smallest compatible/ })).toBeChecked();
  await page.keyboard.press("Escape");
  await field("fromLocation").fill("J1-1");
  await expect(field("wireAwg")).toHaveValue("24");
  await expect(field("wirePartNumber")).toHaveValue("7-671624672-012");

  await field("labelPartNumber").fill("271859");
  await field("labelText").fill("12345678901234567890");
  await field("labelText").press("End");
  await field("labelText").pressSequentially("ABC");
  await expect(field("labelText")).toHaveValue("12345678901234567890\nABC");
  await field("labelText").fill("TOP");
  await field("labelText").press("End");
  await field("labelText").press("Shift+Enter");
  await field("labelText").pressSequentially("BOTTOM");
  await field("labelText").press("Shift+Enter");
  await expect(field("labelText")).toHaveValue("TOP\nBOTTOM");
  await page.getByText("Verifier Toggle").click();
  await expect(field("labelText").locator("..")).toHaveCSS("background-color", "rgb(198, 239, 206)");
  await expect.poll(async () => {
    const revision = await (await apiAsPageUser(page, revisionPath)).json();
    return revision.snapshot.paths.find((path: { pathType: string }) => path.pathType === "wire")?.labelText;
  }, { timeout: 15000 }).toBe("TOP\nBOTTOM");
  await page.reload();
  await expect(field("labelText")).toHaveValue("TOP\nBOTTOM");
});
