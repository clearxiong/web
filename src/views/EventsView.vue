<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import PaginationBar from '../components/PaginationBar.vue'
import EmptyState from '../components/EmptyState.vue'
import Modal from '../components/Modal.vue'
import BarChart from '../components/charts/BarChart.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'
import { downloadFile, formatDate, toCsv } from '../utils/format'

const route = useRoute()
const toast = useToast()
const { EVENT_LEVELS } = api.meta

const DAY = 24 * 3600 * 1000
const pad2 = (n) => String(n).padStart(2, '0')

const unitOptions = [
  { value: 'day', label: '按天' },
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' }
]
const unitText = { day: '天', month: '月', year: '年' }
const unitLimit = {
  day: { size: 31, hint: '按天统计最多查询 31 天' },
  month: { size: 12, hint: '按月统计最多查询 12 个月' },
  year: { size: 3, hint: '按年统计最多查询 3 年' }
}

const filters = reactive({
  keyword: '',
  channel_id: '',
  event_level: ''
})

const unit = ref('month')
const startAt = ref('')
const endAt = ref('')
const applied = reactive({ unit: 'month', start: '', end: '' })

const events = ref([])
const loading = ref(false)
const exporting = ref(false)
const page = ref(1)
const pageSize = 10
const selected = ref(null)

const levelTone = { 1: 'muted', 2: 'warn', 3: 'danger' }

function inputValue(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function defaultRange(u) {
  const now = new Date()
  if (u === 'month') {
    return [inputValue(new Date(now.getFullYear(), now.getMonth() - 11, 1)), inputValue(now)]
  }
  if (u === 'year') {
    return [inputValue(new Date(now.getFullYear() - 2, 0, 1)), inputValue(now)]
  }
  return [inputValue(new Date(now.getTime() - 29 * DAY)), inputValue(now)]
}

function setDefaultRange() {
  const [s, e] = defaultRange(unit.value)
  startAt.value = s
  endAt.value = e
}

function startMs(value) {
  return new Date(`${value}T00:00:00`).getTime()
}

function endMs(value) {
  return new Date(`${value}T23:59:59`).getTime()
}

function withinLimit() {
  const s = startMs(startAt.value)
  const e = endMs(endAt.value)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s > e) {
    toast.warn('请选择有效的时间范围')
    return false
  }
  const limit = unitLimit[unit.value]
  if (unit.value === 'year') {
    const years = new Date(e).getFullYear() - new Date(s).getFullYear() + 1
    if (years > limit.size) {
      toast.warn(limit.hint)
      return false
    }
    return true
  }
  if (unit.value === 'month') {
    const a = new Date(s)
    const b = new Date(e)
    const months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + 1
    if (months > limit.size) {
      toast.warn(limit.hint)
      return false
    }
    return true
  }
  if ((e - s) / DAY > limit.size) {
    toast.warn(limit.hint)
    return false
  }
  return true
}

async function search() {
  if (!startAt.value || !endAt.value) setDefaultRange()
  if (!withinLimit()) return
  applied.unit = unit.value
  applied.start = startAt.value
  applied.end = endAt.value
  loading.value = true
  try {
    const res = await api.getEvents({
      page: 1,
      page_size: 5000,
      keyword: filters.keyword.trim(),
      channel_id: filters.channel_id,
      event_type: 'SURGE_TRIGGER',
      event_level: filters.event_level,
      start: new Date(startMs(applied.start)).toISOString(),
      end: new Date(endMs(applied.end)).toISOString()
    })
    events.value = res.items
    page.value = 1
  } finally {
    loading.value = false
  }
}

function onUnitChange() {
  setDefaultRange()
  search()
}

function onReset() {
  Object.keys(filters).forEach((k) => (filters[k] = ''))
  unit.value = 'month'
  setDefaultRange()
  search()
}

function setPage(p) {
  page.value = p
}

function bucketKey(ms, u) {
  const d = new Date(ms)
  if (u === 'year') return String(d.getFullYear())
  if (u === 'month') return formatDate(d).slice(0, 7)
  return formatDate(d)
}

const buckets = computed(() => {
  const u = applied.unit
  const s = startMs(applied.start)
  const e = endMs(applied.end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s > e) return []
  const out = []
  if (u === 'day') {
    const from = new Date(s)
    from.setHours(0, 0, 0, 0)
    for (let t = from.getTime(); t <= e; t += DAY) {
      const d = new Date(t)
      out.push({
        key: bucketKey(t, u),
        label: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
      })
    }
  } else if (u === 'month') {
    const from = new Date(s)
    const cur = new Date(from.getFullYear(), from.getMonth(), 1)
    while (cur.getTime() <= e) {
      out.push({
        key: `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}`,
        label: `${cur.getMonth() + 1}月`
      })
      cur.setMonth(cur.getMonth() + 1)
    }
  } else {
    const first = new Date(s).getFullYear()
    const last = new Date(e).getFullYear()
    for (let y = first; y <= last; y++) {
      out.push({ key: String(y), label: `${y}年` })
    }
  }
  return out
})

const trend = computed(() => {
  const list = buckets.value
  if (!list.length) return []
  const index = new Map(list.map((b, i) => [b.key, i]))
  const counts = new Array(list.length).fill(0)
  for (const ev of events.value) {
    const i = index.get(bucketKey(ev.timestamp_ms, applied.unit))
    if (i != null) counts[i] += 1
  }
  return list.map((b, i) => ({ label: b.label, value: counts[i] }))
})

const trendPeak = computed(() => Math.max(0, ...trend.value.map((d) => d.value)))
const trendCaption = computed(
  () =>
    `按${unitText[applied.unit]}统计 · ${applied.start} ~ ${applied.end}`
)

const total = computed(() => events.value.length)
const highCount = computed(() => events.value.filter((ev) => ev.event_level >= 2).length)
const pageCount = computed(() => Math.max(1, Math.ceil(events.value.length / pageSize)))
const rows = computed(() =>
  events.value.slice((page.value - 1) * pageSize, page.value * pageSize)
)

async function exportCsv() {
  if (!events.value.length) {
    toast.warn('当前没有可导出的事件')
    return
  }
  exporting.value = true
  try {
    const csv = toCsv(events.value, [
      { key: 'event_id_text', label: '事件ID' },
      { key: 'time_text', label: '设备时间' },
      { key: 'boot_id', label: 'Boot ID' },
      { key: 'event_counter', label: '浪涌序号' },
      { key: 'module_id', label: '模块' },
      { key: 'channel_label', label: '通道' },
      { key: 'type_label', label: '事件类型' },
      { key: 'level_label', label: '事件等级' },
      { key: 'acknowledged', label: '已确认' },
      { key: 'uploaded', label: '已上报' },
      { key: 'event_flags', label: '事件标志' }
    ])
    downloadFile(
      `surge-events-${formatDate(new Date())}.csv`,
      csv,
      'text/csv;charset=utf-8'
    )
    toast.success(`已导出 ${events.value.length} 条事件记录`)
  } finally {
    exporting.value = false
  }
}

function openDetail(ev) {
  selected.value = ev
}

function applyRouteChannel() {
  const id = route.query.channel_id
  filters.channel_id = id ? String(id) : ''
}

watch(
  () => route.query.channel_id,
  () => {
    applyRouteChannel()
    search()
  }
)

onMounted(() => {
  applyRouteChannel()
  setDefaultRange()
  search()
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">事件记录</h1>
      <button class="btn" :disabled="exporting" @click="exportCsv">
        <AppIcon name="download" :size="15" />
        {{ exporting ? '导出中…' : '导出 CSV' }}
      </button>
    </div>

    <div class="overview">
      <div class="ov-item">
        <span class="ov-icon"><AppIcon name="events" :size="22" /></span>
        <div class="ov-text">
          <span class="ov-num">{{ total }}</span>
          <span class="ov-label">雷击事件（条）</span>
        </div>
      </div>
      <div class="ov-item danger">
        <span class="ov-icon"><AppIcon name="alert" :size="22" /></span>
        <div class="ov-text">
          <span class="ov-num">{{ highCount }}</span>
          <span class="ov-label">其中高等级事件（条）</span>
        </div>
      </div>
    </div>
    <div class="divider"></div>

    <section class="card search-card">
      <div class="search-grid">
        <div class="field grow">
          <label>关键字</label>
          <input
            v-model="filters.keyword"
            class="input"
            placeholder="事件 ID / 通道 / 类型"
            @keyup.enter="search"
          />
        </div>
        <div class="field">
          <label>统计粒度</label>
          <select v-model="unit" class="select" @change="onUnitChange">
            <option v-for="u in unitOptions" :key="u.value" :value="u.value">{{ u.label }}</option>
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
        <div class="field">
          <label>通道</label>
          <select v-model="filters.channel_id" class="select">
            <option value="">全部通道</option>
            <option v-for="i in 16" :key="i" :value="String(i)">CH{{ String(i).padStart(2, '0') }}</option>
          </select>
        </div>
        <div class="field">
          <label>事件等级</label>
          <select v-model="filters.event_level" class="select">
            <option value="">全部等级</option>
            <option v-for="(l, k) in EVENT_LEVELS" :key="k" :value="String(k)">{{ l.label }}</option>
          </select>
        </div>
        <div class="search-actions">
          <button class="btn primary" :disabled="loading" @click="search">
            <AppIcon name="search" :size="15" />查询
          </button>
          <button class="btn ghost" @click="onReset">
            <AppIcon name="refresh" :size="15" />重置
          </button>
        </div>
      </div>
    </section>

    <section class="card trend-card">
      <div class="card-head">
        <h3 class="card-title">事件趋势</h3>
        <span class="peak">峰值 {{ trendPeak }} 次</span>
      </div>
      <div class="card-body">
        <BarChart
          v-if="trend.length"
          :data="trend"
          :height="220"
          color="#1d5fd6"
          unit="次"
          :caption="trendCaption"
        />
        <div v-else class="empty">暂无可统计的时间段</div>
      </div>
    </section>

    <section class="card table-card">
      <div class="card-head">
        <h3 class="card-title">事件明细</h3>
        <span class="muted" style="font-size: 12px">共 {{ total }} 条记录</span>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>事件时间</th>
              <th>事件 ID</th>
              <th>通道</th>
              <th>名称</th>
              <th>模块</th>
              <th>等级</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ev in rows" :key="ev.event_id" class="clickable" @click="openDetail(ev)">
              <td class="mono nowrap">{{ ev.time_text }}</td>
              <td class="mono">{{ ev.event_id_text }}</td>
              <td class="nowrap"><b class="ch">{{ ev.channel_label }}</b></td>
              <td class="nowrap">{{ ev.channel_alias }}</td>
              <td class="nowrap">M{{ ev.module_id }}</td>
              <td>
                <StatusBadge :tone="levelTone[ev.event_level]" :label="`L${ev.event_level}`" plain />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="loading" class="empty">正在查询事件记录…</div>
      <EmptyState
        v-else-if="!rows.length"
        icon="events"
        title="没有符合条件的事件"
        desc="尝试放宽时间范围或清除筛选条件"
      />
      <PaginationBar
        v-else
        :page="page"
        :page-count="pageCount"
        :total="total"
        :page-size="pageSize"
        @update:page="setPage"
      />
    </section>

    <Modal :open="Boolean(selected)" title="事件详情" width="520px" @close="selected = null">
      <div v-if="selected" class="detail">
        <div class="detail-top">
          <div>
            <span class="detail-id mono">#{{ selected.event_id_text }}</span>
            <p class="detail-time mono">{{ selected.time_text }}</p>
          </div>
          <div class="row" style="gap: 6px">
            <StatusBadge :tone="levelTone[selected.event_level]" :label="selected.level_label" />
            <StatusBadge tone="info" :label="selected.type_label" plain />
          </div>
        </div>

        <dl class="detail-grid">
          <div><dt>通道</dt><dd>{{ selected.channel_label }} · 模块 {{ selected.module_id }}</dd></div>
          <div><dt>Boot ID</dt><dd class="mono">{{ selected.boot_id }}</dd></div>
          <div><dt>浪涌序号</dt><dd class="mono">{{ selected.event_counter ?? '—' }}</dd></div>
          <div><dt>模块时钟</dt><dd class="mono">{{ selected.module_tick }}</dd></div>
          <div><dt>时间可信度</dt><dd>{{ { TIME_VALID: 'TIME_VALID 可靠', TIME_ESTIMATED: 'TIME_ESTIMATED 推算', TIME_UNKNOWN: 'TIME_UNKNOWN 未知' }[selected.time_quality] || selected.time_quality }}</dd></div>
          <div><dt>事件标志</dt><dd class="mono">{{ selected.event_flags }}</dd></div>
          <div><dt>持久化</dt><dd><StatusBadge :tone="selected.acknowledged ? 'ok' : 'warn'" :label="selected.acknowledged ? '已确认' : '未确认'" plain /></dd></div>
          <div><dt>上报状态</dt><dd><StatusBadge :tone="selected.uploaded ? 'ok' : 'muted'" :label="selected.uploaded ? '已上报' : '待上报'" plain /></dd></div>
        </dl>

        <p class="detail-note">
          浪涌触发事件表示该通道检测到超过设定阈值的信号，不能据此直接计算 TVS/GDT 吸收能量，
          也不能等同于一次雷击。模块离线、通信异常与队列溢出属于模块级事件，不计入任何通道的浪涌计数。
        </p>
      </div>
      <template #footer>
        <button class="btn" @click="selected = null">关闭</button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.overview {
  display: flex;
  flex-wrap: wrap;
  gap: 28px 56px;
  padding: 4px 4px 18px;
}
.ov-item {
  display: flex;
  align-items: center;
  gap: 14px;
}
.ov-icon {
  width: 44px;
  height: 44px;
  border-radius: var(--r-md);
  display: grid;
  place-items: center;
  flex: none;
  background: var(--brand-soft);
  color: var(--brand);
}
.ov-item.danger .ov-icon {
  background: var(--danger-soft);
  color: var(--danger);
}
.ov-text {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}
.ov-num {
  font-size: 26px;
  font-weight: 700;
  color: var(--brand);
  font-variant-numeric: tabular-nums;
}
.ov-item.danger .ov-num {
  color: var(--danger);
}
.ov-label {
  font-size: 12px;
  color: var(--ink-3);
}
.divider {
  height: 1px;
  background: var(--line);
  margin-bottom: 16px;
}

.search-card {
  padding: 14px 18px;
  margin-bottom: 16px;
}
.search-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
}
.search-grid .field {
  width: 112px;
}
.search-grid .field.w-md {
  width: 150px;
}
.search-grid .field.grow {
  flex: 1 1 190px;
  width: auto;
  min-width: 190px;
  max-width: 420px;
}
.search-actions {
  display: flex;
  gap: 10px;
}

.trend-card {
  margin-bottom: 16px;
}
.peak {
  font-size: 11px;
  color: var(--ink-3);
  background: var(--surface-3);
  border-radius: 4px;
  padding: 4px 10px;
}

.ch {
  color: var(--ink);
  font-weight: 700;
}
.table-card {
  overflow: hidden;
}

.detail-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line);
}
.detail-id {
  font-size: 18px;
  font-weight: 700;
}
.detail-time {
  font-size: 12px;
  color: var(--ink-3);
  margin-top: 2px;
}
.detail-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 18px;
  margin: 4px 0 0;
}
.detail-grid > div {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 0;
  border-bottom: 1px dashed var(--line);
}
.detail-grid dt {
  font-size: 12px;
  color: var(--ink-3);
  flex: none;
}
.detail-grid dd {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  text-align: right;
  color: var(--ink);
}
.detail-note {
  margin-top: 14px;
  padding: 11px 13px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 4px;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-3);
}

@media (max-width: 1100px) {
  .search-grid .field.grow {
    flex: 1 1 240px;
  }
}
@media (max-width: 640px) {
  .search-grid .field,
  .search-grid .field.w-md,
  .search-grid .field.grow {
    flex: 1 1 100%;
    width: 100%;
    max-width: none;
  }
  .search-actions {
    width: 100%;
  }
  .overview {
    gap: 16px 28px;
  }
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
</style>
