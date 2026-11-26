<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import StatusBadge from '../components/StatusBadge.vue'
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
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">网络管理</h1>
      <div class="row">
        <button class="btn" :disabled="!dirty" @click="load">撤销修改</button>
        <button class="btn primary" :disabled="!dirty || saving" @click="askSave">
          <AppIcon name="save" :size="15" />
          保存配置
        </button>
      </div>
    </div>

    <div v-if="!form" class="card"><div class="empty">正在读取网络配置…</div></div>

    <template v-else>
      <div class="grid cols-2 net-grid">
        <section class="card">
          <div class="card-head">
            <h3 class="card-title">网络配置</h3>
            <button
              class="switch"
              :class="{ on: form.network.dhcp }"
              aria-label="DHCP 开关"
              @click="form.network.dhcp = !form.network.dhcp"
            ></button>
          </div>
          <div class="card-body">
            <div class="row between dhcp-row">
              <span>DHCP 客户端</span>
              <StatusBadge
                :tone="form.network.dhcp ? 'ok' : 'muted'"
                :label="form.network.dhcp ? '已启用（自动获取）' : '已关闭（手动）'"
                plain
              />
            </div>
            <div class="form-grid">
              <div class="field">
                <label>IPv4 地址</label>
                <input v-model.trim="form.network.ip" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.ip }" />
                <p v-if="errors.ip" class="error-text">{{ errors.ip }}</p>
              </div>
              <div class="field">
                <label>子网掩码</label>
                <input v-model.trim="form.network.mask" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.mask }" />
                <p v-if="errors.mask" class="error-text">{{ errors.mask }}</p>
              </div>
              <div class="field">
                <label>默认网关</label>
                <input v-model.trim="form.network.gateway" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.gateway }" />
                <p v-if="errors.gateway" class="error-text">{{ errors.gateway }}</p>
              </div>
              <div class="field">
                <label>DNS 服务器</label>
                <input v-model.trim="form.network.dns" class="input mono" :disabled="form.network.dhcp" :class="{ invalid: errors.dns }" />
                <p v-if="errors.dns" class="error-text">{{ errors.dns }}</p>
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <h3 class="card-title">网络状态</h3>
            <StatusBadge tone="ok" label="网络已连接" live />
          </div>
          <div class="card-body">
            <dl class="net-list">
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
      </div>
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
.dhcp-row {
  margin-bottom: 14px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2);
}
.net-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 22px;
  margin: 0;
}
.net-list > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px dashed var(--line);
  min-width: 0;
}
.net-list dt {
  font-size: 12px;
  color: var(--ink-3);
  flex: none;
}
.net-list dd {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1100px) {
  .grid.cols-2.net-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .net-list {
    grid-template-columns: 1fr;
  }
}
</style>
