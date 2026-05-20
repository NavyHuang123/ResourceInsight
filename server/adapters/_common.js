/**
 * 适配器共用工具
 *  - 客户名归一化
 *  - Mock 数据生成
 *  - 云霄 OpenAPI 请求工具（SHA1 签名认证 / 时间窗 / 行业过滤 / 产品维度白名单）
 *
 * 关联：openspec/changes/integrate-yunxiao-data-source/design.md §4
 */

const crypto = require('crypto');
const productMapping = require('../config/yunxiao-product-mapping.json');
const eduDept2Whitelist = require('../config/edu-dept2-uin-whitelist.json');
const eduDept2CustomerMap = require('../config/edu-dept2-uin-customer.json');
const eduDept2CustomerList = require('../config/edu-dept2-customer-list.json');
const gpuCatalog = require('../config/gpu-instance-catalog.json');
const customerBlacklist = require('../config/customer-blacklist.json');

/**
 * GPU 卡型/机型映射工具（数据源：server/config/gpu-instance-catalog.json）
 *
 * 设计要点：
 *   - catalog 是"卡型 → [机型规格...]"的层级结构，便于人工维护；
 *   - 启动时在内存里铺平成 instanceType → { cardModel, cardCount, tag } 的 O(1) 查找表；
 *   - 同名 instanceType 出现在多个卡型下时（如"国际站"分支），保留最后一个出现的版本，
 *     并通过 console.warn 暴露冲突，便于运营校对（不抛异常以免阻断服务启动）。
 */
const GPU_INSTANCE_INDEX = (() => {
  const idx = new Map();
  const cards = Array.isArray(gpuCatalog?.cards) ? gpuCatalog.cards : [];
  for (const card of cards) {
    const cardModel = card.cardModel;
    const specs = Array.isArray(card.specs) ? card.specs : [];
    for (const spec of specs) {
      if (!spec?.instanceType) continue;
      const key = String(spec.instanceType);
      if (idx.has(key)) {
        // 同 instanceType 在多个卡型下重复（多见于"国际站"标签），后写覆盖前写
        console.warn(
          `[gpu-catalog] instanceType "${key}" 在多个卡型下出现：` +
            `${idx.get(key).cardModel} → ${cardModel}（保留后者）`
        );
      }
      idx.set(key, {
        cardModel,
        cardCount: spec.cardCount ?? null,
        tag: spec.tag || null
      });
    }
  }
  return idx;
})();

/** 由 instanceType 查 GPU 卡型，例如 'GN10X.18XLARGE320' → 'V100-32G' */
function gpuCardModelOf(instanceType) {
  if (!instanceType) return null;
  return GPU_INSTANCE_INDEX.get(String(instanceType))?.cardModel || null;
}

/** 由 instanceType 查单台机器的卡数；未知或 PTX1 等待补全的返回 null */
function gpuCardCountOf(instanceType) {
  if (!instanceType) return null;
  const hit = GPU_INSTANCE_INDEX.get(String(instanceType));
  return hit ? hit.cardCount : null;
}

/** 返回完整 catalog（深拷贝）供路由 / 前端展示 */
function getGpuCatalog() {
  return JSON.parse(JSON.stringify(gpuCatalog));
}

/**
 * 由 catalog 派生 instanceFamily（机型族）白名单，结果与
 * yunxiao-product-mapping.json#gpu.instanceFamily 字段保持一致。
 * 单元测试会比对二者，避免 catalog 更新后忘了同步白名单。
 */
function deriveGpuInstanceFamilies() {
  const set = new Set();
  for (const it of GPU_INSTANCE_INDEX.keys()) {
    const dot = it.indexOf('.');
    if (dot > 0) set.add(it.slice(0, dot));
  }
  return [...set].sort();
}

/**
 * 教育行业二部 UIN 白名单（共 130 个，来源：用户 2026-05-16 提供）
 * 用于：
 *   1) 调用云霄 OpenAPI 时 body.uin 直接传该数组，由服务端做精确过滤（避免拉全量后客户端筛）
 *   2) Mock 路径下 customer 也从该数组按 seed 抽样，保持 UI 与真实数据形态一致
 */
const EDU_DEPT2_UINS = Array.isArray(eduDept2Whitelist.uins) ? eduDept2Whitelist.uins : [];

/**
 * UIN → 公司名 映射表（来源：edu-dept2-uin-customer.json）
 * 服务端把云霄返回 UIN 翻译成可读公司名后再写入数据库
 */
const UIN_CUSTOMER_MAP = eduDept2CustomerMap.mapping || {};

/**
 * 教育行业二部客户名白名单（从 UIN→客户名映射表的 values 派生）
 * 云霄 API 返回 appId 而非 uin，且 uin 字段未建索引，因此用客户名做客户端过滤
 *
 * 白名单中有些是简称（如"作业帮"、"伴鱼"），而 API 返回的是公司全称，
 * 因此需要模糊匹配：白名单名⊆API名 或 API名⊆白名单名 均算命中
 */
const EDU_DEPT2_CUSTOMER_NAMES = Object.values(UIN_CUSTOMER_MAP);

/**
 * 教育行业二部客户清单（来源：edu-dept2-customer-list.json）
 * 包含客户名称 → [{uin, appIds}] 的映射，用于 AppID 精确过滤
 */
const EDU_DEPT2_CUSTOMER_LIST = eduDept2CustomerList.customers || {};

/**
 * UIN → AppIDs 反向索引（启动时构建，O(1) 查找）
 * 从客户清单的 customers 结构中提取所有 UIN→[appId] 映射
 */
const UIN_TO_APPIDS = (() => {
  const map = {};
  for (const [, entries] of Object.entries(EDU_DEPT2_CUSTOMER_LIST)) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries) {
      if (e.uin && Array.isArray(e.appIds) && e.appIds.length > 0) {
        map[String(e.uin)] = e.appIds.map(String);
      }
    }
  }
  return map;
})();

/**
 * AppID → UIN 反向索引（启动时构建，O(1) 查找）
 */
const APPID_TO_UINS = (() => {
  const map = {};
  for (const [uin, appIds] of Object.entries(UIN_TO_APPIDS)) {
    for (const appId of appIds) {
      if (!map[appId]) map[appId] = [];
      if (!map[appId].includes(uin)) map[appId].push(uin);
    }
  }
  return map;
})();

/**
 * 获取所有已知的 AppID（去重），用于 insight API 的 appId 服务端过滤
 * @returns {number[]}
 */
function getEduDept2AppIds() {
  return [...new Set(Object.keys(APPID_TO_UINS))].map(Number);
}

/**
 * 通过 AppID 查找对应的 UIN 列表
 * @param {string|number} appId
 * @returns {string[]}
 */
function getUinsByAppId(appId) {
  return APPID_TO_UINS[String(appId)] || [];
}

/**
 * 通过 UIN 查找对应的 AppID 列表
 * @param {string|number} uin
 * @returns {string[]}
 */
function getAppIdsByUin(uin) {
  return UIN_TO_APPIDS[String(uin)] || [];
}

/**
 * 判断客户名是否属于教育行业二部白名单（模糊匹配：子串包含）
 * @param {string} name - mapInsightItem 输出的客户名
 * @returns {boolean}
 */
function isEduDept2Customer(name) {
  if (!name) return false;
  for (const wn of EDU_DEPT2_CUSTOMER_NAMES) {
    if (name.includes(wn) || wn.includes(name)) return true;
  }
  return false;
}

function getEduDept2Uins() {
  return EDU_DEPT2_UINS;
}

/**
 * 把 UIN 翻译成公司名；查不到时返回原 UIN（带前缀 UIN# 便于前端识别为未映射）
 * @param {string|number} uin
 * @returns {string} 公司名 或 'UIN#<uin>'
 */
function getCustomerName(uin) {
  if (!uin) return '未知客户';
  const key = String(uin);
  return UIN_CUSTOMER_MAP[key] || `UIN#${key}`;
}

/**
 * 清洗客户名：去前后空格，长度上限 64
 */
function normalizeCustomer(name) {
  if (!name) return '未知客户';
  const s = String(name).trim();
  if (s.length === 0) return '未知客户';
  return s.length > 64 ? s.slice(0, 64) : s;
}

/**
 * 基于 seed 生成稳定的伪随机数（保证同一 seed 每次返回相同值）
 */
function pseudoRandom(seed) {
  let h = 2166136261;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * 为一个产品在一个月份生成模拟客户消耗
 * customer 字段从 EDU_DEPT2_UINS 白名单按 seed 抽样，保持与真实数据形态一致
 * （customer 列实际承载的是 UIN；客户友好名稍后由前端或后续映射补充）
 */
function generateMockConsumption(productId, month, { baseTotal = 10000, customerCount = 30 } = {}) {
  const rows = [];
  const weights = [];
  let sum = 0;
  // 抽样数不超过白名单实际长度
  const pool = EDU_DEPT2_UINS;
  const actualCount = Math.min(customerCount, pool.length);

  for (let i = 0; i < actualCount; i++) {
    const r = pseudoRandom(`${productId}:${month}:${i}:w`);
    const w = Math.pow(0.75, i) * (0.6 + r * 0.8);
    weights.push(w);
    sum += w;
  }
  const [y, m] = month.split('-').map(Number);
  const monthFactor =
    1 + Math.sin((y * 12 + m) / 3) * 0.15 + (pseudoRandom(`${productId}:${month}:global`) - 0.5) * 0.1;
  const total = baseTotal * monthFactor;

  // 基于 (productId, month) 决定起始偏移，保证不同月份/产品取到的 UIN 子集略有差异
  const offset = Math.floor(pseudoRandom(`${productId}:${month}:offset`) * pool.length);

  for (let i = 0; i < actualCount; i++) {
    const share = weights[i] / sum;
    const noise = 0.9 + pseudoRandom(`${productId}:${month}:${i}:n`) * 0.2;
    const value = total * share * noise;
    const uin = pool[(offset + i) % pool.length];
    rows.push({
      customer: getCustomerName(uin), // mock 阶段也把 UIN 翻译成公司名，与真实数据展示一致
      value: Math.round(value * 100) / 100,
      uin,
      app_id: null,
      instance_family: null,
      region: null,
      source: 'mock'
    });
  }
  return rows.sort((a, b) => b.value - a.value);
}

// ============ 云霄 OpenAPI 工具 ============

/**
 * 构造云霄请求头（SHA1 签名认证，与 yunxiao-agent rubik API 同款）
 *
 * 签名算法：sha1(`${timestamp}${random}${token}`)
 * Header 字段：random / appkey / timestamp / signature
 *
 * @param {object} env - process.env（需含 YUNXIAO_APPKEY、YUNXIAO_TOKEN）
 */
function yunxiaoHeaders(env) {
  const random = String(Math.floor(Math.random() * 999999) + 1);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sigStr = `${timestamp}${random}${env.YUNXIAO_TOKEN}`;
  const signature = crypto.createHash('sha1').update(sigStr).digest('hex');
  return {
    'Content-Type': 'application/json',
    random,
    appkey: env.YUNXIAO_APPKEY,
    timestamp,
    signature
  };
}

/**
 * 生成云霄要求的时间窗（yyyy-MM-dd HH:mm:ss，整库统一格式）
 * @param {string} month 'YYYY-MM'
 * @returns {{ startTime: string, endTime: string }}
 */
function yunxiaoTimeFmt(month) {
  const [y, m] = month.split('-').map(Number);
  // Date(y, m, 0) 拿到 m 月最后一天（不需要 m-1，因为 day=0 倒推上一天）
  const lastDay = new Date(y, m, 0).getDate();
  return {
    startTime: `${month}-01 00:00:00`,
    endTime: `${month}-${String(lastDay).padStart(2, '0')} 23:59:59`
  };
}

/**
 * 行业过滤参数解析器
 *
 * 决策（用户 2026-05-15 确认）：教育行业二部的客户范围由 UIN 白名单 (edu-dept2-uin-whitelist.json)
 * 唯一界定，**不再使用 industryDept / salesChannelDept 维度过滤**，原因：
 *   1) UIN 白名单已经是该部门客户的精确清单；
 *   2) 云霄侧行业字段值未必正好等于字符串"教育行业二部"，多一层条件多一个故障点；
 *   3) 之前 401 Unauthorized 很可能就是 industryDept 传了云霄不认的值。
 *
 * 仍保留 .env 覆盖能力（YUNXIAO_INDUSTRY_DEPT / YUNXIAO_SALES_CHANNEL_DEPT），
 * 以便后续如需对其他部门复用本工具时按需开启；productMapping 中的部门字段仅作
 * 兼容历史，**默认不再下发**（fallback 改为空数组）。
 */
function yunxiaoIndustryFilter(env, product) {
  const splitCsv = (s) =>
    (s || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  const productCfg = productMapping[product] || {};

  const envIndustry = splitCsv(env.YUNXIAO_INDUSTRY_DEPT);
  const envSales = splitCsv(env.YUNXIAO_SALES_CHANNEL_DEPT);

  // 默认空数组：仅靠 UIN 白名单做客户过滤
  return {
    industryDept: envIndustry.length > 0 ? envIndustry : productCfg.industryDept || [],
    salesChannelDept: envSales.length > 0 ? envSales : productCfg.salesChannelDept || []
  };
}

/**
 * 字段映射工具：从云霄 user-activity 响应单条 item 中安全提取标准化字段
 *
 * 真实响应字段（2026-05-16 实调确认）：
 *   vmCpu            - CPU 核心数（GPU 场景下也是 CPU 核数，但 GPU 需换算为卡数）
 *   count            - 实例数（台数）
 *   appId            - 客户 appId（浮点数，如 1253783055.0）
 *   name             - 客户名称
 *   zoneName         - 可用区名（如"南京三区"）
 *   vmInstanceTypeFamily - 机型族（如"PNV5b"、"GC88"）
 *   productCategory  - 产品类别（"cvm"/"eks"）
 *   relativeCount    - 变化量（正=增加，负=减少）
 *
 * @param {object} it - 单条 data item
 * @param {string} valueKey - 'vmCpu' (通用核心数) | 'count' (实例数)
 * @param {string} productId - 'gpu' | 'cpu'
 */
function mapInsightItem(it, valueKey, productId) {
  if (!it || typeof it !== 'object') return null;

  // appId 在响应中是浮点数（如 1253783055.0），需要转为整数字符串
  const appId = it.appId ? String(Math.round(Number(it.appId))) : '';

  // UIN 解析优先级：
  //   1) 响应自带 uin 字段（目前云霄不返回，预留）
  //   2) 通过 AppID→UIN 反查表查找（客户清单 edu-dept2-customer-list.json）
  //   3) 兜底：appId 作为 uin（旧逻辑，不准确但保持兼容）
  let uin;
  if (it.uin) {
    uin = String(it.uin);
  } else if (appId && APPID_TO_UINS[appId]) {
    // AppID 属于已知白名单客户，取关联的第一个 UIN
    // 注意：同一 AppID 可能关联多个 UIN（同一客户多个子账号），取第一个即可
    uin = APPID_TO_UINS[appId][0];
  } else {
    uin = appId;
  }

  // 客户名优先级：UIN 翻译表（权威） > 云霄返回的 name > UIN 兜底
  let customer;
  if (uin && UIN_CUSTOMER_MAP[uin]) {
    customer = UIN_CUSTOMER_MAP[uin];
  } else {
    const rawName = it.name || it.appName || it.customerName || it.customer || it.tenant || null;
    customer = rawName ? normalizeCustomer(rawName) : uin ? `UIN#${uin}` : appId ? `APP#${appId}` : '未知客户';
  }

  // 数值：vmCpu = 核心数，count = 实例数
  const value = Number(it[valueKey] ?? it.vmCpu ?? it.value ?? it.totalCount ?? it.count ?? 0) || 0;

  return {
    customer,
    value,
    app_id: appId || null,
    uin: uin || null,
    instance_family: it.vmInstanceTypeFamily || it.instanceFamily || it.instance_family || null,
    region: it.zoneName || it.region || null,
    source: 'yunxiao',
    // 额外字段供分析
    relative_count: it.relativeCount || 0,
    product_category: it.productCategory || null,
    instance_count: Number(it.count) || 0,
    // raw_payload 由 collector 决定是否写入
    _raw: it,
    _productId: productId
  };
}

/**
 * 按客户名聚合同一产品同月的多条记录
 *
 * 背景：云霄 API 按 instanceFamily 维度返回数据，同一客户会有多条记录。
 * DB UNIQUE(product, month, customer) 约束要求每客户每月仅一行，
 * 若不聚合则 ON CONFLICT DO UPDATE 会导致只有最后一条值被保留（其余被覆盖）。
 *
 * 聚合规则：
 *   - value: 求和（同一客户多机型的总实例数/总核数）
 *   - instance_count: 求和（GPU 场景）
 *   - app_id / uin: 取第一个非空值
 *   - instance_family: 逗号拼接所有不重复值
 *   - card_model: 逗号拼接所有不重复值（GPU）
 *   - region: 取第一个非空值
 *   - relative_count: 求和
 *   - raw_payload: 存为 JSON 数组（包含所有原始记录）
 *
 * @param {Array<object>} rows - mapInsightItem 后的标准化行
 * @returns {Array<object>} 聚合后每客户一行
 */
function aggregateByCustomer(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.customer;
    if (!map.has(key)) {
      // 初始化时将累加字段清零，避免首行被 spread + += 双重计算
      map.set(key, {
        ...r,
        value: 0,
        instance_count: 0,
        relative_count: 0,
        instance_families: [],
        card_models: [],
        raw_payloads: []
      });
    }
    const acc = map.get(key);
    acc.value += r.value;
    acc.instance_count = (acc.instance_count || 0) + (r.instance_count || 0);
    acc.relative_count = (acc.relative_count || 0) + (r.relative_count || 0);
    if (!acc.app_id && r.app_id) acc.app_id = r.app_id;
    if (!acc.uin && r.uin) acc.uin = r.uin;
    if (!acc.region && r.region) acc.region = r.region;
    if (r.instance_family && !acc.instance_families.includes(r.instance_family)) {
      acc.instance_families.push(r.instance_family);
    }
    if (r.card_model && !acc.card_models.includes(r.card_model)) {
      acc.card_models.push(r.card_model);
    }
    if (r._raw) acc.raw_payloads.push(r._raw);
  }

  return [...map.values()].map((acc) => {
    const result = { ...acc };
    result.instance_family = acc.instance_families.join(',') || acc.instance_family;
    result.card_model = acc.card_models.join(',') || acc.card_model || null;
    // raw_payloads 存入 _raw 供 collector 序列化
    result._raw = acc.raw_payloads.length > 0 ? acc.raw_payloads : acc._raw;
    delete result.instance_families;
    delete result.card_models;
    delete result.raw_payloads;
    return result;
  });
}

// ============ 客户黑名单过滤 ============
// 与 yunxiao-agent 保持一致的黑名单机制，所有产品线共用

/**
 * 黑名单 AppID 集合
 */
const BLACKLIST_APP_IDS = new Set(customerBlacklist.filteredAppIds || []);

/**
 * 黑名单客户名关键词
 */
const BLACKLIST_NAME_KEYWORDS = customerBlacklist.filteredNameKeywords || [];

/**
 * 判断客户是否在黑名单中（所有产品线统一使用）
 *
 * 检查规则：
 *   1. AppID 精确匹配黑名单
 *   2. 客户名包含黑名单关键词
 *
 * @param {string} [name] - 客户名称
 * @param {string} [appId] - 客户 AppID
 * @returns {boolean} true = 在黑名单中，应被过滤掉
 */
function isBlacklistedCustomer(name, appId) {
  if (appId && BLACKLIST_APP_IDS.has(String(appId))) return true;
  if (!name) return false;
  return BLACKLIST_NAME_KEYWORDS.some((kw) => name.includes(kw));
}

module.exports = {
  normalizeCustomer,
  generateMockConsumption,
  pseudoRandom,
  yunxiaoHeaders,
  yunxiaoTimeFmt,
  yunxiaoIndustryFilter,
  mapInsightItem,
  aggregateByCustomer,
  productMapping,
  getEduDept2Uins,
  getEduDept2CustomerNames: () => EDU_DEPT2_CUSTOMER_NAMES,
  isEduDept2Customer,
  getCustomerName,
  // AppID/UIN 双向查找
  getEduDept2AppIds,
  getUinsByAppId,
  getAppIdsByUin,
  // GPU 卡型/机型查询
  getGpuCatalog,
  gpuCardModelOf,
  gpuCardCountOf,
  deriveGpuInstanceFamilies,
  // 客户黑名单
  isBlacklistedCustomer,
  BLACKLIST_APP_IDS,
  BLACKLIST_NAME_KEYWORDS
};
