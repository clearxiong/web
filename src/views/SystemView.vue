<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import Modal from '../components/Modal.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'
import { downloadFile } from '../utils/format'

const toast = useToast()

const tab = ref('config')
const tabs = [
  { key: 'config', label: '配置' },
  { key: 'time', label: '时间' },
  { key: 'password', label: '密码' },
  { key: 'actions', label: '操作' }
]

const form = ref(null)
const original = ref('')
const errors = reactive({})
const saving = ref(false)
const oldPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const uploadSecret = ref('')
const confirmKind = ref('')
const showOld = ref(false)
const showNew = ref(false)
const showConfirm = ref(false)
const moduleUpgradeOpen = ref(false)

const protocols = ['HTTP', 'TCP', 'MQTT', 'None']
const timezones = ['UTC+08:00 中国标准时间', 'UTC+00:00 UTC', 'UTC+09:00 日本标准时间']

const dirty = computed(() =>
  Boolean(
    form.value &&
      (JSON.stringify(form.value) !== original.value ||
        oldPassword.value ||
        newPassword.value ||
        confirmPassword.value ||
        uploadSecret.value)
  )
)
const timeMode = computed(() => form.value?.time.mode || 'NTP')

function clearErrors() {
  Object.keys(errors).forEach((k) => delete errors[k])
}

watch(
  form,
  () => {
    if (Object.keys(errors).length) clearErrors()
  },
  { deep: true }
)

function validate() {
  clearErrors()
  const f = form.value
  if (!f.system.name.trim()) errors.name = '请输入系统名称'
  else if (f.system.name.length > 128) errors.name = '系统名称不能超过 128 字符'
  else if (/\s/.test(f.system.name)) errors.name = '系统名称不能包含空格'

  if (f.system.location.length > 128) errors.location = '位置不能超过 128 字符'
  if (f.system.contact.length > 128) errors.contact = '联系人信息不能超过 128 字符'

  if (timeMode.value === 'NTP') {
    const servers = (f.time.ntp_servers || []).map((s) => s.trim()).filter(Boolean)
    if (!servers.length) errors.ntp = '启用 NTP 客户端时至少需要一个服务器地址'
  } else if (!f.time.manual_local) {
    errors.manualTime = '请选择本地时间'
  }

  if (oldPassword.value || newPassword.value || confirmPassword.value) {
    if (!oldPassword.value) errors.oldPassword = '请输入原密码'
    if (!newPassword.value) errors.newPassword = '请输入新密码'
    else if (newPassword.value.length < 6) errors.password = '新密码至少 6 位'
    else if (newPassword.value.length > 31) errors.password = '新密码不能超过 31 位'
    if (newPassword.value !== confirmPassword.value) errors.confirmPassword = '两次输入的密码不一致'
  }

  if (f.upload.enabled && f.upload.protocol !== 'None') {
    if (!f.upload.host.trim()) errors.uploadHost = '请填写上报地址'
    const port = Number(f.upload.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) errors.uploadPort = '端口需为 1–65535'
    const interval = Number(f.upload.interval_seconds)
    if (!Number.isInteger(interval) || interval < 5 || interval > 3600) {
      errors.uploadInterval = '上报周期需为 5–3600 秒'
    }
  }

  return Object.keys(errors).length === 0
}

async function load() {
  const config = await api.getConfig()
  config.time.manual_local = config.time.manual_time ? config.time.manual_time.replace(' ', 'T').slice(0, 16) : ''
  if (!Array.isArray(config.time.ntp_servers) || !config.time.ntp_servers.length) {
    config.time.ntp_servers = [config.time.ntp_server || '']
  }
  form.value = config
  original.value = JSON.stringify(config)
  oldPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  uploadSecret.value = ''
  showOld.value = false
  showNew.value = false
  showConfirm.value = false
  clearErrors()
}

function askSave() {
  if (!validate()) {
    if (errors.ntp || errors.manualTime) tab.value = 'time'
    else if (errors.oldPassword || errors.newPassword || errors.password || errors.confirmPassword) tab.value = 'password'
    else tab.value = 'config'
    toast.error('存在无效参数，请检查后再保存')
    return
  }
  confirmKind.value = 'save'
}

async function doSave() {
  saving.value = true
  try {
    const payload = JSON.parse(JSON.stringify(form.value))
    const servers = (payload.time.ntp_servers || []).map((s) => s.trim()).filter(Boolean)
    payload.time.ntp_servers = servers
    payload.time.ntp_server = servers[0] || ''
    if (oldPassword.value) payload.account.old_password = oldPassword.value
    if (newPassword.value) payload.account.new_password = newPassword.value
    if (uploadSecret.value) payload.upload.secret = uploadSecret.value
    form.value = await api.saveConfig(payload)
    if (!form.value.time.manual_local) {
      form.value.time.manual_local = form.value.time.manual_time
        ? form.value.time.manual_time.replace(' ', 'T').slice(0, 16)
        : ''
    }
    original.value = JSON.stringify(form.value)
    oldPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    uploadSecret.value = ''
    confirmKind.value = ''
    toast.success('系统配置已保存并生效')
  } catch (err) {
    toast.error(err.message || '保存失败')
  } finally {
    saving.value = false
  }
}

function addServer() {
  form.value.time.ntp_servers.push('')
}

function removeServer(index) {
  if (form.value.time.ntp_servers.length <= 1) return
  form.value.time.ntp_servers.splice(index, 1)
}

function toggleNtp() {
  form.value.time.mode = timeMode.value === 'NTP' ? 'Manual' : 'NTP'
  if (form.value.time.mode === 'Manual' && !form.value.time.manual_local) {
    form.value.time.manual_local = form.value.time.manual_time
      ? form.value.time.manual_time.replace(' ', 'T').slice(0, 16)
      : ''
  }
}

// ---------- 维护操作 ----------
const importInput = ref(null)
const upgradeInput = ref(null)
const importFile = ref(null)
const upgradeFile = ref(null)
const busy = ref(false)
const upgrading = ref(false)
const upgradeProgress = ref(0)
const upgradeStage = ref('')
const exporting = ref(false)
let upgradeTimer = null

const currentVersion = ref('v1.0.0')
const targetVersion = 'v1.1.0'

const STM32_TARGET = '1.5.0'
const stm32Input = ref(null)
const stm32File = ref(null)
const stm32Modules = ref([])
const stm32Selected = ref([])
const stm32Busy = ref(false)
const stm32Overall = ref(0)
const stm32Stage = ref('')
const stm32Status = ref({})
let stm32Aborted = false

const selectableModules = computed(() => stm32Modules.value.filter((m) => m.online))
const allSelected = computed(
  () =>
    selectableModules.value.length > 0 &&
    selectableModules.value.every((m) => stm32Selected.value.includes(m.module_id))
)

async function loadModules() {
  const device = await api.getDevice()
  stm32Modules.value = (device.modules || []).map((m) => ({
    module_id: m.module_id,
    address: m.address,
    firmware: m.firmware,
    online: m.online,
    channel_ids: m.channel_ids || []
  }))
  stm32Selected.value = stm32Modules.value
    .filter((m) => m.online && m.firmware !== STM32_TARGET)
    .map((m) => m.module_id)
}

function toggleAll() {
  if (stm32Busy.value) return
  stm32Selected.value = allSelected.value
    ? []
    : selectableModules.value.map((m) => m.module_id)
}

function pickStm32() {
  if (stm32Busy.value) return
  stm32Input.value?.click()
}

function onStm32Change(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (!/\.(bin|hex)$/i.test(file.name)) {
    toast.error('请选择 .bin 或 .hex 模块固件')
    return
  }
  if (file.size > 1024 * 1024) {
    toast.error('模块固件不能超过 1 MB')
    return
  }
  stm32File.value = file
}

function askStm32() {
  if (stm32Busy.value) return
  if (!stm32File.value) {
    toast.error('请先选择模块固件文件')
    return
  }
  if (!stm32Selected.value.length) {
    toast.error('请至少选择一个待升级模块')
    return
  }
  confirmKind.value = 'stm32'
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function runStm32Upgrade() {
  const ids = [...stm32Selected.value]
  stm32Aborted = false
  stm32Busy.value = true
  stm32Overall.value = 0
  stm32Stage.value = '正在准备升级…'
  stm32Status.value = Object.fromEntries(ids.map((id) => [id, { state: 'pending', progress: 0 }]))

  try {
    for (let i = 0; i < ids.length; i++) {
      if (stm32Aborted) return
      const id = ids[i]
      const mod = stm32Modules.value.find((m) => m.module_id === id)
      stm32Status.value[id] = { state: 'running', progress: 0 }
      await api.log('INFO', 'module', `开始升级模块 ${id}（${mod?.address || '—'}）固件至 v${STM32_TARGET}`)

      for (let p = 0; p <= 100; p += 4) {
        if (stm32Aborted) return
        stm32Status.value[id].progress = p
        stm32Overall.value = Math.round(((i + p / 100) / ids.length) * 100)
        stm32Stage.value =
          p < 25
            ? `模块 ${id}：正在校验镜像…`
            : p < 70
              ? `模块 ${id}：正在通过 I²C 传输…`
              : p < 96
                ? `模块 ${id}：正在写入 Flash…`
                : `模块 ${id}：正在重启模块…`
        await sleep(45)
      }

      await api.upgradeStm32Firmware([id], STM32_TARGET)
      if (mod) mod.firmware = STM32_TARGET
      stm32Status.value[id] = { state: 'done', progress: 100 }
    }

    stm32Overall.value = 100
    stm32Stage.value = '升级完成'
    stm32File.value = null
    stm32Selected.value = []
    toast.success(`已将 ${ids.length} 个模块升级至 v${STM32_TARGET}`)
  } catch (err) {
    toast.error(err.message || '模块升级失败')
  } finally {
    stm32Busy.value = false
  }
}

const dialog = computed(() => {
  if (confirmKind.value === 'save') {
    return {
      title: '保存系统配置？',
      message: '将写入设备身份、时间、账户与上报设置，并应用到当前设备。',
      detail: '网络参数变更可能导致当前会话中断，请确认配置无误后再保存。',
      confirmText: '保存并应用',
      tone: 'primary'
    }
  }
  if (confirmKind.value === 'reboot') {
    return {
      title: '重启设备？',
      message: '设备将立即重启，Web 管理页面会短暂不可用。',
      detail: '已保存的配置与本地事件日志在重启后仍然可用。',
      confirmText: '重启设备',
      tone: 'danger'
    }
  }
  if (confirmKind.value === 'reset') {
    return {
      title: '恢复出厂默认？',
      message: '全部系统配置将恢复为出厂默认值，包括网络、账户与上报参数。',
      detail: '事件日志与统计数据不会删除，但自定义配置无法撤销。',
      confirmText: '恢复默认',
      tone: 'danger'
    }
  }
  if (confirmKind.value === 'import') {
    return {
      title: '上传备份？',
      message: `将使用「${importFile.value?.name || '所选文件'}」覆盖当前设备配置。`,
      detail: '上传前请确认文件来自可信来源，完成后需要重启设备生效。',
      confirmText: '上传并导入',
      tone: 'warn'
    }
  }
  if (confirmKind.value === 'upgrade') {
    return {
      title: '刷写固件？',
      message: `将向设备写入「${upgradeFile.value?.name || '所选固件'}」，目标版本 ${targetVersion}。`,
      detail: '刷写过程中设备会重启，Web 管理页面将短暂不可用。',
      confirmText: '开始刷写',
      tone: 'warn'
    }
  }
  if (confirmKind.value === 'stm32') {
    return {
      title: '升级避雷模块固件？',
      message: `将向 M${stm32Selected.value.join(' / M')} 共 ${stm32Selected.value.length} 个模块写入「${stm32File.value?.name || '所选固件'}」，目标版本 v${STM32_TARGET}。`,
      detail: '升级按模块依次进行，期间对应 4 路通道暂停采集，状态短暂显示为「未知」。',
      confirmText: '开始升级',
      tone: 'warn'
    }
  }
  return { title: '', message: '', detail: '', confirmText: '确认', tone: 'danger' }
})

const dialogBusy = computed(() => (confirmKind.value === 'save' ? saving.value : busy.value))

function pickImport() {
  if (busy.value) return
  importInput.value?.click()
}

function pickUpgrade() {
  if (upgrading.value) return
  upgradeInput.value?.click()
}

function onImportChange(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (file.size > 1024 * 1024) {
    toast.error('备份文件不能超过 1 MB')
    return
  }
  importFile.value = file
  confirmKind.value = 'import'
}

function onUpgradeChange(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (!/\.bin$/i.test(file.name)) {
    toast.error('请选择 .bin 固件文件')
    return
  }
  if (file.size > 8 * 1024 * 1024) {
    toast.error('固件文件不能超过 8 MB')
    return
  }
  upgradeFile.value = file
  confirmKind.value = 'upgrade'
}

async function exportConfig() {
  exporting.value = true
  try {
    const text = await api.exportConfig()
    downloadFile(`sd16-config-${new Date().toISOString().slice(0, 10)}.json`, text, 'application/json')
    toast.success('配置文件已导出')
    await api.log('INFO', 'system', '导出了设备配置')
  } finally {
    exporting.value = false
  }
}

function onCancel() {
  if (confirmKind.value === 'import') importFile.value = null
  if (confirmKind.value === 'upgrade') upgradeFile.value = null
  confirmKind.value = ''
}

async function onConfirm() {
  const kind = confirmKind.value
  if (kind === 'stm32') {
    confirmKind.value = ''
    runStm32Upgrade()
    return
  }
  if (kind === 'upgrade') {
    confirmKind.value = ''
    startUpgrade()
    return
  }
  if (kind === 'save') {
    await doSave()
    return
  }

  busy.value = true
  try {
    if (kind === 'reboot') {
      await api.reboot()
      toast.success('重启指令已下发，设备将在约 30 秒内恢复')
    } else if (kind === 'reset') {
      await api.factoryReset()
      toast.success('已恢复出厂默认配置')
    } else if (kind === 'import') {
      await api.log('WARN', 'system', `导入了配置文件：${importFile.value?.name || '未知文件'}`)
      await sleep(500)
      toast.success('配置导入成功，请重启设备使其生效')
      importFile.value = null
    }
    confirmKind.value = ''
  } catch (err) {
    toast.error(err.message || '操作失败')
  } finally {
    busy.value = false
  }
}

function startUpgrade() {
  upgrading.value = true
  upgradeProgress.value = 0
  upgradeStage.value = '正在校验固件…'
  api.log('WARN', 'system', `固件刷写开始：${upgradeFile.value?.name || '未知固件'}`)

  upgradeTimer = setInterval(() => {
    upgradeProgress.value = Math.min(100, upgradeProgress.value + Math.random() * 11 + 4)
    if (upgradeProgress.value < 30) upgradeStage.value = '正在校验固件…'
    else if (upgradeProgress.value < 75) upgradeStage.value = '正在写入 Flash…'
    else if (upgradeProgress.value < 100) upgradeStage.value = '正在校验写入结果…'
    else {
      clearInterval(upgradeTimer)
      upgradeTimer = null
      upgradeStage.value = '升级完成，正在重启…'
      finishUpgrade()
    }
  }, 260)
}

async function finishUpgrade() {
  await api.upgradeFirmware(targetVersion)
  currentVersion.value = targetVersion
  setTimeout(() => {
    upgrading.value = false
    upgradeFile.value = null
    toast.success(`固件已升级至 ${targetVersion}，设备正在重启`)
  }, 900)
}

onMounted(() => {
  load()
  loadModules()
})

onBeforeUnmount(() => {
  stm32Aborted = true
  if (upgradeTimer) clearInterval(upgradeTimer)
})</script>

<template>
  <div class="page settings-page">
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

    <div v-if="!form" class="card"><div class="empty">正在读取设备配置…</div></div>

    <template v-else>
      <section v-if="tab === 'config'" class="card">
        <div class="card-body">
          <div class="form-rows">
            <div class="form-row">
              <label class="row-label"><i>*</i>系统名称</label>
              <div class="row-control">
                <input v-model.trim="form.system.name" class="input" :class="{ invalid: errors.name }" maxlength="128" />
                <p v-if="errors.name" class="error-text">{{ errors.name }}</p>
                <p v-else class="hint">字母、数字与减号组成，不含空格，最长 128 字符</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label">物理位置</label>
              <div class="row-control">
                <input v-model.trim="form.system.location" class="input" :class="{ invalid: errors.location }" maxlength="128" />
                <p v-if="errors.location" class="error-text">{{ errors.location }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label">联系人信息</label>
              <div class="row-control">
                <input v-model.trim="form.system.contact" class="input" :class="{ invalid: errors.contact }" maxlength="128" />
                <p v-if="errors.contact" class="error-text">{{ errors.contact }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label">系统描述</label>
              <div class="row-control">
                <input v-model="form.system.description" class="input" disabled />
              </div>
            </div>
          </div>

          <div class="divider"></div>

          <div class="switch-row">
            <span class="switch-label">启用数据上报</span>
            <button
              class="switch"
              :class="{ on: form.upload.enabled }"
              aria-label="上报开关"
              @click="form.upload.enabled = !form.upload.enabled"
            ></button>
          </div>

          <div class="form-rows">
            <div class="form-row">
              <label class="row-label">上报协议</label>
              <div class="row-control">
                <select v-model="form.upload.protocol" class="select" :disabled="!form.upload.enabled">
                  <option v-for="p in protocols" :key="p" :value="p">{{ p }}</option>
                </select>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>上报地址</label>
              <div class="row-control">
                <input
                  v-model.trim="form.upload.host"
                  class="input mono"
                  :disabled="!form.upload.enabled || form.upload.protocol === 'None'"
                  :class="{ invalid: errors.uploadHost }"
                />
                <p v-if="errors.uploadHost" class="error-text">{{ errors.uploadHost }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>端口</label>
              <div class="row-control">
                <input
                  v-model.number="form.upload.port"
                  class="input mono"
                  type="number"
                  min="1"
                  max="65535"
                  :disabled="!form.upload.enabled || form.upload.protocol === 'None'"
                  :class="{ invalid: errors.uploadPort }"
                />
                <p v-if="errors.uploadPort" class="error-text">{{ errors.uploadPort }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>上报周期（秒）</label>
              <div class="row-control">
                <input
                  v-model.number="form.upload.interval_seconds"
                  class="input"
                  type="number"
                  min="5"
                  max="3600"
                  :disabled="!form.upload.enabled || form.upload.protocol === 'None'"
                  :class="{ invalid: errors.uploadInterval }"
                />
                <p v-if="errors.uploadInterval" class="error-text">{{ errors.uploadInterval }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label">认证密钥</label>
              <div class="row-control">
                <input v-model="uploadSecret" class="input" type="password" :disabled="!form.upload.enabled" placeholder="留空表示不修改" />
                <p class="hint">密钥不回显，修改时重新输入</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label">连接状态</label>
              <div class="row-control">
                <div class="conn-state">
                  <StatusBadge :tone="form.upload.state === 'connected' ? 'ok' : 'warn'" :label="form.upload.state === 'connected' ? '已连接' : '未连接'" />
                  <span class="muted">最近成功 {{ form.upload.last_success }}</span>
                </div>
              </div>
            </div>
          </div>
          <p class="hint" style="margin-top: 12px">
            事件上报采用至少一次投递，接收端需按唯一事件 ID 去重。上报成功确认前不会删除本地事件。
          </p>

          <div class="form-actions">
            <button class="btn" :disabled="!dirty || saving" @click="load">撤销修改</button>
            <button class="btn primary" :disabled="!dirty || saving" @click="askSave">
              <AppIcon name="save" :size="15" />
              保存配置
            </button>
          </div>
        </div>
      </section>

      <section v-else-if="tab === 'time'" class="card">
        <div class="card-body">
          <div class="form-rows">
            <div class="form-row">
              <label class="row-label"><i>*</i>本地时间</label>
              <div class="row-control">
                <input v-model="form.time.manual_local" class="input mono" type="datetime-local" :disabled="timeMode === 'NTP'" />
                <p v-if="errors.manualTime" class="error-text">{{ errors.manualTime }}</p>
              </div>
            </div>
          </div>

          <div class="switch-row">
            <span class="switch-label">启用NTP客户端</span>
            <button class="switch" :class="{ on: timeMode === 'NTP' }" aria-label="NTP 客户端开关" @click="toggleNtp"></button>
          </div>

          <div class="form-rows">
            <div class="form-row">
              <label class="row-label">时区</label>
              <div class="row-control">
                <select v-model="form.time.timezone" class="select">
                  <option v-for="tz in timezones" :key="tz" :value="tz">{{ tz }}</option>
                </select>
              </div>
            </div>

            <div class="form-row align-top">
              <label class="row-label"><i>*</i>候选NTP服务器</label>
              <div class="row-control">
                <div class="server-list">
                  <div v-for="(srv, i) in form.time.ntp_servers" :key="i" class="server-row">
                    <input
                      v-model.trim="form.time.ntp_servers[i]"
                      class="input mono"
                      :disabled="timeMode !== 'NTP'"
                      placeholder="例如 ntp.aliyun.com"
                    />
                    <button
                      class="server-btn danger"
                      aria-label="移除服务器"
                      :disabled="form.time.ntp_servers.length <= 1"
                      @click="removeServer(i)"
                    >−</button>
                    <button
                      v-if="i === form.time.ntp_servers.length - 1"
                      class="server-btn ok"
                      aria-label="添加服务器"
                      :disabled="timeMode !== 'NTP'"
                      @click="addServer"
                    >+</button>
                  </div>
                </div>
                <p v-if="errors.ntp" class="error-text">{{ errors.ntp }}</p>
              </div>
            </div>
          </div>

          <div class="form-actions">
            <button class="btn" :disabled="!dirty || saving" @click="load">撤销修改</button>
            <button class="btn primary" :disabled="!dirty || saving" @click="askSave">
              <AppIcon name="save" :size="15" />
              保存配置
            </button>
          </div>
        </div>
      </section>

      <section v-else-if="tab === 'password'" class="card">
        <div class="card-body">
          <div class="form-rows">
            <div class="form-row">
              <label class="row-label"><i>*</i>原密码</label>
              <div class="row-control">
                <div class="pwd-wrap">
                  <input
                    v-model="oldPassword"
                    class="input"
                    :type="showOld ? 'text' : 'password'"
                    autocomplete="current-password"
                    placeholder="请输入原密码"
                    :class="{ invalid: errors.oldPassword }"
                  />
                  <button class="pwd-eye" type="button" aria-label="显示密码" @click="showOld = !showOld">
                    <AppIcon :name="showOld ? 'eye-off' : 'eye'" :size="15" />
                  </button>
                </div>
                <p v-if="errors.oldPassword" class="error-text">{{ errors.oldPassword }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>密码</label>
              <div class="row-control">
                <div class="pwd-wrap">
                  <input
                    v-model="newPassword"
                    class="input"
                    :type="showNew ? 'text' : 'password'"
                    autocomplete="new-password"
                    placeholder="请输入新密码"
                    :class="{ invalid: errors.newPassword || errors.password }"
                  />
                  <button class="pwd-eye" type="button" aria-label="显示密码" @click="showNew = !showNew">
                    <AppIcon :name="showNew ? 'eye-off' : 'eye'" :size="15" />
                  </button>
                </div>
                <p v-if="errors.newPassword" class="error-text">{{ errors.newPassword }}</p>
                <p v-else-if="errors.password" class="error-text">{{ errors.password }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>确认密码</label>
              <div class="row-control">
                <div class="pwd-wrap">
                  <input
                    v-model="confirmPassword"
                    class="input"
                    :type="showConfirm ? 'text' : 'password'"
                    autocomplete="new-password"
                    placeholder="请再次输入新密码"
                    :class="{ invalid: errors.confirmPassword }"
                  />
                  <button class="pwd-eye" type="button" aria-label="显示密码" @click="showConfirm = !showConfirm">
                    <AppIcon :name="showConfirm ? 'eye-off' : 'eye'" :size="15" />
                  </button>
                </div>
                <p v-if="errors.confirmPassword" class="error-text">{{ errors.confirmPassword }}</p>
              </div>
            </div>
          </div>

          <div class="form-actions">
            <button class="btn primary" :disabled="!dirty || saving" @click="askSave">保存</button>
          </div>
        </div>
      </section>

      <div v-else class="actions-panel">
        <section class="card">
          <div class="card-body">
            <div class="action-row">
              <button class="btn primary action-btn" :disabled="exporting || busy" @click="exportConfig">
                <AppIcon name="download" :size="15" />
                {{ exporting ? '备份中…' : '生成备份' }}
              </button>
              <button class="btn primary action-btn" :disabled="busy" @click="pickImport">
                <AppIcon name="upload" :size="15" />
                上传备份
              </button>
              <button class="btn primary action-btn" :disabled="upgrading" @click="pickUpgrade">
                <AppIcon name="file" :size="15" />
                刷写固件
              </button>
              <button class="btn primary action-btn" @click="moduleUpgradeOpen = true">
                <AppIcon name="channels" :size="15" />
                模块升级
              </button>
            </div>

            <div class="divider"></div>

            <button class="btn danger action-btn" :disabled="busy" @click="confirmKind = 'reboot'">
              <AppIcon name="power" :size="15" />
              重启
            </button>

            <div class="divider"></div>

            <button class="btn danger action-btn" :disabled="busy" @click="confirmKind = 'reset'">
              <AppIcon name="factory" :size="15" />
              恢复出厂
            </button>

            <div v-if="upgrading" class="upgrade-progress">
              <div class="upgrade-top">
                <span>{{ upgradeStage }}</span>
                <b class="mono">{{ Math.round(upgradeProgress) }}%</b>
              </div>
              <div class="progress"><span :style="{ width: upgradeProgress + '%' }"></span></div>
            </div>
          </div>
        </section>

        <Modal
          :open="moduleUpgradeOpen"
          :width="'760px'"
          :closable="!stm32Busy"
          @close="moduleUpgradeOpen = false"
        >
          <template #header>
            <div>
              <h3 class="modal-title">避雷模块固件升级</h3>
              <p class="modal-sub">目标版本 v{{ STM32_TARGET }} · 仅在线模块可升级</p>
            </div>
          </template>

          <div class="stm32-table">
            <div class="stm32-head">
              <label class="cb">
                <input type="checkbox" :checked="allSelected" :disabled="stm32Busy" @change="toggleAll" />
                <span>模块</span>
              </label>
              <span>I²C 地址</span>
              <span>监测通道</span>
              <span>当前固件</span>
              <span>运行状态</span>
              <span>升级状态</span>
            </div>

            <label
              v-for="m in stm32Modules"
              :key="m.module_id"
              class="stm32-row"
              :class="{ disabled: !m.online || stm32Busy }"
            >
              <span class="cb">
                <input
                  v-model="stm32Selected"
                  type="checkbox"
                  :value="m.module_id"
                  :disabled="!m.online || stm32Busy"
                />
                <b>M{{ m.module_id }}</b>
              </span>
              <span class="mono">{{ m.address }}</span>
              <span class="mono">
                CH{{ String(m.channel_ids[0] ?? 0).padStart(2, '0') }}–CH{{
                  String(m.channel_ids[m.channel_ids.length - 1] ?? 0).padStart(2, '0')
                }}
              </span>
              <span class="mono">{{ m.firmware }}</span>
              <StatusBadge :tone="m.online ? 'ok' : 'muted'" :label="m.online ? '在线' : '离线'" plain />
              <span class="stm32-state">
                <template v-if="stm32Status[m.module_id]?.state === 'running'">
                  <span class="state-run mono">{{ stm32Status[m.module_id].progress }}%</span>
                </template>
                <template v-else-if="stm32Status[m.module_id]?.state === 'done'">
                  <span class="state-ok">已完成</span>
                </template>
                <template v-else>
                  <span class="muted">{{ m.firmware === STM32_TARGET ? '已是最新' : '待升级' }}</span>
                </template>
              </span>
            </label>

            <div v-if="!stm32Modules.length" class="stm32-empty">正在读取模块信息…</div>
          </div>

          <div class="version-row stm32-actions">
            <div class="version-box">
              <span>已选模块</span>
              <b>{{ stm32Selected.length }} / {{ selectableModules.length }}</b>
              <em>仅在线模块可升级</em>
            </div>
            <div class="version-actions">
              <button class="btn" :disabled="stm32Busy" @click="pickStm32">
                <AppIcon name="file" :size="15" />选择固件
              </button>
              <button
                class="btn primary"
                :disabled="!stm32File || !stm32Selected.length || stm32Busy"
                @click="askStm32"
              >
                <AppIcon name="upload" :size="15" />开始升级
              </button>
            </div>
          </div>

          <div v-if="stm32File" class="file-chip">
            <AppIcon name="file" :size="15" />
            <span>{{ stm32File.name }}</span>
            <em>{{ (stm32File.size / 1024).toFixed(1) }} KB</em>
            <button class="file-clear" aria-label="移除" @click="stm32File = null">
              <AppIcon name="close" :size="13" />
            </button>
          </div>
          <div v-if="stm32Busy" class="upgrade-progress">
            <div class="upgrade-top">
              <span>{{ stm32Stage }}</span>
              <b class="mono">{{ stm32Overall }}%</b>
            </div>
            <div class="progress"><span :style="{ width: stm32Overall + '%' }"></span></div>
          </div>

          <input ref="stm32Input" class="file-hidden" type="file" accept=".bin,.hex" @change="onStm32Change" />

          <template #footer>
            <button class="btn" :disabled="stm32Busy" @click="moduleUpgradeOpen = false">关闭</button>
          </template>
        </Modal>

        <section class="notice">
          <AppIcon name="info" :size="17" />
          <p>
            维护操作执行前均会二次确认。演示环境中的所有操作均为 mock，
            不会真正重启设备或写入固件，但会写入系统日志以便在「系统通知」中查看。
          </p>
        </section>

        <input ref="importInput" class="file-hidden" type="file" accept=".json,.txt,.cfg" @change="onImportChange" />
        <input ref="upgradeInput" class="file-hidden" type="file" accept=".bin" @change="onUpgradeChange" />
      </div>
    </template>

    <ConfirmDialog
      :open="Boolean(confirmKind)"
      :title="dialog.title"
      :message="dialog.message"
      :detail="dialog.detail"
      :confirm-text="dialog.confirmText"
      :tone="dialog.tone"
      :busy="dialogBusy"
      @confirm="onConfirm"
      @cancel="onCancel"
    />
  </div>
</template>

<style scoped>
.settings-page .tabs-head {
  align-items: center;
  padding-bottom: 0;
  margin-bottom: 24px;
}
.settings-page > .card {
  max-width: 1100px;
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

.form-rows {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.form-row {
  display: grid;
  grid-template-columns: 160px minmax(0, 360px);
  align-items: center;
  gap: 16px;
}
.form-row.align-top {
  align-items: start;
}
.row-label {
  text-align: right;
  font-size: 13px;
  color: var(--ink-2);
}
.row-label i {
  color: var(--danger);
  font-style: normal;
  margin-right: 4px;
}
.row-control {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.row-control .input,
.row-control .select {
  width: 100%;
  height: 36px;
}
.row-control .error-text {
  margin: 0;
}
.switch-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 20px 0;
}
.switch-label {
  font-size: 13px;
  color: var(--ink-2);
}
.pwd-wrap {
  position: relative;
}
.pwd-wrap .input {
  padding-right: 36px;
}
.pwd-eye {
  position: absolute;
  right: 8px;
  top: 50%;
  transform: translateY(-50%);
  border: none;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  display: grid;
  place-items: center;
}
.pwd-eye:hover {
  color: var(--ink);
}
.server-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.server-row {
  display: flex;
  gap: 8px;
}
.server-row .input {
  flex: 1;
}
.server-btn {
  width: 34px;
  height: 36px;
  border: none;
  border-radius: 4px;
  color: #fff;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  flex: none;
}
.server-btn.ok {
  background: var(--ok);
}
.server-btn.danger {
  background: var(--danger);
}
.server-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.conn-state {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 36px;
  flex-wrap: wrap;
}
.conn-state span {
  font-size: 11px;
}
.form-actions {
  display: flex;
  gap: 10px;
  margin-top: 22px;
}

.action-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.action-btn {
  height: 40px;
  padding: 0 20px;
}
.settings-page .action-btn.danger {
  background: var(--danger);
  border-color: var(--danger);
  color: #fff;
}
.settings-page .action-btn.danger:hover {
  background: #dd6161;
  border-color: #dd6161;
  color: #fff;
}
.upgrade-progress {
  margin-top: 16px;
  padding: 14px;
  border: 1px solid var(--brand-line);
  background: var(--brand-soft);
  border-radius: 4px;
}
.upgrade-top {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--brand-strong);
  margin-bottom: 8px;
  font-weight: 600;
}
.upgrade-progress .progress {
  height: 9px;
  background: rgba(64, 158, 255, 0.18);
}

.file-hidden {
  display: none;
}
.file-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 9px 11px;
  border-radius: 4px;
  background: var(--brand-soft);
  border: 1px solid var(--brand-line);
  color: var(--brand-strong);
  font-size: 12px;
}
.file-chip span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.file-chip em {
  font-style: normal;
  font-size: 11px;
  color: var(--ink-3);
}
.file-clear {
  border: none;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  display: grid;
  place-items: center;
}

.stm32-table {
  border: 1px solid var(--line);
  border-radius: 4px;
  overflow-x: auto;
  background: var(--surface);
}
.stm32-head,
.stm32-row {
  display: grid;
  grid-template-columns: 1.05fr 0.85fr 1.15fr 0.85fr 0.85fr 0.9fr;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  min-width: 620px;
  font-size: 12px;
}
.stm32-head {
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  color: var(--ink-3);
  font-size: 11px;
  font-weight: 600;
}
.stm32-row {
  border-bottom: 1px solid var(--line);
  cursor: pointer;
  transition: background 0.15s ease;
}
.stm32-row:last-of-type {
  border-bottom: none;
}
.stm32-row:hover:not(.disabled) {
  background: var(--surface-2);
}
.stm32-row.disabled {
  cursor: not-allowed;
  color: var(--ink-3);
}
.cb {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cb input[type='checkbox'] {
  width: 14px;
  height: 14px;
  accent-color: var(--brand);
  cursor: inherit;
  flex: none;
}
.cb b {
  font-size: 12.5px;
  color: var(--ink);
}
.stm32-state {
  font-size: 11.5px;
}
.state-run {
  color: var(--brand);
  font-weight: 700;
}
.state-ok {
  color: var(--ok);
  font-weight: 600;
}
.stm32-empty {
  padding: 18px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
}
.stm32-actions {
  margin-top: 16px;
}
.version-row {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.version-box {
  padding: 11px 14px;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--surface-2);
  display: flex;
  flex-direction: column;
  min-width: 140px;
}
.version-box span {
  font-size: 10.5px;
  color: var(--ink-3);
  font-weight: 600;
}
.version-box b {
  font-size: 18px;
  color: var(--ink);
}
.version-box em {
  font-style: normal;
  font-size: 10.5px;
  color: var(--ink-3);
}
.version-actions {
  margin-left: auto;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.notice {
  display: flex;
  gap: 10px;
  margin-top: 16px;
  padding: 14px 16px;
  border-radius: var(--r-lg);
  border: 1px solid var(--brand-line);
  background: var(--brand-soft);
}
.notice p {
  font-size: 12px;
  line-height: 1.7;
  color: #2a4f8f;
}
.notice svg {
  flex: none;
  color: var(--brand);
  margin-top: 1px;
}

@media (max-width: 640px) {
  .tab {
    padding: 0 14px;
  }
  .form-row {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .row-label {
    text-align: left;
  }
  .version-actions {
    margin-left: 0;
    width: 100%;
  }
}
</style>
