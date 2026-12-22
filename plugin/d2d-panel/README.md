# d2d-panel

d2d 的 dsh Web UI 观测面板：host 半同源路由聚合 graphd 快照，client 半渲染多页工作台；token 全程留在 host 侧。

## 形态

```
dsh --profile web
├─ host 半（本插件，Node）
│  └─ ctx.webServer.register('/d2d/api')   ← 同源路由 + 浏览器信任栅栏
│     ├─ GET /d2d/api/health               ← 存活探针
│     └─ GET /d2d/api/snapshot             ← 聚合响应（微缓存 + 单飞合并）
│        └─ 只读查询 → graphd :8766（host token）
└─ client 半（浏览器，__ModuleLoader__ 单文件包）
   └─ 十页工作台：态势 / 待人工 / Findings / 可视化 / 审批 / 链路 / 工具 / 审计 / 配置 / XRing
      + 侧栏快捷入口
```

## 安装

```bash
dsh plugin --profile web add dsh-better-sidebar   # 前置：侧栏底座
dsh plugin --profile web add d2d-panel            # 或本地 link 挂载
```

graphd 需在 `:8766` 运行（`P2P_GRAPHD` 可覆盖）；host token 在 `~/.config/d2d/host-token`。

本地调试：

```bash
node scripts/build-client.mjs                          # 重新拼接 lib/client.js
node lib/host/standalone.mjs                           # loopback 调试服务（无需 dsh web）
```

## 契约

- **只读观测**：聚合查询全部 MATCH；写操作走专用 host 路由并受信任栅栏保护。
- **fail-closed**：graphd 不可达 → 503，前端显示 fail-closed 横幅，不展示过期快照。
- **浏览器不碰凭证**：host 侧读 token 加 `X-Auth`；信任栅栏 = Host loopback/受信 + sec-fetch-site + Origin 同源。
- **主题令牌**：表面使用 DSW 令牌，severity / ring 为安全语义色。
- **渲染安全**：文本走 React 文本节点，无 `dangerouslySetInnerHTML`。
- **软依赖**：未装 better-sidebar 时 client 恒 pending、注册跳过，host 路由不受影响。

## 目录

| 文件 | 职责 |
|---|---|
| `lib/host/index.mjs` | 插件宿主入口：同源路由 + 信任栅栏 + 微缓存单飞 |
| `lib/host/snapshot.mjs` | 快照聚合与 graphd 查询客户端 |
| `lib/host/standalone.mjs` | 调试用 loopback 服务 |
| `lib/client.js` | 浏览器半生成物（由 `scripts/build-client.mjs` 拼接，勿手改） |
| `lib/client/*.js` | 浏览器半源码片段（api / ui / 各 view / cards / router） |
| `scripts/build-client.mjs` | 零依赖拼接脚本 |
| `test/` | host 聚合单测与 client 冒烟 |
