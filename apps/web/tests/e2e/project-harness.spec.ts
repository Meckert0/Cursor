import { expect, test } from "@playwright/test";
import {
  createHarnessOnProjectPage,
  createProjectAndOpenProjectPage,
  expectHeadingWithRetry,
  registerAndSignIn,
  uniqueToken
} from "./helpers";

test("dashboard supports project rename and delete", async ({ page }) => {
  const token = uniqueToken();
  const initialName = `Rename Me ${token}`;
  const renamedName = `Renamed ${token}`;

  await registerAndSignIn(page, {
    username: `rename-${token}`,
    email: `rename-${token}@example.com`
  });
  await page.goto("/");
  await page.getByText("Create project", { exact: true }).click();
  const createProjectForm = page.getByTestId("create-project-form");
  await createProjectForm.getByLabel("Name").fill(initialName);
  await page.getByTestId("create-project-submit").click();
  await expect(page.getByRole("link", { name: initialName })).toBeVisible();

  const row = page.locator("li", { has: page.getByRole("link", { name: initialName }) });
  await row.getByText("Rename project", { exact: true }).click();
  await row.getByLabel(`Rename ${initialName}`).fill(renamedName);
  await row.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("link", { name: renamedName })).toBeVisible();

  page.on("dialog", (dialog) => dialog.accept());
  const renamedRow = page.locator("li", { has: page.getByRole("link", { name: renamedName }) });
  await renamedRow.getByTestId(/delete-project-/).click();
  await expect(page.getByRole("link", { name: renamedName })).not.toBeVisible();
});

test("harness root route redirects to canvas and keeps details access", async ({ page }) => {
  const token = uniqueToken();
  const projectName = `Navigation Project ${token}`;
  const harnessName = `Navigation Harness ${token}`;

  await registerAndSignIn(page, {
    username: `navigation-${token}`,
    email: `navigation-${token}@example.com`
  });
  await createProjectAndOpenProjectPage(page, projectName);
  await createHarnessOnProjectPage(page, harnessName);

  await page.goto(page.url().replace(/\/canvas$/, ""));
  await expect(page).toHaveURL(/\/harnesses\/[0-9a-f-]+\/canvas$/);
  await expect(page.getByRole("heading", { name: "Harness Canvas" })).toBeVisible();

  const removedLinks = page.locator('a[href^="/details/"], a[href^="/revisions/"]');
  await expect(removedLinks).toHaveCount(0);
  await page.getByRole("link", { name: "Wirelist" }).click();
  await expectHeadingWithRetry(page, "Wirelist");
  await expect(removedLinks).toHaveCount(0);

  await page.getByRole("link", { name: "Details" }).click();
  await expectHeadingWithRetry(page, "Details");
  await expect(page.getByTestId("details-bom-section")).toBeVisible();
});
