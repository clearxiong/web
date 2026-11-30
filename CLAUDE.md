# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目定位

纯前端 Mock 演示，无后端、无测试、无 Lint。单套产品界面：**Procet 16 通道智能防雷监测终端**（`/login` + `/` 下 9 个页面），Vite + Vue 3。

最终页面运行在 ESP32 的本地 Web 服务上，固件存储空间紧张：不要引入第三方 UI / 图表 / 图标库，不新增图片与大型字体，优先复用现有手写 SVG 与 CSS。图标统一加在 `src/components/AppIcon.vue` 的内联 SVG 表里（`<AppIcon name="..." />`），不要引入图标包。

## 常用命令

```bash
npm install
npm run dev      # Vite dev server，默认 5173，端口占用时自动 +1；已开 host: true，可用局域网 IP 在手机上看
npm run build    # 产物在 dist/（已 gitignore），静态托管即可（hash 路由，无需 rewrite）
npm run preview
```

没有单元测试与 Lint 脚本，验证方式只有两条：`npm run build` 通过 + 在浏览器里实际点一遍（含 375px 窄屏）。本项目已配置 `.claude/launch.json`（name: `web`），可直接用它启动预览。

### 部署

- 内网 Gitea：`origin` → `http://192.168.2.66:30000/xiongyaowu/web.git`
- GitHub：`github` → `https://github.com/clearxiong/web.git`，`.github/workflows/deploy.yml` 在 push 到 main 时自动构建并发布 GitHub Pages；CI 会传 `--base=/<repo>/`，本地构建默认 `base=/`
- 推送到 `github` 会触发一次真实部署，未经明确要求不要推

## 关键约束

- **组件一律用 `<script setup>`**：`vite.config.js` 设置了 `__VUE_OPTIONS_API__: 'false'`，Options API 在构建时被裁掉，写了也不会生效
- 没有路径别名，import 全用相对路径
- 构建目标 `es2020` + terser（`passes: 2`、去注释），不要引入需要更高目标语法的依赖

## 领域模型（最容易搞错的地方）

硬件是 **4 个 STM32 采集模块 + 16 路防雷通道**：每个模块带 4 路通道，每路通道接一块可更换的 SPD。

因此：

- **寿命、浪涌计数、告警阈值、安装位置、重置方式都属于通道**（16 条寿命），每路通道各自独立
- 模块只负责通信与事件队列：在线状态、I²C/CRC 错误、心跳、队列占用、固件版本
- 通道状态：`NORMAL` 正常、`ALARM` 告警（`life_percent < alarm_threshold` → 寿命告警；`alarm_until` 的 4 秒窗口内 → 浪涌触发）、`FAIL` 通道异常、`OFFLINE` 模块离线、`UNKNOWN` 未知
- 事件分两类：
  - 通道事件：`SURGE_TRIGGER` 浪涌触发（`surge_count +1`、寿命略降）、`LIFE_LOW` 寿命告警
  - 模块事件：`QUEUE_OVERFLOW`、`MODULE_OFFLINE`、`COMM_ERROR`，`channel_id = null`，不占用任何通道的浪涌计数

改数据模型时先看 `src/mock/db.js` 里的 `CHANNEL_BASE`、`MODULE_LOCATIONS`、`EVENT_TYPES`，再动视图。

## 架构

### 数据层：mock 是唯一数据源

- `src/mock/db.js`：内存「设备」。固定种子（20261124）的 PRNG 按真实场景生成近 12 个月约 50 条事件（每月浪涌 0–8 次，模块级事件按年少量），派生统计、诊断、配置。所有状态是**模块级单例**——整页刷新即重置。时间推进是**惰性**的：各读接口入口调用 `tick()`，不要额外加定时器
- `src/mock/api.js`：包一层 160–380ms 延迟；视图与 store 只依赖这一层，mock 内部怎么实现都行
- `src/stores/`：手写响应式单例（无 Pinia）。`device.js` 每 1.5s 轮询 `api.getDevice()`（由 `AppShell` 启停）；`auth.js` 用 localStorage `spd.session`；`toast.js` 提供全局 `toast.info/success/warn/error(msg)`

### 接口

本项目只做前端 mock 演示，**不要求实现或维护后端接口**。`docs/procet-backend-api.md` 仅作参考，改动 mock 数据时无需同步它；视图与 store 只依赖 `src/mock/api.js` 这一层，不必为「将来的真实接口」预留结构。

### 保存模型

- 各页自己 `api.saveXxx()` 立即生效，不做全局 draft 暂存

### 路由与布局

- `src/router/index.js`：hash 模式；登录守卫校验 `auth` 登录态；`afterEach` 设置 `document.title`
- `src/layouts/AppShell.vue`：白色顶栏 + 深色两级菜单侧栏 + 300s 自动登出（时间由 `auto_logout` 驱动），自带移动端抽屉
- 导航为「一级直达页（首页、设备状态）+ 一级分组 → 二级页面」：直达页在 `AppShell.vue` 的 `navLinks` 中声明，分组菜单在 `navGroups` 中声明；新增页面时同时补 `meta.title` 与对应条目

### 样式与组件

- **视觉基准**：内网 Gitea `xiaowen/newSwitch`（本机检出 `D:\code\worksqace\test\led_web\newSwitch`），对应的真机页面是 `http://192.168.1.1`。布局、配色、控件尺寸以它为准：Element UI 风格，主色 #409eff，侧栏 #304156、子菜单 #1f2d3d、激活项 #001528，顶栏 50px，菜单一级 56px、二级 50px，正文与表单控件 14px
- `src/assets/styles/tokens.css` 定义全部颜色/圆角/间距变量，`base.css` 提供 `.page .card .btn .badge .table.data .progress .field` 等通用类；新页面优先复用这些类，不要自带一套
- `src/assets/styles/procet-theme.css` 是 Element 风格皮肤（#409eff 主色、白顶栏、#304156 两级菜单、el-card 外观），只在 `.procet` / `.procet-login` / `.procet-body` 作用域内生效；调整视觉优先改这个文件，不要动 `tokens.css` 的全局值
- 图表是手写 SVG（`components/charts/`），不引第三方库，保证离线与包体
- 组件 props 约定：`StatusBadge` 取 `tone` + `label`（另有 `live` / `plain`），`LifeBar` 取 `percent` + `threshold`（剩余寿命口径，低于阈值变红）
- 交互反馈用全局 `toast`；破坏性操作（重启、恢复出厂、清除日志、重置计数）先用 `ConfirmDialog`

### 格式化

`src/utils/format.js` 统管日期、时钟、相对时间、数字、温度格式化，以及 `downloadFile` / `toCsv` / `clampPercent`。视图里不要重复写格式化逻辑。

统计区间的粒度规则（按天 / 按月 / 按年、默认范围、查询上限、分桶）在 `src/utils/period.js`，事件记录与统计分析两页共用；筛选条样式统一用 `base.css` 的 `.filter-bar` / `.filter-row` / `.field.grow` / `.field.w-md` / `.filter-actions`，不要在页面里另写一套。

## 文案与数据约定

- 界面、日志、校验提示一律中文；只保留设备状态码（NORMAL/ALARM/FAIL/OFFLINE/UNKNOWN）
- 寿命是通道级「剩余寿命 %」，告警阈值也按剩余寿命判定（`life_percent < alarm_threshold` 即 ALARM）；对外文案不得宣称精确剩余寿命，只能表述为风险提示
- 计数可重置：通道 `reset_mode = 'Reset'` 保存时只把该通道的浪涌计数归零，不影响同模块其他 3 路
- `surge_count` 只由 `SURGE_TRIGGER` 递增；模块级事件不计入任何通道
- 「模拟事件」（`injectEvent`）随机落在某一路通道上，仅在 mock 下提供，真实设备不提供该接口
