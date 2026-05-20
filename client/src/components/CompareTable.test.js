// 任务 3.6.3：CompareTable.vue 单元测试
// describe / it / expect 由 vitest globals 自动注入
import { mount } from '@vue/test-utils';
import CompareTable from './CompareTable.vue';

/* 构造测试数据 */
function makeData(rows = 3) {
  const months = ['2026-02', '2026-03', '2026-04'];
  const matrix = [];
  for (let i = 0; i < rows; i++) {
    matrix.push({
      customer: `客户${String.fromCharCode(65 + i)}`,
      values: [100 * (rows - i) + 50, 100 * (rows - i), 100 * (rows - i) + 80]
    });
  }
  return { months, matrix };
}

describe('CompareTable', () => {
  it('正常渲染表格行', () => {
    const data = makeData(3);
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });
    // 应有 3 行数据行
    const rows = wrapper.findAll('tbody tr');
    expect(rows.length).toBe(3);
  });

  it('空数据时显示 "暂无数据"', () => {
    const wrapper = mount(CompareTable, {
      props: { data: { months: [], matrix: [] }, loading: false }
    });
    expect(wrapper.text()).toContain('暂无数据');
  });

  it('loading 状态显示骨架屏', () => {
    const wrapper = mount(CompareTable, {
      props: { data: null, loading: true }
    });
    expect(wrapper.find('.skeleton').exists()).toBe(true);
  });

  it('搜索过滤客户名', async () => {
    const data = makeData(5);
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });

    // 初始 5 行
    expect(wrapper.findAll('tbody tr').length).toBe(5);

    // 输入搜索关键词
    const input = wrapper.find('.search-input');
    await input.setValue('客户A');
    // 应只有 1 行匹配
    const filteredRows = wrapper.findAll('tbody tr');
    expect(filteredRows.length).toBe(1);
    expect(filteredRows[0].text()).toContain('客户A');
  });

  it('搜索无结果时显示提示', async () => {
    const data = makeData(3);
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });
    const input = wrapper.find('.search-input');
    await input.setValue('不存在的客户');
    expect(wrapper.text()).toContain('没有匹配');
  });

  it('点击客户名触发 select-customer 事件', async () => {
    const data = makeData(3);
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });
    // 找到第一行的客户名链接
    const nameCell = wrapper.find('.col-name.link');
    await nameCell.trigger('click');
    // 应发出 select-customer 事件，payload 为客户名
    expect(wrapper.emitted('select-customer')).toBeTruthy();
    expect(wrapper.emitted('select-customer')[0]).toEqual(['客户A']);
  });

  it('默认 "总量最大" 视角按最后月份降序', () => {
    const data = makeData(3);
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });
    // 默认视角是 volume，按最后月份值降序
    // 客户A values[2]=380, 客户B values[2]=280, 客户C values[2]=180
    const rows = wrapper.findAll('tbody tr');
    expect(rows[0].text()).toContain('客户A');
    expect(rows[1].text()).toContain('客户B');
    expect(rows[2].text()).toContain('客户C');
  });

  it('切换到 "增长最快" 视角改变排序', async () => {
    const data = {
      months: ['2026-03', '2026-04'],
      matrix: [
        { customer: '稳定客户', values: [100, 100] }, // 增长 0%
        { customer: '猛增客户', values: [10, 100] }, // 增长 900%
        { customer: '下跌客户', values: [100, 50] } // 下跌 -50%
      ]
    };
    const wrapper = mount(CompareTable, {
      props: { data, loading: false }
    });

    // 点击 "增长最快" tab
    const tabs = wrapper.findAll('.tab');
    const growthTab = tabs.find((t) => t.text().includes('增长最快'));
    expect(growthTab).toBeTruthy();
    await growthTab.trigger('click');

    // 排序后第一行应为 "猛增客户"
    const rows = wrapper.findAll('tbody tr');
    expect(rows[0].text()).toContain('猛增客户');
    // 最后一行为 "下跌客户"
    expect(rows[rows.length - 1].text()).toContain('下跌客户');
  });

  it('data 为 null 显示 "暂无数据"', () => {
    const wrapper = mount(CompareTable, {
      props: { data: null, loading: false }
    });
    expect(wrapper.text()).toContain('暂无数据');
  });
});
