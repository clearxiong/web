<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import StatCard from '../components/StatCard.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import LineChart from '../components/charts/LineChart.vue'
import DonutChart from '../components/charts/DonutChart.vue'
import { useDeviceStore } from '../stores/device'
import api from '../mock/api'

const router = useRouter()
const { state, refresh } = useDeviceStore()

const recentEvents = ref([])
const stats = ref(null)
const sysLogs = ref([])
const logLevel = ref('')
const logLoading = ref(false)

const logTabs = [
  { value: '', label: '全部' },
  { value: 'INFO', label: '通知' },
  { value: 'WARN', label: '警告' },
  { value: 'ERROR', label: '错误' }
]
const levelText = { INFO: '通知', WARN: '警告', ERROR: '错误' }

const device = computed(() => state.device)
const channels = computed(() => state.channels)

const health = computed(() => {
  const list = channels.value
  return {
    good: list.filter((c) => c.life_percent >= 90).length,
    attention: list.filter((c) => c.life_percent < 90 && c.life_percent >= 80).length,
    warning: list.filter((c) => c.life_percent < 80).length,
    fail: list.filter((c) => ['FAIL', 'OFFLINE'].includes(c.status)).length,
    unknown: list.filter((c) => c.status === 'UNKNOWN').length
  }
})

const healthTotal = computed(() => Math.max(1, channels.value.length))

const typeColors = {
  浪涌触发: '#1d5fd6',
  寿命告警: '#d97706',
  通信异常: '#7c3aed',
  模块离线: '#dc2626',
  队列溢出: '#64748b'
}

const typeData = computed(() =>
  (stats.value?.type_distribution || []).map((t) => ({
    label: t.label,
    value: t.count,
    color: typeColors[t.label]
  }))
)

const recentEventTotal = computed(() =>
  typeData.value.reduce((sum, t) => sum + t.value, 0)
)

const trendMax = computed(() =>
  Math.max(1, ...(stats.value?.monthly || []).map((d) => d.count))
)

async function loadSyslog() {
  logLoading.value = true
  try {
    const res = await api.getSyslog({ page: 1, page_size: 4, level: logLevel.value })
    sysLogs.value = res.items
  } finally {
    logLoading.value = false
  }
}

function setLogLevel(value) {
  if (logLevel.value === value) return
  logLevel.value = value
  loadSyslog()
}

function goEvents() {
  router.push({ name: 'events' })
}

function goStats() {
  router.push({ name: 'stats' })
}

const levelTone = { 1: 'muted', 2: 'warn', 3: 'danger' }

watch(
  () => device.value?.total_event_count,
  async () => {
    if (!device.value) return
    recentEvents.value = (await api.getEvents({ page: 1, page_size: 5 })).items
  }
)

onMounted(async () => {
  await refresh()
  const [events, statistics] = await Promise.all([
    api.getEvents({ page: 1, page_size: 5 }),
    api.getStatistics()
  ])
  recentEvents.value = events.items
  stats.value = statistics
  loadSyslog()
})
</script>

<template>
  <div class="page">
    <div v-if="state.loading && !device" class="card">
      <div class="empty">正在读取设备状态…</div>
    </div>

    <template v-else>
      <div class="grid cols-4">
        <StatCard
          label="累计浪涌事件"
          :value="device?.total_event_count ?? '—'"
          unit="次"
          icon="bolt"
          accent="var(--brand)"
        />
        <StatCard
          label="在线模块"
          :value="`${device?.online_modules ?? 0}/${device?.total_modules ?? 4}`"
          icon="channels"
          accent="var(--ok)"
        />
        <StatCard
          label="监测通道"
          :value="device?.channel_count ?? 16"
          unit="路"
          icon="shield"
          accent="#0f9d8f"
        />
        <StatCard
          label="当前异常"
          :value="device?.fault_count ?? 0"
          unit="路"
          :tone="(device?.fault_count ?? 0) > 0 ? 'warn' : 'ok'"
          icon="alert"
          :accent="(device?.fault_count ?? 0) > 0 ? 'var(--warn)' : 'var(--ok)'"
        />
      </div>

      <div v-if="stats" class="grid cols-2 chart-row">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">事件趋势</h3>
            <div class="head-tools">
              <span class="peak">峰值 {{ trendMax }} 次</span>
              <button class="btn sm ghost" @click="goEvents">
                查看详情<AppIcon name="chevron" :size="13" />
              </button>
            </div>
          </div>
          <div class="card-body">
            <LineChart
              :data="stats.monthly"
              :height="238"
              color="#1d5fd6"
              unit="次"
              caption="近 12 个月 · 浪涌触发（次）"
            />
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">事件类型分布</h3>
            <button class="btn sm ghost" @click="goStats">
              查看详情<AppIcon name="chevron" :size="13" />
            </button>
          </div>
          <div class="card-body donut-body">
            <DonutChart
              :data="typeData"
              :size="182"
              center-label="近 12 个月事件"
              :center-value="recentEventTotal"
              unit="次"
            />
          </div>
        </section>
      </div>

      <div class="bottom-cards">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">最近事件</h3>
            <button class="btn sm ghost" @click="goEvents">全部事件<AppIcon name="chevron" :size="13" /></button>
          </div>
          <div class="card-body flush">
            <ul v-if="recentEvents.length" class="recent-list">
              <li v-for="ev in recentEvents" :key="ev.event_id">
                <span class="ev-time mono">{{ ev.time_text.slice(5) }}</span>
                <span class="ev-ch">{{ ev.channel_name }}</span>
                <span class="ev-type">{{ ev.type_label }}</span>
                <StatusBadge :tone="levelTone[ev.event_level]" :label="ev.level_label" plain />
              </li>
            </ul>
            <EmptyState v-else icon="events" title="暂无事件记录" desc="发生浪涌触发或状态变化后会在此显示" />
          </div>
        </section>

        <section class="card notice-card">
          <div class="card-head">
            <h3 class="card-title">系统通知</h3>
            <button class="btn sm ghost" @click="router.push({ name: 'diagnostics' })">
              全部通知<AppIcon name="chevron" :size="13" />
            </button>
          </div>
          <div class="card-body flush">
            <div class="log-tabs">
              <button
                v-for="tab in logTabs"
                :key="tab.value"
                class="log-tab"
                :class="{ active: logLevel === tab.value }"
                @click="setLogLevel(tab.value)"
              >
                {{ tab.label }}
              </button>
            </div>
            <ul v-if="sysLogs.length" class="log-list">
              <li v-for="log in sysLogs" :key="log.log_id">
                <span class="log-level" :class="log.level.toLowerCase()">{{ levelText[log.level] || log.level }}</span>
                <span class="log-msg">{{ log.message }}</span>
                <span class="log-time mono">{{ log.time.slice(5) }}</span>
              </li>
            </ul>
            <div v-else class="empty">{{ logLoading ? '正在读取系统通知…' : '暂无系统通知' }}</div>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">健康风险摘要</h3>
            <button class="btn sm ghost" @click="router.push({ name: 'channels' })">
              查看详情<AppIcon name="chevron" :size="13" />
            </button>
          </div>
          <div class="card-body">
            <div class="health-bar">
              <span class="hb good" :style="{ width: (health.good / healthTotal) * 100 + '%' }"></span>
              <span class="hb attention" :style="{ width: (health.attention / healthTotal) * 100 + '%' }"></span>
              <span class="hb warning" :style="{ width: (health.warning / healthTotal) * 100 + '%' }"></span>
            </div>
            <div class="health-stats">
              <div>
                <b class="ok">{{ health.good }}</b>
                <span>寿命充足</span>
              </div>
              <div>
                <b class="warn">{{ health.attention }}</b>
                <span>建议巡检</span>
              </div>
              <div>
                <b class="danger">{{ health.warning }}</b>
                <span>接近阈值</span>
              </div>
            </div>
            <ul class="risk-list">
              <li v-if="health.warning">
                <i class="dot danger"></i>
                {{ health.warning }} 路通道剩余寿命低于告警阈值，建议安排巡检或更换计划。
              </li>
              <li v-if="health.fail">
                <i class="dot danger"></i>
                {{ health.fail }} 路通道异常或所属模块离线，请检查接线与器件。
              </li>
              <li v-if="health.unknown">
                <i class="dot info"></i>
                {{ health.unknown }} 路通道状态暂不可确认，等待下一次采集。
              </li>
              <li v-if="!health.warning && !health.fail && !health.unknown">
                <i class="dot ok"></i>
                全部通道状态正常，寿命余量充足。
              </li>
            </ul>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.chart-row {
  margin-top: 16px;
}
.chart-row > .card {
  min-width: 0;
}
.peak {
  font-size: 11px;
  color: var(--ink-3);
  background: var(--surface-3);
  border-radius: 4px;
  padding: 4px 10px;
}
.head-tools {
  display: flex;
  align-items: center;
  gap: 10px;
}
.donut-body {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 274px;
}
.bottom-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-top: 20px;
}

/* Module grid */

/* Recent events */
.recent-list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 20px;
  border-bottom: 1px solid var(--line);
  font-size: 12.5px;
}
.recent-list li:last-child {
  border-bottom: none;
}
.ev-time {
  font-size: 11px;
  color: var(--ink-3);
  white-space: nowrap;
}
.ev-ch {
  font-weight: 700;
  color: var(--ink);
  width: 42px;
}
.ev-type {
  flex: 1;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* System notifications */
.notice-card .card-body {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.log-tabs {
  display: flex;
  gap: 2px;
  margin: 14px 20px 4px;
  padding: 3px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 4px;
}
.log-tab {
  flex: 1;
  height: 28px;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-2);
  font-size: 12.5px;
  cursor: pointer;
}
.log-tab:hover {
  color: var(--brand);
}
.log-tab.active {
  background: var(--brand-soft);
  color: var(--brand);
  font-weight: 600;
}
.log-list {
  overflow-y: auto;
  max-height: 236px;
}
.log-list li {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 47px;
  padding: 10px 20px;
  border-bottom: 1px solid var(--line);
  font-size: 12.5px;
}
.log-list li:last-child {
  border-bottom: none;
}
.log-level {
  flex: none;
  width: 34px;
  font-weight: 600;
}
.log-level.info {
  color: var(--ok);
}
.log-level.warn {
  color: var(--warn);
}
.log-level.error {
  color: var(--danger);
}
.log-msg {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-2);
}
.log-time {
  flex: none;
  font-size: 11px;
  color: var(--ink-3);
}

/* Health */
.health-bar {
  display: flex;
  height: 10px;
  border-radius: 100px;
  overflow: hidden;
  background: var(--surface-3);
  gap: 2px;
}
.hb {
  display: block;
  height: 100%;
}
.hb.good {
  background: var(--ok);
}
.hb.attention {
  background: var(--warn);
  opacity: 0.72;
}
.hb.warning {
  background: var(--danger);
}
.health-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 14px;
}
.health-stats div {
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
}
.health-stats b {
  font-size: 22px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.health-stats b.ok {
  color: var(--ok);
}
.health-stats b.warn {
  color: var(--warn);
}
.health-stats b.danger {
  color: var(--danger);
}
.health-stats span {
  font-size: 11px;
  color: var(--ink-3);
}
.risk-list {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.risk-list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-2);
}
.risk-list .dot {
  margin-top: 6px;
}

@media (max-width: 1180px) {
  .bottom-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .bottom-cards > section:last-child {
    grid-column: 1 / -1;
  }
}
@media (max-width: 900px) {
  .bottom-cards {
    grid-template-columns: 1fr;
    margin-top: 16px;
  }
  .bottom-cards > section:last-child {
    grid-column: auto;
  }
}
</style>
