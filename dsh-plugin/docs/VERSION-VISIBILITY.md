# AI Prison version visibility

Range **1.9.2 → 1.9.9** · 8 release(s) · 52 audience-visible change(s) · audience `all`.

| Version | Date | User | Ops | Dev | Changes | Headline |
|---|---|---:|---:|---:|---:|---|
| `1.9.2` | 2026-11-25 | 4 | 7 | 4 | 10 | 数据安全与平台真相 |
| `1.9.3` | 2026-11-25 | 0 | 3 | 4 | 5 | 账本修复字节精确 |
| `1.9.4` | 2026-11-27 | 2 | 1 | 4 | 4 | 可配置运行面 |
| `1.9.5` | 2026-11-27 | 1 | 2 | 3 | 5 | 有界内存与 watchdog 桥 |
| `1.9.6` | 2026-11-27 | 1 | 0 | 3 | 3 | 席位宪章显式修订 |
| `1.9.7` | 2026-11-28 | 0 | 1 | 4 | 4 | 可失败的质量门禁 |
| `1.9.8` | 2026-11-29 | 3 | 1 | 3 | 5 | 版本可见性：改了什么，谁能感知 |
| `1.9.9` | 2026-11-29 | 1 | 0 | 0 | 1 | 版本可见性归位与版本号跳转 |
| **total** | | **12** | **15** | **25** | | |

## 1.9.2 — 数据安全与平台真相

_2026-11-25_

- `fixed` **ledger** — reset 先探测 CLI，账本段移入 .trash 而不是删除 _(user/ops)_
- `fixed` **panel** — macOS 崩溃日志路径修正，DSH_LOG_DIR / DSH_JOURNAL_DIR 可覆盖 _(ops/dev)_
- `fixed` **memory** — 内存阈值分 nominal / effective / display，6 GB 主机显示 2.7 / 3.6 / 4.7 GB _(user/ops)_
- `fixed` **memory** — 预算修复不再声称不存在的 pending-boot consumer _(ops)_
- `fixed` **panel** — 面板轮询使用 AbortController，watchdog 动作校验 response.ok _(user)_
- `fixed` **tools** — 工具复用 resolveAllowedDataDir；demo / drill / repair-tail 必须 confirm _(user/dev)_
- `fixed` **memory** — 崩溃处置指数退避到 30 秒，degraded 只在实际超时报告 _(ops)_
- `fixed` **ledger** — tamper alert 与 observe 记录为不同事件 _(ops/dev)_
- `fixed` **panel** — all-third-party 每次最多关闭 5 个，其余列入 thirdPartyPending _(ops)_
- `changed` **docs** — 文档补齐，新增 12 组回归测试 _(dev)_

## 1.9.3 — 账本修复字节精确

_2026-11-25_

- `fixed` **ledger** — repair-tail 保留结尾换行，修复结果与撕裂前逐字节一致 _(ops/dev)_
- `fixed` **ledger** — 临时文件 + 原子 rename，修复过程中崩溃不再截断整段 _(ops/dev)_
- `fixed` **ledger** — segmentForSeq 指向真正出错的段，不再一律归咎首个段 _(dev)_
- `added` **test** — repair_test.go 三个可失败回归（精确字节、长尾、段定位） _(dev)_
- `packaging` **release** — 六平台二进制重建，CLI 仍为 1.0.9，以 commit 戳区分构建 _(ops)_

## 1.9.4 — 可配置运行面

_2026-11-27_

- `added` **config** — aiprison config + 11 个 flag + AIPRISON_* 环境变量 _(user/ops/dev)_
  段大小、逐条 fsync、文件模式、时钟、配额、custody / monitor 阈值与席位均可配置。
- `changed` **ledger** — 默认配置复现 1.9.3 账本：80 条 / 53,235 B / sha256 2604C53B… _(dev)_
- `fixed` **cli** — --clock 覆盖所有时间戳，不再只作用于账本 at 字段 _(dev)_
- `fixed` **tools** — 工具白名单先于 CLI 解析，授权拒绝不再降级成 cli-missing _(user/dev)_

## 1.9.5 — 有界内存与 watchdog 桥

_2026-11-27_

- `added` **memory** — 热窗口 8 段 / 2,048 条，审计链保留 1,024 事件体 _(ops)_
  冷段按需回放，长账本不再把内存拖到不可控。
- `added` **tools** — ingest-watchdog / metrics 命令与第 9 个工具 ai_prison_watchdog_bridge _(user/ops)_
- `fixed` **ledger** — hash/store/hashOf 返回错误不再 panic；Append fail-closed；Verify 报 chain poisoned _(dev)_
- `fixed` **ledger** — 流水线与持久化错误带上下文传播，Close 不再吞错 _(dev)_
- `fixed` **memory** — System maps 收进 sysState RWMutex，并发契约写入文档 _(dev)_

## 1.9.6 — 席位宪章显式修订

_2026-11-27_

- `added` **governance** — 四个强制席位默认不可移除，只能通过启动时的显式修订取消 _(user/dev)_
- `added` **governance** — 修订须为子集、至少 2 席、排除 affected_node，并带 --charter-reason 且被 roster 覆盖 _(dev)_
- `added` **ledger** — 每案记录 charterReason（omitempty），理由随案流转 _(dev)_

## 1.9.7 — 可失败的质量门禁

_2026-11-28_

- `added` **test** — runCLI 可测：9 个 CLI 测试函数，包覆盖率 71.1%，exit 0/1/2 均有断言 _(dev)_
- `added` **build** — 干净检出由 pretest 构建 host binary；缺平台二进制时显式 skip 而非误报失败 _(dev)_
- `added` **build** — Linux go test -race 15 个包 PASS；DSH Host Loader 0.2.2-rc.5 启动并返回 HTTP 200 _(ops/dev)_
- `added` **build** — Windows ARM64 交叉构建 + PE 0xAA64；真实 ARM64 硬件明确 out of scope _(dev)_

## 1.9.8 — 版本可见性：改了什么，谁能感知

_2026-11-29_

- `added` **cli** — aiprison versions：text / json / markdown / html 四种格式，可按版本区间与受众过滤 _(user/ops/dev)_
  不带 --data-dir、不读写账本，升级前即可查看。
- `added` **tools** — 第 10 个 DSH 工具 ai_prison_versions：在会话内直接查版本差异 _(user)_
- `added` **panel** — 面板新增「版本可见性」卡片：可见性矩阵 + 最近版本变化，可切换受众 _(user)_
- `added` **api** — 只读路由 /api/ai-prison/versions，服务端 30 秒缓存 _(dev)_
- `added` **docs** — docs/VERSION-VISIBILITY.md 与 README / DETAIL 的可见性说明 _(dev)_

## 1.9.9 — 版本可见性归位与版本号跳转

_2026-11-29_

- `changed` **panel** — 版本可见性卡片移到面板末尾；点击右上角版本号平滑跳转到该卡片 _(user)_

