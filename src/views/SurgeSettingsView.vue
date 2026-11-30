<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import LifeBar from '../components/LifeBar.vue'
import StatusBadge from '../components/StatusBadge.vue'
import StatCard from '../components/StatCard.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'

const toast = useToast()

const rows = ref([])
const loading = ref(false)
const saving = ref(false)
const confirmOpen = ref(false)
const errors = ref({})
const baseline = ref('')
const moduleFilter = ref('')
const resetTarget = ref(null)

const statusTone = {
  NORMAL: 'ok',
  ALARM: 'warn',
  FAIL: 'danger',
  OFFLINE: 'muted',
  UNKNOWN: 'info'
}

function editableSnapshot(list) {
  return JSON.stringify(
    list.map((r) => ({
      channel_id: r.channel_id,
      reset_mode: r.reset_mode,
      alarm_threshold: Number(r.alarm_threshold),
      alias: r.alias
    }))
  )
}

const dirty = computed(() => rows.value.length > 0 && editableSnapshot(rows.value) !== baseline.value)

const visibleRows = computed(() =>
  moduleFilter.value
    ? rows.value.filter((r) => r.module_id === Number(moduleFilter.value))
    : rows.value
)

const belowThreshold = computed(() =>
  rows.value.filter((r) => Number(r.alarm_threshold) > 0 && r.life_percent < Number(r.alarm_threshold))
    .length
)
const avgLife = computed(() => {
  if (!rows.value.length) return 0
  return Math.round(rows.value.reduce((s, r) => s + r.life_percent, 0) / rows.value.length)
})
const resetCount = computed(() => rows.value.filter((r) => r.reset_mode === 'Reset').length)

async function load() {
  loading.value = true
  try {
    rows.value = await api.getSurgeSettings()
    baseline.value = editableSnapshot(rows.value)
    errors.value = {}
  } finally {
    loading.value = false
  }
}

watch(
  rows,
  () => {
    if (Object.keys(errors.value).length) errors.value = {}
  },
  { deep: true }
)

function validate() {
  const next = {}
  rows.value.forEach((r) => {
    const t = Number(r.alarm_threshold)
    if (!Number.isFinite(t) || t < 0 || t > 100) {
      next[r.channel_id] = '告警阈值需为 0–100 的数字'
    } else if (!String(r.alias).trim()) {
      next[r.channel_id] = '名称不能为空'
    } else if (String(r.alias).length > 32) {
      next[r.channel_id] = '名称不能超过 32 字符'
    }
  })
  errors.value = next
  return Object.keys(next).length === 0
}

function askSave() {
  if (!validate()) {
    toast.error('存在无效参数，请检查后再保存')
    return
  }
  confirmOpen.value = true
}

async function doSave() {
  saving.value = true
  try {
    rows.value = await api.saveSurgeSettings(rows.value)
    baseline.value = editableSnapshot(rows.value)
    confirmOpen.value = false
    toast.success('浪涌通道设置已保存')
  } catch (err) {
    toast.error(err.message || '保存失败')
  } finally {
    saving.value = false
  }
}

function revert() {
  load()
  toast.info('已撤销未保存的修改')
}

function askReset(row) {
  resetTarget.value = row
}

function confirmReset() {
  if (resetTarget.value) resetTarget.value.reset_mode = 'Reset'
  resetTarget.value = null
}

function cancelReset() {
  resetTarget.value = null
}

function undoReset(row) {
  row.reset_mode = 'Accumulate'
}

onMounted(load)
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">设备设置</h1>
      <div class="row">
        <button class="btn" :disabled="!dirty" @click="revert">撤销修改</button>
        <button class="btn primary" :disabled="!dirty || saving" @click="askSave">
          <AppIcon name="save" :size="15" />
          保存设置
        </button>
      </div>
    </div>

    <div class="grid cols-3 summary">
      <StatCard label="平均剩余寿命" :value="avgLife" unit="%" icon="gauge" accent="var(--brand)" />
      <StatCard
        label="低于告警阈值"
        :value="belowThreshold"
        unit="路"
        icon="alert"
        accent="var(--warn)"
        :tone="belowThreshold > 0 ? 'warn' : 'ok'"
      />
      <StatCard label="待归零通道" :value="resetCount" unit="路" icon="refresh" accent="#7c3aed" />
    </div>

    <section class="card table-card">
      <div class="card-head">
        <div class="head-left">
          <h3 class="card-title">16 路防雷通道参数</h3>
          <select v-model="moduleFilter" class="select sm-select module-filter">
            <option value="">全部模块</option>
            <option v-for="m in 4" :key="m" :value="String(m)">模块 {{ m }}</option>
          </select>
        </div>
        <span class="dirty-flag" :class="{ on: dirty }">
          <i class="dot" :class="dirty ? 'warn' : 'ok'"></i>
          {{ dirty ? '有未保存的修改' : '设置已保存' }}
        </span>
      </div>

      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr>
              <th>通道</th>
              <th style="min-width: 160px">名称</th>
              <th>所属模块</th>
              <th>状态</th>
              <th style="min-width: 150px">剩余寿命</th>
              <th class="num">浪涌计数</th>
              <th style="min-width: 150px">告警阈值</th>
              <th class="col-op">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in visibleRows" :key="r.channel_id">
              <td><b class="ch">{{ r.name }}</b></td>
              <td>
                <input
                  v-model.trim="r.alias"
                  class="input sm-input wide"
                  type="text"
                  maxlength="32"
                  :class="{ invalid: errors[r.channel_id] }"
                />
                <p v-if="errors[r.channel_id]" class="cell-error">{{ errors[r.channel_id] }}</p>
              </td>
              <td class="nowrap">M{{ r.module_id }}</td>
              <td><StatusBadge :tone="statusTone[r.status] || 'muted'" :label="r.status_label" /></td>
              <td><LifeBar :percent="r.life_percent" :threshold="r.alarm_threshold" /></td>
              <td class="num strong">{{ r.surge_count.toLocaleString() }}</td>
              <td>
                <div class="pct-input">
                  <input
                    v-model.number="r.alarm_threshold"
                    class="input sm-input"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    :class="{ invalid: errors[r.channel_id] }"
                  />
                  <span>%</span>
                </div>
              </td>
              <td class="col-op">
                <button v-if="r.reset_mode !== 'Reset'" class="link-btn" @click="askReset(r)">
                  计数归零
                </button>
                <button v-else class="link-btn dim" @click="undoReset(r)">撤销归零</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-foot">
        <span>剩余寿命为依据浪涌次数与额定冲击次数的风险估算，仅用于运维参考，不代表精确剩余寿命。</span>
        <span v-if="resetCount > 0">已设置 {{ resetCount }} 路通道计数归零，保存设置后生效。</span>
      </div>
    </section>

    <ConfirmDialog
      :open="Boolean(resetTarget)"
      title="将浪涌计数归零？"
      :message="`${resetTarget?.name || ''} 的浪涌计数将在保存设置后归零，已有事件记录不受影响。`"
      confirm-text="设为归零"
      tone="danger"
      @confirm="confirmReset"
      @cancel="cancelReset"
    />

    <ConfirmDialog
      :open="confirmOpen"
      title="保存设备设置？"
      message="将把 16 路防雷通道的名称、告警阈值与计数归零设置写入设备。"
      :detail="resetCount > 0 ? `其中 ${resetCount} 路通道已设为计数归零，保存后其浪涌计数将归零。` : ''"
      confirm-text="保存设置"
      tone="primary"
      :busy="saving"
      @confirm="doSave"
      @cancel="confirmOpen = false"
    />
  </div>
</template>

<style scoped>
.summary {
  margin-bottom: 16px;
}
.table-card {
  overflow: hidden;
}
.head-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.module-filter {
  width: 120px;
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
.ch {
  color: var(--ink);
  font-weight: 600;
}
.link-btn.dim {
  color: var(--ink-3);
}
.num {
  text-align: right;
}
.sm-select,
.sm-input {
  height: 32px;
  font-size: 12px;
  padding: 0 9px;
}
.sm-input.wide {
  width: 100%;
  min-width: 170px;
}
.pct-input {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pct-input .input {
  width: 74px;
}
.pct-input span {
  font-size: 12px;
  color: var(--ink-3);
}
.cell-error {
  margin-top: 4px;
  font-size: 11px;
  color: var(--danger);
}
.dirty-flag {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-3);
}
.dirty-flag.on {
  color: var(--warn);
  font-weight: 600;
}
</style>
