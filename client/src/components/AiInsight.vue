<template>
  <div class="card panel">
    <header class="hd">
      <div class="card-title">
        <span class="ai-badge" :style="{ background: color }">AI</span>
        资源洞察分析
        <span class="muted-tag">Resource Insight</span>
        <span class="time-tag">{{ summary.window }} · 生成于 {{ summary.generatedAt }}</span>
      </div>
      <button class="chip ghost" @click="regenerate" :disabled="loading">
        <span class="reload-ico" :class="{ spin: loading }">↻</span>
        {{ loading ? '分析中…' : '重新分析' }}
      </button>
    </header>

    <!-- 总体结论 -->
    <div class="head-line">
      <span class="head-pill" :class="'tone-' + summary.tone">
        {{ summary.headline }}
      </span>
    </div>

    <!-- 关键发现：分组卡片 -->
    <div class="findings">
      <div v-for="g in summary.groups" :key="g.key" class="finding" :class="'finding-' + g.tone">
        <div class="finding-hd">
          <span class="f-icon">{{ g.icon }}</span>
          <span class="f-title">{{ g.title }}</span>
          <span class="f-count">{{ g.items.length }} 条</span>
        </div>
        <ul class="finding-list">
          <li v-for="(it, idx) in g.items" :key="idx">
            <div class="li-row" @click="onCustomerClick(it.customer)">
              <span class="cust" v-if="it.customer">{{ it.customer }}</span>
              <span class="text" v-html="it.text"></span>
              <span v-if="it.delta" class="delta" :class="'dt-' + g.tone">{{ it.delta }}</span>
            </div>
            <div v-if="it.action" class="li-action">
              <span class="act-tag" :class="'act-tag-' + g.tone">应对策略</span>
              <span class="act-text" v-html="it.action"></span>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <footer class="foot-tip">
      <span class="muted">
        当前为 <strong>静态示例</strong>（mock）。接入云霄后将由 LLM 基于 <code>/beacon/flow/buy-flow/list</code> +
        <code>/beacon/flow/return/list</code> + 月度趋势数据自动生成。
      </span>
    </footer>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';

const props = defineProps({
  product: { type: String, default: 'gpu' },
  color: { type: String, default: '#3b82f6' }
});
const emit = defineEmits(['select-customer']);

const loading = ref(false);

/* ============================================================
 * Mock 总结：按 product 切换
 * 接入后由后端 LLM 调用产生的 JSON 替换
 * ============================================================ */
const MOCK_SUMMARY = {
  gpu: {
    window: '本周（2026-05-11 ~ 05-15）',
    generatedAt: '2026-05-15 11:42',
    tone: 'positive',
    headline: '本周 GPU 资源池净增 +60 台，新开主要由 PNV4/GN10X 集中拉动；存在 1 家客户出现持续退量信号',
    groups: [
      {
        key: 'surge',
        tone: 'positive',
        icon: '↗',
        title: '突然新开（高增长）',
        items: [
          {
            customer: '上海交通大学',
            text: '本周一次性新开 <b>PNV4.20XLARGE320</b> 共 16 台 / 128 卡，集中在上海二区；近 30 天首次出现该规格大额采购。',
            delta: '+128 卡',
            action:
              '联系客户确认是否为 GN10X→PNV4 升配场景，沉淀典型升配路径到 sales playbook，并提前为后续同类客户准备 PNV4 库存。'
          },
          {
            customer: '清华大学深圳国际研究生院',
            text: '本周新开 PNV4 8 台 / 64 卡；连续两周保持 GPU 资源扩张趋势。',
            delta: '+64 卡',
            action: '主动跟进客户后续算力规划，评估是否有进一步扩容空间，重点维系长尾增长客户关系。'
          },
          {
            customer: '北京师范大学',
            text: '北京六区新开 GN10X 8 台 / 64 卡，破冰客户首单达成。',
            delta: '+64 卡',
            action: '破冰客户首单后 7 天内安排 SA 回访，跟踪集群上手情况，争取转化为长期采购。'
          }
        ]
      },
      {
        key: 'churn',
        tone: 'negative',
        icon: '↘',
        title: '持续掉量（退资源）',
        items: [
          {
            customer: '杭州智算谷科技',
            text: '近 7 天连续 2 次退回 GN7 系列，累计退回 <b>3 台 / 24 卡</b>；建议关注客户使用率与续费意向。',
            delta: '−24 卡',
            action:
              '标记为<b>流失风险</b>客户，48 小时内由商务介入了解退回原因；如为机型老旧，推动 GN7→GN10X/PNV4 迁移补贴政策。'
          }
        ]
      },
      {
        key: 'mixed',
        tone: 'neutral',
        icon: '⇄',
        title: '一开一退（规格切换嫌疑）',
        items: [
          {
            customer: '上海交通大学',
            text: '同一客户同周新开 PNV4.20XLARGE320 16 台、退回 GN10X.10XLARGE160 4 台；疑似从 GN10X 升级到 PNV4 的规格替换。',
            delta: '+96 卡 净',
            action: '确认是否为规格切换场景；若是，记录为升配标杆案例，避免误判为退量风险。'
          },
          {
            customer: '中山大学',
            text: '广州七区退回 GN7 2 台，但同期在北京六区新开 CPU SA5（见 CPU 视图）；产品线之间存在转移。',
            action: '排查客户业务方向变化（GPU→CPU），判断是否仍有 GPU 续购可能；与 CPU 视图联动跟踪。'
          }
        ]
      },
      {
        key: 'concentration',
        tone: 'info',
        icon: '⊙',
        title: '可用区集中度',
        items: [
          {
            text: '本周新开 GPU 集中在 <b>广州七区</b>（4 笔，44%）和 <b>上海二区</b>（3 笔，33%），合计占 77%；其他区域采购稀疏。',
            action: '广州七区 / 上海二区容量水位需提前规划，与 SRE 同步未来 2 周供给预测，避免大额订单时缺货。'
          },
          {
            text: 'PNV4 系列占新开机型 50%，GN10X 占 33%；老款 GN7 仅出现于退回事件中，存量替换信号明显。',
            action: '可联合销售启动 GN7→PNV4/GN10X 的迁移补贴政策，加速老款退役与新机型渗透。'
          }
        ]
      }
    ]
  },
  cpu: {
    window: '本周（2026-05-11 ~ 05-15）',
    generatedAt: '2026-05-15 11:42',
    tone: 'positive',
    headline: '本周 CPU 资源池净增 +24 台，SA5 系列占主导；客户结构以教育行业为主',
    groups: [
      {
        key: 'surge',
        tone: 'positive',
        icon: '↗',
        title: '突然新开（高增长）',
        items: [
          {
            customer: '中山大学',
            text: '北京六区新开 <b>SA5.8XLARGE64</b> 12 台 / 768 核，单笔订单核数最大；近 30 天首次出现 8XLARGE 大规格。',
            delta: '+768 核',
            action: '该单为本周最大订单，需 <b>SRE 预审</b>北京六区容量水位与配额；商务跟进确认是否还有后续扩容计划。'
          },
          {
            customer: '华南师范大学',
            text: '广州六区新开 SA5.4XLARGE32 8 台 / 256 核。',
            delta: '+256 核',
            action: '记录为常规增长客户，纳入季度续约名单跟踪。'
          },
          {
            customer: '武汉星海未来教育',
            text: '上海五区新开 SA5.4XLARGE32 4 台 / 128 核。',
            delta: '+128 核',
            action: '新晋客户首批采购，观察其 30 天后续费/扩容动作，必要时安排技术对接。'
          }
        ]
      },
      {
        key: 'churn',
        tone: 'negative',
        icon: '↘',
        title: '持续掉量（退资源）',
        items: [
          {
            customer: '杭州智算谷科技',
            text: '北京七区退回老款 <b>S6.4XLARGE32</b> 5 台 / 160 核；与该客户在 GPU 视图中的退量行为吻合，整体使用收缩信号。',
            delta: '−160 核',
            action:
              '该客户在 <b>GPU/CPU 双产品线</b>均出现退量，判定为<b>高流失风险</b>；商务总监级介入沟通，评估整体续约可能。'
          }
        ]
      },
      {
        key: 'concentration',
        tone: 'info',
        icon: '⊙',
        title: '机型与区域集中度',
        items: [
          {
            text: '<b>SA5</b> 系列占本周 CPU 新开 100%（3 笔），老款 S6 仅出现在退回事件；机型代际更替清晰。',
            action: '可与销售确认是否启动 S6→SA5 的迁移补贴政策，加快老款退役。'
          },
          {
            text: '北京六区单笔 768 核为本周最大订单，建议确认该可用区库存预留是否充足。',
            action: '与 SRE 同步北京六区未来 2 周容量预测，提前预留配额。'
          }
        ]
      }
    ]
  }
};

const summary = computed(() => MOCK_SUMMARY[props.product] || MOCK_SUMMARY.gpu);

function onCustomerClick(name) {
  if (name) emit('select-customer', name);
}

function regenerate() {
  // mock：模拟 LLM 重新分析
  loading.value = true;
  setTimeout(() => {
    loading.value = false;
  }, 900);
}
</script>

<style scoped>
.panel {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
}
.card-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-0);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ai-badge {
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  padding: 2px 6px;
  border-radius: 4px;
  letter-spacing: 0.5px;
  font-family: var(--font-num);
}
.muted-tag {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-3);
  letter-spacing: 0.5px;
}
.time-tag {
  font-size: 11px;
  font-weight: 400;
  color: var(--text-3);
  margin-left: 6px;
  padding-left: 8px;
  border-left: 1px solid var(--border);
}

.chip {
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--text-2);
  background: var(--overlay-2);
  border: 1px solid var(--border);
  cursor: pointer;
  transition: all 0.15s;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.chip:hover {
  background: var(--overlay-3);
}
.chip.ghost {
  background: transparent;
}
.chip[disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
.reload-ico {
  display: inline-block;
  font-size: 13px;
  line-height: 1;
}
.reload-ico.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* 总结一句话 */
.head-line {
  display: flex;
  align-items: center;
}
.head-pill {
  display: inline-block;
  padding: 8px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.6;
  border-left: 3px solid;
}
.head-pill.tone-positive {
  background: rgba(16, 185, 129, 0.08);
  color: var(--text-0);
  border-left-color: #10b981;
}
.head-pill.tone-negative {
  background: rgba(239, 68, 68, 0.08);
  color: var(--text-0);
  border-left-color: #ef4444;
}
.head-pill.tone-neutral {
  background: var(--overlay-1);
  color: var(--text-0);
  border-left-color: var(--text-3);
}

/* 发现分组 */
.findings {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.finding {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--bg-1);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.finding-positive {
  border-left: 3px solid #10b981;
}
.finding-negative {
  border-left: 3px solid #ef4444;
}
.finding-neutral {
  border-left: 3px solid #a78bfa;
}
.finding-info {
  border-left: 3px solid #3b82f6;
}

.finding-hd {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-0);
}
.f-icon {
  font-size: 13px;
}
.finding-positive .f-icon {
  color: #10b981;
}
.finding-negative .f-icon {
  color: #ef4444;
}
.finding-neutral .f-icon {
  color: #a78bfa;
}
.finding-info .f-icon {
  color: #3b82f6;
}
.f-title {
  flex: 1;
}
.f-count {
  font-size: 10px;
  font-weight: 600;
  color: var(--text-3);
  background: var(--overlay-2);
  padding: 1px 6px;
  border-radius: 999px;
  font-family: var(--font-num);
}

.finding-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.finding-list li {
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-1);
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--overlay-1);
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background 0.12s;
}
.finding-list li:hover {
  background: var(--overlay-2);
}
.li-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
  cursor: pointer;
}
.finding-list .cust {
  font-weight: 700;
  color: var(--primary);
  flex-shrink: 0;
}
.finding-list .text {
  flex: 1;
  min-width: 200px;
}
.finding-list .text :deep(b) {
  color: var(--text-0);
  font-weight: 700;
}
.delta {
  font-family: var(--font-num);
  font-weight: 700;
  font-size: 12px;
  white-space: nowrap;
  margin-left: auto;
}
.dt-positive {
  color: #047857;
}
.dt-negative {
  color: #b91c1c;
}
.dt-neutral {
  color: #7c3aed;
}

/* 应对策略：每条洞察的内嵌行动建议 */
.li-action {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
  padding: 4px 0 2px;
  margin-top: 2px;
  border-top: 1px dashed var(--border);
}
.act-tag {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 3px;
  letter-spacing: 0.3px;
  background: var(--overlay-2);
  color: var(--text-2);
  white-space: nowrap;
  margin-top: 2px;
}
.act-tag-positive {
  background: rgba(16, 185, 129, 0.12);
  color: #047857;
}
.act-tag-negative {
  background: rgba(239, 68, 68, 0.12);
  color: #b91c1c;
}
.act-tag-neutral {
  background: rgba(167, 139, 250, 0.15);
  color: #7c3aed;
}
.act-tag-info {
  background: rgba(59, 130, 246, 0.12);
  color: #1d4ed8;
}
.act-text {
  flex: 1;
}
.act-text :deep(b) {
  color: var(--text-0);
  font-weight: 700;
}

.foot-tip {
  padding-top: 6px;
  border-top: 1px solid var(--border);
}
.foot-tip code {
  font-family: var(--font-num);
  font-size: 11px;
  background: var(--overlay-2);
  padding: 1px 5px;
  border-radius: 3px;
  color: var(--text-2);
}
.muted {
  color: var(--text-3);
  font-size: 11px;
}

@media (max-width: 900px) {
  .findings {
    grid-template-columns: 1fr;
  }
}
</style>
