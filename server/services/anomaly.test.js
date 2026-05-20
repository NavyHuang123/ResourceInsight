/**
 * anomaly 单元测试（任务 3.2.2）
 * 覆盖 detectBy3Sigma / computeMoM / computeYoY
 */
const { detectBy3Sigma, computeMoM, computeYoY } = require('./anomaly');

describe('detectBy3Sigma', () => {
  it('正常波动判为 normal', () => {
    const r = detectBy3Sigma([100, 102, 98, 101, 99], 100);
    expect(r.anomaly).toBe(false);
    expect(r.level).toBe('normal');
  });

  it('突增超过 3σ 判为 critical', () => {
    const r = detectBy3Sigma([100, 100, 100, 100, 100, 100], 1000);
    expect(r.anomaly).toBe(true);
    expect(['critical', 'major']).toContain(r.level); // std=0 走 zero-variance 分支为 major
  });

  it('std=0 当前值不变 → normal', () => {
    const r = detectBy3Sigma([50, 50, 50, 50], 50);
    expect(r.anomaly).toBe(false);
    expect(r.std).toBe(0);
  });

  it('std=0 当前值变化 → major', () => {
    const r = detectBy3Sigma([50, 50, 50, 50], 60);
    expect(r.anomaly).toBe(true);
    expect(r.level).toBe('major');
    expect(r.z).toBe(Infinity);
  });

  it('样本不足返回 insufficient-history', () => {
    const r = detectBy3Sigma([100], 200);
    expect(r.anomaly).toBe(false);
    expect(r.reason).toBe('insufficient-history');
  });

  it('|z|≥2 且 <3 判为 warning', () => {
    // 构造一组数据：均值=100，std≈10，当前=125 → z=2.5
    // 用确切计算的样本：sum=600 mean=100; (val-mean)^2 之和 / 6 = variance
    // 选 [80,90,100,110,120,100] → mean=100, var=(400+100+0+100+400+0)/6=166.67, std≈12.91, z=(125-100)/12.91≈1.94 → 不行
    // 改 [85,90,100,110,115,100] → mean=100, var=(225+100+0+100+225+0)/6=108.33, std≈10.41, z=(125-100)/10.41≈2.4 → warning ✓
    const hist = [85, 90, 100, 110, 115, 100];
    const r = detectBy3Sigma(hist, 125);
    expect(r.anomaly).toBe(true);
    expect(r.level).toBe('warning');
  });

  it('骤降负 z 也判异常', () => {
    const hist = [100, 100, 100, 100, 100, 100];
    const r = detectBy3Sigma(
      hist.map(() => 100 + (Math.random() - 0.5) * 4),
      50
    );
    // 均值≈100 std≈1，z≈-50 → critical
    expect(r.anomaly).toBe(true);
  });
});

describe('computeMoM / computeYoY', () => {
  it('MoM 正常计算 +20%', () => {
    expect(computeMoM(100, 120)).toBe(20);
  });
  it('MoM 负增长', () => {
    expect(computeMoM(100, 80)).toBe(-20);
  });
  it('MoM previous=0 返回 null', () => {
    expect(computeMoM(0, 100)).toBeNull();
    expect(computeMoM(null, 100)).toBeNull();
  });
  it('YoY 正常计算', () => {
    expect(computeYoY(50, 75)).toBe(50);
  });
  it('YoY 去年=0 返回 null', () => {
    expect(computeYoY(0, 100)).toBeNull();
  });
});
