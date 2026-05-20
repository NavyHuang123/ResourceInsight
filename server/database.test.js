/**
 * database 单元测试（任务 3.3.1）
 *
 * 注意：tests/setup.js 已把 DB_PATH 指向临时目录，
 * 本套件直接复用进程级 db 实例，所有断言基于"自给自足"的写入数据。
 */
const db = require('./database');

describe('upsertMonthlyBatch', () => {
  it('客户名 trim + 长度截断到 64', () => {
    const longName = 'X'.repeat(80);
    db.upsertMonthlyBatch([{ product: 'gpu', month: '2099-01', customer: `  ${longName}  `, value: 10 }]);
    const rows = db.getMonthly('gpu', '2099-01');
    const hit = rows.find((r) => r.customer.startsWith('X'));
    expect(hit).toBeTruthy();
    expect(hit.customer.length).toBe(64);
  });

  it('upsert 幂等：相同 product+month+customer 二次写入更新 value', () => {
    db.upsertMonthlyBatch([{ product: 'gpu', month: '2099-02', customer: '客户A', value: 10 }]);
    db.upsertMonthlyBatch([{ product: 'gpu', month: '2099-02', customer: '客户A', value: 20 }]);
    const rows = db.getMonthly('gpu', '2099-02');
    const hit = rows.find((r) => r.customer === '客户A');
    expect(hit.value).toBe(20);
  });

  it('多产品隔离：gpu 写入不影响 cpu', () => {
    db.upsertMonthlyBatch([{ product: 'gpu', month: '2099-03', customer: 'P1', value: 1 }]);
    db.upsertMonthlyBatch([{ product: 'cpu', month: '2099-03', customer: 'P1', value: 2 }]);
    expect(db.getMonthly('gpu', '2099-03').find((r) => r.customer === 'P1').value).toBe(1);
    expect(db.getMonthly('cpu', '2099-03').find((r) => r.customer === 'P1').value).toBe(2);
  });

  it('批量事务：传 100 条一次写入', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({
      product: 'gpu',
      month: '2099-04',
      customer: `批量${i}`,
      value: i
    }));
    const inserted = db.upsertMonthlyBatch(rows);
    expect(inserted).toBe(100);
    expect(db.getMonthly('gpu', '2099-04').length).toBeGreaterThanOrEqual(100);
  });

  it('空数组 / 缺字段 不写入', () => {
    expect(db.upsertMonthlyBatch([])).toBe(0);
    expect(db.upsertMonthlyBatch([{ product: 'gpu', month: null, customer: 'X', value: 1 }])).toBe(0);
  });

  it('getCustomerHistory 支持 limit', () => {
    for (let i = 1; i <= 6; i++) {
      const m = `2098-${String(i).padStart(2, '0')}`;
      db.upsertMonthlyBatch([{ product: 'gpu', month: m, customer: '历史A', value: i * 10 }]);
    }
    const list = db.getCustomerHistory('gpu', '历史A', '2098-12', 3);
    expect(list.length).toBe(3);
    // 按 month DESC，应是 06/05/04
    expect(list[0].month).toBe('2098-06');
  });
});

describe('logs', () => {
  it('writeLog + listLogs 返回最新优先', () => {
    db.writeLog({ task_type: 'test', level: 'info', message: 'hello-1' });
    db.writeLog({ task_type: 'test', level: 'info', message: 'hello-2' });
    const list = db.listLogs(2);
    expect(list.length).toBe(2);
    expect(list[0].message).toBe('hello-2');
  });
});
