import test from "node:test";
import assert from "node:assert/strict";

import {
  buildAnalysisReport,
  getSpendingNature,
} from "../js/analysis.js";

function transaction(overrides = {}) {
  const merged = {
    id: `tx-${Math.random()}`,
    source: "wechat",
    occurredAt: "2026-11-10 12:00:00",
    month: "2026-11",
    merchant: "测试商户",
    product: "测试",
    amount: 100,
    categoryMain: "餐饮",
    includeInSpending: true,
    duplicateOf: "",
    isDeleted: false,
    ...overrides,
  };
  return {
    ...merged,
    date: overrides.date || String(merged.occurredAt).slice(0, 10),
  };
}

test("separates essential, adjustable, and unknown spending", () => {
  assert.equal(getSpendingNature(transaction()), "adjustable");
  assert.equal(getSpendingNature(transaction({
    categoryMain: "食材",
  })), "essential");
  assert.equal(getSpendingNature(transaction({
    categoryMain: "住房",
  })), "essential");
  assert.equal(getSpendingNature(transaction({
    categoryMain: "自定义分类",
  })), "unknown");
});

test("builds a selected-month structure report with completion rate", () => {
  const report = buildAnalysisReport([
    transaction({ amount: 80 }),
    transaction({
      amount: 120,
      categoryMain: "住房",
    }),
    transaction({
      amount: 50,
      categoryMain: "其他/待分类",
    }),
    transaction({
      amount: 999,
      month: "2026-10",
      occurredAt: "2026-10-10 12:00:00",
    }),
  ], {
    currentStart: "2026-11-01",
    currentEnd: "2026-11-30",
    comparisonStart: "2026-10-01",
    comparisonEnd: "2026-10-31",
    categories: [
      { name: "餐饮", color: "#e76f51" },
      { name: "住房", color: "#2a9d8f" },
      { name: "其他/待分类", color: "#8b98a5" },
    ],
  });

  assert.equal(report.total, 250);
  assert.equal(report.count, 3);
  assert.equal(report.pendingCount, 1);
  assert.equal(Number(report.completionRate.toFixed(2)), 80);
  assert.equal(report.categories[0].main, "住房");
  assert.equal(report.comparisonPreviousTotal, 999);
  assert.equal(report.changeDrivers.length > 0, true);
  assert.equal(report.categoryComparisons.length > 0, true);
});

test("uses the latest three months for whole-period adjustment analysis", () => {
  const report = buildAnalysisReport([
    transaction({ month: "2026-01", occurredAt: "2026-01-01 12:00:00", amount: 500 }),
    transaction({ month: "2026-09", occurredAt: "2026-09-01 12:00:00", amount: 10 }),
    transaction({ month: "2026-10", occurredAt: "2026-10-01 12:00:00", amount: 20 }),
    transaction({ month: "2026-11", occurredAt: "2026-11-01 12:00:00", amount: 30 }),
    transaction({
      month: "2026-11",
      occurredAt: "2026-11-02 12:00:00",
      categoryMain: "医疗健康",
      amount: 900,
    }),
  ], {
    currentStart: "2026-09-01",
    currentEnd: "2026-11-30",
    comparisonStart: "2026-06-01",
    comparisonEnd: "2026-08-31",
    smallAmountThreshold: 50,
  });

  assert.equal(report.adjustmentPeriodLabel, "2026年9月1日 - 2026年11月30日");
  assert.equal(report.adjustableTotal, 60);
  assert.equal(report.adjustableCount, 3);
  assert.ok(report.observations.length <= 3);
  assert.ok(report.observations.every((observation) => !/必须|目标|应节省/.test(observation.body)));
});
