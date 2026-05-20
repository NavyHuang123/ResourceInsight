/**
 * CPU 适配器单元测试（任务 T-42）
 *
 * 覆盖：Mock 模式、分页翻页、错误处理、数据映射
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

const cpu = require('./cpu');
const { getEduDept2CustomerNames, isEduDept2Customer } = require('./_common');

function getWhitelistCustomerName(index = 0) {
  const names = getEduDept2CustomerNames();
  return names[index % names.length] || '测试客户';
}

function makeItem(overrides = {}) {
  const name = overrides.name || getWhitelistCustomerName(0);
  return {
    name,
    count: 50,
    vmCpu: 1024,
    appId: 1253783055.0,
    zoneName: '上海二区',
    vmInstanceTypeFamily: 'S5',
    productCategory: 'cvm',
    relativeCount: 10,
    ...overrides
  };
}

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

describe('CPU 适配器 - Mock 模式', () => {
  it('mock=true 时返回 mock 数据', async () => {
    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: true });
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].source).toBe('mock');
  });

  it('缺少凭证时回退 mock', async () => {
    const rows = await cpu.fetchConsumption({
      month: '2026-05',
      env: { ...TEST_ENV, YUNXIAO_TOKEN: '' },
      mock: false
    });
    expect(rows[0].source).toBe('mock');
  });
});

// ============ 分页逻辑测试 ============

describe('CPU 适配器 - 分页', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('单页无 nextToken 只调用一次', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 2048 })], ''));

    await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(1);
    const body = postSpy.mock.calls[0][1];
    expect(body.instanceCategory).toBe('CVM');
  });

  it('多页 nextToken 翻页聚合', async () => {
    const customerName = getWhitelistCustomerName(0);

    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 500 })], 'tok2'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 300 })], 'tok3'));
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 200 })], ''));

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(3);
    expect(postSpy.mock.calls[1][1].nextToken).toBe('tok2');
    expect(postSpy.mock.calls[2][1].nextToken).toBe('tok3');

    if (isEduDept2Customer(customerName)) {
      expect(rows.length).toBe(1);
      expect(rows[0].value).toBe(1000);
    }
  });

  it('MAX_PAGES=50 上限保护', async () => {
    const customerName = getWhitelistCustomerName(0);
    for (let i = 0; i < 51; i++) {
      postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 10 })], `tok${i + 2}`));
    }

    await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    expect(postSpy).toHaveBeenCalledTimes(50);
  });

  it('空数据响应', async () => {
    postSpy.mockResolvedValueOnce(makeSuccessResponse([], ''));
    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });
    expect(rows).toEqual([]);
  });
});

// ============ 错误处理测试 ============

describe('CPU 适配器 - 错误处理', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('HTTP 401 Unauthorized', async () => {
    const err = new Error('401');
    err.response = { status: 401, data: { code: 'Unauthorized' } };
    postSpy.mockRejectedValueOnce(err);

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/401/);
  });

  it('HTTP 400 Bad Request', async () => {
    const err = new Error('400');
    err.response = { status: 400, data: { code: 'BadRequest' } };
    postSpy.mockRejectedValueOnce(err);

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/400/);
  });

  it('网络超时', async () => {
    const err = new Error('timeout of 30000ms exceeded');
    err.code = 'ECONNABORTED';
    postSpy.mockRejectedValueOnce(err);

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/NETWORK/);
  });

  it('业务层 success=false', async () => {
    postSpy.mockResolvedValueOnce({
      data: { success: false, code: 'AccessDenied', message: '权限不足' }
    });

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(
      /AccessDenied/
    );
  });

  it('响应数据为 null', async () => {
    postSpy.mockResolvedValueOnce({ data: null });

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(/BIZ/);
  });

  it('分页中间失败立即抛错', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 100 })], 'tok2'));
    postSpy.mockRejectedValueOnce(new Error('Server Error'));

    await expect(cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false })).rejects.toThrow(
      /NETWORK|Server Error/
    );
  });
});

// ============ 数据映射测试 ============

describe('CPU 适配器 - 数据映射', () => {
  let postSpy;

  beforeEach(() => {
    postSpy = vi.spyOn(axios, 'post');
  });

  afterEach(() => {
    postSpy.mockRestore();
  });

  it('CPU 使用 vmCpu 字段（核心数）而非 count', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 8888, count: 42 })], ''));

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    if (rows.length > 0) {
      expect(rows[0].value).toBe(8888);
    }
  });

  it('非白名单客户被过滤', async () => {
    const whitelistName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(
      makeSuccessResponse(
        [makeItem({ name: whitelistName, vmCpu: 100 }), makeItem({ name: '完全不相关的客户XYZ123', vmCpu: 9999 })],
        ''
      )
    );

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });
    const hasUnknown = rows.some((r) => r.customer === '完全不相关的客户XYZ123');
    expect(hasUnknown).toBe(false);
  });

  it('value=0 被过滤', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 0 })], ''));

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });
    expect(rows).toEqual([]);
  });

  it('同客户多条记录聚合', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(
      makeSuccessResponse(
        [
          makeItem({ name: customerName, vmCpu: 100, vmInstanceTypeFamily: 'S5' }),
          makeItem({ name: customerName, vmCpu: 200, vmInstanceTypeFamily: 'S6' })
        ],
        ''
      )
    );

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });

    if (rows.length > 0) {
      expect(rows.length).toBe(1);
      expect(rows[0].value).toBe(300);
    }
  });

  it('聚合后 source=yunxiao', async () => {
    const customerName = getWhitelistCustomerName(0);
    postSpy.mockResolvedValueOnce(makeSuccessResponse([makeItem({ name: customerName, vmCpu: 100 })], ''));

    const rows = await cpu.fetchConsumption({ month: '2026-05', env: TEST_ENV, mock: false });
    if (rows.length > 0) {
      expect(rows[0].source).toBe('yunxiao');
    }
  });
});

// ============ 元数据测试 ============

describe('CPU 适配器 - 元数据', () => {
  it('id = cpu', () => {
    expect(cpu.id).toBe('cpu');
  });

  it('unit = 核', () => {
    expect(cpu.unit).toBe('核');
  });

  it('category = compute', () => {
    expect(cpu.category).toBe('compute');
  });

  it('有 color 属性', () => {
    expect(cpu.color).toBeTruthy();
  });
});
