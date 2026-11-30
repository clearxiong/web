// 统计区间：按天 / 按月 / 按年
// 事件记录与统计分析两页共用这套粒度规则与分桶方式

const DAY = 24 * 3600 * 1000
const pad2 = (n) => String(n).padStart(2, '0')

export const PERIOD_UNITS = [
  { value: 'day', label: '按天' },
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' }
]

export const PERIOD_UNIT_TEXT = { day: '天', month: '月', year: '年' }

const LIMITS = {
  day: { size: 31, hint: '按天统计最多查询 31 天' },
  month: { size: 12, hint: '按月统计最多查询 12 个月' },
  year: { size: 3, hint: '按年统计最多查询 3 年' }
}

export function toDateInput(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function defaultPeriodRange(unit) {
  const now = new Date()
  if (unit === 'month') {
    return [toDateInput(new Date(now.getFullYear(), now.getMonth() - 11, 1)), toDateInput(now)]
  }
  if (unit === 'year') {
    return [toDateInput(new Date(now.getFullYear() - 2, 0, 1)), toDateInput(now)]
  }
  return [toDateInput(new Date(now.getTime() - 29 * DAY)), toDateInput(now)]
}

export function periodStart(value) {
  return new Date(`${value}T00:00:00`).getTime()
}

export function periodEnd(value) {
  return new Date(`${value}T23:59:59`).getTime()
}

// 返回空字符串表示区间合法，否则返回提示文案
export function periodLimitHint(unit, start, end) {
  const s = periodStart(start)
  const e = periodEnd(end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s > e) return '请选择有效的时间范围'
  const limit = LIMITS[unit]
  if (unit === 'year') {
    const years = new Date(e).getFullYear() - new Date(s).getFullYear() + 1
    return years > limit.size ? limit.hint : ''
  }
  if (unit === 'month') {
    const a = new Date(s)
    const b = new Date(e)
    const months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + 1
    return months > limit.size ? limit.hint : ''
  }
  return (e - s) / DAY > limit.size ? limit.hint : ''
}

export function periodBucketKey(ms, unit) {
  const d = new Date(ms)
  if (unit === 'year') return String(d.getFullYear())
  if (unit === 'month') return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
  return toDateInput(d)
}

// 按粒度铺满整个区间，空的桶也要保留，图表才不会缺格
export function buildPeriodBuckets(unit, start, end) {
  const s = periodStart(start)
  const e = periodEnd(end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || s > e) return []
  const out = []
  if (unit === 'day') {
    const from = new Date(s)
    from.setHours(0, 0, 0, 0)
    for (let t = from.getTime(); t <= e; t += DAY) {
      const d = new Date(t)
      out.push({ key: periodBucketKey(t, unit), label: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` })
    }
  } else if (unit === 'month') {
    const from = new Date(s)
    const cur = new Date(from.getFullYear(), from.getMonth(), 1)
    while (cur.getTime() <= e) {
      out.push({
        key: `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}`,
        label: `${cur.getMonth() + 1}月`
      })
      cur.setMonth(cur.getMonth() + 1)
    }
  } else {
    const last = new Date(e).getFullYear()
    for (let y = new Date(s).getFullYear(); y <= last; y++) {
      out.push({ key: String(y), label: `${y}年` })
    }
  }
  return out
}

export function countByBucket(list, unit, buckets, pick = (item) => item.timestamp_ms) {
  const index = new Map(buckets.map((b, i) => [b.key, i]))
  const counts = new Array(buckets.length).fill(0)
  for (const item of list) {
    const i = index.get(periodBucketKey(pick(item), unit))
    if (i != null) counts[i] += 1
  }
  return buckets.map((b, i) => ({ label: b.label, value: counts[i] }))
}
