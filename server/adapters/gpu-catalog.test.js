/**
 * GPU 卡型/机型 catalog 与白名单一致性测试
 * 关联：server/config/gpu-instance-catalog.json + yunxiao-product-mapping.json
 */
const path = require('path');
const catalog = require('../config/gpu-instance-catalog.json');
const mapping = require('../config/yunxiao-product-mapping.json');
const { gpuCardModelOf, gpuCardCountOf, getGpuCatalog, deriveGpuInstanceFamilies } = require('./_common');

describe('gpu-instance-catalog.json 结构', () => {
  it('cards 数组非空，每项含 cardModel + specs', () => {
    expect(Array.isArray(catalog.cards)).toBe(true);
    expect(catalog.cards.length).toBeGreaterThan(20);
    for (const c of catalog.cards) {
      expect(typeof c.cardModel).toBe('string');
      expect(c.cardModel.length).toBeGreaterThan(0);
      expect(Array.isArray(c.specs)).toBe(true);
      expect(c.specs.length).toBeGreaterThan(0);
      for (const s of c.specs) {
        expect(typeof s.instanceType).toBe('string');
        expect(s.instanceType.length).toBeGreaterThan(0);
        // cardCount 允许 number | null，不允许 undefined / 字符串
        expect(s.cardCount === null || typeof s.cardCount === 'number').toBe(true);
      }
    }
  });

  it('覆盖用户清单中的核心卡型（28+ 种）', () => {
    const models = catalog.cards.map((c) => c.cardModel);
    const must = [
      '2080Ti-11G',
      '3070-8G',
      '3080-10G',
      '3090-24G',
      '4090-24G',
      '4090D-24G',
      '5090D-32G',
      '5090Dv2-24G',
      'A10-24G',
      'A100-40G',
      'A100-80G',
      'A800-80G',
      'L20-48G',
      'L40-48G',
      'L40S-48G',
      '5880 ada-48G',
      'PRO 5000-48G',
      'PRO 5000-72G',
      'H20-96G',
      'H20-141G',
      'H800-80G',
      'V100-32G',
      'T4-16G',
      '昇腾910B',
      '紫霄C200',
      '紫霄C100',
      '海光BW1000-64G',
      '昆仑芯P800-96G'
    ];
    for (const m of must) expect(models).toContain(m);
  });
});

describe('gpuCardModelOf / gpuCardCountOf 查询', () => {
  it.each([
    ['GN10X.18XLARGE320', 'V100-32G', 8],
    ['GN10Xp.20XLARGE320', 'V100-32G', 8],
    ['PNV4.56XLARGE932', 'A10-24G', 8],
    ['GT4.41XLARGE948', 'A100-40G', 8],
    ['HCCPNV4s.64XLARGE1024', 'A100-80G', 8],
    ['HCCPNV6.96XLARGE2304', 'H20-96G', 8],
    ['HCCPNV6s.96XLARGE2304', 'H20-141G', 8],
    ['PNV5.7XLARGE116', 'L40S-48G', 1],
    ['PNV5b.96XLARGE1536', 'L20-48G', 8],
    ['HCCPNV5.48XLARGE2048', 'H800-80G', 8],
    ['GC88.96XLARGE1536-vr', '5880 ada-48G', 8],
    ['GC50s.192XLARGE2304', 'PRO 5000-72G', 8],
    ['HCCPH1.43XLARGE1942', '昇腾910B', 16],
    ['PTX2.128XLARGE1536', '紫霄C200', 8]
  ])('%s → 卡型 %s, 卡数 %s', (itype, model, count) => {
    expect(gpuCardModelOf(itype)).toBe(model);
    expect(gpuCardCountOf(itype)).toBe(count);
  });

  it('vGPU 切分实例 GN7vw.LARGE16 / 2XLARGE32 卡数为分数', () => {
    expect(gpuCardCountOf('GN7vw.LARGE16')).toBe(0.25);
    expect(gpuCardCountOf('GN7vw.2XLARGE32')).toBe(0.5);
  });

  it('紫霄C100 系列卡数缺失（cardCount=null），但卡型仍可查到', () => {
    expect(gpuCardModelOf('PTX1.7XLARGE116')).toBe('紫霄C100');
    expect(gpuCardCountOf('PTX1.7XLARGE116')).toBeNull();
  });

  it('未知 instanceType 返回 null（不抛错）', () => {
    expect(gpuCardModelOf('NOT-EXIST.xx')).toBeNull();
    expect(gpuCardCountOf('NOT-EXIST.xx')).toBeNull();
    expect(gpuCardModelOf('')).toBeNull();
    expect(gpuCardModelOf(null)).toBeNull();
    expect(gpuCardModelOf(undefined)).toBeNull();
  });
});

describe('instanceFamily 白名单与 catalog 一致性', () => {
  it('mapping.json#gpu.instanceFamily 必须等于由 catalog 派生的集合', () => {
    const derived = deriveGpuInstanceFamilies();
    const declared = [...mapping.gpu.instanceFamily].sort();
    expect(declared).toEqual(derived);
  });

  it('每个 instanceFamily 都有至少 1 个机型规格在 catalog 里', () => {
    const families = new Set(deriveGpuInstanceFamilies());
    for (const fam of mapping.gpu.instanceFamily) {
      expect(families.has(fam)).toBe(true);
    }
  });
});

describe('getGpuCatalog 深拷贝隔离', () => {
  it('外部修改返回值不会污染内部状态', () => {
    const a = getGpuCatalog();
    a.cards.push({ cardModel: 'HACK', specs: [] });
    const b = getGpuCatalog();
    expect(b.cards.find((c) => c.cardModel === 'HACK')).toBeUndefined();
  });
});

describe('catalog 文件路径', () => {
  it('文件落在 server/config 下，便于运营直接维护', () => {
    const p = path.join(__dirname, '..', 'config', 'gpu-instance-catalog.json');
    expect(() => require(p)).not.toThrow();
  });
});
describe('client 副本与 server 权威源一致性', () => {
  // Vite 默认 fs.allow 限制，前端不能直接 import 父级 server/config 的文件，
  // 因此在 client/src/data/ 下保留只读副本。两份必须完全一致，避免漂移。
  it('client/src/data/gpu-instance-catalog.json 与 server/config 同源', () => {
    const fs = require('fs');
    const serverFile = path.join(__dirname, '..', 'config', 'gpu-instance-catalog.json');
    const clientFile = path.join(__dirname, '..', '..', 'client', 'src', 'data', 'gpu-instance-catalog.json');
    expect(fs.existsSync(clientFile)).toBe(true);
    const a = JSON.parse(fs.readFileSync(serverFile, 'utf8'));
    const b = JSON.parse(fs.readFileSync(clientFile, 'utf8'));
    expect(b).toEqual(a);
  });
});
