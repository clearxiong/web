<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatCard from '../components/StatCard.vue'
import BarChart from '../components/charts/BarChart.vue'
import DonutChart from '../components/charts/DonutChart.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'
import { formatClock } from '../utils/format'
import {
  PERIOD_UNITS,
  PERIOD_UNIT_TEXT,
  buildPeriodBuckets,
  countByBucket,
  defaultPeriodRange,
  periodEnd,
  periodLimitHint,
  periodStart
} from '../utils/period'

const toast = useToast()
const { EVENT_TYPES } = api.meta

const unit = ref('month')
const startAt = ref('')
const endAt = ref('')
const applied = reactive({ unit: 'month', start: '', end: '' })

const events = ref([])
const snapshot = ref(null)
const loading = ref(false)
const updatedAt = ref(null)

const typeColors = {
  SURGE_TRIGGER: '#1d5fd6',
  LIFE_LOW: '#d97706',
  COMM_ERROR: '#7c3aed',
  MODULE_OFFLINE: '#dc2626',
  QUEUE_OVERFLOW: '#64748b'
}

const peakLabel = computed(
  () => ({ day: '单日峰值', month: '单月峰值', year: '单年峰值' })[applied.unit]
)

const surges = computed(() => events.value.filter((ev) => ev.event_type === 'SURGE_TRIGGER'))
const surgeCount = computed(() => surges.value.length)
const highCount = computed(() => events.value.filter((ev) => ev.event_level >= 2).length)
const channelCount = computed(
  () => new Set(surges.value.map((ev) => ev.channel_id).filter(Boolean)).size
)

const buckets = computed(() => buildPeriodBuckets(applied.unit, applied.start, applied.end))
const trend = computed(() => countByBucket(surges.value, applied.unit, buckets.value))
const peak = computed(() => Math.max(0, ...trend.value.map((d) => d.value)))
const trendCaption = computed(
  () => `按${PERIOD_UNIT_TEXT[applied.unit]}统计 · ${applied.start} ~ ${applied.end}`
)

const typeData = computed(() => {
  const counts = {}
  for (const ev of events.value) counts[ev.event_type] = (counts[ev.event_type] || 0) + 1
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => ({
      label: EVENT_TYPES[key]?.short || key,
      value,
      color: typeColors[key]
    }))
})

const channelData = computed(() => {
  const counts = new Array(16).fill(0)
  for (const ev of surges.value) {
    if (ev.channel_id) counts[ev.channel_id - 1] += 1
  }
  return counts.map((count, i) => ({
    label: `CH${String(i + 1).padStart(2, '0')}`,
    value: count
  }))
})

const moduleData = computed(() => {
  const counts = [0, 0, 0, 0]
  for (const ev of surges.value) {
    if (ev.module_id) counts[ev.module_id - 1] += 1
  }
  return counts.map((count, i) => ({
    module_id: i + 1,
    label: `模块 ${i + 1}`,
    count,
    value: count
  }))
})

function setDefaultRange() {
  const [s, e] = defaultPeriodRange(unit.value)
  startAt.value = s
  endAt.value = e
}

async function load() {
  if (!startAt.value || !endAt.value) setDefaultRange()
  const hint = periodLimitHint(unit.value, startAt.value, endAt.value)
  if (hint) {
    toast.warn(hint)
    return
  }
  applied.unit = unit.value
  applied.start = startAt.value
  applied.end = endAt.value
  loading.value = true
  try {
    const [res, snap] = await Promise.all([
      api.getEvents({
        page: 1,
        page_size: 5000,
        start: new Date(periodStart(applied.start)).toISOString(),
        end: new Date(periodEnd(applied.end)).toISOString()
      }),
      api.getStatistics()
    ])
    events.value = res.items
    snapshot.value = snap
    updatedAt.value = new Date()
  } finally {
    loading.value = false
  }
}

function onUnitChange() {
  setDefaultRange()
  load()
}

function onReset() {
  unit.value = 'month'
  setDefaultRange()
  load()
}

onMounted(() => {
  setDefaultRange()
  load()
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">统计分析</h1>
      <div class="row">
        <span class="updated">统计于 {{ updatedAt ? formatClock(updatedAt) : '—' }}</span>
        <button class="btn" :disabled="loading" @click="load">
          <AppIcon name="refresh" :size="15" :class="{ spin: loading }" />
          {{ loading ? '统计中…' : '刷新统计' }}
        </button>
      </div>
    </div>

    <section class="card filter-bar">
      <div class="filter-row even">
        <div class="field">
          <label>统计粒度</label>
          <select v-model="unit" class="select" @change="onUnitChange">
            <option v-for="u in PERIOD_UNITS" :key="u.value" :value="u.value">{{ u.label }}</option>
          </select>
        </div>
        <div class="field w-md">
          <label>开始时间</label>
          <input v-model="startAt" class="input" type="date" />
        </div>
        <div class="field w-md">
          <label>结束时间</label>
          <input v-model="endAt" class="input" type="date" />
        </div>
        <div class="filter-actions">
          <button class="btn primary" :disabled="loading" @click="load">
            <AppIcon name="search" :size="15" />查询
          </button>
          <button class="btn ghost" @click="onReset">
            <AppIcon name="refresh" :size="15" />重置
          </button>
        </div>
      </div>
    </section>

    <div v-if="!snapshot" class="card"><div class="empty">正在汇总统计数据…</div></div>

    <template v-else>
      <div class="grid cols-4">
        <StatCard label="浪涌次数" :value="surgeCount" unit="次" icon="bolt" accent="var(--brand)" />
        <StatCard
          label="高等级事件"
          :value="highCount"
          unit="次"
          icon="alert"
          accent="var(--warn)"
          :tone="highCount > 0 ? 'warn' : 'ok'"
        />
        <StatCard label="涉及通道" :value="channelCount" unit="路" icon="channels" accent="#0f9d8f" />
        <StatCard :label="peakLabel" :value="peak" unit="次" icon="stats" accent="#7c3aed" />
      </div>

      <div class="grid cols-2 chart-row">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">浪涌趋势</h3>
            <span class="peak">{{ trendCaption }}</span>
          </div>
          <div class="card-body">
            <BarChart :data="trend" :height="238" color="#1d5fd6" unit="次" />
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">事件类型分布</h3>
          </div>
          <div class="card-body donut-body">
            <DonutChart
              :data="typeData"
              :size="182"
              center-label="区间事件"
              :center-value="events.length"
              unit="次"
            />
          </div>
        </section>
      </div>

      <section class="card full-row">
        <div class="card-head">
          <h3 class="card-title">16 路通道浪涌次数</h3>
        </div>
        <div class="card-body">
          <BarChart :data="channelData" :height="240" color="#1d5fd6" unit="次" caption="区间内每路通道的浪涌次数" />
        </div>
      </section>

      <div class="grid cols-2 chart-row">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">模块浪涌对比</h3>
          </div>
          <div class="card-body">
            <BarChart :data="moduleData" :height="196" color="#0f9d8f" unit="次" />
            <ul class="module-legend">
              <li v-for="m in moduleData" :key="m.module_id">
                <span>{{ m.label }}</span>
                <b>{{ m.count }}</b>
              </li>
            </ul>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">健康风险分布</h3>
            <span class="peak">当前</span>
          </div>
          <div class="card-body health-body">
            <div class="health-col">
              <div class="hcol-top"><b class="ok">{{ snapshot.health_summary.good }}</b><span>寿命充足</span></div>
              <div class="progress ok"><span :style="{ width: (snapshot.health_summary.good / 16) * 100 + '%' }"></span></div>
              <p class="hcol-note">≥90%，余量充足</p>
            </div>
            <div class="health-col">
              <div class="hcol-top"><b class="warn">{{ snapshot.health_summary.attention }}</b><span>建议巡检</span></div>
              <div class="progress warn"><span :style="{ width: (snapshot.health_summary.attention / 16) * 100 + '%' }"></span></div>
              <p class="hcol-note">80–90%，安排巡检</p>
            </div>
            <div class="health-col">
              <div class="hcol-top"><b class="danger">{{ snapshot.health_summary.warning }}</b><span>接近阈值</span></div>
              <div class="progress danger"><span :style="{ width: (snapshot.health_summary.warning / 16) * 100 + '%' }"></span></div>
              <p class="hcol-note">&lt;80%，尽快更换</p>
            </div>
          </div>
        </section>
      </div>

      <p class="disclaimer">
        统计以事件日志为事实来源，浪涌与通道数据均按所选区间汇总；健康风险分布是设备当前快照，不随时间区间变化。
        健康分层仅为风险提示，不表示器件损伤百分比。
      </p>
    </template>
  </div>
</template>

<style scoped>
.updated {
  font-size: 12px;
  color: var(--ink-3);
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.chart-row {
  margin-top: 16px;
}
.chart-row > .card {
  min-width: 0;
}
.full-row {
  margin-top: 16px;
}
.peak {
  font-size: 11px;
  color: var(--ink-3);
  background: var(--surface-3);
  border-radius: 4px;
  padding: 4px 10px;
}
.donut-body {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 274px;
}
.module-legend {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 14px;
  margin-top: 12px;
}
.module-legend li {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--ink-3);
  border-bottom: 1px dashed var(--line);
  padding-bottom: 5px;
}
.module-legend b {
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}

.health-body {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.health-col {
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 12px 13px;
  background: var(--surface-2);
  min-width: 0;
}
.hcol-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 9px;
}
.hcol-top b {
  font-size: 24px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.hcol-top b.ok {
  color: var(--ok);
}
.hcol-top b.warn {
  color: var(--warn);
}
.hcol-top b.danger {
  color: var(--danger);
}
.hcol-top span {
  font-size: 12px;
  color: var(--ink-2);
  font-weight: 600;
  white-space: nowrap;
}
.hcol-note {
  margin-top: 8px;
  font-size: 11px;
  color: var(--ink-3);
}
.disclaimer {
  margin-top: 18px;
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.7;
}

@media (max-width: 1024px) {
  .health-body {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .donut-body {
    min-height: 240px;
  }
}
</style>
