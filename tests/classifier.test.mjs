import test from "node:test";
import assert from "node:assert/strict";

import {
  getFlowKind,
  prepareTransaction,
} from "../js/classifier.js";

function record(overrides = {}) {
  return {
    occurredAt: "2026-11-22 19:01:16",
    month: "2026-11",
    type: "商户消费",
    merchant: "测试商户",
    product: "",
    direction: "支出",
    amount: 10,
    paymentMethod: "零钱",
    status: "支付成功",
    transactionNo: String(Math.random()),
    merchantNo: "",
    note: "/",
    ...overrides,
  };
}

test("classifies a restaurant as dining", () => {
  const transaction = prepareTransaction(record({
    merchant: "叙叙焰日式烧肉·蒲烧活鳗（长春万象城店）",
    product: "美团收银909700219489005023",
  }));

  assert.equal(transaction.includeInSpending, true);
  assert.equal(transaction.categoryMain, "餐饮");
});

test("classifies obvious food names from merchant names", () => {
  const samples = [
    record({ merchant: "邵汇大虾（长春桂林路店）", product: "美团收银909700219446535254" }),
    record({ merchant: "麗華盛茶餐廳（中环二店）", product: "收款方备注:二维码收款" }),
    record({ merchant: "秦皇岛万达店", product: "兰记马子旺兰州牛肉面（秦皇岛万达店）" }),
  ];

  for (const sample of samples) {
    const transaction = prepareTransaction(sample);
    assert.equal(transaction.categoryMain, "餐饮");
  }
});

test("classifies fresh food markets as ingredients", () => {
  const transaction = prepareTransaction(record({
    merchant: "孙庆春蔬菜摊床",
    product: "孙庆春蔬菜摊床",
  }));

  assert.equal(transaction.categoryMain, "食材");
});

test("classifies parking as transport", () => {
  const transaction = prepareTransaction(record({
    merchant: "中东新天地购物公园",
    product: "停车场缴费",
  }));

  assert.equal(transaction.categoryMain, "交通");
});

test("classifies phone or broadband as communication and digital", () => {
  const transaction = prepareTransaction(record({
    merchant: "中国联通",
    product: "中国联通业务-PMCPRODNSC528237324",
  }));

  assert.equal(transaction.categoryMain, "通讯数码");
});

test("classifies digital subscriptions as communication and digital", () => {
  const samples = [
    record({
      merchant: "北京百度网讯科技有限公司",
      product: "百度网盘超级会员(1个月-自动续费)",
    }),
    record({
      merchant: "Apple",
      product: "apple.com/bill/MQ1X772K4Da0",
    }),
    record({
      merchant: "杭州深度求索",
      product: "DeepSeek-API服务(158******22)",
    }),
  ];

  for (const sample of samples) {
    const transaction = prepareTransaction(sample);
    assert.equal(transaction.categoryMain, "通讯数码");
  }
});

test("classifies school charges as education", () => {
  const transaction = prepareTransaction(record({
    merchant: "吉林大学",
    product: "附属中学初中部课后延时服务费;",
  }));

  assert.equal(transaction.categoryMain, "学习教育");
});

test("classifies travel, tobacco and alcohol, books, pets, sports, and office", () => {
  const samples = [
    [record({ merchant: "长春酒店", product: "酒店住宿" }), "旅行"],
    [record({ merchant: "晚安酒水经销处", product: "白酒" }), "烟酒"],
    [record({ merchant: "吉林省外文书店", product: "图书" }), "书籍"],
    [record({ merchant: "明海观赏鱼水族馆", product: "观赏鱼" }), "宠物"],
    [record({ merchant: "运动用品店", product: "运动装备" }), "运动健身"],
    [record({ merchant: "办公用品店", product: "打印纸" }), "办公"],
  ];

  for (const [sample, expected] of samples) {
    assert.equal(prepareTransaction(sample).categoryMain, expected);
  }
});

test("uses daily necessities for vague QR payments below ten yuan", () => {
  const transaction = prepareTransaction(record({
    type: "扫二维码付款",
    merchant: "陈忠利",
    product: "收款方备注:二维码收款",
    amount: 8.8,
  }));

  assert.equal(transaction.includeInSpending, true);
  assert.equal(transaction.categoryMain, "日用");
});

test("keeps vague QR payments at ten yuan or more pending", () => {
  const transaction = prepareTransaction(record({
    type: "扫二维码付款",
    merchant: "南少.......",
    product: "收款方备注:二维码收款",
    amount: 10,
  }));

  assert.equal(transaction.includeInSpending, true);
  assert.equal(transaction.categoryMain, "其他/待分类");
});

test("food rules take priority over the vague QR fallback", () => {
  const transaction = prepareTransaction(record({
    type: "扫二维码付款",
    merchant: "桂花糕",
    product: "收款方备注:二维码收款",
    amount: 5,
  }));

  assert.equal(transaction.categoryMain, "餐饮");
});

test("pending transactions at or below the threshold become small spending", () => {
  const below = prepareTransaction(record({
    merchant: "模糊商户",
    product: "收款方备注:二维码收款",
    type: "扫二维码付款",
    amount: 49.99,
  }), {}, { smallAmountThreshold: 50 });
  const equal = prepareTransaction(record({
    merchant: "另一个模糊商户",
    product: "/",
    type: "商户消费",
    amount: 50,
  }), {}, { smallAmountThreshold: 50 });

  assert.equal(below.categoryMain, "小额消费");
  assert.equal(equal.categoryMain, "小额消费");
});

test("threshold does not recategorize clear rules or values above it", () => {
  const restaurant = prepareTransaction(record({
    merchant: "麦当劳",
    product: "",
    amount: 20,
  }), {}, { smallAmountThreshold: 50 });
  const above = prepareTransaction(record({
    merchant: "模糊商户",
    product: "/",
    amount: 50.01,
  }), {}, { smallAmountThreshold: 50 });

  assert.equal(restaurant.categoryMain, "餐饮");
  assert.equal(above.categoryMain, "其他/待分类");
});

test("reuses a confirmed category from memory", () => {
  const source = record({
    merchant: "陈忠利",
    product: "收款方备注:二维码收款",
  });
  const key = "陈忠利::收款方备注二维码收款";
  const transaction = prepareTransaction(source, {
    [key]: { main: "餐饮" },
  });

  assert.equal(transaction.categoryMain, "餐饮");
  assert.equal(transaction.classificationSource, "memory");
});

test("excludes ordinary transfers from spending", () => {
  const transaction = prepareTransaction(record({
    type: "转账",
    merchant: "高星星 (向前跑)",
    product: "转账备注:微信转账",
    amount: 286.8,
  }));

  assert.equal(transaction.flowKind, "transfer");
  assert.equal(transaction.includeInSpending, false);
});

test("fully refunded originals are excluded", () => {
  const transaction = prepareTransaction(record({
    type: "转账",
    status: "已全额退款",
  }));

  assert.equal(transaction.flowKind, "refunded-original");
  assert.equal(transaction.includeInSpending, false);
});

test("refund income is distinct from ordinary income", () => {
  assert.equal(getFlowKind(record({
    direction: "收入",
    type: "转账-退款",
  })), "refund");
  assert.equal(getFlowKind(record({
    direction: "收入",
    type: "转账",
  })), "income");
});

test("Alipay closed and refunded transactions are excluded", () => {
  const closed = prepareTransaction(record({
    source: "alipay",
    type: "交通出行",
    direction: "支出",
    status: "交易关闭",
  }));
  const refunded = prepareTransaction(record({
    source: "alipay",
    type: "退款",
    direction: "不计收支",
    status: "退款成功",
  }));

  assert.equal(closed.includeInSpending, false);
  assert.equal(refunded.includeInSpending, false);
  assert.equal(refunded.flowKind, "refund");
});

test("Alipay successful and awaiting-receipt purchases count as spending", () => {
  const successful = prepareTransaction(record({
    source: "alipay",
    type: "餐饮美食",
    direction: "支出",
    status: "交易成功",
  }));
  const waiting = prepareTransaction(record({
    source: "alipay",
    type: "日用百货",
    direction: "支出",
    status: "等待确认收货",
  }));

  assert.equal(successful.includeInSpending, true);
  assert.equal(waiting.includeInSpending, true);
});

test("bank consumption counts while bank transfers and recharges do not", () => {
  const consumption = prepareTransaction(record({
    source: "bank",
    type: "消费",
    direction: "支出",
    product: "财付通-微信支付-新天地超市",
  }));
  const transfer = prepareTransaction(record({
    source: "bank",
    type: "跨行转出",
    direction: "支出",
    product: "跨行转出",
  }));
  const recharge = prepareTransaction(record({
    source: "bank",
    type: "充值",
    direction: "支出",
    product: "财付通-微信支付-微信零钱充值账户",
  }));

  assert.equal(consumption.includeInSpending, true);
  assert.equal(transfer.includeInSpending, false);
  assert.equal(recharge.includeInSpending, false);
});
