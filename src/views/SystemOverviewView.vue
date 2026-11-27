<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '../mock/api'
import { formatTemp } from '../utils/format'

const device = ref(null)
const config = ref(null)
const diag = ref(null)
const tab = ref('basic')

const tabs = [
  { key: 'basic', label: '基本信息' },
  { key: 'network', label: '网络信息' },
  { key: 'status', label: '运行状态' }
]

const onlineModules = computed(
  () => diag.value?.modules.filter((m) => m.online).length ?? 0
)

const basicTiles = computed(() => {
  const d = device.value
  if (!d) return []
  return [
    { label: '主机名', value: d.name },
    { label: '主机型号', value: d.model },
    { label: 'MAC 地址', value: d.mac, mono: true },
    { label: '固件版本', value: d.firmware },
    { label: '本地时间', value: d.system_time, mono: true },
    { label: '运行时间', value: d.uptime_text }
  ]
})

const networkTiles = computed(() => {
  if (!config.value || !diag.value) return []
  const n = config.value.network
  return [
    { label: 'IP 地址', value: diag.value.network.ip, mono: true },
    { label: '默认网关', value: n.gateway, mono: true },
    { label: 'DNS 服务器', value: n.dns, mono: true },
    { label: '类型', value: n.dhcp ? '动态' : '静态' }
  ]
})

const statusTiles = computed(() => {
  const d = device.value
  if (!d || !diag.value || !config.value) return []
  return [
    { label: '环境温度', value: formatTemp(d.temperature_c, d.temp_unit) },
    { label: '在线模块', value: `${onlineModules.value}/${diag.value.modules.length}` },
    { label: '已存事件', value: `${diag.value.event_total_stored} 条` },
    {
      label: '数据上报',
      value: `${config.value.upload.protocol} · ${config.value.upload.enabled ? '已启用' : '已关闭'}`
    }
  ]
})

const activeTiles = computed(
  () => ({ basic: basicTiles.value, network: networkTiles.value, status: statusTiles.value }[tab.value])
)

const storageTiles = computed(() =>
  (diag.value?.storage || []).map((s) => ({
    label: s.name,
    value: `${s.percent}%`,
    sub: `${s.used} / ${s.total} ${s.unit}`
  }))
)

async function load() {
  const [snapshot, cfg, diagnostics] = await Promise.all([
    api.getDevice(),
    api.getConfig(),
    api.getDiagnostics()
  ])
  device.value = snapshot.device
  config.value = cfg
  diag.value = diagnostics
}

onMounted(load)
</script>

<template>
  <div class="page overview">
    <div class="page-head tabs-head">
      <div class="tabs" role="tablist">
        <button
          v-for="t in tabs"
          :key="t.key"
          class="tab"
          :class="{ active: tab === t.key }"
          role="tab"
          :aria-selected="tab === t.key"
          @click="tab = t.key"
        >
          {{ t.label }}
        </button>
      </div>
    </div>

    <div v-if="!device" class="card"><div class="empty">正在读取系统信息…</div></div>

    <template v-else>
      <div v-if="tab === 'status'">
        <div class="grid cols-4 tile-grid">
          <section v-for="tile in activeTiles" :key="tile.label" class="card tile">
            <span class="tile-label">{{ tile.label }}</span>
            <b class="tile-value" :class="{ mono: tile.mono }">{{ tile.value }}</b>
          </section>
        </div>
        <h3 class="tile-section-title">存储使用情况</h3>
        <div class="grid cols-4 tile-grid">
          <section v-for="tile in storageTiles" :key="tile.label" class="card tile">
            <span class="tile-label">{{ tile.label }}</span>
            <b class="tile-value">{{ tile.value }}</b>
            <span class="tile-sub">{{ tile.sub }}</span>
          </section>
        </div>
      </div>

      <div v-else class="grid tile-grid" :class="activeTiles.length === 4 ? 'cols-4' : 'cols-3'">
        <section v-for="tile in activeTiles" :key="tile.label" class="card tile">
          <span class="tile-label">{{ tile.label }}</span>
          <b class="tile-value" :class="{ mono: tile.mono }">{{ tile.value }}</b>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.overview .tabs-head {
  align-items: center;
  padding-bottom: 0;
  margin-bottom: 24px;
}
.tabs {
  display: flex;
  gap: 2px;
  margin-bottom: -1px;
}
.tab {
  height: 40px;
  padding: 0 20px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-2);
  font-size: 13.5px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}
.tab:hover {
  color: var(--brand);
}
.tab.active {
  color: var(--brand);
  border-bottom-color: var(--brand);
  font-weight: 600;
}
.tile-grid {
  gap: 20px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  min-height: 128px;
  padding: 26px 18px;
  text-align: center;
}
.tile-label {
  font-size: 12.5px;
  color: var(--ink-3);
}
.tile-value {
  font-size: 18px;
  font-weight: 600;
  color: var(--ink);
  overflow-wrap: anywhere;
}
.tile-sub {
  font-size: 11px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.tile-section-title {
  margin: 24px 0 14px;
  font-size: 14.5px;
  font-weight: 700;
}

@media (max-width: 640px) {
  .tab {
    padding: 0 12px;
  }
}
</style>
