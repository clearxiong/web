# Procet 16 通道智能防雷监测终端 · 后端接口规范

本文档汇总 **Procet 页面**所需的后端接口，按「页面 → 接口 → 字段」组织，用于替换 `src/mock/api.js`。

- 基础地址：`/api/v1`
- 认证方式：除 `POST /session` 外均需 `Authorization: Bearer <token>`
- 数据格式：请求/响应均为 JSON（`config-export` 除外）
- 字段命名：`snake_case`，与前端一致，替换 mock 后无需转换
- 路由模式：前端使用 hash 路由（`/`），后端只需提供 JSON 接口

> **领域模型约定**（影响多个接口，务必先读）
>
> 硬件为 4 个 STM32 采集模块，每个模块带 4 路防雷通道，共 16 路；每路通道接一块可更换的 SPD。
>
> - 通道编号 `CH(模块-1)*4 + 路序号`，同一模块内路序号为 1–4。
> - **寿命、浪涌计数、告警阈值、安装位置、重置方式属于通道级**（16 条寿命），每路通道各自独立。
> - 模块只负责通信与事件队列：在线状态、I²C/CRC 错误、心跳、队列占用、固件版本。
> - 通道状态：`NORMAL` 正常 / `ALARM` 告警（寿命低于阈值，或近期浪涌触发）/ `FAIL` 通道异常 / `OFFLINE` 模块离线 / `UNKNOWN` 未知。
> - 事件分两类：
>   - 通道事件：`SURGE_TRIGGER`（`surge_count +1`）、`LIFE_LOW`，带 `channel_id`。
>   - 模块事件：`QUEUE_OVERFLOW`、`MODULE_OFFLINE`、`COMM_ERROR`，`channel_id = null`，不计入任何通道的浪涌计数。

---

## 1. 会话与认证

### `POST /session`

登录获取令牌。任意用户名密码在 mock 下均可登录。

**请求**

```json
{ "username": "admin", "password": "••••••" }
```

**响应**

```json
{
  "token": "eyJhbGciOi...",
  "username": "admin",
  "role": "admin",
  "auto_logout": 300,
  "login_at": "2026-11-25T14:00:00.000Z"
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `token` | string | 后续请求放入 `Authorization: Bearer <token>` |
| `username` | string | 登录用户名 |
| `role` | string | 角色，前端仅用于展示 |
| `auto_logout` | int | 自动登出秒数，驱动顶栏倒计时 |
| `login_at` | string | ISO 时间 |

错误：用户名或密码为空返回 `400`。

---

## 2. 设备与通道

### `GET /device`

设备总览快照，1.5s 轮询一次。一次返回设备信息、模块列表、16 路通道列表。

**响应**

```json
{
  "device": {
    "name": "16CH-SPD-001",
    "model": "Procet SD-504/524 系列 · 16 通道版本",
    "description": "16 Channel IP PoE Surge Protector",
    "serial": "PROCET-SD16-2026-0001",
    "mac": "A4:CF:12:8D:6E:20",
    "firmware": "v1.0.0",
    "firmware_build": "2026-11-12",
    "boot_id": 47,
    "uptime_seconds": 540230,
    "uptime_text": "6 天 4 小时 23 分",
    "system_time": "2026-11-25 14:00:00",
    "temperature_c": 38.4,
    "temp_unit": "C",
    "online_modules": 4,
    "total_modules": 4,
    "channel_count": 16,
    "total_event_count": 2112,
    "fault_count": 2,
    "last_event_time": "2026-11-25 14:24:53",
    "last_event_ago": "8 分钟前",
    "upload_state": "connected",
    "upload_protocol": "HTTP",
    "network_state": "connected",
    "storage_state": "normal"
  },
  "modules": [
    {
      "module_id": 1,
      "address": "0x20",
      "firmware": "1.4.2",
      "online": true,
      "status": "NORMAL",
      "status_label": "在线",
      "heartbeat_counter": 224137,
      "communication_error_count": 4,
      "crc_error_count": 1,
      "restart_count": 0,
      "pending_event_count": 0,
      "queue_capacity": 64,
      "queue_used": 0,
      "queue_free": 64,
      "event_overflow_count": 0,
      "last_communication_time": "2026-11-25T13:59:59.000Z",
      "last_comm_ago": 2,
      "channel_ids": [1, 2, 3, 4]
    }
  ],
  "channels": [
    {
      "channel_id": 1,
      "name": "CH01",
      "module_id": 1,
      "module_address": "0x20",
      "location": "A 区弱电井 · 1F · 1 路",
      "life_percent": 96,
      "alarm_threshold": 80,
      "reset_mode": "Accumulate",
      "surge_count": 138,
      "communication_state": "ONLINE",
      "fault_code": 0,
      "last_event_time": "2026-11-25 14:24:53",
      "last_event_at": 1732826693000,
      "status": "NORMAL",
      "status_label": "正常",
      "state_label": "正常",
      "health": "good",
      "health_text": "剩余寿命充足，监测正常"
    }
  ]
}
```

**`modules[].status` 取值**：`NORMAL`（在线）/ `OFFLINE`（离线）。模块不再展示寿命，`moduleView` 只返回通信与队列指标。

**`channels[].status` 取值**：`NORMAL` / `ALARM` / `FAIL` / `OFFLINE` / `UNKNOWN`。判定顺序：所属模块离线 → `OFFLINE`；通道故障注入 → `FAIL` / `UNKNOWN`；`life_percent < alarm_threshold` → `ALARM`（`state_label` 寿命告警）；近期浪涌窗口内 → `ALARM`（`state_label` 浪涌触发）；否则 `NORMAL`。

**`channels[].health` 取值**：`good`（寿命 ≥90%）/ `attention`（80–90%）/ `warning`（<80%）/ `fault`（通道异常或模块离线），驱动卡片左侧色条。

### `GET /channels`

仅返回 `GET /device` 中的 `channels` 数组（16 项）。

### `GET /channels/:id`

通道详情，用于详情抽屉。`:id` 为 `channel_id`（1–16）。

**响应**

```json
{
  "channel": { "channel_id": 1, "name": "CH01", "location": "A 区弱电井 · 1F · 1 路", "life_percent": 96, "alarm_threshold": 80, "surge_count": 138, "state_label": "正常", "...": "同 /device 的 channels 元素" },
  "module": { "module_id": 1, "address": "0x20", "online": true, "...": "同 modules 元素（仅通信与队列指标）" },
  "events": [
    {
      "event_id": 306,
      "event_id_text": "000306",
      "event_type": "SURGE_TRIGGER",
      "type_label": "浪涌触发事件",
      "event_level": 2,
      "level_label": "重要",
      "device_timestamp": "2026-11-25 14:24:53",
      "time_text": "2026-11-25 14:24:53"
    }
  ],
  "daily": [
    { "date": "2026-11-12", "label": "11-12", "count": 0 }
  ]
}
```

`events`：该通道最近 8 条事件（只含 `channel_id` 等于该通道的事件，不含模块级事件）。`daily`：近 14 天每日该通道事件数（`date`/`label`=`MM-DD`/`count`）。

---

## 3. 事件历史

### `GET /events`

分页事件列表，支持多条件筛选。

**查询参数**

| 参数 | 类型 | 说明 |
|---|---|---|
| `page` | int | 页码，从 1 开始，默认 1 |
| `page_size` | int | 每页条数，默认 20 |
| `channel_id` | int | 通道 ID（1–16），可选；模块级事件不会匹配任何通道 |
| `module_id` | int | 模块 ID（1–4），可选 |
| `event_type` | string | 事件类型，可选 |
| `event_level` | int | 事件等级 1/2/3，可选 |
| `start` | date | 开始日期 `YYYY-MM-DD`（含当日 00:00:00），可选 |
| `end` | date | 结束日期 `YYYY-MM-DD`（含当日 23:59:59），可选 |

**响应**

```json
{
  "items": [
    {
      "event_id": 306,
      "event_id_text": "000306",
      "boot_id": 47,
      "event_counter": 138,
      "module_id": 1,
      "channel_id": 3,
      "channel_name": "CH03",
      "channel_label": "CH03",
      "event_type": "SURGE_TRIGGER",
      "event_level": 2,
      "device_timestamp": "2026-11-25 14:24:53",
      "timestamp_ms": 1732826693000,
      "time_quality": "TIME_VALID",
      "module_tick": 990214,
      "event_flags": "0x0001",
      "acknowledged": true,
      "uploaded": false,
      "type_label": "浪涌触发事件",
      "level_label": "重要",
      "time_text": "2026-11-25 14:24:53"
    }
  ],
  "total": 306,
  "page": 1,
  "page_size": 20,
  "page_count": 16
}
```

**`event_type` 取值**：`SURGE_TRIGGER` 浪涌触发事件（通道级）/ `LIFE_LOW` 寿命低于阈值（通道级）/ `COMM_ERROR` 通信异常（模块级）/ `MODULE_OFFLINE` 模块离线（模块级）/ `QUEUE_OVERFLOW` 队列溢出（模块级）。

**模块级事件**的 `channel_id` 与 `channel_name` 为 `null`，`event_counter` 为 `null`，`channel_label` 为「模块 Mx」。前端列表、详情与 CSV 统一使用 `channel_label`。

**`event_level`**：`1` 一般 / `2` 重要 / `3` 严重。

**`event_flags`**：`0x0001` 浪涌 / `0x0040` 通信 / `0x0080` 模块离线 / `0x0081` 队列 / `0x0100` 寿命告警。

结果按 `timestamp_ms` 倒序。前端在此响应基础上做 CSV 导出。

---

## 4. 统计分析

### `GET /statistics`

一次返回统计分析页全部图表数据。

**响应要点**

```json
{
  "total_event_count": 2112,
  "channel_event_count": [ { "channel_id": 1, "label": "CH01", "count": 138 } ],
  "module_event_count": [ { "module_id": 1, "label": "模块 1", "count": 564 } ],
  "daily_event_count": 5,
  "monthly_event_count": 222,
  "high_level_count": 122,
  "life_alarm_count": 4,
  "module_offline_count": 2,
  "event_overflow_count": 1,
  "daily": [ { "date": "2026-10-27", "label": "10-27", "count": 3 } ],
  "monthly": [ { "month": "2025-12", "label": "12月", "count": 92 } ],
  "type_distribution": [ { "key": "SURGE_TRIGGER", "label": "浪涌触发", "count": 243 } ],
  "health_summary": { "good": 7, "attention": 5, "warning": 4 }
}
```

| 字段 | 说明 |
|---|---|
| `total_event_count` | 16 路通道 `surge_count` 之和 |
| `daily_event_count` | 今日浪涌触发事件数 |
| `monthly_event_count` | 本月浪涌触发事件数 |
| `high_level_count` | 近 30 天等级 ≥2 的事件数 |
| `life_alarm_count` | 剩余寿命低于各自告警阈值的通道数 |
| `daily` | 近 30 天每日浪涌触发事件（末项为今日） |
| `monthly` | 近 12 个月浪涌触发事件 |
| `type_distribution` | 事件类型分布（含模块级事件），`label` 为短标签 |
| `health_summary` | 按 **16 路通道** 寿命分层，`good`≥90% / `attention` 80–90% / `warning`<80%，三者之和为 16 |

`channel_event_count` 覆盖 16 路通道（`label` 仅为 `CHxx`）；`module_event_count` 为该模块 4 路通道 `surge_count` 之和。

---

## 5. 配置

### `GET /config`

读取当前配置。返回结构见下方 `PUT /config` 请求体，字段含义一致。

### `PUT /config`

保存配置。请求体与 `GET /config` 响应体结构相同，整体提交。

**请求体结构**

```json
{
  "system": {
    "name": "16CH-SPD-001",
    "description": "16 Channel IP PoE Surge Protector",
    "model": "Procet SD-504/524 系列 · 16 通道版本",
    "serial": "PROCET-SD16-2026-0001",
    "mac": "A4:CF:12:8D:6E:20",
    "location": "A 区弱电井 · 1F",
    "contact": "运维一组 · 王工"
  },
  "time": {
    "mode": "NTP",
    "ntp_server": "ntp.aliyun.com",
    "timezone": "UTC+08:00 中国标准时间",
    "manual_time": "2026-11-25 14:00:00",
    "quality": "TIME_VALID",
    "last_sync": "2026-11-25 13:34:00"
  },
  "network": {
    "dhcp": true,
    "ip": "192.168.1.1",
    "mask": "255.255.255.0",
    "gateway": "192.168.1.254",
    "dns": "223.5.5.5"
  },
  "account": {
    "username": "admin",
    "auto_logout": 300,
    "last_login": "2026-11-25 13:48:00"
  },
  "environment": { "temp_unit": "C" },
  "upload": {
    "protocol": "HTTP",
    "host": "10.20.0.15",
    "port": 8080,
    "interval_seconds": 30,
    "enabled": true,
    "secret": "••••••••",
    "state": "connected",
    "last_success": "2026-11-25 13:42:00"
  }
}
```

**各节约束**（前端已做校验，后端建议同样校验）

- `system.name` 必填；`system` 各文本字段最长 128 字符
- `time.mode`：`NTP` 或 `Manual`
- `time.quality`：`TIME_VALID` / `TIME_UNCERTAIN` / `TIME_INVALID`
- `network.dhcp` 为 `false` 时 `ip`/`mask`/`gateway`/`dns` 必须是合法 IPv4
- `account.auto_logout`：0–9999 秒，0 表示不超时
- `environment.temp_unit`：`C` 或 `F`
- `upload.protocol`：`HTTP` / `TCP` / `MQTT` / `None`
- `upload.port`：1–65535；`interval_seconds`：5–3600

**响应**：更新后的完整配置（同请求体结构）。

---

## 6. 浪涌设置（通道级）

### `GET /surge-settings`

返回 16 路防雷通道的设置项。

**响应**

```json
[
  {
    "channel_id": 1,
    "name": "CH01",
    "module_id": 1,
    "module_address": "0x20",
    "reset_mode": "Accumulate",
    "alarm_threshold": 80,
    "location": "A 区弱电井 · 1F · 1 路",
    "life_percent": 96,
    "surge_count": 138,
    "online": true,
    "status": "NORMAL",
    "status_label": "正常"
  }
]
```

| 字段 | 说明 |
|---|---|
| `reset_mode` | `Accumulate` 持续累积 / `Reset` 保存后归零 |
| `alarm_threshold` | 告警阈值百分比 0–100（该通道寿命低于此值时告警） |
| `life_percent` | 该通道剩余寿命 % |
| `surge_count` | 该通道累计浪涌计数 |
| `location` | 该通道安装位置 |
| `status_label` | 正常 / 告警 / 通道异常 / 模块离线 / 未知 |

### `PUT /surge-settings`

保存通道设置。请求体为对象数组，整表提交。

**请求**

```json
[
  {
    "channel_id": 1,
    "reset_mode": "Accumulate",
    "alarm_threshold": 80,
    "location": "A 区弱电井 · 1F · 1 路"
  }
]
```

**约束**：`alarm_threshold` 为 0–100 整数；`location` 必填，最长 128 字符。

**行为**：`reset_mode = "Reset"` 时，后端应只把该通道的 `surge_count` 归零，不影响同模块其他 3 路通道。

**响应**：更新后的 `GET /surge-settings` 结果。

---

## 7. 通信诊断

### `GET /diagnostics`

通信诊断页数据，页面内 5s 自动刷新。

**响应要点**

```json
{
  "modules": [
    {
      "module_id": 1,
      "address": "0x20",
      "online": true,
      "firmware": "1.4.2",
      "heartbeat_counter": 224138,
      "communication_error_count": 9,
      "crc_error_count": 2,
      "restart_count": 1,
      "pending_event_count": 0,
      "queue_capacity": 64,
      "queue_used": 0,
      "event_overflow_count": 0,
      "last_communication_time": "2026-11-25T13:59:59.000Z"
    }
  ],
  "storage": [
    { "name": "事件日志", "used": 1568, "total": 4096, "unit": "KB", "percent": 38 }
  ],
  "network": {
    "state": "connected",
    "link": "1 Gbps 全双工",
    "ip": "192.168.1.1",
    "mac": "A4:CF:12:8D:6E:20",
    "dhcp": true,
    "upload": { "protocol": "HTTP", "host": "10.20.0.15", "port": 8080, "interval_seconds": 30, "enabled": true, "state": "connected", "last_success": "..." }
  },
  "device": { "firmware": "v1.0.0", "uptime_text": "6 天 4 小时 23 分", "boot_id": 47, "temperature_c": 38.4, "i2c_rate": "100 kHz", "event_count": 306 },
  "syslog_total": 96
}
```

- `modules`：仅通信与队列指标（在线状态、心跳、I²C/CRC 错误、重启次数、事件队列、固件版本）；寿命属于通道，不在模块中返回
- `storage`：4 个分区（事件日志 / 统计文件 / 设备配置 / 系统日志），`percent` 由前端计算也可后端给
- `network.upload`：上报状态；`secret` 字段在诊断中不返回

---

## 8. 系统日志

### `GET /syslog`

分页系统日志。

**查询参数**：`page`（默认 1）、`page_size`（默认 10）、`level`（`INFO` / `WARN` / `ERROR`，可选）、`keyword`（匹配 ID / 内容 / 操作人，可选）、`start` / `end`（日期 `YYYY-MM-DD`，含当日，可选）。

**响应**

```json
{
  "items": [
    {
      "log_id": 96,
      "level": "INFO",
      "level_label": "通知",
      "source": "system",
      "source_label": "系统",
      "operator": "sys",
      "message": "系统启动完成，进入正常监测状态",
      "timestamp_ms": 1732826924000,
      "time": "2026-11-25 14:00:00"
    }
  ],
  "total": 36,
  "all_total": 36,
  "page": 1,
  "page_size": 10,
  "page_count": 4
}
```

- `total`：当前筛选条件下的条数；`all_total`：不受筛选影响的总条数
- `operator`：`sys`（设备自动写入）或 `admin`（用户操作）
- `level_label`：通知 / 警告 / 错误

按 `timestamp_ms` 倒序。

### `DELETE /syslog`

清除系统日志。请求体可选，携带与 `GET /syslog` 相同的 `level` / `keyword` / `start` / `end` 时只清除匹配的日志；不传则清除全部。**注意：会删除用户日志数据，前端已二次确认。** 响应：`{ "cleared": <被清除条数> }`。

---

## 9. 维护操作

### `POST /maintenance/reboot`

重启设备。响应：`{ "boot_id": 48 }`。重启后 `boot_id` 自增，Web 服务短暂中断约 30s。

### `POST /maintenance/factory-reset`

恢复出厂默认。**破坏性操作，前端已二次确认。** 响应：`{ "ok": true }`。事件日志与统计保留，自定义配置清除。

### `GET /maintenance/config-export`

导出当前配置为 JSON 文本（前端下载为 `.json` 文件）。响应为 `text/plain` / `application/json`，非包装 JSON。内容包含 `exported_at`、`device`、`network`、`time`、`environment`、`upload`（`secret` 应剔除）、`surge_settings`。

> 配套的配置导入目前仅在前端 mock（写日志 + 假延迟）。若要接真实导入，建议增加 `POST /maintenance/config-import`，接收上述导出结构，并做版本/完整性校验。

### `POST /maintenance/upgrade`

ESP32 主控固件升级。请求：`{ "version": "v1.1.0" }`（实际固件镜像通过单独的文件上传接口传输，待定）。响应：`{ "version": "v1.1.0" }`。升级过程请勿断电，失败应自动回滚。

### `POST /maintenance/stm32-upgrade`

STM32 采集模块固件升级。请求：

```json
{ "module_ids": [1, 2, 3, 4], "version": "1.5.0" }
```

- `module_ids`：待升级模块 ID 数组，至少一个
- 离线模块返回错误，不应升级
- 每个 STM32 固件镜像 ≤ 1MB（`.bin` / `.hex`）

**行为**：逐模块烧写；期间对应模块 4 路通道暂停采集，状态短暂为「未知」。升级失败的模块会停留在 Bootloader 等待新固件，需重新发起写入（不会自动回滚）。

**响应**

```json
{ "version": "1.5.0", "modules": [ { "module_id": 1, "firmware": "1.5.0" } ] }
```

成功后应写一条 `module` 来源的系统日志。

---

## 10. 其他

### `POST /system/log`

写一条系统日志（前端部分维护操作会调用）。

**请求**

```json
{ "level": "WARN", "source": "system", "message": "管理员导出了设备配置" }
```

`level`：`INFO` / `WARN` / `ERROR`。`source`：`system` / `i2c` / `event` / `life` / `storage` / `upload` / `network` / `diagnostics` / `module`。

### `POST /debug/inject-event`（仅 mock）

向指定通道注入一条浪涌触发事件，用于演示联动。真实设备**不提供**此接口，接入时应从前端移除「模拟事件」按钮。

---

## 枚举汇总

**事件类型 `event_type`**

| key | label | 短标签 | 默认等级 | 归属 |
|---|---|---|---|---|
| `SURGE_TRIGGER` | 浪涌触发事件 | 浪涌触发 | 1 或 2 | 通道 |
| `LIFE_LOW` | 寿命低于阈值 | 寿命告警 | 2 | 通道 |
| `COMM_ERROR` | 通信异常 | 通信异常 | 2 | 模块 |
| `MODULE_OFFLINE` | 模块离线 | 模块离线 | 3 | 模块 |
| `QUEUE_OVERFLOW` | 队列溢出 | 队列溢出 | 3 | 模块 |

**事件等级 `event_level`**：`1` 一般 / `2` 重要 / `3` 严重

**通道状态 `status`**：`NORMAL` 正常 / `ALARM` 告警（`state_label` 细分寿命告警或浪涌触发）/ `FAIL` 通道异常 / `OFFLINE` 模块离线 / `UNKNOWN` 未知

**日志级别 `level`**：`INFO` / `WARN` / `ERROR`

---

## 接口清单速查

| 方法 | 路径 | 页面 | 说明 |
|---|---|---|---|
| POST | `/session` | 登录 | 获取令牌 |
| GET | `/device` | 总览 | 设备+模块+通道快照，1.5s 轮询 |
| GET | `/channels` | — | 16 路通道列表 |
| GET | `/channels/:id` | 通道详情抽屉 | 通道+模块+最近事件+14 天趋势 |
| GET | `/events` | 事件历史 | 分页+多条件筛选 |
| GET | `/statistics` | 统计分析 | 全部图表数据 |
| GET / PUT | `/config` | 系统设置 | 整体读取/保存 |
| GET / PUT | `/surge-settings` | 浪涌设置 | 16 路通道的设置 |
| GET | `/diagnostics` | 通信诊断 | 模块/存储/网络，5s 刷新 |
| GET | `/syslog` | 系统通知 | 分页+关键字/日期/类型筛选 |
| DELETE | `/syslog` | 系统通知 | 清除匹配日志或全部（破坏性） |
| POST | `/maintenance/reboot` | 维护 | 重启 |
| POST | `/maintenance/factory-reset` | 维护 | 恢复出厂（破坏性） |
| GET | `/maintenance/config-export` | 维护 | 导出配置 JSON |
| POST | `/maintenance/upgrade` | 维护 | ESP32 固件升级 |
| POST | `/maintenance/stm32-upgrade` | 维护 | STM32 模块固件升级 |
| POST | `/system/log` | 多处 | 写系统日志 |
| POST | `/debug/inject-event` | 顶栏（mock） | 注入事件，真实设备不提供 |

## 替换 mock 的方式

前端所有 Procet 页面只通过 `src/mock/api.js` 取数。接入真实后端时，把该文件中各方法体替换为 `fetch('/api/v1/...')` 即可，视图与 store 无需改动；`meta` 中的枚举可改为从 `/config` 或专门的元数据接口获取。
