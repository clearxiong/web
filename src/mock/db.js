// Mock 数据源：模拟 ESP32 本地数据快照。
// 所有页面只通过 api.js 取数，接入真实固件时替换 api.js 即可。

const CHANNEL_COUNT = 16
const MODULE_COUNT = 4
const QUEUE_CAPACITY = 64

function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const rand = mulberry32(20261124)
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min
const pick = (list) => list[Math.floor(rand() * list.length)]
const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

const START = Date.now()
const DAY = 24 * 60 * 60 * 1000
const pad = (n) => String(n).padStart(2, '0')

function iso(ms) {
  return new Date(ms).toISOString()
}

function formatDate(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function formatDateTime(ms) {
  const d = new Date(ms)
  return `${formatDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export const EVENT_TYPES = {
  SURGE_TRIGGER: { key: 'SURGE_TRIGGER', label: '浪涌触发事件', short: '浪涌触发' },
  LIFE_LOW: { key: 'LIFE_LOW', label: '寿命低于阈值', short: '寿命告警' },
  COMM_ERROR: { key: 'COMM_ERROR', label: '通信异常', short: '通信异常' },
  MODULE_OFFLINE: { key: 'MODULE_OFFLINE', label: '模块离线', short: '模块离线' },
  QUEUE_OVERFLOW: { key: 'QUEUE_OVERFLOW', label: '队列溢出', short: '队列溢出' }
}

export const EVENT_LEVELS = {
  1: { label: '一般', tone: 'muted' },
  2: { label: '重要', tone: 'warn' },
  3: { label: '严重', tone: 'danger' }
}

export const LOG_LEVELS = {
  INFO: { label: '通知', tone: 'info' },
  WARN: { label: '警告', tone: 'warn' },
  ERROR: { label: '错误', tone: 'danger' }
}

export const CHANNEL_STATUS = {
  NORMAL: { key: 'NORMAL', label: '正常', tone: 'ok' },
  ALARM: { key: 'ALARM', label: '告警', tone: 'warn' },
  FAIL: { key: 'FAIL', label: '通道异常', tone: 'danger' },
  OFFLINE: { key: 'OFFLINE', label: '模块离线', tone: 'muted' },
  UNKNOWN: { key: 'UNKNOWN', label: '未知', tone: 'info' }
}

const MODULE_META = [
  { module_id: 1, address: '0x20', firmware: '1.4.2' },
  { module_id: 2, address: '0x21', firmware: '1.4.2' },
  { module_id: 3, address: '0x22', firmware: '1.4.1' },
  { module_id: 4, address: '0x23', firmware: '1.4.2' }
]

// 4 个 STM32 采集模块的安装区域，通道位置以「区域 + 第 n 路」表示
const MODULE_LOCATIONS = [
  'A 区弱电井 · 1F',
  'B 区机柜 · 1F',
  'C 区室外立杆 · 东侧',
  'D 区监控机房'
]

// 16 路防雷通道：每路一块 SPD，寿命、浪涌计数各自独立
// alias 是现场给通道起的别称，按所保护的回路命名
// surge_count 是出厂以来的累计浪涌次数，按真实场景每路每月 0–2 次、投运约两年估算
const CHANNEL_BASE = [
  { alias: '总进线配电', life_percent: 96, surge_count: 18 },
  { alias: '照明回路', life_percent: 94, surge_count: 9 },
  { alias: '空调配电', life_percent: 91, surge_count: 26 },
  { alias: '插座回路', life_percent: 88, surge_count: 6 },
  { alias: 'UPS 进线', life_percent: 93, surge_count: 14 },
  { alias: '交换机柜', life_percent: 90, surge_count: 11 },
  { alias: '监控主机', life_percent: 84, surge_count: 21 },
  { alias: '门禁控制器', life_percent: 81, surge_count: 4 },
  { alias: '东侧摄像机', life_percent: 79, surge_count: 23 },
  { alias: '球场照明', life_percent: 76, surge_count: 12 },
  { alias: '室外配电箱', life_percent: 72, surge_count: 8 },
  { alias: '周界报警', life_percent: 68, surge_count: 5 },
  { alias: '监控服务器', life_percent: 95, surge_count: 16 },
  { alias: '存储阵列', life_percent: 92, surge_count: 7 },
  { alias: '机房空调', life_percent: 89, surge_count: 19 },
  { alias: '消防主机', life_percent: 86, surge_count: 3 }
]

const state = {
  bootId: 47,
  bootedAt: START - (6 * DAY + 4 * 60 * 60 * 1000 + 23 * 60 * 1000),
  tempC: 38.4,
  totalTx: 0,
  events: [],
  nextEventId: 1,
  syslog: [],
  nextLogId: 1,
  channels: [],
  modules: [],
  config: null,
  eventsGenerated: false
}

// ---------------- 通道与模块 ----------------
function buildChannels() {
  return CHANNEL_BASE.map((base, idx) => {
    const i = idx + 1
    const moduleId = Math.ceil(i / 4)
    const lineNo = ((i - 1) % 4) + 1
    let forced = ''
    let fault = 0
    if (i === 6) {
      // CH06 反馈异常
      forced = 'FAIL'
      fault = 0x0310
    } else if (i === 9) {
      // CH09 状态暂不可确认
      forced = 'UNKNOWN'
      fault = 0x0500
    }
    return {
      channel_id: i,
      name: `CH${pad(i)}`,
      alias: base.alias,
      module_id: moduleId,
      module_address: MODULE_META[moduleId - 1].address,
      location: `${MODULE_LOCATIONS[moduleId - 1]} · ${lineNo} 路`,
      life_percent: base.life_percent,
      alarm_threshold: 80,
      reset_mode: base.reset_mode || 'Accumulate',
      surge_count: base.surge_count,
      communication_state: 'ONLINE',
      forced_status: forced,
      fault_code: fault,
      last_event_time: null,
      last_event_at: 0,
      alarm_until: 0
    }
  })
}

function buildModules() {
  return MODULE_META.map((meta, idx) => {
    const channelIds = [idx * 4 + 1, idx * 4 + 2, idx * 4 + 3, idx * 4 + 4]
    return {
      ...meta,
      online: true,
      heartbeat_counter: randInt(180000, 420000),
      communication_error_count: idx === 2 ? 37 : randInt(0, 9),
      crc_error_count: idx === 2 ? 12 : randInt(0, 3),
      restart_count: idx === 1 ? 2 : randInt(0, 1),
      pending_event_count: randInt(0, 3),
      queue_capacity: QUEUE_CAPACITY,
      event_overflow_count: idx === 1 ? 1 : 0,
      last_communication_time: iso(START - randInt(1, 4) * 1000),
      channel_ids: channelIds
    }
  })
}

// ---------------- 事件 ----------------
// channelId 为 null 表示模块级事件（队列溢出 / 模块离线 / 通信异常），不占用任何通道
function makeEvent(ms, channelId, type, level, moduleId = null) {
  const channel = channelId ? state.channels[channelId - 1] : null
  const owner = channel ? channel.module_id : moduleId
  const id = state.nextEventId++
  return {
    event_id: id,
    event_id_text: pad(id).padStart(6, '0'),
    boot_id: state.bootId,
    event_counter: channel ? channel.surge_count + 1 : null,
    module_id: owner,
    channel_id: channel ? channel.channel_id : null,
    channel_name: channel ? channel.name : '—',
    event_type: type,
    event_level: level,
    device_timestamp: iso(ms),
    timestamp_ms: ms,
    time_quality: 'TIME_VALID',
    module_tick: randInt(120000, 990000),
    event_flags:
      type === 'QUEUE_OVERFLOW'
        ? '0x0081'
        : type === 'MODULE_OFFLINE'
          ? '0x0080'
          : type === 'COMM_ERROR'
            ? '0x0040'
            : type === 'LIFE_LOW'
              ? '0x0100'
              : '0x0001',
    acknowledged: rand() > 0.12,
    uploaded: rand() > 0.3
  }
}

// 近 12 个月每月的浪涌次数：真实部署里多数月份 0–4 次，雷雨季偶发 6–8 次
const MONTH_SURGE = [1, 0, 2, 3, 5, 8, 6, 3, 1, 0, 2, 4]
// 模块级事件按年只发生少量几次
const YEAR_MODULE_EVENTS = [
  { type: 'COMM_ERROR', level: 2, count: 6 },
  { type: 'MODULE_OFFLINE', level: 3, count: 3 },
  { type: 'QUEUE_OVERFLOW', level: 3, count: 2 }
]
const YEAR_LIFE_LOW = 4

function monthRanges() {
  const now = new Date()
  const list = []
  for (let i = 11; i >= 0; i--) {
    list.push({
      from: new Date(now.getFullYear(), now.getMonth() - i, 1).getTime(),
      to:
        i === 0
          ? now.getTime()
          : new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime() - 1
    })
  }
  return list
}

function seedEvents() {
  const weights = state.channels.map((c) => c.surge_count + 20)
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  const channelPick = () => {
    let r = rand() * totalWeight
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]
      if (r <= 0) return state.channels[i]
    }
    return state.channels[0]
  }

  const list = []
  const months = monthRanges()

  const surgeAt = (ms) => {
    const ch = channelPick()
    const level = rand() > 0.82 ? 2 : 1
    const event = makeEvent(ms, ch.channel_id, 'SURGE_TRIGGER', level)
    ch.surge_count += 1
    event.event_counter = ch.surge_count
    list.push(event)
  }

  months.forEach((month, index) => {
    const count = MONTH_SURGE[index]
    if (!count) return
    // 一场雷雨会在同一天连续触发几次，先按雷雨日聚合再摊到具体时刻
    const stormDays = Math.max(1, Math.ceil(count / 3))
    const days = []
    for (let d = 0; d < stormDays; d++) days.push(randInt(month.from, month.to))
    for (let i = 0; i < count; i++) {
      const base = new Date(days[i % stormDays])
      const ts = new Date(
        base.getFullYear(),
        base.getMonth(),
        base.getDate(),
        randInt(12, 23),
        randInt(0, 59),
        randInt(0, 59)
      ).getTime()
      surgeAt(Math.min(month.to, ts))
    }
  })

  YEAR_MODULE_EVENTS.forEach(({ type, level, count }) => {
    for (let i = 0; i < count; i++) {
      const ms = randInt(months[0].from, months[months.length - 1].to)
      list.push(makeEvent(ms, null, type, level, randInt(1, MODULE_COUNT)))
    }
  })

  for (let i = 0; i < YEAR_LIFE_LOW; i++) {
    const ms = randInt(months[0].from, months[months.length - 1].to)
    const ch = channelPick()
    list.push(makeEvent(ms, ch.channel_id, 'LIFE_LOW', 2))
  }

  list.sort((a, b) => a.timestamp_ms - b.timestamp_ms)
  list.forEach((e) => {
    if (!e.channel_id) return
    const ch = state.channels[e.channel_id - 1]
    if (e.timestamp_ms > ch.last_event_at) {
      ch.last_event_at = e.timestamp_ms
      ch.last_event_time = e.device_timestamp
    }
  })
  state.events = list
}

// ---------------- 系统日志 ----------------
const LOG_TEMPLATES = [
  { level: 'INFO', source: 'system', message: '系统启动完成，进入正常监测状态' },
  { level: 'INFO', source: 'i2c', message: 'I²C 总线扫描完成，发现 4 个采集模块' },
  { level: 'WARN', source: 'i2c', message: '模块 3（0x22）CRC 校验失败，已触发重传' },
  { level: 'INFO', source: 'event', message: '事件队列巡检完成，无积压' },
  { level: 'WARN', source: 'life', message: '通道 CH11 剩余寿命低于告警阈值，状态置为告警' },
  { level: 'INFO', source: 'storage', message: '事件日志追加写入成功（4 条）' },
  { level: 'ERROR', source: 'storage', message: '统计文件校验失败，已从事件日志重建' },
  { level: 'INFO', source: 'upload', message: 'HTTP 上报连接正常，批次确认成功' },
  { level: 'WARN', source: 'upload', message: '上报对端响应超时，已加入重试队列' },
  { level: 'INFO', source: 'network', message: 'DHCP 租约续期成功' },
  { level: 'WARN', source: 'event', message: '模块 2 事件队列剩余空间低于 20%' },
  { level: 'INFO', source: 'system', message: 'NTP 时间同步完成，时间可信度为 TIME_VALID' },
  { level: 'ERROR', source: 'i2c', message: '模块 3 连续 5 次无响应，判定为离线 4.2 秒' },
  { level: 'INFO', source: 'system', message: '模块 3 恢复上线，补读未确认事件 2 条' },
  { level: 'INFO', source: 'diagnostics', message: '设备自检完成，未发现硬件故障' },
  { level: 'INFO', source: 'system', message: '用户 admin 登录成功', operator: 'admin' },
  { level: 'INFO', source: 'system', message: '用户 admin 退出登录', operator: 'admin' }
]
const SOURCE_LABEL = {
  system: '系统',
  i2c: 'I²C',
  event: '事件',
  life: '寿命',
  storage: '存储',
  upload: '上报',
  network: '网络',
  diagnostics: '自检',
  module: '模块'
}

function seedSyslog() {
  const list = []
  const COUNT = 36
  for (let i = 0; i < COUNT; i++) {
    const tpl = LOG_TEMPLATES[Math.floor(rand() * LOG_TEMPLATES.length)]
    const ms = START - randInt(0, 7 * DAY)
    list.push({
      log_id: state.nextLogId++,
      level: tpl.level,
      source: tpl.source,
      source_label: SOURCE_LABEL[tpl.source],
      operator: tpl.operator || 'sys',
      message: tpl.message,
      timestamp_ms: ms,
      time: formatDateTime(ms)
    })
  }
  list.sort((a, b) => b.timestamp_ms - a.timestamp_ms)
  state.syslog = list
}

// ---------------- 配置 ----------------
function seedConfig() {
  const nowMs = Date.now()
  state.config = {
    system: {
      name: '16CH-SPD-001',
      description: '16 Channel IP PoE Surge Protector',
      model: 'Procet SD-504/524 系列 · 16 通道版本',
      serial: 'PROCET-SD16-2026-0001',
      mac: 'A4:CF:12:8D:6E:20',
      location: 'A 区弱电井 · 1F',
      contact: '运维一组 · 王工'
    },
    time: {
      mode: 'NTP',
      ntp_server: 'ntp.aliyun.com',
      timezone: 'UTC+08:00 中国标准时间',
      manual_time: formatDateTime(nowMs),
      quality: 'TIME_VALID',
      last_sync: formatDateTime(nowMs - 26 * 60 * 1000)
    },
    network: {
      dhcp: true,
      ip: '192.168.1.1',
      mask: '255.255.255.0',
      gateway: '192.168.1.254',
      dns: '223.5.5.5'
    },
    account: {
      username: 'admin',
      auto_logout: 300,
      last_login: formatDateTime(nowMs - 12 * 60 * 1000)
    },
    environment: {
      temp_unit: 'C'
    },
    upload: {
      protocol: 'MQTT',
      host: '10.20.0.15',
      port: 1883,
      interval_seconds: 30,
      enabled: true,
      secret: '••••••••',
      state: 'connected',
      last_success: formatDateTime(nowMs - 18 * 1000)
    }
  }
}

// ---------------- 初始化 ----------------
function ensureInit() {
  if (state.eventsGenerated) return
  state.channels = buildChannels()
  state.modules = buildModules()
  seedEvents()
  seedSyslog()
  seedConfig()
  state.eventsGenerated = true
}

ensureInit()

// ---------------- 派生数据 ----------------
function channelView(ch) {
  const mod = state.modules.find((m) => m.module_id === ch.module_id)
  const now = Date.now()
  const lowLife = ch.life_percent < ch.alarm_threshold
  let status = 'NORMAL'
  let stateLabel = '正常'

  if (!mod || !mod.online) {
    status = 'OFFLINE'
    stateLabel = '模块离线'
  } else if (ch.forced_status) {
    status = ch.forced_status
    stateLabel = status === 'FAIL' ? '通道异常' : '未知'
  } else if (lowLife) {
    status = 'ALARM'
    stateLabel = '寿命告警'
  } else if (ch.alarm_until > now) {
    status = 'ALARM'
    stateLabel = '浪涌触发'
  }

  const health =
    status === 'FAIL' || status === 'OFFLINE'
      ? 'fault'
      : ch.life_percent < 80
        ? 'warning'
        : ch.life_percent < 90
          ? 'attention'
          : 'good'

  const healthText =
    status === 'OFFLINE'
      ? '所属模块离线，该通道暂不可监测'
      : status === 'FAIL'
        ? '通道反馈异常，请检查接线与器件'
        : status === 'UNKNOWN'
          ? '通道状态暂不可确认，等待下一次采集'
          : status === 'ALARM'
            ? lowLife
              ? '剩余寿命低于告警阈值，建议安排巡检或更换'
              : '刚捕获到浪涌触发，通道仍在正常工作'
            : '剩余寿命充足，监测正常'

  return {
    ...ch,
    status,
    status_label: CHANNEL_STATUS[status]?.label || status,
    state_label: stateLabel,
    health,
    health_text: healthText
  }
}

function moduleView(m) {
  const pending = Math.min(m.queue_capacity, m.pending_event_count)
  return {
    ...m,
    status: m.online ? 'NORMAL' : 'OFFLINE',
    status_label: m.online ? '在线' : '离线',
    online_label: m.online ? '在线' : '离线',
    queue_used: pending,
    queue_free: m.queue_capacity - pending,
    last_comm_ago: Math.max(1, Math.round((Date.now() - new Date(m.last_communication_time).getTime()) / 1000))
  }
}

function deviceView() {
  const channels = state.channels.map(channelView)
  const onlineModules = state.modules.filter((m) => m.online).length
  const faultChannels = channels.filter((c) => ['FAIL', 'OFFLINE'].includes(c.status))
  const unknownChannels = channels.filter((c) => c.status === 'UNKNOWN')
  const lastEvent = state.events[state.events.length - 1]
  const uptime = Math.floor((Date.now() - state.bootedAt) / 1000)
  const totalEvents = state.channels.reduce((sum, c) => sum + c.surge_count, 0)
  return {
    device: {
      ...state.config.system,
      firmware: 'v1.0.0',
      firmware_build: '2026-11-12',
      boot_id: state.bootId,
      uptime_seconds: uptime,
      uptime_text: formatUptime(uptime),
      system_time: formatDateTime(Date.now()),
      temperature_c: Number(state.tempC.toFixed(1)),
      temp_unit: state.config.environment.temp_unit,
      online_modules: onlineModules,
      total_modules: MODULE_COUNT,
      channel_count: CHANNEL_COUNT,
      total_event_count: totalEvents,
      fault_count: faultChannels.length + unknownChannels.length,
      last_event_time: lastEvent ? formatDateTime(lastEvent.timestamp_ms) : '—',
      last_event_ago: lastEvent ? ago(lastEvent.timestamp_ms) : '—',
      upload_state: state.config.upload.enabled ? state.config.upload.state : 'disabled',
      upload_protocol: state.config.upload.protocol,
      network_state: 'connected',
      storage_state: 'normal'
    },
    modules: state.modules.map(moduleView),
    channels
  }
}

function formatUptime(sec) {
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return d > 0 ? `${d} 天 ${h} 小时 ${m} 分` : `${h} 小时 ${m} 分`
}

function ago(ms) {
  const diff = Math.max(0, Date.now() - ms)
  if (diff < 60 * 1000) return `${Math.max(1, Math.floor(diff / 1000))} 秒前`
  if (diff < 3600 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
  return `${Math.floor(diff / 86400000)} 天前`
}

function statistics() {
  const channels = state.channels
  const daily = []
  for (let i = 29; i >= 0; i--) {
    const dayStart = new Date(START - i * DAY)
    dayStart.setHours(0, 0, 0, 0)
    const key = formatDate(dayStart.getTime())
    const count = state.events.filter(
      (e) => e.event_type === 'SURGE_TRIGGER' && formatDate(e.timestamp_ms) === key
    ).length
    daily.push({ date: key, label: key.slice(5), count })
  }

  const monthly = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
    monthly.push({
      month: key,
      label: `${d.getMonth() + 1}月`,
      count: state.events.filter(
        (e) => e.event_type === 'SURGE_TRIGGER' && formatDate(e.timestamp_ms).slice(0, 7) === key
      ).length
    })
  }

  const typeCount = {}
  Object.keys(EVENT_TYPES).forEach((k) => (typeCount[k] = 0))
  state.events.forEach((e) => (typeCount[e.event_type] = (typeCount[e.event_type] || 0) + 1))

  const moduleCounts = state.modules.map((m) => ({
    module_id: m.module_id,
    label: `模块 ${m.module_id}`,
    count: channels
      .filter((c) => c.module_id === m.module_id)
      .reduce((sum, c) => sum + c.surge_count, 0)
  }))

  return {
    total_event_count: channels.reduce((sum, c) => sum + c.surge_count, 0),
    channel_event_count: channels.map((c) => ({
      channel_id: c.channel_id,
      label: c.name,
      count: c.surge_count
    })),
    module_event_count: moduleCounts,
    daily_event_count: daily[daily.length - 1].count,
    monthly_event_count: monthly[monthly.length - 1].count,
    high_level_count: state.events.filter((e) => e.event_level >= 2).length,
    life_alarm_count: channels.filter((c) => c.life_percent < c.alarm_threshold).length,
    module_offline_count: state.syslog.filter((l) => l.message.includes('离线')).length,
    event_overflow_count: state.modules.reduce((s, m) => s + m.event_overflow_count, 0),
    daily,
    monthly,
    type_distribution: Object.entries(typeCount).map(([key, count]) => ({
      key,
      label: EVENT_TYPES[key].short,
      count
    })),
    health_summary: {
      good: channels.filter((c) => c.life_percent >= 90).length,
      attention: channels.filter((c) => c.life_percent < 90 && c.life_percent >= 80).length,
      warning: channels.filter((c) => c.life_percent < 80).length
    }
  }
}

function diagnostics() {
  const storage = [
    { name: '事件日志', used: 1568, total: 4096, unit: 'KB' },
    { name: '统计文件', used: 24, total: 512, unit: 'KB' },
    { name: '设备配置', used: 8, total: 256, unit: 'KB' },
    { name: '系统日志', used: 96, total: 1024, unit: 'KB' }
  ]
  return {
    modules: state.modules.map(moduleView),
    storage: storage.map((s) => ({
      ...s,
      percent: Math.round((s.used / s.total) * 100)
    })),
    network: {
      state: 'connected',
      link: '1 Gbps 全双工',
      ip: state.config.network.ip,
      mac: state.config.system.mac,
      dhcp: state.config.network.dhcp,
      upload: state.config.upload
    },
    system: {
      firmware: 'v1.0.0',
      uptime_text: formatUptime(Math.floor((Date.now() - state.bootedAt) / 1000)),
      boot_id: state.bootId,
      temperature_c: Number(state.tempC.toFixed(1)),
      temp_unit: state.config.environment.temp_unit,
      i2c_speed: '100 kHz',
      storage_state: 'normal'
    },
    i2c_error_total: state.modules.reduce((s, m) => s + m.communication_error_count, 0),
    crc_error_total: state.modules.reduce((s, m) => s + m.crc_error_count, 0),
    queue_pending_total: state.modules.reduce((s, m) => s + m.pending_event_count, 0),
    event_total_stored: state.events.length
  }
}

// ---------------- 实时模拟 ----------------
let lastTick = Date.now()

export function tick() {
  const now = Date.now()
  const dt = Math.max(0, now - lastTick)
  lastTick = now
  if (dt > 0) {
    state.tempC = clamp(state.tempC + (rand() - 0.5) * 0.12, 34, 44)
    state.modules.forEach((m) => {
      m.heartbeat_counter += Math.round(dt / 1000)
      // 在线模块持续应答心跳，最近通信时间随轮询推进
      if (m.online) m.last_communication_time = iso(now)
      if (m.pending_event_count > 0 && rand() > 0.7) {
        m.pending_event_count = Math.max(0, m.pending_event_count - 1)
      }
    })
    state.channels.forEach((c) => {
      if (c.alarm_until && c.alarm_until < now) {
        c.alarm_until = 0
      }
    })
  }
}

export function injectEvent(channelId) {
  ensureInit()
  tick()
  // 浪涌事件落在指定通道；未指定时随机选一路
  const ch =
    state.channels.find((c) => c.channel_id === Number(channelId)) ||
    state.channels[randInt(0, CHANNEL_COUNT - 1)]
  const now = Date.now()
  ch.surge_count += 1
  ch.life_percent = clamp(Number((ch.life_percent - 0.15).toFixed(1)), 1, 100)
  ch.last_event_at = now
  ch.last_event_time = iso(now)
  ch.alarm_until = now + 4000
  const event = makeEvent(now, ch.channel_id, 'SURGE_TRIGGER', 2)
  event.event_counter = ch.surge_count
  event.acknowledged = true
  event.uploaded = false
  state.events.push(event)
  const owner = state.modules.find((m) => m.module_id === ch.module_id)
  if (owner) {
    owner.pending_event_count = Math.min(QUEUE_CAPACITY, owner.pending_event_count + 1)
  }
  pushLog(
    'WARN',
    'event',
    `${ch.name} 检测到浪涌触发事件，事件 ID ${event.event_id_text}，等待持久化确认`
  )
  return event
}

export function pushLog(level, source, message, operator = 'sys') {
  const now = Date.now()
  const log = {
    log_id: state.nextLogId++,
    level,
    level_label: LOG_LEVELS[level]?.label || level,
    source,
    source_label: SOURCE_LABEL[source] || source,
    operator,
    message,
    timestamp_ms: now,
    time: formatDateTime(now)
  }
  state.syslog.unshift(log)
  return log
}

function filterSyslog({ level = '', keyword = '', start = '', end = '' } = {}) {
  const kw = String(keyword).trim().toLowerCase()
  let list = state.syslog
  if (level) list = list.filter((l) => l.level === level)
  if (kw) {
    list = list.filter((l) =>
      `${l.log_id} ${l.message} ${l.operator} ${l.source_label}`.toLowerCase().includes(kw)
    )
  }
  if (start) {
    const t = new Date(`${start}T00:00:00`).getTime()
    if (!Number.isNaN(t)) list = list.filter((l) => l.timestamp_ms >= t)
  }
  if (end) {
    const t = new Date(`${end}T23:59:59`).getTime()
    if (!Number.isNaN(t)) list = list.filter((l) => l.timestamp_ms <= t)
  }
  return list
}

export function getSyslogPage({ page = 1, page_size = 10, level = '', keyword = '', start = '', end = '' } = {}) {
  tick()
  const list = filterSyslog({ level, keyword, start, end })
  const total = list.length
  const startIdx = (page - 1) * page_size
  return {
    items: list.slice(startIdx, startIdx + page_size).map((l) => ({
      ...l,
      level_label: LOG_LEVELS[l.level]?.label || l.level
    })),
    total,
    all_total: state.syslog.length,
    page,
    page_size,
    page_count: Math.max(1, Math.ceil(total / page_size))
  }
}

export function clearSyslog(query = {}) {
  const targets = filterSyslog(query)
  const ids = new Set(targets.map((l) => l.log_id))
  const count = ids.size
  state.syslog = state.syslog.filter((l) => !ids.has(l.log_id))
  pushLog('INFO', 'system', `已清除 ${count} 条系统日志`, 'admin')
  return { cleared: count }
}

export function getEventsPage(query = {}) {
  tick()
  const {
    page = 1,
    page_size = 20,
    channel_id = '',
    module_id = '',
    event_type = '',
    event_level = '',
    keyword = '',
    start = '',
    end = ''
  } = query
  let list = [...state.events].sort((a, b) => b.timestamp_ms - a.timestamp_ms)
  if (channel_id) list = list.filter((e) => e.channel_id === Number(channel_id))
  if (module_id) list = list.filter((e) => e.module_id === Number(module_id))
  if (event_type) list = list.filter((e) => e.event_type === event_type)
  if (event_level) list = list.filter((e) => e.event_level === Number(event_level))
  const kw = String(keyword).trim().toLowerCase()
  if (kw) {
    list = list.filter((e) =>
      [
        e.event_id_text,
        e.channel_name,
        `M${e.module_id}`,
        EVENT_TYPES[e.event_type]?.label
      ].some((text) => String(text || '').toLowerCase().includes(kw))
    )
  }
  if (start) {
    const t = new Date(start.length > 10 ? start : `${start}T00:00:00`).getTime()
    if (!Number.isNaN(t)) list = list.filter((e) => e.timestamp_ms >= t)
  }
  if (end) {
    const t = new Date(end.length > 10 ? end : `${end}T23:59:59`).getTime()
    if (!Number.isNaN(t)) list = list.filter((e) => e.timestamp_ms <= t)
  }
  const total = list.length
  const startIdx = (page - 1) * page_size
  return {
    items: list.slice(startIdx, startIdx + page_size).map((e) => ({
      ...e,
      channel_label: e.channel_id ? e.channel_name : `模块 M${e.module_id}`,
      channel_alias: e.channel_id ? state.channels[e.channel_id - 1].alias : '—',
      type_label: EVENT_TYPES[e.event_type]?.label || e.event_type,
      level_label: EVENT_LEVELS[e.event_level]?.label || e.event_level,
      time_text: formatDateTime(e.timestamp_ms)
    })),
    total,
    page,
    page_size,
    page_count: Math.max(1, Math.ceil(total / page_size))
  }
}

export function getChannelDetail(channelId) {
  tick()
  const ch = state.channels.find((c) => c.channel_id === Number(channelId))
  if (!ch) return null
  const view = channelView(ch)
  const mod = state.modules.find((m) => m.module_id === ch.module_id)
  const events = state.events
    .filter((e) => e.channel_id === ch.channel_id)
    .sort((a, b) => b.timestamp_ms - a.timestamp_ms)
    .slice(0, 8)
    .map((e) => ({
      ...e,
      channel_label: e.channel_name,
      type_label: EVENT_TYPES[e.event_type]?.label,
      level_label: EVENT_LEVELS[e.event_level]?.label,
      time_text: formatDateTime(e.timestamp_ms)
    }))

  const daily = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY)
    const key = formatDate(d.getTime())
    daily.push({
      date: key,
      label: key.slice(5),
      count: state.events.filter(
        (e) => e.channel_id === ch.channel_id && formatDate(e.timestamp_ms) === key
      ).length
    })
  }
  return { channel: view, module: mod ? moduleView(mod) : null, events, daily }
}

export function getDevice() {
  tick()
  return deviceView()
}

export function getStatistics() {
  tick()
  return statistics()
}

export function getDiagnostics() {
  tick()
  return diagnostics()
}

export function getConfig() {
  tick()
  return JSON.parse(JSON.stringify(state.config))
}

export function saveConfig(next) {
  state.config = {
    ...state.config,
    ...JSON.parse(JSON.stringify(next)),
    account: {
      ...state.config.account,
      ...next.account,
      password: undefined
    }
  }
  pushLog('INFO', 'system', '系统配置已保存')
  return getConfig()
}

export function getSurgeSettings() {
  tick()
  return state.channels.map((c) => {
    const view = channelView(c)
    const mod = state.modules.find((m) => m.module_id === c.module_id)
    return {
      channel_id: c.channel_id,
      name: c.name,
      alias: c.alias,
      module_id: c.module_id,
      module_address: c.module_address,
      reset_mode: c.reset_mode,
      alarm_threshold: c.alarm_threshold,
      location: c.location,
      life_percent: c.life_percent,
      surge_count: c.surge_count,
      online: mod ? mod.online : false,
      status: view.status,
      status_label: view.status_label
    }
  })
}

export function saveSurgeSettings(rows) {
  rows.forEach((row) => {
    const ch = state.channels.find((c) => c.channel_id === row.channel_id)
    if (!ch) return
    ch.reset_mode = row.reset_mode
    ch.alarm_threshold = Number(row.alarm_threshold)
    ch.alias = String(row.alias).trim()
    if (row.reset_mode === 'Reset') {
      // 归零是一次性动作，执行后回到持续累积
      ch.surge_count = 0
      ch.reset_mode = 'Accumulate'
    }
  })
  pushLog('INFO', 'system', '浪涌通道设置已应用')
  return getSurgeSettings()
}

export function rebootDevice() {
  state.bootId += 1
  state.bootedAt = Date.now()
  state.tempC = 36.2
  pushLog('WARN', 'system', '设备收到重启指令，系统正在重启')
  setTimeout(() => pushLog('INFO', 'system', '系统重启完成，采集与监测已恢复'), 1200)
  return { boot_id: state.bootId }
}

export function factoryReset() {
  seedConfig()
  pushLog('WARN', 'system', '设备配置已恢复出厂默认值')
  return { ok: true }
}

export function exportConfigText() {
  return JSON.stringify(
    {
      exported_at: formatDateTime(Date.now()),
      device: state.config.system,
      network: state.config.network,
      time: state.config.time,
      environment: state.config.environment,
      upload: { ...state.config.upload, secret: undefined },
      surge_settings: getSurgeSettings()
    },
    null,
    2
  )
}

export function upgradeFirmware(version = 'v1.1.0') {
  pushLog('WARN', 'system', `固件升级开始，目标版本 ${version}`)
  return { version }
}

// 通过 I²C 逐模块烧写 STM32 从机固件
export function upgradeStm32Firmware(moduleIds = [], version = '1.5.0') {
  const ids = Array.isArray(moduleIds) ? moduleIds : [moduleIds]
  const targets = state.modules.filter((m) => ids.includes(m.module_id))
  if (!targets.length) throw new Error('请选择需要升级的模块')
  const offline = targets.find((m) => !m.online)
  if (offline) throw new Error(`模块 ${offline.module_id} 当前离线，无法升级`)
  const done = []
  targets.forEach((m) => {
    m.firmware = version
    m.restart_count += 1
    m.last_communication_time = iso(Date.now())
    done.push({ module_id: m.module_id, firmware: m.firmware })
  })
  pushLog(
    'WARN',
    'module',
    `STM32 模块固件升级完成：M${targets.map((m) => m.module_id).join(' / M')} → v${version}`
  )
  return { version, modules: done }
}

export { formatDateTime, formatDate, formatUptime, MODULE_COUNT, CHANNEL_COUNT }
