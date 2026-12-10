import { defineConfig, devices } from "@playwright/test";

const externalBaseURL = process.env.WORLD_BASE_URL;
const hardwareGL = process.env.WORLD_HARDWARE_GL === "1";
const browserArgs = ["--mute-audio", "--disable-notifications", "--disable-crash-reporter", "--noerrdialogs"];

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "/tmp/unknown-land-playwright",
  fullyParallel: false,
  workers: 1,
  use: {
    headless: true,
    baseURL: externalBaseURL ?? "http://127.0.0.1:3102",
    trace: "retain-on-failure",
    launchOptions: {
      args: [
        ...browserArgs,
        ...(hardwareGL ? ["--no-proxy-server", "--enable-gpu"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]),
        ...(hardwareGL && process.platform === "darwin" ? ["--use-angle=metal"] : []),
      ],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  ...(externalBaseURL ? {} : {
    webServer: {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3102",
      url: "http://127.0.0.1:3102/world-lab",
      env: { NEXT_PUBLIC_WORLD_LAB: "1", WATCHPACK_POLLING: "true" },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  }),
});
