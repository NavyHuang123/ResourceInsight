/**
 * 前端 GPU 卡型查询工具
 *
 * 数据源：`server/config/gpu-instance-catalog.json`（卡型 → 机型规格 → 卡数 三层）。
 * Vite 内置支持 JSON import，前端直接共用一份权威 catalog，避免与后端漂移。
 *
 * 用法：
 *   import { gpuCardModelOf, gpuCardCountOf } from '@/composables/gpuCatalog';
 *   gpuCardModelOf('GN10X.20XLARGE320') // → 'V100-32G'
 *   gpuCardModelOf('GN7.5XLARGE80')     // → 'T4-16G'
 *
 * 说明：
 *   - 查询接受完整 instanceType（推荐）或机型族 family（如 'GN10X'）；
 *   - 同一机型族跨多个卡型时（如 'GN7' 同时属于 T4-16G），按 catalog 第一份命中返回；
 *   - 未知类型返回 null，调用方自行 fallback 到原始 family 显示。
 */
// 注意：不能直接 import '../../../server/config/...'，Vite 默认 fs.allow 限制
// 仅允许访问 client/ 根内文件。client/src/data/ 下放只读副本，与服务端权威源
// `server/config/gpu-instance-catalog.json` 保持一致（CI 校验，详见
// server/adapters/gpu-catalog.test.js 的同步检查）。
import catalog from '../data/gpu-instance-catalog.json';

// instanceType → cardModel
const TYPE_INDEX = new Map();
// instanceFamily → cardModel（family 是 instanceType 的 '.' 前缀）
const FAMILY_INDEX = new Map();

for (const card of catalog.cards || []) {
  const cardModel = card.cardModel;
  for (const spec of card.specs || []) {
    if (!spec?.instanceType) continue;
    const it = String(spec.instanceType);
    if (!TYPE_INDEX.has(it)) TYPE_INDEX.set(it, cardModel);
    const dot = it.indexOf('.');
    if (dot > 0) {
      const fam = it.slice(0, dot);
      // 同 family 跨多卡型时保留第一次命中（如 GN7 → T4-16G 优先）
      if (!FAMILY_INDEX.has(fam)) FAMILY_INDEX.set(fam, cardModel);
    }
  }
}

/**
 * 由 instanceType / instanceFamily 查 GPU 卡型。
 * 优先精确匹配 instanceType；若传入的是 family 则降级匹配 family。
 */
export function gpuCardModelOf(input) {
  if (!input) return null;
  const key = String(input);
  if (TYPE_INDEX.has(key)) return TYPE_INDEX.get(key);
  // 传入完整 type 但未命中：尝试退化到 family
  const dot = key.indexOf('.');
  if (dot > 0) {
    const fam = key.slice(0, dot);
    if (FAMILY_INDEX.has(fam)) return FAMILY_INDEX.get(fam);
  } else if (FAMILY_INDEX.has(key)) {
    // 直接传 family
    return FAMILY_INDEX.get(key);
  }
  return null;
}

/** 由 instanceType 查每台机器卡数；未知/缺失返回 null */
export function gpuCardCountOf(instanceType) {
  if (!instanceType) return null;
  const key = String(instanceType);
  for (const card of catalog.cards || []) {
    for (const spec of card.specs || []) {
      if (spec.instanceType === key) return spec.cardCount ?? null;
    }
  }
  return null;
}

export function getGpuCatalog() {
  return catalog;
}
