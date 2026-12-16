import { defineConfig, devices } from "@playwright/test";

const apiUrl = "http://localhost:4100";
const build = "node tests/playwright/prepare.mjs";
const buildId = `${process.pid}-${Date.now()}`;
const env = {
  NEXT_PUBLIC_API_URL: apiUrl,
  NEXT_TELEMETRY_DISABLED: "1",
  VITE_API_URL: apiUrl,
  VITE_CHECKOUT_URL: "http://localhost:3100",
  WPAY_PLAYWRIGHT_BUILD_ID: buildId,
};

// The acceptance criteria require 360 CSS px coverage; keep the mobile user
// agents, touch support and DPR of common Pixel/iPhone profiles but pin the
// layout viewport so every project exercises the narrowest supported width.
const mobileViewport = { width: 360, height: 800 };

const browsers = [
  {
    name: "chromium-desktop",
    use: { ...devices["Desktop Chrome"], browserName: "chromium" as const },
  },
  {
    name: "firefox-desktop",
    use: { ...devices["Desktop Firefox"], browserName: "firefox" as const },
  },
  {
    name: "webkit-desktop",
    use: { ...devices["Desktop Safari"], browserName: "webkit" as const },
  },
  {
    name: "chromium-mobile-360",
    use: {
      ...devices["Pixel 7"],
      viewport: mobileViewport,
      screen: mobileViewport,
      deviceScaleFactor: 2,
      browserName: "chromium" as const,
    },
  },
  {
    name: "webkit-mobile-360",
    use: {
      ...devices["iPhone 13"],
      viewport: mobileViewport,
      screen: mobileViewport,
      deviceScaleFactor: 2,
      browserName: "webkit" as const,
    },
  },
];

const apps = [
  {
    name: "checkout",
    testMatch: /checkout\.spec\.ts/,
    baseURL: "http://localhost:3100",
  },
  {
    name: "merchant",
    testMatch: /merchant\.spec\.ts/,
    baseURL: "http://localhost:3101",
  },
  {
    name: "admin",
    testMatch: /admin\.spec\.ts/,
    baseURL: "http://localhost:3102",
  },
  {
    name: "mobile-pwa",
    testMatch: /mobile\.spec\.ts/,
    baseURL: "http://127.0.0.1:5173",
  },
];

export default defineConfig({
  testDir: "tests/playwright",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [
        ["github"],
        ["html", { outputFolder: "playwright-report", open: "never" }],
      ]
    : "list",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    reducedMotion: "reduce",
  },
  projects: apps.flatMap((app) =>
    browsers.map((browser) => ({
      name: `${app.name}-${browser.name}`,
      testMatch: app.testMatch,
      use: { ...browser.use, baseURL: app.baseURL },
    })),
  ),
  webServer: [
    {
      // The production build is shared by every project and started once per run.
      command: `${build} && pnpm --filter @wpay/web exec next start -p 3100`,
      url: "http://localhost:3100",
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env,
    },
    {
      command: `${build} && pnpm --filter @wpay/merchant-dashboard exec next start -p 3101`,
      url: "http://localhost:3101",
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env,
    },
    {
      command: `${build} && pnpm --filter @wpay/admin-dashboard exec next start -p 3102`,
      url: "http://localhost:3102",
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env,
    },
    {
      command: `${build} && pnpm --filter @wpay/mobile preview --host 127.0.0.1 --port 5173`,
      url: "http://127.0.0.1:5173",
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
      env,
    },
  ],
});
