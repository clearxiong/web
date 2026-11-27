<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ChannelCard from '../components/ChannelCard.vue'
import ChannelDetailDrawer from '../components/ChannelDetailDrawer.vue'
import LifeBar from '../components/LifeBar.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import { useDeviceStore } from '../stores/device'
import api from '../mock/api'
import { formatDateTime, timeAgo } from '../utils/format'

const { state, refresh } = useDeviceStore()

const statusFilter = ref('')
const moduleFilter = ref('')
const keyword = ref('')
const viewMode = ref('table')
const drawerOpen = ref(false)
const activeChannel = ref(null)
const diag = ref(null)

let timer = null

const statusMeta = [
  { key: '', label: '全部' },
  { key: 'NORMAL', label: '正常', tone: 'ok' },
  { key: 'ALARM', label: '告警', tone: 'warn' },
  { key: 'FAIL', label: '通道异常', tone: 'danger' },
  { key: 'OFFLINE', label: '模块离线', tone: 'muted' },
  { key: 'UNKNOWN', label: '未知', tone: 'info' }
]

const toneMap = {
  NORMAL: 'ok',
  ALARM: 'warn',
  FAIL: 'danger',
  OFFLINE: 'muted',
  UNKNOWN: 'info'
}

const channels = computed(() => state.channels)
const lowLifeCount = computed(
  () => channels.value.filter((c) => c.life_percent < c.alarm_threshold).length
)

const counts = computed(() => {
  const base = { '': channels.value.length }
  channels.value.forEach((c) => {
    base[c.status] = (base[c.status] || 0) + 1
  })
  return base
})

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return channels.value.filter((c) => {
    if (statusFilter.value && c.status !== statusFilter.value) return false
    if (moduleFilter.value && c.module_id !== Number(moduleFilter.value)) return false
    if (kw && !`${c.name} ${c.location} ${c.state_label} M${c.module_id} ${c.module_address}`.toLowerCase().includes(kw)) return false
    return true
  })
})

function openChannel(ch) {
  activeChannel.value = ch.channel_id
  drawerOpen.value = true
}

function resetFilters() {
  statusFilter.value = ''
  moduleFilter.value = ''
  keyword.value = ''
}

async function loadDiagnostics() {
  diag.value = await api.getDiagnostics()
}

onMounted(() => {
  refresh()
  loadDiagnostics()
  timer = setInterval(loadDiagnostics, 5000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">设备状态</h1>
      <div class="head-metrics">
        <span class="metric">
          <i class="dot ok"></i>模块在线
          <b>{{ state.device?.online_modules ?? 0 }}/{{ state.device?.total_modules ?? 4 }}</b>
        </span>
        <span class="metric">
          <i class="dot" :class="(state.device?.fault_count ?? 0) > 0 ? 'warn' : 'ok'"></i>异常通道
          <b>{{ state.device?.fault_count ?? 0 }}</b>
        </span>
        <span class="metric">
          <i class="dot" :class="lowLifeCount > 0 ? 'warn' : 'ok'"></i>低于阈值
          <b>{{ lowLifeCount }}</b>
        </span>
      </div>
    </div>

    <section class="card module-card">
      <div class="card-head">
        <h3 class="card-title">避雷模块通信状态</h3>
        <span class="muted" style="font-size: 12px">最近通信自动刷新</span>
      </div>
      <div v-if="diag" class="mod-grid">
        <div v-for="m in diag.modules" :key="m.module_id" class="mod-card">
          <div class="mod-head">
            <span class="mod-id">M{{ m.module_id }}</span>
            <StatusBadge :tone="m.online ? 'ok' : 'muted'" :label="m.online ? '在线' : '离线'" live />
          </div>
          <dl class="mod-fields">
            <div><dt>固件</dt><dd class="mono">{{ m.firmware }}</dd></div>
            <div><dt>重启次数</dt><dd>{{ m.restart_count }}</dd></div>
            <div><dt>最近通信</dt><dd class="mono">{{ formatDateTime(m.last_communication_time) }}</dd></div>
          </dl>
        </div>
      </div>
      <div v-else class="empty">正在读取模块状态…</div>
    </section>

    <section class="card channel-card">
      <div class="card-head">
        <h3 class="card-title">通道通信状态</h3>
        <div class="segmented" role="group" aria-label="视图切换">
          <button :class="{ active: viewMode === 'table' }" @click="viewMode = 'table'">
            <AppIcon name="events" :size="14" />表格
          </button>
          <button :class="{ active: viewMode === 'grid' }" @click="viewMode = 'grid'">
            <AppIcon name="channels" :size="14" />卡片
          </button>
        </div>
      </div>

      <div class="toolbar">
        <div class="chips">
          <button
            v-for="s in statusMeta"
            :key="s.key"
            class="chip"
            :class="{ active: statusFilter === s.key }"
            @click="statusFilter = s.key"
          >
            <i v-if="s.tone" class="dot" :class="s.tone"></i>
            {{ s.label }}
            <em>{{ counts[s.key] || 0 }}</em>
          </button>
        </div>
        <div class="filter-right">
          <div class="field">
            <select v-model="moduleFilter" class="select">
              <option value="">全部模块</option>
              <option v-for="m in 4" :key="m" :value="String(m)">模块 {{ m }}</option>
            </select>
          </div>
          <div class="search">
            <AppIcon name="search" :size="15" />
            <input v-model="keyword" class="input" type="search" placeholder="搜索通道 / 安装位置" />
          </div>
          <button class="btn sm ghost" @click="resetFilters">重置</button>
        </div>
      </div>

      <div v-if="viewMode === 'table'">
        <div v-if="filtered.length" class="table-wrap">
          <table class="data channel-table">
            <thead>
              <tr>
                <th>通道</th>
                <th style="min-width: 180px">安装位置</th>
                <th>所属模块</th>
                <th style="min-width: 150px">剩余寿命</th>
                <th class="num">浪涌计数</th>
                <th>最近事件</th>
                <th>通道状态</th>
                <th class="col-op">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="ch in filtered" :key="ch.channel_id" class="clickable" @click="openChannel(ch)">
                <td>
                  <span class="ch-name">{{ ch.name }}</span>
                </td>
                <td class="loc">{{ ch.location }}</td>
                <td>
                  <span class="mono">{{ ch.module_address }}</span>
                  <span class="muted"> · M{{ ch.module_id }}</span>
                </td>
                <td>
                  <LifeBar :percent="ch.life_percent" :threshold="ch.alarm_threshold" />
                </td>
                <td class="num strong">{{ ch.surge_count.toLocaleString() }}</td>
                <td class="nowrap">{{ ch.last_event_time ? timeAgo(ch.last_event_time) : '—' }}</td>
                <td><StatusBadge :tone="toneMap[ch.status]" :label="ch.state_label" /></td>
                <td class="col-op">
                  <button class="link-btn" @click.stop="openChannel(ch)">详情</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState
          v-else
          icon="filter"
          title="没有符合条件的通道"
          desc="调整状态、模块或搜索条件后重试"
        />
      </div>

      <div v-else class="card-body">
        <div v-if="filtered.length" class="grid channels">
          <ChannelCard v-for="ch in filtered" :key="ch.channel_id" :channel="ch" @select="openChannel" />
        </div>
        <EmptyState
          v-else
          icon="filter"
          title="没有符合条件的通道"
          desc="调整状态、模块或搜索条件后重试"
        />
      </div>

      <div class="card-foot">
        <span v-if="filtered.length">显示 {{ filtered.length }} / {{ channels.length }} 路通道 · 点击行查看通道详情</span>
        <span v-else>共 {{ channels.length }} 路通道</span>
        <span class="foot-note">
          <AppIcon name="info" :size="13" />
          状态口径：正常、寿命告警、浪涌触发、通道异常、模块离线或未知；寿命为依据浪涌次数与额定冲击次数的风险估算。
        </span>
      </div>
    </section>

    <ChannelDetailDrawer :open="drawerOpen" :channel-id="activeChannel" @close="drawerOpen = false" />
  </div>
</template>

<style scoped>
.loc {
  color: var(--ink-2);
  font-size: 12.5px;
}
.head-metrics {
  display: flex;
  align-items: center;
  gap: 18px;
  font-size: 12px;
  color: var(--ink-2);
  flex-wrap: wrap;
}
.metric {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.metric b {
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.module-card {
  overflow: hidden;
}
.channel-card {
  margin-top: 16px;
  overflow: hidden;
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}
.chips {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.chip em {
  font-style: normal;
  font-size: 10.5px;
  background: rgba(0, 0, 0, 0.06);
  border-radius: 3px;
  padding: 1px 6px;
  font-variant-numeric: tabular-nums;
}
.chip.active em {
  background: rgba(255, 255, 255, 0.22);
}
.filter-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.filter-right .field {
  width: 130px;
}
.search {
  position: relative;
  width: 190px;
}
.search svg {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-3);
}
.search .input {
  padding-left: 31px;
}

.segmented {
  display: inline-flex;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 2px;
  gap: 2px;
}
.segmented button {
  height: 28px;
  padding: 0 11px;
  border: none;
  background: transparent;
  border-radius: 3px;
  color: var(--ink-3);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.segmented button.active {
  background: var(--brand);
  color: #fff;
}

.channel-table th.num {
  text-align: right;
}
.channel-table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ch-name {
  font-weight: 600;
  color: var(--ink);
  font-size: 13px;
  letter-spacing: 0;
}
.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px 20px;
  padding: 11px 18px;
  border-top: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--ink-3);
  flex-wrap: wrap;
}
.foot-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.foot-note svg {
  flex: none;
  color: var(--brand);
  opacity: 0.8;
}
.mod-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  padding: 16px 18px;
}
.mod-card {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface-2);
  padding: 12px 14px;
}
.mod-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.mod-id {
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  border-radius: 5px;
  background: var(--surface-3);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 700;
}
.mod-fields {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.mod-fields > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}
.mod-fields dt {
  flex: none;
  font-size: 11.5px;
  color: var(--ink-3);
}
.mod-fields dd {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
}
th.num,
td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 1100px) {
  .mod-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 900px) {
  .toolbar {
    align-items: flex-start;
  }
  .filter-right {
    width: 100%;
  }
  .filter-right .field {
    width: 112px;
  }
  .search {
    flex: 1 1 110px;
    width: auto;
    min-width: 0;
  }
}
@media (max-width: 640px) {
  .mod-grid {
    grid-template-columns: 1fr;
  }
}
</style>
