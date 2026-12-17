import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import XLSX from "xlsx";
import {
  apiAsPageUser,
  createHarnessOnProjectPage,
  createProjectAndOpenProjectPage,
  registerAndSignIn,
  uniqueToken
} from "./helpers";

test("wirelist route is reachable from canvas", async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const projectName = `Wirelist Project ${token}`;
  const harnessName = `Wirelist Harness ${token}`;

  await registerAndSignIn(page, {
    username: `wirelist-${token}`,
    email: `wirelist-${token}@example.com`
  });

  await createProjectAndOpenProjectPage(page, projectName);
  await createHarnessOnProjectPage(page, harnessName);

  const harnessMatch = /\/harnesses\/([0-9a-f-]+)\/canvas$/i.exec(page.url());
  expect(harnessMatch).toBeTruthy();
  const harnessId = harnessMatch?.[1] ?? "";
  await page.goto(`/harnesses/${harnessId}/wirelist`);
  await expect(page.getByRole("heading", { name: "Wirelist" })).toBeVisible();

  await page.getByRole("link", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name: "Details" })).toBeVisible();
});

test("location colors follow individual modules across both columns and verifier changes", async ({ page }) => {
  const name = `module-colors-${uniqueToken()}`;
  await registerAndSignIn(page, { username: name, email: `${name}@example.com` });
  await createProjectAndOpenProjectPage(page, name);
  await createHarnessOnProjectPage(page, name);
  const harnessId = page.url().split("/").at(-2);
  const harness = await (await apiAsPageUser(page, `/v1/harnesses/${harnessId}`)).json();
  const revisionPath = `/v1/revisions/${harness.currentRevisionId}`;
  const initial = await (await apiAsPageUser(page, revisionPath)).json();
  const pins = ["1", "2"].map(id => ({ id, number: id }));
  const slots = ["A", "B"].map(slotId => ({ slotId, reference: "J1" + slotId, partNumber: "MOD", pins }));
  const saved = await apiAsPageUser(page, revisionPath + "/snapshot", { method: "PATCH", data: {
    expectedSnapshotHash: initial.snapshotHash,
    snapshot: {
      ...initial.snapshot,
      connectors: [
        { id: "frame", reference: "J1", partNumber: "FRAME", slots,
          pins: slots.flatMap(slot => pins.map(pin => ({ ...pin, id: slot.slotId + ":" + pin.id }))) },
        { id: "single", reference: "J2", partNumber: "MOD", pins }
      ],
      paths: [
        { id: "p1", fromConnectorId: "frame", toConnectorId: "single", fromLocation: "J1A - 1", toLocation: "J2 - 1" },
        { id: "p2", fromConnectorId: "single", toConnectorId: "frame", fromLocation: "J2 - 2", toLocation: "j1a-2" },
        { id: "p3", fromConnectorId: "frame", toConnectorId: "single", fromLocation: "J1B - 1", toLocation: "J2 - 1" }
      ].map(path => ({ ...path, pathType: "wire", wirelistManaged: true }))
    }
  } });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`/harnesses/${harnessId}/wirelist`);
  const cell = (side: string, run: number) => page.getByLabel(`${side} Location for run ${run}`).locator("..");
  const color = (side: string, run: number) => cell(side, run).evaluate(el => getComputedStyle(el).backgroundColor);
  const moduleA = await color("From", 1);
  const moduleB = await color("From", 3);
  const standalone = await color("To", 1);
  expect(new Set([moduleA, moduleB, standalone]).size).toBe(3);
  expect(await color("To", 2)).toBe(moduleA);
  expect(await color("From", 2)).toBe(standalone);

  const verifier = page.getByText("Verifier Toggle");
  await verifier.click();
  await expect(cell("From", 1)).toHaveCSS("background-color", "rgb(198, 239, 206)");
  expect(await cell("From", 1).evaluate(el => getComputedStyle(el).boxShadow)).toContain(moduleA);
  await verifier.click();
  expect(await color("From", 1)).toBe(moduleA);
  await page.getByLabel("To Location for run 2").fill("J1B - 2");
  expect(await color("To", 2)).toBe(moduleB);
  await expect(page.getByTestId("wirelist-save-status")).toContainText("Saved at", { timeout: 15_000 });
  await page.reload();
  expect(await color("To", 2)).toBe(moduleB);
  expect(await color("From", 1)).toBe(moduleA);
});

test("wirelist template import and xlsx export round-trip", async ({ page }) => {
  test.setTimeout(120_000);
  const token = uniqueToken();
  const projectName = `Wirelist Roundtrip Project ${token}`;
  const harnessName = `Wirelist Roundtrip Harness ${token}`;

  await registerAndSignIn(page, {
    username: `wlrt-${token}`,
    email: `wlrt-${token}@example.com`
  });
  await createProjectAndOpenProjectPage(page, projectName);
  await createHarnessOnProjectPage(page, harnessName);

  await page.getByRole("button", { name: "Add connector" }).click();
  await page.getByRole("button", { name: "Add connector" }).click();
  const connectors = page.locator('[class*="connectorNode"]');
  await expect(connectors).toHaveCount(2);
  await expect(page.getByTestId("canvas-save-status")).toContainText(/Saved at|All changes saved/, { timeout: 15_000 });

  const harnessMatch = /\/harnesses\/([0-9a-f-]+)\/canvas$/i.exec(page.url());
  expect(harnessMatch).toBeTruthy();
  const harnessId = harnessMatch?.[1] ?? "";
  await page.goto(`/harnesses/${harnessId}/wirelist`);
  await expect(page.getByRole("heading", { name: "Wirelist" })).toBeVisible();

  const workbook = XLSX.utils.book_new();
  const rows = [
    [
      "Run #",
      "From Location (Conn - Pin)",
      "From Contact",
      "From Signal Desc",
      "Wire AWG",
      "Wire/Patchcord P/N",
      "Length (in)",
      "Wire Color",
      "Wire Group",
      "To Location (Conn-Pin)",
      "To Contact",
      "To Signal Desc",
      "Label P/N",
      "Label Text",
      "Notes"
    ],
    [1, "J1", "1", "SRC", "22", "PN-ROUNDTRIP", "6.5", "white", "G1", "J2", "1", "DST", "LBL-1", "W1", "Roundtrip"]
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, sheet, "Wirelist");
  const fileBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }) as Buffer;
  const importFilePath = test.info().outputPath(`wirelist-import-${token}.xlsx`);
  await writeFile(importFilePath, fileBuffer);

  await page.getByTestId("wirelist-import-input").setInputFiles(importFilePath);
  await expect(page.getByText("Wirelist imported and saved.")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download file" }).click();
  const download = await downloadPromise;
  const exportFilePath = test.info().outputPath(`wirelist-export-${token}.xlsx`);
  await download.saveAs(exportFilePath);
  const exportedWorkbook = XLSX.readFile(exportFilePath);
  const wirelistSheet = exportedWorkbook.Sheets.Wirelist;
  expect(wirelistSheet).toBeTruthy();
  const exportedRows = XLSX.utils.sheet_to_json<Array<string | number>>(wirelistSheet, {
    header: 1,
    blankrows: false
  });
  expect(exportedRows[0]).toEqual(rows[0]);
  expect(exportedRows[1]?.[1]).toBe("J1");
  expect(exportedRows[1]?.[2]).toBe("1");
  expect(exportedRows[1]?.[5]).toBe("PN-ROUNDTRIP");
  expect(exportedRows[1]?.[7]).toBe("white");
  expect(exportedRows[1]?.[14]).toBe("Roundtrip");
});
