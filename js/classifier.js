export const CATEGORY_DEFS = [
  { id: "dining", name: "餐饮", color: "#e76f51" },
  { id: "ingredients", name: "食材", color: "#c97c4d" },
  { id: "snacks", name: "零食饮品", color: "#e5a04c" },
  { id: "tobacco-alcohol", name: "烟酒", color: "#8a6642" },
  { id: "daily", name: "日用", color: "#6f8fa7" },
  { id: "transport", name: "交通", color: "#3f7cac" },
  { id: "travel", name: "旅行", color: "#3a9ea5" },
  { id: "clothing", name: "服饰", color: "#c0709c" },
  { id: "beauty", name: "美容个护", color: "#d16e8b" },
  { id: "housing", name: "住房", color: "#2a9d8f" },
  { id: "digital", name: "通讯数码", color: "#596fa8" },
  { id: "sports", name: "运动健身", color: "#5d8e57" },
  { id: "leisure", name: "休闲娱乐", color: "#bd5d78" },
  { id: "pets", name: "宠物", color: "#a57a55" },
  { id: "books", name: "书籍", color: "#b88a3d" },
  { id: "education", name: "学习教育", color: "#d6a431" },
  { id: "health", name: "医疗健康", color: "#3aa981" },
  { id: "office", name: "办公", color: "#647d8e" },
  { id: "social", name: "人情往来", color: "#9c6f91" },
  { id: "other", name: "其他/待分类", color: "#8b98a5" },
  { id: "small-amount", name: "小额消费", color: "#b47b52" },
];

export const PENDING_CATEGORY = {
  main: "其他/待分类",
};

export const SMALL_AMOUNT_CATEGORY = {
  main: "小额消费",
};

const CATEGORY_BY_NAME = new Map(CATEGORY_DEFS.map((category) => [category.name, category]));

const RULES = [
  {
    test: /交通出行/,
    main: "交通",
    reason: "支付宝交通出行分类",
  },
  {
    test: /酒店旅游/,
    main: "旅行",
    reason: "支付宝酒店旅游分类",
  },
  {
    test: /文化休闲/,
    main: "休闲娱乐",
    reason: "支付宝文化休闲分类",
  },
  {
    test: /运动户外/,
    main: "运动健身",
    reason: "支付宝运动户外分类",
  },
  {
    test: /日用百货/,
    main: "日用",
    reason: "支付宝日用百货分类",
  },
  {
    test: /家居家装/,
    main: "住房",
    reason: "支付宝家居家装分类",
  },
  {
    test: /数码电器/,
    main: "通讯数码",
    reason: "支付宝数码电器分类",
  },
  {
    test: /服饰装扮/,
    main: "服饰",
    reason: "支付宝服饰装扮分类",
  },
  {
    test: /餐饮美食/,
    main: "餐饮",
    reason: "支付宝餐饮美食分类",
  },
  {
    test: /爱车养车/,
    main: "交通",
    reason: "支付宝爱车养车分类",
  },
  {
    test: /医疗健康/,
    main: "医疗健康",
    reason: "支付宝医疗健康分类",
  },
  {
    test: /教育培训/,
    main: "学习教育",
    reason: "支付宝教育培训分类",
  },
  {
    test: /生活服务|商业服务/,
    main: "日用",
    reason: "支付宝生活服务分类",
  },
  {
    test: /充值缴费/,
    main: "通讯数码",
    reason: "支付宝充值缴费分类",
  },
  {
    test: /百度网盘|阿里云盘|迅雷|夸克网盘|115网盘|deepseek|openai|anthropic|chatgpt|github|adobe|microsoft|微软|google|applecom|apple|网易云音乐|qq音乐|腾讯视频|爱奇艺|优酷|bilibili|哔哩哔哩|netflix|spotify|dropbox|notion|canva|wps|金山办公|超级会员|自动续费|云服务|云盘|api服务|数字服务/,
    main: "通讯数码",
    reason: "电子订阅或数字服务",
  },
  {
    test: /书店|图书|电子书|杂志|报纸/,
    main: "书籍",
    reason: "书籍或阅读消费",
  },
  {
    test: /吉林大学|附属中学|教辅|作业本|课后|培训|学费|考试|学习用品/,
    main: "学习教育",
    reason: "学校或学习相关",
  },
  {
    test: /停车|泊车|p云停车|速停车/,
    main: "交通",
    reason: "停车费用",
  },
  {
    test: /加油|昆仑|石油|充电桩/,
    main: "交通",
    reason: "车辆能源费用",
  },
  {
    test: /轮胎|补胎|修车|救援|车辆保养|汽车维修/,
    main: "交通",
    reason: "车辆维修保养",
  },
  {
    test: /出租|代驾|公交|地铁|12306|中铁网络|松果出行|先骑后付|共享单车/,
    main: "交通",
    reason: "公共交通或出行服务",
  },
  {
    test: /联通|移动|电信|宽带|话费/,
    main: "通讯数码",
    reason: "通信或宽带费用",
  },
  {
    test: /顺丰|快递|物流|邮政/,
    main: "日用",
    reason: "快递物流服务",
  },
  {
    test: /物业|房租|房贷|水费|电费|燃气|暖气|家居家电|家具/,
    main: "住房",
    reason: "住房相关费用",
  },
  {
    test: /口腔|医药|药房|医院|卫生服务|体检|牙科|医疗|保险/,
    main: "医疗健康",
    reason: "医疗健康相关",
  },
  {
    test: /干洗|洗护/,
    main: "服饰",
    reason: "衣物清洁和穿着相关",
  },
  {
    test: /晶萃光学|眼镜|光学|服装|服饰|鞋|箱包|帽子|配饰/,
    main: "服饰",
    reason: "穿戴消费",
  },
  {
    test: /美妆|化妆|美容|护肤|美发|美甲/,
    main: "美容个护",
    reason: "美容和个人护理",
  },
  {
    test: /饭店|飯店|餐厅|餐廳|餐飲|餐饮|火锅|火鍋|烧肉|燒肉|烧麦|燒麥|烧烤|燒烤|刀切面|抻面|浇头面|牛肉面|牛肉麵|拉面|拉麵|面馆|麵館|饭包|饭馆|飯館|食堂|美食城|水煮鱼|水煮魚|鱼庄|魚莊|鱼馆|魚館|海鲜|海鮮|大虾|大蝦|羊府|猪肚鸡|豬肚雞|铜锅|銅鍋|饺|餃|麦当劳|麥當勞|蜜雪冰城|茶百道|luckin|coffee|咖啡|西饼|西餅|糕点|糕點|糕|鲍师傅|鮑師傅|烧卖|燒賣|茶餐厅|茶餐廳|私家菜|家常菜|中之杰/,
    main: "餐饮",
    reason: "餐饮或外卖消费",
  },
  {
    test: /蔬菜|水果|生鲜|果蔬|水产|副食|调料|豆腐|豆付|菜场|综合市场|粮油|超市/,
    main: "食材",
    reason: "食材或生鲜采购",
  },
  {
    test: /烟酒|香烟|烟草|白酒|啤酒|红酒|酒水/,
    main: "烟酒",
    reason: "烟酒消费",
  },
  {
    test: /赵一鸣|好想来|零食|便利|kk-store|快客/,
    main: "零食饮品",
    reason: "零食、饮品或便利食品",
  },
  {
    test: /日用品|百货|名创优品|生活用品/,
    main: "日用",
    reason: "日常用品消费",
  },
  {
    test: /充电宝|便民/,
    main: "日用",
    reason: "便民服务",
  },
  {
    test: /旅游|景区|小火车|酒店|住宿|民宿|旅行/,
    main: "旅行",
    reason: "旅行相关消费",
  },
  {
    test: /淘票票|电影|影院|演出|游戏|电竞|ktv|toptoy|tgp|玩具|文创/,
    main: "休闲娱乐",
    reason: "休闲娱乐消费",
  },
  {
    test: /观赏鱼|水族馆/,
    main: "宠物",
    reason: "宠物消费",
  },
  {
    test: /健身房|健身|瑜伽|游泳|球馆|球场|运动装备|户外装备|运动鞋/,
    main: "运动健身",
    reason: "运动和健身消费",
  },
  {
    test: /宠物|猫粮|狗粮|宠物医院|宠物用品|宠物店/,
    main: "宠物",
    reason: "宠物消费",
  },
  {
    test: /办公用品|打印|复印|办公设备|共享办公|文具/,
    main: "办公",
    reason: "办公相关消费",
  },
  {
    test: /红包|礼金|礼物|份子钱|人情/,
    main: "人情往来",
    reason: "人情和礼金消费",
  },
];

const FULL_REFUND_PATTERN = /已全额退款|全额退款/;
const CONSUMABLE_TYPES = new Set(["商户消费", "扫二维码付款"]);

export function getCategoryByName(name) {
  return CATEGORY_BY_NAME.get(name) ?? CATEGORY_BY_NAME.get(PENDING_CATEGORY.main);
}

export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\s·•,，。.;；:：()[\]（）【】"'“”‘’/\\_\-]/g, "");
}

export function memoryKey(transaction) {
  return `${normalizeText(transaction.merchant)}::${normalizeText(transaction.product)}`;
}

export function classifyDescription(transaction) {
  const description = [
    transaction.product,
    transaction.note,
    transaction.type,
    transaction.merchant,
  ]
    .filter(Boolean)
    .join(" ");
  const normalized = normalizeText(description);

  for (const rule of RULES) {
    if (rule.test.test(normalized)) {
      return {
        main: rule.main,
        source: "rule",
        reason: rule.reason,
      };
    }
  }

  if (isLowValueVagueQrPayment(transaction)) {
    return {
      main: "日用",
      source: "rule",
      reason: "低金额模糊二维码收款",
    };
  }

  return {
    ...PENDING_CATEGORY,
    source: "pending",
    reason: "暂无足够信息判断消费类型",
  };
}

function isLowValueVagueQrPayment(transaction) {
  const type = normalizeText(transaction.type);
  const product = normalizeText(transaction.product);
  return type === "扫二维码付款"
    && product === "收款方备注二维码收款"
    && Number(transaction.amount) > 0
    && Number(transaction.amount) < 10;
}

export function getFlowKind(transaction) {
  const source = transaction.source || "wechat";
  const type = String(transaction.type ?? "");
  const status = String(transaction.status ?? "");
  const product = String(transaction.product ?? "");

  if (source === "alipay") {
    if (/交易关闭/.test(status)) {
      return "closed";
    }

    if (/退款/.test(`${type} ${product} ${status}`)) {
      return "refund";
    }

    if (transaction.direction === "收入") {
      return "income";
    }

    if (transaction.direction === "不计收支") {
      if (/信用借还|还款/.test(`${type} ${product}`)) {
        return "credit-repayment";
      }
      return "neutral";
    }

    return transaction.direction === "支出" ? "consumption" : "neutral";
  }

  if (source === "bank") {
    const signedExpense = transaction.direction === "支出";
    const description = `${type} ${product}`;

    if (/消费退货/.test(type)) {
      return "refund";
    }

    if (/信用卡.*还款|^还款$/.test(type)) {
      return "credit-repayment";
    }

    if (/零钱充值|微信零钱充值/.test(description)) {
      return "recharge";
    }

    if (/易存金买入/.test(type)) {
      return "investment";
    }

    if (/微信转账|转账支取|跨行转出|ATM取款|支付机构提现|汇兑|划款/.test(description)) {
      return "transfer";
    }

    if (/ATM存款|现金存入/.test(type)) {
      return "neutral";
    }

    if (/代理付款|差旅费|材料费|业务费|银联入账|利息存入|其他款项/.test(type)) {
      return "income";
    }

    if (/缴费|保险费|消费|无卡自助交易|银联无卡支付/.test(type)) {
      return signedExpense ? "consumption" : "income";
    }

    return signedExpense ? "neutral" : "income";
  }

  if (transaction.direction === "收入" && /退款/.test(type)) {
    return "refund";
  }

  if (FULL_REFUND_PATTERN.test(status)) {
    return "refunded-original";
  }

  if (transaction.direction === "收入") {
    return "income";
  }

  if (/零钱充值|充值/.test(type)) {
    return "recharge";
  }

  if (/信用卡还款/.test(type)) {
    return "credit-repayment";
  }

  if (/转账|群收款/.test(type)) {
    return "transfer";
  }

  if (transaction.direction === "支出") {
    return "consumption";
  }

  return "neutral";
}

export function shouldIncludeInSpending(transaction, flowKind = getFlowKind(transaction)) {
  if (transaction.direction !== "支出" || flowKind !== "consumption") {
    return false;
  }

  const source = transaction.source || "wechat";
  if (source === "alipay" || source === "bank") {
    return true;
  }

  return CONSUMABLE_TYPES.has(String(transaction.type ?? ""));
}

export function prepareTransaction(record, memory = {}, options = {}) {
  const flowKind = getFlowKind(record);
  const includeInSpending = shouldIncludeInSpending(record, flowKind);
  const savedMemory = memory[memoryKey(record)];
  let classification = savedMemory
    ? {
        main: savedMemory.main,
        sub: savedMemory.sub,
        source: "memory",
        reason: "沿用已确认分类",
      }
    : classifyDescription(record);

  const threshold = Number(options.smallAmountThreshold) || 0;
  if (
    !savedMemory
    && includeInSpending
    && classification.main === PENDING_CATEGORY.main
    && threshold > 0
    && Number(record.amount) <= threshold
  ) {
    classification = {
      ...SMALL_AMOUNT_CATEGORY,
      source: "threshold",
      reason: `低于或等于 ${threshold} 元的小额待分类消费`,
    };
  }

  return {
    ...record,
    flowKind,
    includeInSpending,
    categoryMain: classification.main,
    classificationSource: classification.source,
    classificationReason: classification.reason,
  };
}

export function isPending(transaction) {
  return transaction.categoryMain === PENDING_CATEGORY.main;
}
