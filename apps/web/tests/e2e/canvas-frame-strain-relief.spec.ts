import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  API_BASE_URL,
  apiAsPageUser,
  createProjectAndOpenProjectPage,
  expectHeadingWithRetry,
  registerAndSignIn,
  uniqueToken
} from "./helpers";

async function adminCookie(request: APIRequestContext): Promise<string> {
  const email = "meckert@vpc.com";
  const password = "pass1234!";
  const register = await request.post(`${API_BASE_URL}/v1/auth/register`, {
    data: { username: `frame-plate-admin-${uniqueToken()}`, email, password },
    failOnStatusCode: false
  });
  const session = register.ok()
    ? register
    : await request.post(`${API_BASE_URL}/v1/auth/login`, { data: { email, password } });
  expect(session.ok()).toBeTruthy();
  const body = (await session.json()) as { sessionToken: string };
  return `cdt_session=${body.sessionToken}`;
}

test("a frame strain-relief plate is offered once, for any modules in the frame", async ({ page, request }) => {
  test.setTimeout(180_000);
  const prefix = `FP-${uniqueToken()}`;
  const frameId = "prt-frame-310128101";
  const plateId = "prt-strain-relief-310113531";
  const standoffId = "prt-strain-relief-310113582";
  const moduleA = `${prefix}-MOD-A`;
  const moduleB = `${prefix}-MOD-B`;
  const common = { family: "i1", isActive: true, isReviewed: false, stockStatus: "in_stock" };
  const cookie = await adminCookie(request);
  const items = [
    { ...common, id: frameId, category: "frame", partType: "RECEIVER", partNumber: "310128101", description: "i1 receiver", attributes: { slotIds: ["A", "B"], moduleCapacity: 2 } },
    { ...common, id: moduleA, category: "module", partType: "MODULE", partNumber: moduleA, description: "Signal module", attributes: { pinCount: 1, pinIds: ["1"] } },
    { ...common, id: moduleB, category: "module", partType: "MODULE", partNumber: moduleB, description: "Power module", attributes: { pinCount: 1, pinIds: ["1"] } },
    { ...common, id: plateId, category: "strain-relief", partNumber: "310113531", description: "Strain Relief Plate, Receiver/ITA, i1/D1", attributes: {} },
    { ...common, id: standoffId, category: "strain-relief", partNumber: "310113582", description: "Stand-off kit", attributes: {} }
  ];
  const ingest = await request.post(`${API_BASE_URL}/v1/library/components/ingest`, {
    headers: { cookie },
    data: { items }
  });
  expect(ingest.ok(), await ingest.text()).toBeTruthy();
  for (const item of items) {
    const review = await request.post(`${API_BASE_URL}/v1/library/components/${item.id}/review`, {
      headers: { cookie },
      data: {}
    });
    expect(review.ok(), await review.text()).toBeTruthy();
  }
  const frameProfile = await request.put(`${API_BASE_URL}/v1/library/media`, {
    headers: { cookie },
    data: {
      partId: frameId,
      url: "/part-media/vpc-side-profiles/v2/310128101.png",
      viewType: "side_profile",
      orientation: "cable_exit_right",
      mimeType: "image/png",
      pixelWidth: 150,
      pixelHeight: 503,
      altText: "VPC 310128101 side profile",
      isPrimary: true
    }
  });
  expect(frameProfile.ok(), await frameProfile.text()).toBeTruthy();
  for (const row of [
    { parentPartId: frameId, compatibleParts: ["310113531"], relationshipType: "STRAIN_RELIEF_PLATE", positionType: "FRAME_ACCESSORY", parentPositions: [], status: "allowed" },
    { parentPartId: frameId, compatibleParts: ["310113582"], relationshipType: "STRAIN_RELIEF_STANDOFF", positionType: "FRAME_ACCESSORY", parentPositions: [], status: "review" }
  ]) {
    const relationship = await request.put(`${API_BASE_URL}/v1/library/relationships`, {
      headers: { cookie },
      data: row
    });
    expect(relationship.ok(), await relationship.text()).toBeTruthy();
  }

  await registerAndSignIn(page, { username: prefix, email: `${prefix}@example.com` });
  await createProjectAndOpenProjectPage(page, prefix);
  const projectId = /\/projects\/([^/]+)/.exec(page.url())![1];
  const created = await apiAsPageUser(page, `/v1/projects/${projectId}/harnesses`, { method: "POST", data: { name: prefix, createdBy: "frame-plate-test" } });
  expect(created.ok()).toBeTruthy();
  const harness = await created.json();
  const revisionId = harness.currentRevisionId as string;
  const readRevision = async () => {
    const response = await apiAsPageUser(page, `/v1/revisions/${revisionId}`);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const initial = await readRevision();
  const patched = await apiAsPageUser(page, `/v1/revisions/${revisionId}/snapshot`, { method: "PATCH", data: {
    expectedSnapshotHash: initial.snapshotHash,
    snapshot: { ...initial.snapshot, paths: [], connectors: [
      { id: "frame", reference: "J1", partNumber: "310128101", libraryComponentId: frameId, location: { x: 80, y: 80 }, pins: [{ id: "A:1", number: "1" }, { id: "B:1", number: "1" }], slots: [
        { slotId: "A", reference: "J1A", partNumber: moduleA, libraryComponentId: moduleA, pins: [{ id: "1", number: "1" }] },
        { slotId: "B", reference: "J1B", partNumber: moduleB, libraryComponentId: moduleB, pins: [{ id: "1", number: "1" }] }
      ] }
    ] }
  } });
  expect(patched.ok()).toBeTruthy();

  await page.goto(`/harnesses/${harness.id}/canvas`);
  await expectHeadingWithRetry(page, "Harness Canvas");
  await page.getByRole("button", { name: "Frame J1", exact: true }).click();
  const frameRelief = page.getByRole("combobox", { name: "Frame strain relief", exact: true });
  await expect(frameRelief.locator('option[value="prt-strain-relief-310113531"]')).toBeEnabled();
  await expect(frameRelief.locator('option[value="prt-strain-relief-310113582"]')).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Slot A strain relief", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Slot B strain relief", exact: true })).toHaveCount(0);
  await frameRelief.selectOption(plateId);
  const plateImage = page.getByRole("img", { name: "VPC 310113531 side profile" });
  await expect(plateImage).toBeVisible();
  const plateBox = await plateImage.boundingBox();
  const frameBox = await page.getByRole("img", { name: "VPC 310128101 side profile" }).boundingBox();
  expect(plateBox && frameBox && plateBox.height / frameBox.height).toBeGreaterThan(0.75);
  expect(plateBox && frameBox && plateBox.height / frameBox.height).toBeLessThan(0.85);
  expect(plateBox && frameBox && plateBox.width / frameBox.height).toBeGreaterThan(0.48);
  expect(plateBox && frameBox && plateBox.width / frameBox.height).toBeLessThan(0.58);
  await expect.poll(async () => (await readRevision()).snapshot.connectors[0].strainReliefLibraryComponentId).toBe(plateId);
  expect((await readRevision()).snapshot.connectors[0].strainReliefPartNumber).toBe("310113531");
  expect((await readRevision()).snapshot.connectors[0].slots[0].strainReliefLibraryComponentId).toBeUndefined();
  expect((await readRevision()).snapshot.connectors[0].slots[1].strainReliefLibraryComponentId).toBeUndefined();
  await page.screenshot({ path: "/opt/cursor/artifacts/frame-strain-relief.png" });
});

test("an ITA frame that already includes a backshell does not offer a strain relief", async ({ page, request }) => {
  test.setTimeout(180_000);
  const prefix = `ITA${uniqueToken()}`;
  const frameId = `${prefix}-frame`;
  const plateId = `${prefix}-plate`;
  const moduleId = `${prefix}-module`;
  const framePartNumber = `${prefix}`;
  const platePartNumber = `${prefix}-SR`;
  const common = { family: "i1", isActive: true, isReviewed: false, stockStatus: "in_stock" };
  const cookie = await adminCookie(request);
  const items = [
    { ...common, id: frameId, category: "frame", partType: "ITA", side: "ITA", partNumber: framePartNumber, description: "ITA, i1, w/ Protective Cover", attributes: { slotIds: ["A"], moduleCapacity: 1 } },
    { ...common, id: moduleId, category: "module", partType: "MODULE", partNumber: moduleId, description: "Signal module", attributes: { pinCount: 1, pinIds: ["1"] } },
    { ...common, id: plateId, category: "strain-relief", partNumber: platePartNumber, description: "Strain Relief Plate, Receiver/ITA, i1/D1", attributes: {} }
  ];
  const ingest = await request.post(`${API_BASE_URL}/v1/library/components/ingest`, {
    headers: { cookie },
    data: { items }
  });
  const ingested = await ingest.json() as { results?: Array<{ status: string; message?: string }> };
  expect(ingest.ok(), JSON.stringify(ingested)).toBeTruthy();
  expect(ingested.results?.every((row) => row.status === "committed"), JSON.stringify(ingested.results)).toBeTruthy();
  for (const item of items) {
    const review = await request.post(`${API_BASE_URL}/v1/library/components/${item.id}/review`, {
      headers: { cookie },
      data: {}
    });
    expect(review.ok(), await review.text()).toBeTruthy();
  }
  const frameProfile = await request.put(`${API_BASE_URL}/v1/library/media`, {
    headers: { cookie },
    data: {
      partId: frameId,
      url: "/part-media/vpc-side-profiles/v2/410128101.png",
      viewType: "side_profile",
      orientation: "cable_exit_right",
      mimeType: "image/png",
      pixelWidth: 565,
      pixelHeight: 585,
      altText: "VPC 410128101 side profile",
      isPrimary: true
    }
  });
  expect(frameProfile.ok(), await frameProfile.text()).toBeTruthy();
  const relationship = await request.put(`${API_BASE_URL}/v1/library/relationships`, {
    headers: { cookie },
    data: { parentPartId: frameId, compatibleParts: [platePartNumber], relationshipType: "STRAIN_RELIEF_PLATE", positionType: "FRAME_ACCESSORY", parentPositions: [], status: "allowed" }
  });
  expect(relationship.ok(), await relationship.text()).toBeTruthy();

  await registerAndSignIn(page, { username: prefix, email: `${prefix}@example.com` });
  await createProjectAndOpenProjectPage(page, prefix);
  const projectId = /\/projects\/([^/]+)/.exec(page.url())![1];
  const created = await apiAsPageUser(page, `/v1/projects/${projectId}/harnesses`, { method: "POST", data: { name: prefix, createdBy: "ita-backshell-test" } });
  expect(created.ok()).toBeTruthy();
  const harness = await created.json();
  const revisionId = harness.currentRevisionId as string;
  const readRevision = async () => {
    const response = await apiAsPageUser(page, `/v1/revisions/${revisionId}`);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const initial = await readRevision();
  const patched = await apiAsPageUser(page, `/v1/revisions/${revisionId}/snapshot`, { method: "PATCH", data: {
    expectedSnapshotHash: initial.snapshotHash,
    snapshot: { ...initial.snapshot, paths: [], connectors: [
      { id: "frame", reference: "J1", partNumber: framePartNumber, libraryComponentId: frameId, strainReliefLibraryComponentId: plateId, strainReliefPartNumber: platePartNumber, location: { x: 80, y: 80 }, pins: [{ id: "A:1", number: "1" }], slots: [
        { slotId: "A", reference: "J1A", partNumber: moduleId, libraryComponentId: moduleId, pins: [{ id: "1", number: "1" }] }
      ] }
    ] }
  } });
  expect(patched.ok()).toBeTruthy();

  await page.goto(`/harnesses/${harness.id}/canvas`);
  await expectHeadingWithRetry(page, "Harness Canvas");
  await page.getByRole("button", { name: "Frame J1", exact: true }).click();
  await expect(page.getByRole("img", { name: "VPC 410128101 side profile" })).toBeVisible();
  await expect(page.getByRole("img", { name: `VPC ${platePartNumber} side profile` })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Frame strain relief", exact: true })).toHaveCount(0);
  await expect(page.getByText(`${platePartNumber} · incompatible strain relief`)).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/ita-frame-no-strain-relief.png" });
});
