import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

const API = process.env.TEST_API_URL || "http://localhost:3001/api/v1";
const STORE = process.env.STOREFRONT_TEST_URL || "http://localhost:4173";
let admin;
const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

async function signInContext(browser, session) {
  const context = await browser.newContext({ baseURL: STORE });
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await context.addInitScript(({ accessToken, user }) => {
    localStorage.setItem("ff_token", accessToken);
    localStorage.setItem("ff_user", JSON.stringify(user));
  }, session);
  return context;
}
async function makeProduct(request, options = {}) {
  const response = await request.post(`${API}/products`, {
    headers: { Authorization: `Bearer ${admin.accessToken}` },
    multipart: {
      name: `Test object ${randomUUID()}`,
      category: "ui-tests",
      price: "19.50",
      ...options,
    },
  });
  expect(response.status()).toBe(201);
  const product = await response.json();
  const stock = await request.put(`${API}/products/${product.id}/stock`, {
    headers: { Authorization: `Bearer ${admin.accessToken}` },
    data: { quantity: 30 },
  });
  expect(stock.ok()).toBeTruthy();
  return product;
}

test.beforeEach(async ({ page }) => {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route(/images\.unsplash\.com/, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><rect width="600" height="700" fill="#e8e5dc"/></svg>',
    }),
  );
});

test("handles corrupted storage, empty results, network errors and mobile navigation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("ff_cart", "{bad json");
    localStorage.setItem("ff_user", "broken");
  });
  await page.route("**/api/v1/products?*", (route) =>
    route.fulfill({ json: { items: [], total: 0, page: 1, limit: 12 } }),
  );
  await page.route("**/api/v1/products/categories", (route) =>
    route.fulfill({ json: ["Home", "Tech"] }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("The collection is coming soon.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Shopping bag, 0 items" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page
    .getByRole("navigation", { name: "Mobile navigation" })
    .getByRole("link", { name: "Our approach" })
    .click();
  await expect(page).toHaveURL(/\/approach$/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.route("**/api/v1/products?*", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Unable to reach");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.screenshot({
    path: ".codex/qa/mobile-storefront.png",
    fullPage: true,
  });
});

test.describe("live backend integration", () => {
  test.beforeAll(async ({ request }) => {
    const response = await request.post(`${API}/auth/login`, {
      data: { email: "admin@shop.local", password: "Admin12345" },
    });
    expect(response.status()).toBe(200);
    admin = await response.json();
  });

  test("admin creates and edits an image product; customer checks out and receives a live status", async ({
    page,
    browser,
    request,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const adminContext = await signInContext(browser, admin);
    const adminPage = await adminContext.newPage();
    await adminPage.goto("/admin?tab=new");
    const name = `Studio lamp ${randomUUID().slice(0, 8)}`;
    await adminPage.getByLabel("Product name").fill(name);
    await adminPage.getByLabel("Price", { exact: true }).fill("19.50");
    await adminPage.getByLabel("Category", { exact: true }).fill("Lighting");
    await adminPage.getByLabel("Initial quantity").fill("8");
    await adminPage.getByLabel("Product image").setInputFiles({
      name: "lamp.png",
      mimeType: "image/png",
      buffer: image,
    });
    await adminPage
      .getByRole("button", { name: "Create product", exact: true })
      .click();
    await expect(adminPage.getByText("Product and stock saved.")).toBeVisible();
    const found = await request.get(
      `${API}/products?q=${encodeURIComponent(name)}`,
    );
    const product = (await found.json()).items[0];
    expect(product.imageUrl).toMatch(/^\/uploads\/products\//);
    await adminPage
      .getByRole("button", { name: `Edit ${name}`, exact: true })
      .click();
    await adminPage
      .getByLabel("Available stock (leave blank to keep)")
      .fill("6");
    await adminPage.getByRole("button", { name: "Save changes" }).click();
    await expect(adminPage.getByRole("dialog")).toHaveCount(0);
    await adminPage.goto("/admin?tab=orders");
    await expect(
      adminPage.getByText("Live updates", { exact: true }),
    ).toBeVisible();

    await page.goto(`/products/${product.id}`);
    await expect(page.getByText("6 available", { exact: true })).toBeVisible();
    const uploadedImage = page.locator(".modal-image img");
    await expect
      .poll(() =>
        uploadedImage.evaluate((img) => img.complete && img.naturalWidth > 0),
      )
      .toBeTruthy();
    await page.getByLabel("Quantity", { exact: true }).fill("2");
    await page.getByRole("button", { name: "Add to bag", exact: true }).click();
    await page.getByRole("button", { name: "Shopping bag, 2 items" }).click();
    await page.getByRole("button", { name: "Sign in to checkout" }).click();
    await page
      .getByRole("button", { name: "New here? Create an account" })
      .click();
    await page.getByLabel("Full name").fill("UI customer");
    await page
      .getByLabel("Email address")
      .fill(`customer-${randomUUID()}@test.local`);
    await page.getByLabel("Password", { exact: true }).fill("Customer123!");
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "account", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Place order", exact: true })
      .click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+$/);
    const orderId = page.url().split("/").pop();
    await expect(page.getByText("Order total", { exact: true })).toBeVisible();
    await expect(page.locator(".order-total")).toContainText("$39.00");
    await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
    await expect(
      adminPage.getByRole("link", { name: `#${orderId.slice(0, 8)}` }),
    ).toBeVisible();
    await adminPage
      .getByLabel(`Status for order ${orderId.slice(0, 8)}`)
      .selectOption("confirmed");
    await expect(
      page.locator('.tracking-steps [aria-current="step"]'),
    ).toContainText("confirmed");
    await page.screenshot({
      path: ".codex/qa/order-tracking.png",
      fullPage: true,
    });
    await page
      .getByRole("link", { name: "Notifications", exact: true })
      .click();
    await expect(page.locator(".notification-list")).toContainText(orderId);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator(".notification-list")).toContainText(orderId);
    await expect(
      page.getByRole("button", { name: "Shopping bag, 0 items" }),
    ).toBeVisible();
    await adminPage.screenshot({
      path: ".codex/qa/admin-orders.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
    await adminContext.close();
  });

  test("stock setup retry does not create a duplicate product", async ({
    browser,
    request,
  }) => {
    const context = await signInContext(browser, admin);
    const page = await context.newPage();
    let creates = 0;
    let stocks = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().endsWith("/products")) creates++;
    });
    await page.route("**/api/v1/products/*/stock", async (route) => {
      stocks++;
      if (stocks === 1)
        await route.fulfill({
          status: 503,
          json: { message: "Warehouse unavailable" },
        });
      else await route.continue();
    });
    await page.goto("/admin?tab=new");
    const name = `Retry object ${randomUUID()}`;
    await page.getByLabel("Product name").fill(name);
    await page.getByLabel("Price", { exact: true }).fill("10");
    await page.getByLabel("Category", { exact: true }).fill("ui-tests");
    await page
      .getByRole("button", { name: "Create product", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "Product saved. Stock was not updated",
    );
    await page.getByRole("button", { name: "Retry stock update" }).click();
    await expect(page.getByText("Product and stock saved.")).toBeVisible();
    expect(creates).toBe(1);
    expect(stocks).toBe(2);
    const found = await request.get(
      `${API}/products?q=${encodeURIComponent(name)}`,
    );
    expect((await found.json()).total).toBe(1);
    await context.close();
  });

  test("search and categories work across catalog pages", async ({
    page,
    request,
  }) => {
    const category = `paged-${randomUUID().slice(0, 8)}`;
    const products = [];
    for (let index = 0; index < 13; index++)
      products.push(
        await makeProduct(request, { name: `Page object ${index}`, category }),
      );
    await page.goto(`/?category=${category}`);
    await expect(page.locator(".product-card")).toHaveCount(12);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page
      .getByRole("textbox", { name: "Search products" })
      .fill("Page object 0");
    await expect(page.locator(".product-card")).toHaveCount(1);
    await expect(page.locator(".product-card")).toContainText("Page object 0");
    await page.getByRole("combobox", { name: "Category" }).selectOption("");
    await expect(
      page
        .getByRole("combobox", { name: "Category" })
        .locator(`option[value="${category}"]`),
    ).toHaveCount(1);
  });

  test("stock conflicts preserve the bag and price changes require a second confirmation", async ({
    browser,
    request,
  }) => {
    const product = await makeProduct(request);
    const registration = await request.post(`${API}/auth/register`, {
      data: {
        name: "Price review customer",
        email: `${randomUUID()}@test.local`,
        password: "Customer123!",
      },
    });
    const context = await signInContext(browser, await registration.json());
    const page = await context.newPage();
    await page.goto(`/products/${product.id}`);
    await page.getByRole("button", { name: "Add to bag", exact: true }).click();
    await page.getByRole("button", { name: "Shopping bag, 1 items" }).click();
    await page.route("**/api/v1/orders", (route) =>
      route.fulfill({
        status: 409,
        json: { message: "Not enough stock for product" },
      }),
    );
    await page
      .getByRole("button", { name: "Place order", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Not enough stock");
    await expect(page.locator(".cart-item")).toHaveCount(1);
    await page.unroute("**/api/v1/orders");
    const changed = await request.patch(`${API}/products/${product.id}`, {
      headers: { Authorization: `Bearer ${admin.accessToken}` },
      data: { price: "25.00" },
    });
    expect(changed.ok()).toBeTruthy();
    let purchases = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/orders"))
        purchases++;
    });
    await page
      .getByRole("button", { name: "Place order", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "Some prices have changed",
    );
    await expect(page.locator(".drawer-foot")).toContainText("$25.00");
    expect(purchases).toBe(0);
    await page
      .getByRole("button", { name: "Place order", exact: true })
      .click();
    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+$/);
    expect(purchases).toBe(1);
    await context.close();
  });

  test("unavailable stock blocks adding; expired sessions preserve the bag", async ({
    page,
    request,
  }) => {
    const product = await makeProduct(request);
    await page.route(`**/api/v1/products/${product.id}`, (route) =>
      route.fulfill({
        json: { ...product, stock: null, stockError: "Unavailable" },
      }),
    );
    await page.goto(`/products/${product.id}`);
    await expect(
      page.getByRole("button", { name: "Temporarily unavailable" }),
    ).toBeDisabled();
    await page.addInitScript((product) => {
      localStorage.setItem("ff_token", "invalid-token");
      localStorage.setItem("ff_cart", JSON.stringify([{ ...product, qty: 1 }]));
    }, product);
    await page.goto("/orders");
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Shopping bag, 1 items" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("ff_token")),
    ).toBeNull();
  });
});
