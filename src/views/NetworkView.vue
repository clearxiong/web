<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'

const toast = useToast()

const form = ref(null)
const original = ref('')
const diag = ref(null)
const errors = reactive({})
const saving = ref(false)
const confirmOpen = ref(false)
const tab = ref('config')

const tabs = [
  { key: 'config', label: '网络配置' },
  { key: 'status', label: '网络状态' }
]

const dirty = computed(() => form.value && JSON.stringify(form.value) !== original.value)

function clearErrors() {
  Object.keys(errors).forEach((k) => delete errors[k])
}

function isValidIp(value) {
  const parts = String(value).split('.')
  if (parts.length !== 4) return false
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255)
}

function validate() {
  clearErrors()
  const network = form.value.network
  if (!network.dhcp) {
    if (!isValidIp(network.ip)) errors.ip = '请输入合法的 IPv4 地址'
    if (!isValidIp(network.mask)) errors.mask = '请输入合法的子网掩码'
    if (!isValidIp(network.gateway)) errors.gateway = '请输入合法的默认网关'
    if (network.dns && !isValidIp(network.dns)) errors.dns = '请输入合法的 DNS 地址'
  }
  return Object.keys(errors).length === 0
}

async function load() {
  const [config, diagnostics] = await Promise.all([api.getConfig(), api.getDiagnostics()])
  form.value = config
  diag.value = diagnostics
  original.value = JSON.stringify(config)
  clearErrors()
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
    const payload = JSON.parse(JSON.stringify(form.value))
    form.value = await api.saveConfig(payload)
    original.value = JSON.stringify(form.value)
    confirmOpen.value = false
    toast.success('网络配置已保存并生效')
  } catch (err) {
    toast.error(err.message || '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page network-page">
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

    <div v-if="!form" class="card"><div class="empty">正在读取网络配置…</div></div>

    <template v-else>
      <section v-if="tab === 'config'" class="card form-card">
        <div class="card-body">
          <div class="form-rows">
            <div class="form-row">
              <label class="row-label"><i>*</i>IP</label>
              <div class="row-control">
                <input v-model.trim="form.network.ip" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.ip }" />
                <p v-if="errors.ip" class="error-text">{{ errors.ip }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>子网掩码</label>
              <div class="row-control">
                <input v-model.trim="form.network.mask" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.mask }" />
                <p v-if="errors.mask" class="error-text">{{ errors.mask }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>网关</label>
              <div class="row-control">
                <input v-model.trim="form.network.gateway" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.gateway }" />
                <p v-if="errors.gateway" class="error-text">{{ errors.gateway }}</p>
              </div>
            </div>
            <div class="form-row">
              <label class="row-label"><i>*</i>DNS</label>
              <div class="row-control">
                <input v-model.trim="form.network.dns" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.dns }" />
                <p v-if="errors.dns" class="error-text">{{ errors.dns }}</p>
              </div>
            </div>
          </div>

          <div class="divider"></div>

          <div class="dhcp-row">
            <span class="dhcp-label">DHCP 客户端</span>
            <button
              class="switch"
              :class="{ on: form.network.dhcp }"
              aria-label="DHCP 开关"
              @click="form.network.dhcp = !form.network.dhcp"
            ></button>
            <span class="dhcp-hint">{{ form.network.dhcp ? '由路由器自动分配地址' : '手动填写网络参数' }}</span>
          </div>

          <div class="form-actions">
            <button class="btn primary" :disabled="!dirty || saving" @click="askSave">保存</button>
          </div>
        </div>
      </section>

      <section v-else class="card status-card">
        <div class="card-head">
          <h3 class="card-title">网络状态</h3>
        </div>
        <div class="card-body">
          <dl class="status-list">
            <div><dt>链路速率</dt><dd>{{ diag?.network.link || '—' }}</dd></div>
            <div><dt>当前 IPv4</dt><dd class="mono">{{ diag?.network.ip || form.network.ip }}</dd></div>
            <div><dt>MAC 地址</dt><dd class="mono">{{ diag?.network.mac || '—' }}</dd></div>
            <div><dt>DHCP</dt><dd>{{ diag?.network.dhcp ? '已启用' : '手动配置' }}</dd></div>
            <div><dt>默认网关</dt><dd class="mono">{{ form.network.gateway }}</dd></div>
            <div><dt>DNS 服务器</dt><dd class="mono">{{ form.network.dns }}</dd></div>
            <div><dt>I²C 速率</dt><dd>{{ diag?.system.i2c_speed || '—' }}</dd></div>
            <div><dt>运行时间</dt><dd class="mono">{{ diag?.system.uptime_text || '—' }}</dd></div>
          </dl>
        </div>
      </section>
    </template>

    <ConfirmDialog
      :open="confirmOpen"
      title="保存网络配置？"
      message="将写入 DHCP 与 IPv4 参数，并应用到当前设备。"
      detail="网络参数变更可能导致当前会话中断，请确认配置无误后再保存。"
      confirm-text="保存并应用"
      tone="primary"
      :busy="saving"
      @confirm="doSave"
      @cancel="confirmOpen = false"
    />
  </div>
</template>

<style scoped>
.network-page .tabs-head {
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
  font-size: 14px;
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

.status-card .card-title {
  font-size: 17px;
}
.form-rows {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 560px;
}
.form-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 360px);
  align-items: center;
  gap: 16px;
}
.row-label {
  text-align: left;
  font-size: 14px;
  font-weight: 700;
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
.row-control .input {
  width: 100%;
  height: 36px;
}
.row-control .input:disabled {
  color: var(--ink-2);
  -webkit-text-fill-color: var(--ink-2);
}
.row-control .error-text {
  margin: 0;
}
.divider {
  margin: 22px 0;
}
.dhcp-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.dhcp-label {
  font-size: 13px;
  color: var(--ink-2);
}
.dhcp-hint {
  font-size: 12px;
  color: var(--ink-3);
}
.form-actions {
  margin-top: 26px;
}

.status-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 22px;
  margin: 0;
  max-width: 860px;
}
.status-list > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px dashed var(--line);
  min-width: 0;
}
.status-list dt {
  font-size: 12px;
  color: var(--ink-3);
  flex: none;
}
.status-list dd {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  .status-list {
    grid-template-columns: 1fr;
  }
}
</style>
