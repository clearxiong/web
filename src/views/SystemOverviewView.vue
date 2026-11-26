<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import StatCard from '../components/StatCard.vue'
import api from '../mock/api'
import { formatClock, formatTemp } from '../utils/format'

const router = useRouter()

const device = ref(null)
const config = ref(null)
const diag = ref(null)
const loading = ref(false)
const updatedAt = ref(null)

const temp = computed(() =>
  device.value ? formatTemp(device.value.temperature_c, device.value.temp_unit) : '—'
)
const onlineModules = computed(
  () => diag.value?.modules.filter((m) => m.online).length ?? 0
)

async function load() {
  loading.value = true
  try {
    const [snapshot, cfg, diagnostics] = await Promise.all([
      api.getDevice(),
      api.getConfig(),
      api.getDiagnostics()
    ])
    device.value = snapshot.device
    config.value = cfg
    diag.value = diagnostics
    updatedAt.value = new Date()
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">系统总览</h1>
      <div class="row">
        <span class="updated">更新于 {{ updatedAt ? formatClock(updatedAt) : '—' }}</span>
        <button class="btn" :disabled="loading" @click="load">
          <AppIcon name="refresh" :size="15" :class="{ spin: loading }" />
          {{ loading ? '刷新中…' : '刷新' }}
        </button>
      </div>
    </div>

    <div v-if="!device" class="card"><div class="empty">正在读取系统信息…</div></div>

    <template v-else>
      <div class="grid cols-4">
        <StatCard label="运行时间" :value="device.uptime_text" icon="clock" accent="var(--brand)" />
        <StatCard label="固件版本" :value="device.firmware" icon="system" accent="#0f9d8f" />
        <StatCard label="环境温度" :value="temp" icon="gauge" accent="var(--warn)" />
        <StatCard
          label="已存事件"
          :value="diag?.event_total_stored ?? '—'"
          unit="条"
          icon="events"
          accent="#7c3aed"
        />
      </div>

      <div class="grid cols-2 info-row">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">设备信息</h3>
            <StatusBadge tone="ok" label="运行正常" live />
          </div>
          <div class="card-body">
            <div class="sys-grid">
              <div><span>设备名称</span><b>{{ device.name }}</b></div>
              <div><span>型号</span><b>{{ device.model }}</b></div>
              <div><span>序列号</span><b class="mono">{{ device.serial }}</b></div>
              <div><span>MAC 地址</span><b class="mono">{{ device.mac }}</b></div>
              <div><span>固件</span><b class="mono">{{ device.firmware }} · {{ device.firmware_build }}</b></div>
              <div><span>Boot ID</span><b class="mono">#{{ device.boot_id }}</b></div>
              <div><span>系统时间</span><b class="mono">{{ device.system_time }}</b></div>
              <div><span>安装位置</span><b>{{ config.system.location }}</b></div>
              <div><span>联系人</span><b>{{ config.system.contact }}</b></div>
              <div class="span-2"><span>系统描述</span><b>{{ config.system.description }}</b></div>
              <div><span>最近事件</span><b>{{ device.last_event_time || '—' }}</b></div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">网络与主控</h3>
            <StatusBadge tone="ok" label="网络已连接" live />
          </div>
          <div class="card-body">
            <div class="sys-grid">
              <div><span>链路速率</span><b>{{ diag.network.link }}</b></div>
              <div><span>IP 地址</span><b class="mono">{{ diag.network.ip }}</b></div>
              <div><span>MAC 地址</span><b class="mono">{{ diag.network.mac }}</b></div>
              <div><span>DHCP</span><b>{{ diag.network.dhcp ? '已启用' : '手动配置' }}</b></div>
              <div><span>默认网关</span><b class="mono">{{ config.network.gateway }}</b></div>
              <div><span>DNS</span><b class="mono">{{ config.network.dns }}</b></div>
              <div><span>I²C 速率</span><b>{{ diag.system.i2c_speed }}</b></div>
              <div><span>在线模块</span><b>{{ onlineModules }} / {{ diag.modules.length }}</b></div>
              <div><span>数据上报</span><b>{{ config.upload.protocol }} · {{ config.upload.enabled ? '已启用' : '已关闭' }}</b></div>
              <div><span>上报地址</span><b class="mono">{{ config.upload.host }}:{{ config.upload.port }}</b></div>
            </div>
          </div>
        </section>
      </div>

      <section class="card storage-card">
        <div class="card-head">
          <h3 class="card-title">存储使用情况</h3>
          <AppIcon name="database" :size="18" style="color: var(--ink-3)" />
        </div>
        <div class="card-body">
          <ul class="storage-list">
            <li v-for="s in diag.storage" :key="s.name">
              <div class="storage-top">
                <span>{{ s.name }}</span>
                <b class="mono">{{ s.used }} / {{ s.total }} {{ s.unit }} · {{ s.percent }}%</b>
              </div>
              <div class="progress" :class="s.percent >= 90 ? 'danger' : s.percent >= 70 ? 'warn' : 'ok'">
                <span :style="{ width: s.percent + '%' }"></span>
              </div>
            </li>
          </ul>
        </div>
      </section>

      <div class="row quick-links">
        <button class="btn" @click="router.push({ name: 'system' })">系统设置</button>
        <button class="btn" @click="router.push({ name: 'system-network' })">网络管理</button>
        <button class="btn" @click="router.push({ name: 'diagnostics' })">系统通知</button>
        <button class="btn" @click="router.push({ name: 'events' })">事件记录</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.updated {
  font-size: 12px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.info-row {
  margin-top: 16px;
}
.sys-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 24px;
}
.sys-grid > div {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.sys-grid > div.span-2 {
  grid-column: span 2;
}
.sys-grid span {
  font-size: 11.5px;
  color: var(--ink-3);
}
.sys-grid b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.storage-card {
  margin-top: 16px;
}
.storage-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.storage-top {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--ink-2);
}
.storage-top b {
  font-size: 11px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.quick-links {
  margin-top: 16px;
  flex-wrap: wrap;
}

@media (max-width: 1000px) {
  .grid.cols-2.info-row {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .sys-grid {
    grid-template-columns: 1fr;
  }
  .sys-grid > div.span-2 {
    grid-column: auto;
  }
}
</style>
