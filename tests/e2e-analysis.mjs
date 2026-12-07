import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "/Users/sunzhiyuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";

const appUrl = "http://127.0.0.1:4173";
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const billPath = resolve("1.xlsx");
const profilePath = await mkdtemp(join(tmpdir(), "wechat-ledger-analysis-"));
const errors = [];
let context;

async function importBill(page) {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.locator("#importTrigger").click();
  const chooser = await chooserPromise;
  await chooser.setFiles(billPath);
  await page.waitForSelector("#resultDialog[open]", { timeout: 30000 });
  await page.click("#resultClose");
}

try {
  context = await chromium.launchPersistentContext(profilePath, {
    executablePath: chromePath,
    headless: true,
    viewport: { width: 1440, height: 1000 },
  });
  let page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(appUrl, { waitUntil: "networkidle" });
  await importBill(page);

  await page.click('[data-view="analysis"]');
  await page.waitForSelector(".analysis-view");
  console.log("analysis-subtitle-hidden:", await page.locator("#pageSubtitle").isHidden());
  console.log(
    "blocked-before-classification:",
    (await page.locator(".analysis-view").textContent()).includes("请先完成待分类交易"),
  );
  await page.click('[data-action="go-data"]');
  await page.waitForSelector(".data-import-page");

  await page.click("#settingsTrigger");
  await page.waitForSelector("#settingsDialog[open]");
  await page.fill("#thresholdInput", "1000000");
  await page.selectOption("#defaultAnalysisMode", "auto");
  await page.click("#settingsForm button[type=submit]");
  await page.waitForFunction(() => !document.querySelector("#settingsDialog")?.open);
  console.log("completion-after-high-threshold:", await page.locator(".classification-ring-value").textContent());

  await page.click('[data-view="analysis"]');
  await page.waitForSelector("#analysisModeDialog[open]");
  console.log(
    "adjustment-enabled-at-100:",
    !(await page.locator('input[name="analysisMode"][value="adjustment"]').isDisabled()),
  );
  await page.locator(".analysis-mode-option").filter({ hasText: "看懂钱花到哪里" }).click();
  await page.click("#analysisModeForm button[type=submit]");
  await page.waitForSelector(".analysis-view");
  console.log("structure-mode:", (await page.locator(".analysis-view").textContent()).includes("分类消费对比"));
  console.log("comparison-chart:", await page.locator(".analysis-compare-hero").count());
  console.log("category-comparison-chart:", await page.locator(".category-comparison-row").count());
  console.log("waterfall-bars:", await page.locator(".waterfall-chart rect").count());
  console.log("presets-inside-total-box:", await page.locator(".analysis-compare-hero .comparison-presets").count());
  console.log("presets-outside-range-box:", await page.locator(".comparison-range-box .comparison-presets").count());
  console.log("no-overview-donut-in-analysis:", await page.locator(".analysis-view .donut-chart").count());
  console.log("no-overview-trend-in-analysis:", await page.locator(".analysis-view .trend-chart").count());
  console.log(
    "default-quarter-comparison:",
    await page.locator('[data-preset="quarter"]').getAttribute("class"),
  );
  await page.click('[data-preset="custom"]');
  await page.fill("#analysisCurrentStart", "2026-11-01");
  await page.fill("#analysisCurrentEnd", "2026-11-22");
  await page.fill("#analysisComparisonStart", "2026-10-01");
  await page.fill("#analysisComparisonEnd", "2026-10-31");
  await page.click('[data-action="apply-analysis-comparison"]');
  console.log(
    "custom-comparison-applied:",
    await page.inputValue("#analysisCurrentStart"),
  );

  await page.click('[data-view="data"]');
  await page.click('[data-view="analysis"]');
  await page.waitForSelector("#analysisModeDialog[open]");
  await page.locator(".analysis-mode-option").filter({ hasText: "发现可调整空间" }).click();
  await page.check("#rememberAnalysisMode");
  await page.click("#analysisModeForm button[type=submit]");
  await page.waitForSelector(".analysis-view");
  console.log(
    "adjustment-mode:",
    (await page.locator(".analysis-view").textContent()).includes("金额最高"),
  );
  console.log(
    "no-forced-target:",
    !/(必须节省|应节省|削减\s*\d+%)/.test(await page.locator(".analysis-view").textContent()),
  );

  await page.click('.analysis-mode-button[data-mode="structure"]');
  await page.waitForFunction(() => document.querySelector('.analysis-mode-button[data-mode="structure"]')?.classList.contains("is-active"));
  await page.setViewportSize({ width: 1100, height: 900 });
  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    summaryOverflow: [...document.querySelectorAll(".analysis-summary-grid, .analysis-view")]
      .some((element) => element.scrollWidth > element.clientWidth + 1),
    mainPanelsSideBySide: (() => {
      const panels = [...document.querySelectorAll(".analysis-primary-grid > .panel")];
      return panels.length === 2 && panels[0].getBoundingClientRect().left < panels[1].getBoundingClientRect().left;
    })(),
    structureSectionsStacked: (() => {
      const sections = [...document.querySelectorAll(".structure-concentration-section")];
      return sections.length === 2
        && sections[0].getBoundingClientRect().bottom <= sections[1].getBoundingClientRect().top + 1;
    })(),
    bottomPanelsSideBySide: (() => {
      const panels = [...document.querySelectorAll(".analysis-view .dashboard-grid.is-even > .panel")];
      return panels.length === 2
        && panels[0].getBoundingClientRect().left < panels[1].getBoundingClientRect().left;
    })(),
    qualityAndModeSideBySide: (() => {
      const quality = document.querySelector(".analysis-toolbar-row .analysis-quality")?.getBoundingClientRect();
      const mode = document.querySelector(".analysis-toolbar-row .analysis-mode-switch")?.getBoundingClientRect();
      return Boolean(
        quality
        && mode
        && quality.left < mode.left
        && quality.bottom > mode.top
        && mode.bottom > quality.top
      );
    })(),
    totalAndWaterfallSideBySide: (() => {
      const total = document.querySelector(".analysis-top-grid .analysis-compare-hero")?.getBoundingClientRect();
      const waterfall = document.querySelector(".analysis-top-grid .analysis-waterfall-panel")?.getBoundingClientRect();
      return Boolean(
        total
        && waterfall
        && total.left < waterfall.left
        && total.bottom > waterfall.top
        && waterfall.bottom > total.top
      );
    })(),
    topAndBottomColumnsAligned: (() => {
      const total = document.querySelector(".analysis-top-grid .analysis-compare-hero")?.getBoundingClientRect();
      const waterfall = document.querySelector(".analysis-top-grid .analysis-waterfall-panel")?.getBoundingClientRect();
      const panels = [...document.querySelectorAll(".analysis-primary-grid > .panel")];
      if (!total || !waterfall || panels.length !== 2) {
        return false;
      }
      const left = panels[0].getBoundingClientRect();
      const right = panels[1].getBoundingClientRect();
      return Math.abs(total.left - left.left) < 1
        && Math.abs(total.width - left.width) < 1
        && Math.abs(waterfall.left - right.left) < 1
        && Math.abs(waterfall.width - right.width) < 1;
    })(),
  }));
  console.log("analysis-layout:", JSON.stringify(layout));
  await page.screenshot({ path: "/private/tmp/wechat-ledger-analysis.png", fullPage: true });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".metric-grid");
  await page.click('[data-view="analysis"]');
  await page.waitForSelector(".analysis-view");
  console.log(
    "remembered-mode-after-reload:",
    await page.locator('.analysis-mode-button[data-mode="adjustment"]').getAttribute("aria-pressed"),
  );
  console.log("console-errors:", JSON.stringify(errors));
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
