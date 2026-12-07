import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "/Users/sunzhiyuan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs";

const profilePath = await mkdtemp(join(tmpdir(), "wechat-ledger-migration-"));
let context;

try {
  context = await chromium.launchPersistentContext(profilePath, {
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    viewport: { width: 1200, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle" });

  await page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("local-wechat-ledger", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("app-state")) {
          request.result.createObjectStore("app-state");
        }
      };
    });
    const legacyState = {
      version: 2,
      categoryVersion: 0,
      transactions: [{
        id: "wechat:legacy-1",
        source: "wechat",
        sourceName: "微信",
        occurredAt: "2026-11-10 12:00:00",
        date: "2026-11-10",
        month: "2026-11",
        type: "商户消费",
        merchant: "孙庆春蔬菜摊床",
        product: "蔬菜",
        direction: "支出",
        amount: 20,
        paymentMethod: "零钱",
        status: "支付成功",
        transactionNo: "legacy-1",
        merchantNo: "",
        note: "",
        categoryMain: "吃",
        categorySub: "买菜做饭",
        classificationSource: "manual",
        classificationReason: "旧版手动分类",
        includeInSpending: true,
        flowKind: "consumption",
        duplicateOf: "",
        isDeleted: false,
      }],
      imports: [],
      memory: {
        "legacy::merchant": { main: "穿", sub: "美妆个护" },
      },
      customCategories: [{
        name: "手工",
        color: "#5f8f73",
        custom: true,
        subs: ["材料"],
      }],
      customSubcategories: {
        "吃": ["旧二级"],
      },
      preferences: {
        month: "all",
        smallAmountThreshold: 0,
        analysisMode: "auto",
      },
    };
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("app-state", "readwrite");
      transaction.objectStore("app-state").put(legacyState, "primary");
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  });

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".metric-grid");
  const migrated = await page.evaluate(async () => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("local-wechat-ledger", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const transaction = database.transaction("app-state", "readonly");
      const request = transaction.objectStore("app-state").get("primary");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return {
      version: state.categoryVersion,
      category: state.transactions[0].categoryMain,
      sub: state.transactions[0].categorySub,
      memory: state.memory["legacy::merchant"],
      custom: state.customCategories,
      customSubcategories: state.customSubcategories,
    };
  });
  console.log("migrated:", JSON.stringify(migrated));
  console.log("legacy-secondary-selects:", await page.locator("#editSubCategory, #batchSubCategory").count());
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
