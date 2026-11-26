<div align="center">

<img src="./public/favicon.svg" width="84" height="84" alt="Lincross Logo" />

<h1>Lincross</h1>

<p>
  <strong>运行在 Cloudflare 全球边缘网络上的私人极速文件传输与在线粘贴板</strong>
</p>

<p>
  单 Worker 前后端一体化部署 · 全屏磁吸拖拽 · 8 MiB 分片并发 · 双密码空间隔离 · 边缘缓存加速 · Cron 自动回收
</p>

<p>
  <img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20R2%20%2B%20D1-F38020?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Stack" />
  <img src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Hono-v4-E36002?style=flat-square&logo=hono&logoColor=white" alt="Hono" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="MIT License" />
</p>

<p>
  <a href="#-界面预览">界面预览</a> ·
  <a href="#-核心亮点">核心亮点</a> ·
  <a href="#-双密码空间隔离">双密码隔离</a> ·
  <a href="#-系统架构">系统架构</a> ·
  <a href="#-快速部署">快速部署</a> ·
  <a href="#-配置项参考">配置项</a>
</p>

</div>

---

## 📸 界面预览

> 原生支持 **浅色 / 深色模式** 自动跟随与一键切换，搭配 60fps 物理弹簧过渡动效。

<p align="center">
  <img src="./docs/screenshots/01-send-dark.png" alt="Lincross 深色模式 — 多文件拖拽与 8MB 分片并发上传工作台" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/03-share-qr-light.png" alt="发送成功 — 6位防混淆口令与高清二维码" width="100%" />
      <p align="center"><sub><strong>口令与高清二维码</strong> · 一键复制 / 存图 / 全屏放大</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/02-cloud-drawer-dark.png" alt="跨设备云端记录抽屉与 R2 配额监控" width="100%" />
      <p align="center"><sub><strong>跨设备云端记录</strong> · 双密码空间隔离 / 2 GiB 安全配额池</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/04-pickup-files-light.png" alt="多文件合集取件页与浏览器端 ZIP 打包" width="100%" />
      <p align="center"><sub><strong>多文件合集取件</strong> · 在线安全预览 / 浏览器端一键打包 ZIP</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/05-clipboard-dark.png" alt="在线粘贴板 Markdown 渲染与多端协同编辑" width="100%" />
      <p align="center"><sub><strong>在线粘贴板</strong> · Markdown 渲染 / 多端编辑同步 / Raw 直链</sub></p>
    </td>
  </tr>
</table>

---

## 为什么是 Lincross？

在手机、电脑、公司终端、Linux 服务器之间传一张截图、几份压缩包或一段配置文本，通常绕不开登录网盘、微信文件传输助手压缩画质，或者自己折腾一台 24 小时开机的 VPS。

**Lincross** 完全原生构建在 **Cloudflare Workers + R2 + D1 + Workers Static Assets** 之上：

- **零服务器运维**：一条 `wrangler deploy` 同时上线前端 SPA 与边缘 API，冷启动仅 ~8 ms。
- **CF 免费额度友好**：默认内置 **2 GiB** 安全存储配额池与 **12 小时** 自动过期回收，与其他 Cloudflare 项目安心共用 10 GB R2 免费额度。
- **真正丝滑的交互**：基于 React 19 + Tailwind CSS v4 + Motion 60fps 弹簧物理动效，支持亮/暗色无缝切换、全屏磁吸拖拽与全局 `Ctrl + V` 即贴即传。
- **私有安全且可分享给朋友**：内置**双密码空间隔离**（管理员空间 / 朋友空间）+ **30 天 HttpOnly 签名 Cookie**，既能自己多设备无感互通，又能放心分享给熟人互传文件而不泄露个人云端记录。

---

## ✨ 核心亮点

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>⚡ 突破限制的边缘传输引擎</h3>
      <ul>
        <li><strong>智能直传 / 分片</strong>：<code>&lt; 8 MiB</code> 流式直传，<code>≥ 8 MiB</code> 自动切换 R2 Multipart <code>8 MiB</code> 并发分片（并发 3 路），天然规避 CF Free 100 MB 单请求体限制。</li>
        <li><strong>实时传输遥测</strong>：字节级进度条、实时速率（MB/s）、预计剩余时间（ETA）、单分片自动重试与一键中断中止。</li>
        <li><strong>边缘缓存加速</strong>：全程走自定义域名 Worker 边缘代理（零 S3 密钥、零 CORS 问题），下载端在双重鉴权后启用 <code>caches.default</code> 边缘缓存加速，并完整支持 HTTP <code>Range</code> 断点续传与视频拖动。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📦 多文件合集与极速取件</h3>
      <ul>
        <li><strong>全屏拖拽 &amp; 全局粘贴</strong>：任意位置拖入多个文件或按 <code>Ctrl+V</code> 粘贴截图，自动汇入队列并生成<strong>单个统一口令与二维码</strong>。</li>
        <li><strong>浏览器端 ZIP 打包</strong>：接收多文件合集时，使用 <code>fflate</code> 在浏览器本地打包 <code>.zip</code> 一键下载，零 Worker 内存开销。</li>
        <li><strong>防混淆口令与扫码</strong>：6 位随机码自动剔除 <code>0/O/1/I/L</code>，支持自定义口令、二级提取密码、高清二维码存图/全屏放大、以及网页端摄像头 &amp; 相册扫码识别。</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📋 在线粘贴板与开发者直链</h3>
      <ul>
        <li><strong>多视图渲染</strong>：支持纯文本、GFM Markdown 渲染与等宽代码视图一键切换。</li>
        <li><strong>多端协同编辑</strong>：开启「允许继续编辑同步」后，另一台设备打开同一口令即可修改并回写云端。</li>
        <li><strong>命令行友好</strong>：支持阅后即焚（限 1 次查看）、一键复制/导出 <code>.txt/.md</code> 以及 <code>/raw/:code</code> 纯文本直出。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🧹 三层定时删除与配额守卫</h3>
      <ul>
        <li><strong>读取即失效</strong>：每次取件与下载实时校验过期时间与剩余次数，到期立刻返回 <code>410 Gone</code>。</li>
        <li><strong>主动一键销毁</strong>：支持发送后立即撤回，或在云端记录中随时销毁并同步清理 R2 与边缘缓存。</li>
        <li><strong>Cron 自动巡检</strong>：内置 <code>*/15 * * * *</code> 定时任务，每 15 分钟自动清理过期对象、回收超时未完成分片（<code>abort</code>）与过期限流记录，杜绝 R2 孤儿文件。</li>
      </ul>
    </td>
  </tr>
</table>

---

## 🔐 双密码空间隔离

Lincross 使用统一的锁屏密码输入框，服务端通过恒定时间比对自动识别身份，并签发 30 天有效的 `HttpOnly; Secure; SameSite=Lax` HMAC Cookie（修改密码后旧 Cookie 自动失效）：

| 角色 | 环境变量 Secret | 可用能力 | 跨设备「云端记录」范围 | 删除权限 |
| :--- | :--- | :--- | :--- | :--- |
| **管理员（Owner）** | `ACCESS_PASSWORD` | 传文件、粘贴板、取件、扫码、空间配额监控 | 默认查看自己的记录；支持一键切换 **`我的 / 全部`** 统筹管理 2 GiB 总池 | 可销毁自己及任意空间的记录 |
| **朋友（Guest）** | `GUEST_PASSWORD` *(可选)* | 传文件、粘贴板、取件、扫码、拥有独立的云端记录 | **仅可见朋友空间自己的记录**（服务端强过滤，即使构造 `?scope=all` 亦完全隔离） | 仅可销毁朋友空间记录，尝试删除管理员数据返回 `403` |

> **跨空间互传**：两个空间的云端列表彼此严格隔离，但双方依然可以把生成的 **6 位取件码、链接或二维码** 发给对方直接提取；对高敏感内容还可叠加单次**二级提取密码**（PBKDF2-SHA256 100,000 次迭代）。

---

## 🏗 系统架构

```mermaid
flowchart TB
    subgraph Client["前端 SPA (React 19 + Vite + Tailwind v4 + Motion)"]
        Gate["锁屏门禁\n自动识别 Admin / Guest -> 30 天 HttpOnly Cookie"]
        Send["发送工作台\n全屏拖拽 / Ctrl+V / 8MiB 分片 / 粘贴板"]
        Cloud["独立云端记录抽屉\n跨设备免输码直取 / 2GiB 配额条 / 一键销毁"]
        Receive["取件与扫码\n口令 / 摄像头&相册识码 / 安全预览 / fflate ZIP"]
    end

    subgraph Edge["Cloudflare Edge (单 Worker 一体化部署)"]
        Assets["Workers Static Assets\n(前端静态资源 + SPA Fallback)"]
        Auth["Auth & Role Middleware\n(HMAC Cookie + D1 防爆破限流)"]
        API["Hono v4 REST API\n(/api/auth · /api/shares · /api/uploads · /api/pickup · /raw)"]
        Cache[("Cloudflare Edge Cache\n(双重鉴权后 caches.default 加速)")]
        Cron["Cron Trigger (*/15 * * * *)\n过期清理 + R2 批量回收 + 孤儿分片 Abort"]
    end

    subgraph Storage["Cloudflare 存储层 (Free Tier 友好)"]
        D1[("Cloudflare D1 (SQLite)\nshares · share_files · rate_limits")]
        R2[("Cloudflare R2 (私有桶)\n文件实体 · 超大粘贴板正文")]
    end

    Client -->|"页面访问"| Assets
    Client -->|"API 请求 (自动携带 Cookie)"| Auth
    Auth --> API
    API <--> D1
    API <-->|"Stream Put / Multipart / Range Get"| R2
    API <-->|"鉴权后命中 / 回填"| Cache
    Cron --> D1
    Cron --> R2
```

### 安全边界设计

- **私有 R2 桶隔离**：不开启 `r2.dev` 公开访问，所有文件流必须经过 Worker 完成主密码 Cookie + 短期取件会话（HMAC Token）双重校验。
- **防 XSS 沙箱策略**：文件下载响应统一附带 `X-Content-Type-Options: nosniff`；HTML、SVG、JS 等可执行类型强制 `Content-Disposition: attachment` + `Content-Security-Policy: sandbox`，绝不在主站域下内联渲染。
- **无痛计次会话**：校验口令后签发最长 1 小时的取件会话，同一会话内下载合集中的多个文件、刷新页面或拖动视频进度条（`Range`）均**不重复扣除取件次数**。
- **隐私友好限流**：登录与二级密码校验基于客户端 IP 单向加盐哈希进行 D1 滑动窗口防爆破，数据库不落盘明文 IP。

---

## 🚀 快速部署

> **前置要求**：Node.js 20+，以及一个已开通 R2 的 Cloudflare 账号（R2 提供每月 10 GB 免费存储与零出口流量费）。

### 1. 克隆并安装依赖

```bash
git clone https://github.com/youbilin/lincross.git
cd lincross
npm install
```

### 2. 创建 Cloudflare D1 数据库与 R2 存储桶

```bash
# 登录 Cloudflare
npx wrangler login

# 创建 D1 数据库（记下输出的 database_id）
npx wrangler d1 create lincross-db

# 创建私有 R2 存储桶
npx wrangler r2 bucket create lincross-files
```

复制配置模板并填入你自己的 `database_id`（以及可选的自定义域名 `routes`）：

```bash
cp wrangler.example.jsonc wrangler.jsonc
```

编辑 `wrangler.jsonc`：

```jsonc
{
  // 如需绑定自定义域名享受 CF 边缘加速，取消下面注释并替换为你的域名
  "routes": [
    {
      "pattern": "share.example.com",
      "custom_domain": true
    }
  ],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "lincross-db",
      "database_id": "<替换为你刚创建的 database_id>",
      "migrations_dir": "migrations"
    }
  ]
}
```

### 3. 初始化远程数据库并配置密钥

```bash
# 应用 D1 数据库迁移
npm run db:migrate:remote

# 设置管理员密码（必填）
npx wrangler secret put ACCESS_PASSWORD

# 设置朋友空间密码（可选，留空则仅管理员可用）
npx wrangler secret put GUEST_PASSWORD

# 设置 32 位以上随机签名密钥（推荐）
npx wrangler secret put AUTH_SECRET
```

### 4. 一键构建并发布

```bash
npm run deploy
```

部署完成后，直接访问你绑定的自定义域名或 `*.workers.dev`，输入密码即可解锁体验。

---

## 💻 本地开发与测试

```bash
# 1. 复制本地开发密码模板
cp .dev.vars.example .dev.vars

# 2. 初始化本地模拟 D1 数据库
npm run db:migrate:local

# 3. 启动全栈开发服务（前端热更新 + 本地 Workers / R2 / D1 模拟）
npm run dev

# 4. 运行类型检查与单元测试
npm run typecheck
npm test
```

---

## ⚙ 配置项参考

所有配额与过期策略均可在 `wrangler.jsonc` 的 `vars` 字段中按需调整，无需修改源码：

| 变量名 | 默认值 | 说明 |
| :--- | :---: | :--- |
| `MAX_TOTAL_STORAGE_MB` | `2048` | 全站有效存储总上限（MiB，默认 `2 GiB`，保护 CF 免费额度） |
| `MAX_FILE_SIZE_MB` | `100` | 单文件上传大小上限（MiB） |
| `MAX_BUNDLE_SIZE_MB` | `200` | 单次多文件合集总大小上限（MiB） |
| `MAX_FILES_PER_SHARE` | `20` | 单次合集最多包含文件数量 |
| `DEFAULT_EXPIRE_HOURS` | `12` | 默认自动过期时间（小时） |
| `MAX_EXPIRE_HOURS` | `72` | 允许选择的最长有效期（小时） |
| `AUTH_COOKIE_DAYS` | `30` | 解锁后浏览器 Cookie 保持登录天数 |

---

## 📡 API 一览

<details>
<summary>点击展开完整 REST API 端点说明</summary>

| 分组 | 方法与路径 | 说明 |
| :--- | :--- | :--- |
| **认证** | `GET /api/auth/status` | 查询登录状态、角色（`admin`/`guest`）、公开配额与当前空间占用 |
| | `POST /api/auth/login` | 校验密码并签发 30 天 HttpOnly Cookie |
| | `POST /api/auth/logout` | 退出并清除 Cookie |
| **分享管理** | `GET /api/shares` | 获取当前密码空间活跃记录（管理员可传 `?scope=all` 查看全局） |
| | `POST /api/shares` | 创建多文件合集或在线粘贴板（预检 2 GiB 总配额） |
| | `POST /api/shares/:id/finalize` | 校验所有文件上传完毕并激活分享 |
| | `DELETE /api/shares/:id` | 立即销毁指定分享并同步清理 R2 与边缘缓存 |
| | `POST /api/shares/cleanup-expired` | 手动触发一次过期对象与孤儿分片清理 |
| **分片上传** | `PUT /api/uploads/:fileId/direct` | `< 8 MiB` 小文件流式写入 R2 |
| | `POST /api/uploads/:fileId/multipart/init` | 初始化大文件 R2 分片上传 |
| | `PUT /api/uploads/:fileId/multipart/part/:partNumber` | 上传单个分片（≤ 8 MiB） |
| | `POST /api/uploads/:fileId/multipart/complete` | 合并分片并标记完成 |
| | `DELETE /api/uploads/:fileId/multipart` | 取消上传并中止 R2 分片 |
| **取件与粘贴板** | `GET /api/pickup/:code/meta` | 探测口令有效性、类型与是否需要二级密码（不扣次数） |
| | `POST /api/pickup/:code/unlock` | 解锁口令、原子计次并签发 1 小时下载会话令牌 |
| | `GET /api/files/:fileId` | 凭会话令牌下载/安全预览（支持 `Range` 续传与 CF Edge Cache） |
| | `PUT /api/pickup/:code/clipboard` | 更新开启了「可编辑同步」的粘贴板正文 |
| | `GET /raw/:code` | 无二级密码粘贴板的纯文本直出（`text/plain; charset=utf-8`） |

</details>

---

## 📁 项目结构

```text
lincross/
├── wrangler.example.jsonc      # Cloudflare Workers / D1 / R2 / Cron 配置模板
├── migrations/
│   ├── 0001_init.sql           # 初始化 shares / share_files / rate_limits 表
│   └── 0002_owner_role.sql     # 双密码空间隔离字段与索引
├── shared/
│   ├── constants.ts            # 分片阈值、防混淆字符表、过期与次数预设
│   └── types.ts                # 前后端共享 TypeScript DTO
├── worker/
│   ├── index.ts                # Worker 入口（fetch + scheduled Cron）
│   ├── app.ts                  # Hono 路由装配与安全响应头
│   ├── middleware/auth.ts      # 双密码 HMAC Cookie 鉴权与角色注入
│   ├── routes/                 # auth / shares / uploads / pickup & files & raw
│   └── services/               # crypto / rateLimit / cleanup / serializers
├── src/
│   ├── App.tsx                 # 主工作台、全局磁吸拖拽、Ctrl+V 粘贴调度
│   ├── lib/                    # api / 8MiB 并发分片引擎 / fflate ZIP / 格式化
│   ├── components/             # BrandLogo / Header / LockScreen / FileUploadPanel /
│   │                           # ClipboardPanel / ShareSuccessCard / ReceivePanel /
│   │                           # QrScannerModal / FilePreviewModal / CloudDrawer
│   └── pages/PickupPage.tsx    # /s/:code 取件、预览、ZIP 打包与粘贴板同步页
└── tests/                      # Vitest 核心加密与安全校验单元测试
```

---

## 📄 License

本项目基于 [MIT License](./LICENSE) 开源。
