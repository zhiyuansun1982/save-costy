import test from "node:test";
import assert from "node:assert/strict";

import {
  findCrossSourceDuplicate,
  mergeDuplicateRecords,
} from "../js/matcher.js";

function transaction(overrides = {}) {
  return {
    id: "wechat:1",
    source: "wechat",
    sourceName: "微信",
    occurredAt: "2026-07-05 12:00:00",
    date: "2026-07-05",
    month: "2026-07",
    type: "商户消费",
    merchant: "新天地超市",
    product: "长春东民主大街店",
    note: "/",
    direction: "支出",
    amount: 19.8,
    paymentMethod: "建设银行储蓄卡(4187)",
    status: "支付成功",
    flowKind: "consumption",
    includeInSpending: true,
    ...overrides,
  };
}

test("matches the same card purchase across bank and WeChat", () => {
  const bank = transaction({
    id: "bank:1",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "新天地超市",
    product: "财付通-微信支付-新天地超市",
    status: "交易成功",
  });

  assert.equal(findCrossSourceDuplicate(bank, [transaction()])?.id, "wechat:1");
});

test("matches a generic bank memo when the date, amount, and card are unique", () => {
  const bank = transaction({
    id: "bank:2",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "扫二维码付款",
    product: "财付通-微信支付-扫二维码付款",
    amount: 7.5,
    status: "交易成功",
  });
  const app = transaction({
    merchant: "王祖香抻面",
    amount: 7.5,
  });

  assert.equal(findCrossSourceDuplicate(bank, [app])?.id, "wechat:1");
});

test("does not merge ambiguous generic bank records", () => {
  const bank = transaction({
    id: "bank:3",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "扫二维码付款",
    product: "财付通-微信支付-扫二维码付款",
    amount: 10,
    status: "交易成功",
  });
  const first = transaction({ id: "wechat:1", amount: 10 });
  const second = transaction({ id: "wechat:2", amount: 10, merchant: "另一个商户" });

  assert.equal(findCrossSourceDuplicate(bank, [first, second]), null);
});

test("does not merge a specific bank merchant with a different app merchant", () => {
  const bank = transaction({
    id: "bank:4",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "中国石油",
    product: "财付通-微信支付-中国石油",
    status: "交易成功",
  });

  assert.equal(findCrossSourceDuplicate(bank, [transaction()]), null);
});

test("does not match a bank card charge to an app wallet-balance payment", () => {
  const bank = transaction({
    id: "bank:6",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "新天地超市",
    product: "财付通-微信支付-新天地超市",
    status: "交易成功",
  });
  const app = transaction({ paymentMethod: "零钱" });

  assert.equal(findCrossSourceDuplicate(bank, [app]), null);
});

test("does not use a logically deleted record for cross-source matching", () => {
  const bank = transaction({
    id: "bank:8",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "新天地超市",
    product: "财付通-微信支付-新天地超市",
    status: "交易成功",
  });
  const app = transaction({ isDeleted: true });

  assert.equal(findCrossSourceDuplicate(bank, [app]), null);
});

test("matches short brand names contained in the bank merchant description", () => {
  const bank = transaction({
    id: "bank:7",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "长春欧亚连锁超市",
    product: "财付通-微信支付-长春欧亚连锁超市",
    status: "交易成功",
    amount: 67.51,
  });
  const app = transaction({
    merchant: "欧亚",
    product: "米雅支付",
    amount: 67.51,
  });

  assert.equal(findCrossSourceDuplicate(bank, [app])?.id, "wechat:1");
});

test("a richer app record remains canonical when bank is imported later", () => {
  const app = transaction();
  const bank = transaction({
    id: "bank:5",
    source: "bank",
    occurredAt: "2026-07-05 00:00:00",
    type: "消费",
    merchant: "新天地超市",
    product: "财付通-微信支付-新天地超市",
    status: "交易成功",
  });

  const merged = mergeDuplicateRecords(bank, app);
  assert.equal(merged?.canonical.id, "wechat:1");
  assert.equal(bank.duplicateOf, "wechat:1");
  assert.deepEqual(app.linkedTransactionIds, ["bank:5"]);
});
