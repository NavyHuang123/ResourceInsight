/**
 * GPU 适配器单元测试（任务 T-33 / T-34）
 *
 * T-33: 分页（nextToken）逻辑单测
 * T-34: 错误处理单测（401/400/timeout）
 *
 * Mock 策略：vi.spyOn(axios, 'post')（CJS 下最可靠）
 */

const axios = require('axios');

// Mock CRP 模块：测试环境下 CRP 始终不可用，确保走云霄 OpenAPI 路径
vi.mock('../crp/crpBrowser', () => ({
  getOrCreateBrowser: vi.fn().mockRejectedValue(new Error('test: CRP browser disabled')),
  checkBrowserAvailable: () => ({ available: false, reason: 'test environment' }),
  closeBrowser: vi.fn(),
  getStatus: () => ({ connected: false }),
  crpFetch: vi.fn().mockRejectedValue(new Error('test: CRP browser disabled'))
}));

vi.mock('../crp/crpClient', () => ({
  checkBrowserAvailable: () => ({ available: false, reason: 'test environment' }),
  queryGpuByCustomer: vi.fn().mockResolvedValue(null),
  queryCpuByCustomer: vi.fn().mockResolvedValue(null),
  extractMonthData: vi.fn().mockReturnValue([]),
  checkAvailability: vi.fn().mockResolvedValue({ ok: false })
}));

const gpu = require('./gpu');
const { getEduDept2CustomerNames, isEduDept2Customer } = require('./_common');

/** 获取白名单客户名 */
function getWhitelistCustomerName(index = 0) {
  const names = getEduDept2CustomerNames();
  return names[index % names.length] || '测试客户';
}

/** 构造单条 API 响应 item */
function makeItem(overrides = {}) {
  const name = overrides.name || getWhitelistCustomerName(0);
  return {
    name,
    count: 100,
    vmCpu: 500,
    appId: 1253783055.0,
    zoneName: '广州三区',
    vmInstanceTypeFamily: 'GN10X',
    productCategory: 'cvm',
    relativeCount: 5,
    ...overrides
  };
}

/** 构造成功的 API 响应 */
function makeSuccessResponse(items, nextToken = '') {
  return {
    data: {
      success: true,
      data: {
        data: items,
        nextToken
      }
    }
  };
}

const TEST_ENV = {
  YUNXIAO_API_BASE_URL: 'http://mock-api.test',
  YUNXIAO_APPKEY: 'ak.TEST_KEY',
  YUNXIAO_TOKEN: 'sk.test_token_value'
};

// ============ Mock 模式测试 ============

describe('GPU 适配器 - Mock 模式', () => {
  it('mock=true 时返回 mock 数据', async () => {
    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: true });
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toHaveProperty('customer');
    expect(rows[0]).toHaveProperty('value');
    expect(rows[0].source).toBe('mock');
  });

  it('缺少 YUNXIAO_TOKEN 时回退 mock', async () => {
    const rows = await gpu.fetchConsumption({
      month: '2026-05',
      env: { ...TEST_ENV, YUNXIAO_TOKEN: '' },
      mock: false
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].source).toBe('mock');
  });

  it('缺少 YUNXIAO_APPKEY 时回退 mock', async () => {
    const rows = await gpu.fetchConsumption({
      month: '2026-05',
      env: { ...TEST_ENV, YUNXIAO_APPKEY: '' },
      mock: false
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].source).toBe('mock');
  });
});

// ============ T-33: 分页逻辑测试 ============

describe('GPU 适配器 - 分页（T-33）', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('单页场景：无 nextToken 时只调用一次 API', async () => {
    const customerName = getWhitelistCustomerName(0);
    const items = [makeItem({ name: customerName, count: 200 })];
    postSpy.mockResolvedValueOnce(makeSuccessResponse(items, ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(1);
    const callArgs = postSpy.mock.calls[0];
    expect(callArgs[1].instanceCategory).toBe('GPU');
    expect(callArgs[1].limit).toBe(1000);

    if (isEduDept2Customer(customerName)) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].value).toBe(200);
    }
  });

  it('多页场景：3 页 nextToken 翻页后汇总', async () => {
    const customerName = getWhitelistCustomerName(0);

    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 100 })], 'page2'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 150 })], 'page3'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 50 })], ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(3);
    expect(postSpy.mock.calls[1][1].nextToken).toBe('page2');
    expect(postSpy.mock.calls[2][1].nextToken).toBe('page3');

    if (isEduDept2Customer(customerName)) {
      expect(rows.length).toBe(1);
      expect(rows[0].value).toBe(300);
    }
  });

  it('MAX_PAGES 保护：超过 50 页时停止翻页', async () => {
    const customerName = getWhitelistCustomerName(0);

    for (let i = 0; i < 51; i++) {
      postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 10 })], `page${i + 2}`));
    }

    await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(50);
  });

  it('空数据页面正确处理', async () => {
    postSpy.mockResolvedValueOnce(makeSuccessResponse([], ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(rows).toEqual([]);
  });

  it('混合空页和有数据页', async () => {
    const customerName = getWhitelistCustomerName(0);

    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 100 })], 'page2'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([], 'page3'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 200 })], ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(3);
    if (isEduDept2Customer(customerName)) {
      expect(rows.length).toBe(1);
      expect(rows[0].value).toBe(300);
    }
  });

  it('请求体包含正确的时间窗格式', async () => {
    postSpy.mockResolvedValueOnce(makeSuccessResponse([], ''));

    await gpu.fetchConsumption({ month: '2026-02', env: TEST_ENV, mock: false });

    const body = postSpy.mock.calls[0][1];
    expect(body.startTime).toBe('2026-02-01 00:00:00');
    expect(body.endTime).toBe('2026-02-28 23:59:59');
  });

  it('请求头包含 SHA1 签名认证字段', async () => {
    postSpy.mockResolvedValueOnce(makeSuccessResponse([], ''));

    await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    const config = postSpy.mock.calls[0][2];
    expect(config.headers).toHaveProperty('appkey', 'ak.TEST_KEY');
    expect(config.headers).toHaveProperty('timestamp');
    expect(config.headers).toHaveProperty('random');
    expect(config.headers).toHaveProperty('signature');
    expect(config.headers.signature).toMatch(/^[0-9a-f]{40}$/);
  });
});

// ============ T-34: 错误处理测试 ============

describe('GPU 适配器 - 错误处理（T-34）', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('HTTP 401 Unauthorized 抛出包含状态码的错误', async () => {
    const err401 = new Error('Request failed with status code 401');
    err401.response = { status: 401, data: { code: 'Unauthorized', message: 'Invalid token' } };
    postSpy.mockRejectedValueOnce(err401);

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/401/);
  });

  it('HTTP 400 Bad Request 抛出包含状态码的错误', async () => {
    const err400 = new Error('Request failed with status code 400');
    err400.response = { status: 400, data: { code: 'BadRequest', message: 'Invalid instanceCategory' } };
    postSpy.mockRejectedValueOnce(err400);

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/400/);
  });

  it('网络超时 (ECONNABORTED) 抛出包含 NETWORK 标记的错误', async () => {
    const errTimeout = new Error('timeout of 30000ms exceeded');
    errTimeout.code = 'ECONNABORTED';
    postSpy.mockRejectedValueOnce(errTimeout);

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/NETWORK/);
  });

  it('业务层 success=false 抛出包含业务错误码的错误', async () => {
    postSpy.mockResolvedValueOnce({
      data: { success: false, code: 'AccessDenied', message: '权限不足' }
    });

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(
      /AccessDenied/
    );
  });

  it('业务层 success=false 且无 message 时也抛错', async () => {
    postSpy.mockResolvedValueOnce({
      data: { success: false, code: 'InternalError' }
    });

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(
      /InternalError/
    );
  });

  it('分页中间某页失败时直接抛错（不静默吞掉）', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, count: 100 })], 'page2'));
    const errNetwork = new Error('Network Error');
    postSpy.mockRejectedValueOnce(errNetwork);

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/NETWORK/);
  });

  it('响应数据为 null 时抛业务错误', async () => {
    postSpy.mockResolvedValueOnce({ data: null });

    await expect(gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/BIZ/);
  });
});

// ============ 数据映射与过滤测试 ============

describe('GPU 适配器 - 数据映射与过滤', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('非白名单客户被过滤掉', async () => {
    const whitelistName = getWhitelistCustomerName(0);
    const items = [
      makeItem({ name: whitelistName, count: 100 }),
      makeItem({ name: '完全不相关的外部客户XYZ', count: 500 })
    ];
    postSpy.mockResolvedValueOnce(makeSuccessResponse(items, ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    const hasUnknown = rows.some((r) => r.customer === '完全不相关的外部客户XYZ');
    expect(hasUnknown).toBe(false);
  });

  it('value=0 的记录被过滤掉', async () => {
    const customerName = getWhitelistCustomerName(0);
    const items = [makeItem({ name: customerName, count: 0 })];
    postSpy.mockResolvedValueOnce(makeSuccessResponse(items, ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(rows).toEqual([]);
  });

  it('GPU value = count × gpuPerInstance（卡数推算）', async () => {
    const customerName = getWhitelistCustomerName(0);
    // GN10X: count=42, vmCpu=42*72=3024 → avgCpu=72 → GN10X/72=8卡/台 → 42×8=336卡
    const items = [makeItem({ name: customerName, count: 42, vmCpu: 3024, vmInstanceTypeFamily: 'GN10X' })];
    postSpy.mockResolvedValueOnce(makeSuccessResponse(items, ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    if (rows.length > 0) {
      // 42 台 × 8 卡/台 = 336 GPU 卡
      expect(rows[0].value).toBe(336);
    }
  });

  it('聚合后保留 source=yunxiao', async () => {
    const customerName = getWhitelistCustomerName(0);
    const items = [makeItem({ name: customerName, count: 100 })];
    postSpy.mockResolvedValueOnce(makeSuccessResponse(items, ''));

    const rows = await gpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    if (rows.length > 0) {
      expect(rows[0].source).toBe('yunxiao');
    }
  });
});

// ============ 元数据测试 ============

describe('GPU 适配器 - 元数据', () => {
  it('适配器 id 为 gpu', () => {
    expect(gpu.id).toBe('gpu');
  });

  it('适配器单位为 卡', () => {
    expect(gpu.unit).toBe('卡');
  });

  it('适配器分类为 compute', () => {
    expect(gpu.category).toBe('compute');
  });

  it('适配器有 color 属性', () => {
    expect(gpu.color).toBeTruthy();
  });
});
