# AI Prison community statistics

The service behind the two counters in the panel pill (`在线 / 安装`). One small
Node process, no dependencies, one JSON state file.

## Presence model

| 项 | 值 |
| --- | --- |
| 租约 `LEASE_MINUTES` | **399 分钟**（6 h 39 m） |
| 广播周期 `CYCLE_MS` | **3 小时** |
| 单次补投重试 `MAX_ATTEMPTS` | **3 次**，每次间隔 `RETRY_WINDOW_MS`（默认 4 min，随机 0.5–1.5 倍） |
| 排队方式 | 每台机器在周期内被分配一个随机时刻（周期的 55 %–95 %），到点回执；不按固定秒点齐发 |
| `online` | 租约未过期的去重安装 id 数（≈ 最近 399 分钟有回执） |
| `active7d` | 最近 **7 天**内有回执的去重安装 id 数 |
| `installs` | 安装事件数（历史累计）：每份安装一个随机 token，重装会换新 token 再计一次，不做机器校验 |

插件侧配合（`dsh-plugin/lib/community.js`）：

1. 启动后随机等 **1–11 s** 再领租约——离线恢复的机器不会在同一秒涌进来；
2. 服务端在回执里给出下一次回执时刻 `nextPollAfterMs`，插件睡到那个点；
3. 回执失败按 **5 s / 15 s / 45 s** 重试三次，之后退回队列（5–6 min 后再来）；
4. 本地 **400 分钟**没有续约成功，就在 **1–60 s** 内随机重连一次。

### 为什么是「服务端排程 + 客户端回执」而不是真广播

服务端在公网，客户端在 NAT 后的桌面机上，服务端无法主动连进去。因此「广播」
落成：服务端在周期里为每台机器排定回执时刻并随上一次回执下发，机器到点回执，
回执即租约续期。排队、随机、三次补投、放回队列全部在服务端完成；链路只有
「机器 → 服务端」一个方向，不需要长连接。

## 接口

```
POST /api/v1/heartbeat  {id, version, platform}
  → {ok, online, active7d, installs, updatedAt, leaseMinutes, nextPollAfterMs}

GET  /api/v1/stats
  → {online, active7d, installs, updatedAt, leaseMinutes}

GET  /healthz
  → {ok, uptime, installs, leaseMinutes, cycleMinutes}
```

`id` 是**一份安装**的随机 token（16 位十六进制），在安装目录首次运行时写入
`.install-token`；重装会替换目录、换新 token，安装数因此再记一次。目录只读时退回
`sha256(插件根目录 + "|" + 主机名)` 前 16 位（重启稳定，但重装不再计数）。请求体除
`id`、`version`、`platform` 外没有别的字段，服务端也只存这三项和四个时间戳。

## 部署

```bash
# 状态目录 /var/lib/ai-prison-stats/stats.json，systemd 单元 ai-prison-stats
# node /opt/ai-prison-stats/server.js，监听 127.0.0.1:8099
# nginx: location /ai-prison-stats/ → proxy_pass http://127.0.0.1:8099/
install -m 0644 server.js /opt/ai-prison-stats/server.js
systemctl restart ai-prison-stats
curl -s http://127.0.0.1:8099/healthz
```

可调环境变量：`PORT`、`HOST`、`STATE_DIR`、`LEASE_MINUTES`、`CYCLE_MS`、
`RETRY_WINDOW_MS`、`ACTIVE_WINDOW_MS`、`MAX_ATTEMPTS`、`TICK_MS`、`MAX_INSTALLS`。
生产值用默认即可；把 `CYCLE_MS`、`LEASE_MINUTES` 调小可以在本机做加速验证。

## 兼容与回退

- 旧版插件（2.0.0）每 6 h 打一次点，短于 399 min 租约，因此计数不会掉零；
  它忽略 `nextPollAfterMs`，只按自己的定时器来。
- v1 状态文件（只有 `last`）在启动时迁移为 `expiresAt = last + 399 min`，并立即
  重写为 v2 结构。
- 清空计数：`systemctl stop ai-prison-stats && rm -f /var/lib/ai-prison-stats/stats.json && systemctl start ai-prison-stats`。
