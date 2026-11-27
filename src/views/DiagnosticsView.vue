<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatCard from '../components/StatCard.vue'
import StatusBadge from '../components/StatusBadge.vue'
import PaginationBar from '../components/PaginationBar.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'

const toast = useToast()

const diag = ref(null)
const loading = ref(false)
const syslog = ref([])
const logTotal = ref(0)
const logPage = ref(1)
const logPageSize = 10
const logPageCount = ref(1)
const logLevel = ref('')
const logLoading = ref(false)
const clearOpen = ref(false)
const clearing = ref(false)

let timer = null

const levelTone = { INFO: 'info', WARN: 'warn', ERROR: 'danger' }

async function loadDiagnostics() {
  loading.value = true
  try {
    diag.value = await api.getDiagnostics()
  } finally {
    loading.value = false
  }
}

async function loadSyslog() {
  logLoading.value = true
  try {
    const res = await api.getSyslog({
      page: logPage.value,
      page_size: logPageSize,
      level: logLevel.value
    })
    syslog.value = res.items
    logTotal.value = res.total
    logPageCount.value = Math.max(1, Math.ceil(res.total / logPageSize))
  } finally {
    logLoading.value = false
  }
}

function onLevelChange() {
  logPage.value = 1
  loadSyslog()
}

function setLogPage(p) {
  logPage.value = p
  loadSyslog()
}

async function doClear() {
  clearing.value = true
  try {
    const res = await api.clearSyslog()
    clearOpen.value = false
    logPage.value = 1
    await Promise.all([loadSyslog(), loadDiagnostics()])
    toast.success(`已清除 ${res.cleared} 条系统日志`)
  } finally {
    clearing.value = false
  }
}

function refreshAll() {
  loadDiagnostics()
  loadSyslog()
}

onMounted(() => {
  refreshAll()
  timer = setInterval(loadDiagnostics, 5000)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">系统通知</h1>
      <button class="btn" :disabled="loading" @click="refreshAll">
        <AppIcon name="refresh" :size="15" :class="{ spin: loading }" />
        {{ loading ? '诊断中…' : '刷新诊断' }}
      </button>
    </div>

    <div v-if="!diag" class="card"><div class="empty">正在读取系统状态…</div></div>

    <template v-else>
      <div class="grid cols-4">
        <StatCard
          label="在线模块"
          :value="`${diag.modules.filter((m) => m.online).length}/4`"
          icon="channels"
          accent="var(--ok)"
        />
        <StatCard
          label="I²C 错误累计"
          :value="diag.i2c_error_total"
          unit="次"
          icon="diagnostics"
          accent="var(--warn)"
          :tone="diag.i2c_error_total > 0 ? 'warn' : 'ok'"
        />
        <StatCard
          label="CRC 校验错误"
          :value="diag.crc_error_total"
          unit="次"
          icon="shield"
          accent="var(--danger)"
          :tone="diag.crc_error_total > 0 ? 'warn' : 'ok'"
        />
        <StatCard
          label="队列待处理"
          :value="diag.queue_pending_total"
          unit="条"
          icon="events"
          accent="var(--brand)"
        />
      </div>

      <section class="card log-card">
        <div class="card-head">
          <h3 class="card-title">系统日志（Syslog）</h3>
          <div class="row">
            <select v-model="logLevel" class="select log-select" @change="onLevelChange">
              <option value="">全部级别</option>
              <option value="INFO">INFO</option>
              <option value="WARN">WARN</option>
              <option value="ERROR">ERROR</option>
            </select>
            <button class="btn sm" :disabled="logLoading" @click="loadSyslog">
              <AppIcon name="refresh" :size="14" />刷新
            </button>
            <button class="btn sm danger" :disabled="!logTotal" @click="clearOpen = true">
              <AppIcon name="close" :size="14" />清除
            </button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data log-table">
            <thead>
              <tr>
                <th style="width: 90px">级别</th>
                <th style="width: 170px">时间</th>
                <th style="width: 110px">来源</th>
                <th>消息</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="log in syslog" :key="log.log_id">
                <td><StatusBadge :tone="levelTone[log.level]" :label="log.level" plain /></td>
                <td class="mono nowrap">{{ log.time }}</td>
                <td>{{ log.source_label }}</td>
                <td class="log-msg">{{ log.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-if="!logLoading && !syslog.length" icon="events" title="暂无系统日志" desc="清除后新的日志会在此显示" />
        <div v-if="logLoading" class="empty">正在读取系统日志…</div>
        <PaginationBar
          v-else-if="syslog.length"
          :page="logPage"
          :page-count="logPageCount"
          :total="logTotal"
          :page-size="logPageSize"
          @update:page="setLogPage"
        />
      </section>
    </template>

    <ConfirmDialog
      :open="clearOpen"
      title="清除系统日志？"
      message="将删除当前设备保存的全部 Syslog 记录，此操作不可恢复。"
      detail="事件日志与统计数据不受影响，清除后仍会写入一条操作记录。"
      confirm-text="清除日志"
      tone="danger"
      :busy="clearing"
      @confirm="doClear"
      @cancel="clearOpen = false"
    />
  </div>
</template>

<style scoped>
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.log-card {
  margin-top: 16px;
  overflow: hidden;
}
.log-select {
  width: 120px;
  height: 32px;
  font-size: 12px;
}
.log-table td.log-msg {
  color: var(--ink-2);
  min-width: 320px;
}
</style>
