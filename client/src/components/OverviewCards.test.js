// 任务 3.6.2：OverviewCards.vue 单元测试
// describe / it / expect 由 vitest globals 自动注入
import { mount } from '@vue/test-utils';
import OverviewCards from './OverviewCards.vue';
import StatCard from './StatCard.vue';

describe('OverviewCards', () => {
  it('正常数据渲染 5 张卡片', () => {
    const overview = {
      total: 123456.78,
      mom: 12.34,
      yoy: -5.67,
      customers: 42,
      topShare: 78.9,
      unit: '核时'
    };
    const wrapper = mount(OverviewCards, {
      props: { overview, loading: false }
    });
    const cards = wrapper.findAllComponents(StatCard);
    expect(cards).toHaveLength(5);

    // 总量卡片
    expect(cards[0].props('label')).toBe('当月总消耗');
    // 验证值不为 '-'（有数据时应有格式化数值）
    expect(cards[0].props('value')).not.toBe('-');

    // 环比卡片 — 正值带 +
    expect(cards[1].props('label')).toBe('环比');
    expect(cards[1].props('value')).toContain('+');
    expect(cards[1].props('value')).toContain('12.34');

    // 同比卡片 — 负值
    expect(cards[2].props('label')).toBe('同比');
    expect(cards[2].props('value')).toContain('-5.67');

    // 客户数
    expect(cards[3].props('value')).toBe(42);

    // TOP10 占比
    expect(cards[4].props('value')).toBe('78.9');
  });

  it('YoY 缺失（null）显示 "-"', () => {
    const overview = {
      total: 100,
      mom: 0,
      yoy: null,
      customers: 10,
      topShare: 50,
      unit: '核时'
    };
    const wrapper = mount(OverviewCards, {
      props: { overview, loading: false }
    });
    const cards = wrapper.findAllComponents(StatCard);
    // 同比卡片 value 应为 '-'
    expect(cards[2].props('value')).toBe('-');
  });

  it('overview 为 null 时显示 "-" 占位', () => {
    const wrapper = mount(OverviewCards, {
      props: { overview: null, loading: false }
    });
    const cards = wrapper.findAllComponents(StatCard);
    expect(cards).toHaveLength(5);
    // 所有数值类卡片应显示 '-'
    expect(cards[0].props('value')).toBe('-'); // total
    expect(cards[1].props('value')).toBe('-'); // mom
    expect(cards[2].props('value')).toBe('-'); // yoy
    expect(cards[3].props('value')).toBe('-'); // customers (null?.customers → undefined → '-')
    expect(cards[4].props('value')).toBe('-'); // topShare
  });

  it('loading 状态透传到 StatCard', () => {
    const wrapper = mount(OverviewCards, {
      props: { overview: null, loading: true }
    });
    const cards = wrapper.findAllComponents(StatCard);
    cards.forEach((card) => {
      expect(card.props('loading')).toBe(true);
    });
  });

  it('环比/同比主题色：正数 green/teal、负数 orange', () => {
    const wrapper = mount(OverviewCards, {
      props: {
        overview: { total: 1, mom: 5, yoy: -3, customers: 1, topShare: 50 },
        loading: false
      }
    });
    const cards = wrapper.findAllComponents(StatCard);
    // 环比 mom=5 → green 主题
    expect(cards[1].props('theme')).toBe('green');
    // 同比 yoy=-3 → orange 主题
    expect(cards[2].props('theme')).toBe('orange');
  });

  it('mom/yoy 为 0 时显示 green/teal 主题', () => {
    const wrapper = mount(OverviewCards, {
      props: {
        overview: { total: 1, mom: 0, yoy: 0, customers: 1, topShare: 50 },
        loading: false
      }
    });
    const cards = wrapper.findAllComponents(StatCard);
    expect(cards[1].props('theme')).toBe('green');
    expect(cards[2].props('theme')).toBe('teal');
  });
});
