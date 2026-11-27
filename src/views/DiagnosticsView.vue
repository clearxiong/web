<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import api from '../mock/api'
import { useToast } from '../stores/toast'

const toast = useToast()

const syslog = ref([])
const logTotal = ref(0)
const allTotal = ref(0)
const logPage = ref(1)
const logPageSize = ref(10)
const logPageCount = ref(1)
const jumpPage = ref(1)
const logLoading = ref(false)
const clearing = ref(false)
const clearOpen = ref(false)
const clearMode = ref('filtered')

const filters = reactive({ keyword: '', level: '', start: '', end: '' })

const hasFilters = computed(
  () => Boolean(filters.keyword.trim() || filters.level || filters.start || filters.end)
)

const pages = computed(() => {
  const count = logPageCount.value
  const cur = logPage.value
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1)
  const set = new Set([1, count, cur - 1, cur, cur + 1])
  const list = [...set].filter((p) => p >= 1 && p <= count).sort((a, b) => a - b)
  const out = []
  list.forEach((p, i) => {
    if (i > 0 && p - list[i - 1] > 1) out.push('…')
    out.push(p)
  })
  return out
})

const clearDetail = computed(() => {
  if (clearMode.value === 'all') return `将删除设备保存的全部 ${allTotal.value} 条 Syslog 记录。`
  if (hasFilters.value) return `将删除当前筛选条件下的 ${logTotal.value} 条日志。`
  return `将删除全部 ${logTotal.value} 条日志。`
})

async function loadSyslog() {
  logLoading.value = true
  try {
    const res = await api.getSyslog({
      page: logPage.value,
      page_size: logPageSize.value,
      level: filters.level,
      keyword: filters.keyword.trim(),
      start: filters.start,
      end: filters.end
    })
    syslog.value = res.items
    logTotal.value = res.total
    allTotal.value = res.all_total ?? res.total
    logPageCount.value = res.page_count || 1
    jumpPage.value = logPage.value
  } finally {
    logLoading.value = false
  }
}

function search() {
  logPage.value = 1
  loadSyslog()
}

function reset() {
  filters.keyword = ''
  filters.level = ''
  filters.start = ''
  filters.end = ''
  logPage.value = 1
  loadSyslog()
}

function onPageSize() {
  logPage.value = 1
  loadSyslog()
}

function goPage(p) {
  if (p < 1 || p > logPageCount.value || p === logPage.value) return
  logPage.value = p
  loadSyslog()
}

function onJump() {
  const p = Math.min(Math.max(1, Number(jumpPage.value) || 1), logPageCount.value)
  jumpPage.value = p
  goPage(p)
}

function askClear(mode) {
  clearMode.value = mode
  clearOpen.value = true
}

async function doClear() {
  clearing.value = true
  try {
    const res = await api.clearSyslog(
      clearMode.value === 'all'
        ? {}
        : {
            level: filters.level,
            keyword: filters.keyword.trim(),
            start: filters.start,
            end: filters.end
          }
    )
    clearOpen.value = false
    logPage.value = 1
    await loadSyslog()
    toast.success(`已清除 ${res.cleared} 条系统日志`)
  } finally {
    clearing.value = false
  }
}

onMounted(loadSyslog)
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">系统通知</h1>
    </div>

    <div class="filters">
      <div class="filter-item">
        <label>关键字</label>
        <input
          v-model="filters.keyword"
          class="input kw"
          type="text"
          placeholder="请输入ID / 内容 / 操作人"
          @keyup.enter="search"
        />
      </div>
      <div class="filter-item">
        <label>日期</label>
        <input v-model="filters.start" class="input date" type="date" />
        <span class="sep">-</span>
        <input v-model="filters.end" class="input date" type="date" />
      </div>
      <div class="filter-item">
        <label>类型</label>
        <select v-model="filters.level" class="select type">
          <option value="">请选择</option>
          <option value="INFO">通知</option>
          <option value="WARN">警告</option>
          <option value="ERROR">错误</option>
        </select>
      </div>
    </div>

    <div class="actions">
      <button class="btn primary" @click="search">
        <AppIcon name="search" :size="15" />搜索
      </button>
      <button class="btn" @click="reset">
        <AppIcon name="refresh" :size="15" />重置
      </button>
      <button class="btn danger" :disabled="logTotal === 0" @click="askClear('filtered')">
        清除当前日志
      </button>
      <button class="btn danger" :disabled="allTotal === 0" @click="askClear('all')">
        清除所有日志
      </button>
    </div>

    <section class="card log-card">
      <div class="table-wrap">
        <table class="data log-table">
          <thead>
            <tr>
              <th style="width: 80px">ID</th>
              <th style="width: 120px">类型</th>
              <th>内容</th>
              <th style="width: 140px">操作人</th>
              <th style="width: 200px">日期</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="log in syslog" :key="log.log_id">
              <td class="mono">{{ log.log_id }}</td>
              <td>
                <span class="log-type" :class="log.level.toLowerCase()">{{ log.level_label }}</span>
              </td>
              <td class="log-msg">{{ log.message }}</td>
              <td class="mono">{{ log.operator }}</td>
              <td class="mono nowrap">{{ log.time }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <EmptyState
        v-if="!logLoading && !syslog.length"
        icon="events"
        title="没有符合条件的系统日志"
        desc="调整关键字、日期或类型后重新搜索"
      />
      <div v-if="logLoading" class="empty">正在读取系统日志…</div>

      <div v-else-if="syslog.length" class="log-pager">
        <span class="pager-total">共 {{ logTotal }} 条</span>
        <select v-model.number="logPageSize" class="select pager-size" @change="onPageSize">
          <option :value="10">10条/页</option>
          <option :value="20">20条/页</option>
          <option :value="50">50条/页</option>
        </select>
        <button class="pg" :disabled="logPage <= 1" aria-label="上一页" @click="goPage(logPage - 1)">
          <AppIcon name="chevron" :size="14" style="transform: rotate(180deg)" />
        </button>
        <template v-for="(p, i) in pages" :key="i">
          <span v-if="p === '…'" class="pg-gap">…</span>
          <button v-else class="pg" :class="{ active: p === logPage }" @click="goPage(p)">
            {{ p }}
          </button>
        </template>
        <button
          class="pg"
          :disabled="logPage >= logPageCount"
          aria-label="下一页"
          @click="goPage(logPage + 1)"
        >
          <AppIcon name="chevron" :size="14" />
        </button>
        <span class="pager-jump">
          前往
          <input v-model.number="jumpPage" class="input jump-input" @keyup.enter="onJump" @blur="onJump" />
          页
        </span>
      </div>
    </section>

    <ConfirmDialog
      :open="clearOpen"
      :title="clearMode === 'all' ? '清除所有日志？' : '清除当前日志？'"
      :message="
        clearMode === 'all'
          ? '将删除当前设备保存的全部 Syslog 记录，此操作不可恢复。'
          : '将删除当前筛选条件下的日志，此操作不可恢复。'
      "
      :detail="clearDetail"
      confirm-text="清除"
      tone="danger"
      :busy="clearing"
      @confirm="doClear"
      @cancel="clearOpen = false"
    />
  </div>
</template>

<style scoped>
.filters {
  display: flex;
  align-items: center;
  gap: 12px 24px;
  flex-wrap: wrap;
  padding: 4px 0 0;
}
.filter-item {
  display: flex;
  align-items: center;
  gap: 10px;
}
.filter-item label {
  font-size: 13px;
  color: var(--ink-2);
  white-space: nowrap;
}
.kw {
  width: 300px;
}
.date {
  width: 150px;
}
.type {
  width: 140px;
}
.sep {
  color: var(--ink-3);
}
.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 16px 0 18px;
}
.actions .btn.danger {
  background: #f56c6c;
  border-color: #f56c6c;
  color: #fff;
}
.actions .btn.danger:hover:not(:disabled) {
  background: #f78989;
  border-color: #f78989;
  color: #fff;
}
.log-card {
  overflow: hidden;
}
.log-table td.log-msg {
  color: var(--ink-2);
  min-width: 320px;
}
.log-type {
  font-size: 12.5px;
  font-weight: 600;
}
.log-type.info {
  color: var(--ok);
}
.log-type.warn {
  color: #e6a23c;
}
.log-type.error {
  color: var(--danger);
}
.log-pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border-top: 1px solid var(--line);
}
.pager-total {
  font-size: 12px;
  color: var(--ink-3);
  margin-right: 4px;
}
.pager-size {
  width: 104px;
  height: 30px;
  font-size: 12px;
}
.pg {
  min-width: 30px;
  height: 30px;
  padding: 0 8px;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: all 0.14s;
}
.pg:hover:not(:disabled) {
  border-color: var(--brand-line);
  color: var(--brand);
}
.pg.active {
  background: var(--brand);
  border-color: var(--brand);
  color: #fff;
}
.pg:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.pg-gap {
  color: var(--ink-3);
  padding: 0 3px;
  font-size: 12px;
}
.pager-jump {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 6px;
  font-size: 12px;
  color: var(--ink-3);
}
.jump-input {
  width: 48px;
  height: 30px;
  padding: 0 4px;
  text-align: center;
}
@media (max-width: 720px) {
  .kw {
    width: 100%;
  }
  .filter-item {
    width: 100%;
  }
  .date {
    flex: 1;
    width: auto;
    min-width: 0;
  }
  .type {
    width: 100%;
  }
}
</style>
