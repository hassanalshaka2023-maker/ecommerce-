import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
});

async function openAccount(page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  return page.getByRole("dialog", { name: "account", exact: true });
}

async function checkLayout(page, dialog, minimumInputWidth) {
  const bounds = await dialog.boundingBox();
  expect(bounds.width).toBeLessThanOrEqual(page.viewportSize().width - 20);
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBeTruthy();
  const inputs = dialog.locator(".auth-input");
  for (const input of await inputs.all()) {
    const field = await input.boundingBox();
    expect(field.width).toBeGreaterThanOrEqual(minimumInputWidth);
    expect(field.x).toBeGreaterThanOrEqual(bounds.x);
    expect(field.x + field.width).toBeLessThanOrEqual(bounds.x + bounds.width);
  }
}

test("account layouts fill the dialog on desktop for sign in and registration", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const dialog = await openAccount(page);
  await checkLayout(page, dialog, 320);
  const sidebar = await dialog.locator(".auth-brand-panel").boundingBox();
  const form = await dialog.locator(".auth-form-panel").boundingBox();
  expect(Math.abs(sidebar.y - form.y)).toBeLessThan(2);
  expect(form.x).toBeGreaterThan(sidebar.x + sidebar.width - 2);
  await dialog.screenshot({ path: ".codex/qa/auth-login-desktop.png" });
  await page
    .getByRole("button", { name: "New here? Create an account" })
    .click();
  await checkLayout(page, dialog, 320);
  await expect(dialog.getByLabel("Full name")).toBeVisible();
  await dialog.screenshot({ path: ".codex/qa/auth-register-desktop.png" });
});

test("account forms stay usable on narrow phones and short screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = await openAccount(page);
  await checkLayout(page, dialog, 270);
  await dialog.screenshot({ path: ".codex/qa/auth-login-mobile.png" });
  await page
    .getByRole("button", { name: "New here? Create an account" })
    .click();
  await checkLayout(page, dialog, 270);
  await dialog.screenshot({ path: ".codex/qa/auth-register-mobile.png" });
  await page.setViewportSize({ width: 320, height: 568 });
  await checkLayout(page, dialog, 220);
  const submit = dialog.getByRole("button", {
    name: "Create account",
    exact: true,
  });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Account", exact: true }),
  ).toBeFocused();
});

test("sign in shows backend errors, toggles password visibility and restores the admin session", async ({
  page,
}) => {
  const dialog = await openAccount(page);
  await dialog.getByLabel("Email address").fill("admin@shop.local");
  await dialog
    .getByLabel("Password", { exact: true })
    .fill("WrongPassword123!");
  await dialog.getByRole("button", { name: "Show password" }).click();
  await expect(dialog.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await dialog.getByRole("button", { name: "Hide password" }).click();
  await expect(dialog.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  const rejected = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/login") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await rejected).status()).toBe(401);
  await expect(dialog.getByRole("alert")).toContainText(
    "Invalid email or password",
  );
  await dialog.getByLabel("Password", { exact: true }).fill("Admin12345");
  const accepted = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/login") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await accepted).status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toHaveCount(0);
});

test("registration handles validation and duplicate emails against the real backend", async ({
  page,
}) => {
  const email = `${randomUUID()}@auth-ui.test`;
  const dialog = await openAccount(page);
  await dialog
    .getByRole("button", { name: "New here? Create an account" })
    .click();
  await dialog.getByLabel("Full name").fill("  ");
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill("Customer123!");
  const invalid = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/register") &&
      response.request().method() === "POST",
  );
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  expect((await invalid).status()).toBe(422);
  await expect(dialog.getByRole("alert")).toContainText("name");
  await dialog.getByLabel("Full name").fill("Auth QA customer");
  const valid = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/register") &&
      response.request().method() === "POST",
  );
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  const registration = await valid;
  expect(registration.status()).toBe(201);
  expect((await registration.json()).user.role).toBe("customer");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await dialog
    .getByRole("button", { name: "New here? Create an account" })
    .click();
  await dialog.getByLabel("Full name").fill("Auth QA customer");
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByLabel("Password", { exact: true }).fill("Customer123!");
  const duplicate = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/register") &&
      response.request().method() === "POST",
  );
  await dialog
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  expect((await duplicate).status()).toBe(409);
  await expect(dialog.getByRole("alert")).toContainText(
    "Email is already registered",
  );
});
