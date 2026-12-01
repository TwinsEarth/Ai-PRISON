package main

// Version visibility: the answer to "what actually changed, and who can see it".
//
// Every shipped change is recorded once, with the audiences that can perceive
// it. The command renders the same dataset as a table, JSON, Markdown or a
// standalone HTML page, so a reader never has to diff two source trees to learn
// what a release changed in their own terms.
//
// The dataset is compiled in on purpose: it must be readable with no ledger, no
// data directory and no network, exactly when an operator is trying to decide
// whether an upgrade matters.

import (
	"encoding/json"
	"fmt"
	"html"
	"os"
	"sort"
	"strconv"
	"strings"
)

const (
	visibilitySchema = 1

	audienceUser = "user" // people who use the panel or the DSH tools
	audienceOps  = "ops"  // operators on call: ledger, memory, recovery
	audienceDev  = "dev"  // maintainers: code, tests, build, release
)

var visibilityAudiences = []string{audienceUser, audienceOps, audienceDev}

type visibilityChange struct {
	Kind      string   `json:"kind"`
	Area      string   `json:"area"`
	Title     string   `json:"title"`
	Detail    string   `json:"detail,omitempty"`
	Audiences []string `json:"audiences"`
}

type visibilityRelease struct {
	Version  string             `json:"version"`
	Date     string             `json:"date"`
	Headline string             `json:"headline"`
	Changes  []visibilityChange `json:"changes"`
}

// versionVisibility is the ordered release history. New releases append here;
// `aiprison versions` refuses to invent entries, so the table can never show a
// version that this binary does not know about.
var versionVisibility = []visibilityRelease{
	{
		Version:  "1.9.2",
		Date:     "2026-11-25",
		Headline: "数据安全与平台真相",
		Changes: []visibilityChange{
			{Kind: "fixed", Area: "ledger", Title: "reset 先探测 CLI，账本段移入 .trash 而不是删除", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "fixed", Area: "panel", Title: "macOS 崩溃日志路径修正，DSH_LOG_DIR / DSH_JOURNAL_DIR 可覆盖", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "fixed", Area: "memory", Title: "内存阈值分 nominal / effective / display，6 GB 主机显示 2.7 / 3.6 / 4.7 GB", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "fixed", Area: "memory", Title: "预算修复不再声称不存在的 pending-boot consumer", Audiences: []string{audienceOps}},
			{Kind: "fixed", Area: "panel", Title: "面板轮询使用 AbortController，watchdog 动作校验 response.ok", Audiences: []string{audienceUser}},
			{Kind: "fixed", Area: "tools", Title: "工具复用 resolveAllowedDataDir；demo / drill / repair-tail 必须 confirm", Audiences: []string{audienceUser, audienceDev}},
			{Kind: "fixed", Area: "memory", Title: "崩溃处置指数退避到 30 秒，degraded 只在实际超时报告", Audiences: []string{audienceOps}},
			{Kind: "fixed", Area: "ledger", Title: "tamper alert 与 observe 记录为不同事件", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "fixed", Area: "panel", Title: "all-third-party 每次最多关闭 5 个，其余列入 thirdPartyPending", Audiences: []string{audienceOps}},
			{Kind: "changed", Area: "docs", Title: "文档补齐，新增 12 组回归测试", Audiences: []string{audienceDev}},
		},
	},
	{
		Version:  "1.9.3",
		Date:     "2026-11-25",
		Headline: "账本修复字节精确",
		Changes: []visibilityChange{
			{Kind: "fixed", Area: "ledger", Title: "repair-tail 保留结尾换行，修复结果与撕裂前逐字节一致", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "fixed", Area: "ledger", Title: "临时文件 + 原子 rename，修复过程中崩溃不再截断整段", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "fixed", Area: "ledger", Title: "segmentForSeq 指向真正出错的段，不再一律归咎首个段", Audiences: []string{audienceDev}},
			{Kind: "added", Area: "test", Title: "repair_test.go 三个可失败回归（精确字节、长尾、段定位）", Audiences: []string{audienceDev}},
			{Kind: "packaging", Area: "release", Title: "六平台二进制重建，CLI 仍为 1.0.9，以 commit 戳区分构建", Audiences: []string{audienceOps}},
		},
	},
	{
		Version:  "1.9.4",
		Date:     "2026-11-27",
		Headline: "可配置运行面",
		Changes: []visibilityChange{
			{Kind: "added", Area: "config", Title: "aiprison config + 11 个 flag + AIPRISON_* 环境变量", Detail: "段大小、逐条 fsync、文件模式、时钟、配额、custody / monitor 阈值与席位均可配置。", Audiences: []string{audienceUser, audienceOps, audienceDev}},
			{Kind: "changed", Area: "ledger", Title: "默认配置复现 1.9.3 账本：80 条 / 53,235 B / sha256 2604C53B…", Audiences: []string{audienceDev}},
			{Kind: "fixed", Area: "cli", Title: "--clock 覆盖所有时间戳，不再只作用于账本 at 字段", Audiences: []string{audienceDev}},
			{Kind: "fixed", Area: "tools", Title: "工具白名单先于 CLI 解析，授权拒绝不再降级成 cli-missing", Audiences: []string{audienceUser, audienceDev}},
		},
	},
	{
		Version:  "1.9.5",
		Date:     "2026-11-27",
		Headline: "有界内存与 watchdog 桥",
		Changes: []visibilityChange{
			{Kind: "added", Area: "memory", Title: "热窗口 8 段 / 2,048 条，审计链保留 1,024 事件体", Detail: "冷段按需回放，长账本不再把内存拖到不可控。", Audiences: []string{audienceOps}},
			{Kind: "added", Area: "tools", Title: "ingest-watchdog / metrics 命令与第 9 个工具 ai_prison_watchdog_bridge", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "fixed", Area: "ledger", Title: "hash/store/hashOf 返回错误不再 panic；Append fail-closed；Verify 报 chain poisoned", Audiences: []string{audienceDev}},
			{Kind: "fixed", Area: "ledger", Title: "流水线与持久化错误带上下文传播，Close 不再吞错", Audiences: []string{audienceDev}},
			{Kind: "fixed", Area: "memory", Title: "System maps 收进 sysState RWMutex，并发契约写入文档", Audiences: []string{audienceDev}},
		},
	},
	{
		Version:  "1.9.6",
		Date:     "2026-11-27",
		Headline: "席位宪章显式修订",
		Changes: []visibilityChange{
			{Kind: "added", Area: "governance", Title: "四个强制席位默认不可移除，只能通过启动时的显式修订取消", Audiences: []string{audienceUser, audienceDev}},
			{Kind: "added", Area: "governance", Title: "修订须为子集、至少 2 席、排除 affected_node，并带 --charter-reason 且被 roster 覆盖", Audiences: []string{audienceDev}},
			{Kind: "added", Area: "ledger", Title: "每案记录 charterReason（omitempty），理由随案流转", Audiences: []string{audienceDev}},
		},
	},
	{
		Version:  "1.9.7",
		Date:     "2026-11-28",
		Headline: "可失败的质量门禁",
		Changes: []visibilityChange{
			{Kind: "added", Area: "test", Title: "runCLI 可测：9 个 CLI 测试函数，包覆盖率 71.1%，exit 0/1/2 均有断言", Audiences: []string{audienceDev}},
			{Kind: "added", Area: "build", Title: "干净检出由 pretest 构建 host binary；缺平台二进制时显式 skip 而非误报失败", Audiences: []string{audienceDev}},
			{Kind: "added", Area: "build", Title: "Linux go test -race 15 个包 PASS；DSH Host Loader 0.2.2-rc.5 启动并返回 HTTP 200", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "added", Area: "build", Title: "Windows ARM64 交叉构建 + PE 0xAA64；真实 ARM64 硬件明确 out of scope", Audiences: []string{audienceDev}},
		},
	},
	{
		Version:  "1.9.8",
		Date:     "2026-11-29",
		Headline: "版本可见性：改了什么，谁能感知",
		Changes: []visibilityChange{
			{Kind: "added", Area: "cli", Title: "aiprison versions：text / json / markdown / html 四种格式，可按版本区间与受众过滤", Detail: "不带 --data-dir、不读写账本，升级前即可查看。", Audiences: []string{audienceUser, audienceOps, audienceDev}},
			{Kind: "added", Area: "tools", Title: "第 10 个 DSH 工具 ai_prison_versions：在会话内直接查版本差异", Audiences: []string{audienceUser}},
			{Kind: "added", Area: "panel", Title: "面板新增「版本可见性」卡片：可见性矩阵 + 最近版本变化，可切换受众", Audiences: []string{audienceUser}},
			{Kind: "added", Area: "api", Title: "只读路由 /api/ai-prison/versions，服务端 30 秒缓存", Audiences: []string{audienceDev}},
			{Kind: "added", Area: "docs", Title: "docs/VERSION-VISIBILITY.md 与 README / DETAIL 的可见性说明", Audiences: []string{audienceDev}},
		},
	},
	{
		Version:  "1.9.9",
		Date:     "2026-11-29",
		Headline: "版本可见性归位与版本号跳转",
		Changes: []visibilityChange{
			{Kind: "changed", Area: "panel", Title: "版本可见性卡片移到面板末尾；点击右上角版本号平滑跳转到该卡片", Audiences: []string{audienceUser}},
		},
	},
	{
		Version:  "2.0.0",
		Date:     "2026-11-30",
		Headline: "在线计数与干净发布",
		Changes: []visibilityChange{
			{Kind: "added", Area: "panel", Title: "版本号旁显示「在线 / 安装总数」，15 分钟在线口径，取数失败显示 —", Detail: "面板通过本地同源 /api/ai-prison/status 取数，60 秒缓存；aiprison_status 工具本身不携带计数器。", Audiences: []string{audienceUser}},
			{Kind: "added", Area: "community", Title: "社区统计上报：安装 id 的 SHA-256 前 16 位、插件版本、平台，每 6 小时一次", Detail: "communityStats:false 或 communityEndpoint:'off' 可完全关闭；服务端只保留 id / 版本 / 平台 / 时间戳，不记录任何内容数据。", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "fixed", Area: "release", Title: "修复 lib/tool-definitions/*.js 未进入发布包导致安装即崩，包内文件 52 → 61", Audiences: []string{audienceUser, audienceOps, audienceDev}},
			{Kind: "added", Area: "test", Title: "manifest 测试把 files glob 与 lib/ 全量对账，再漏一个模块即失败", Audiences: []string{audienceDev}},
			{Kind: "changed", Area: "release", Title: "主线进入 2.0.0，独立 CLI 包 @twinsearth/aiprison 同步 2.0.0", Audiences: []string{audienceUser, audienceOps, audienceDev}},
		},
	},
	{
		Version:  "2.0.2",
		Date:     "2026-11-30",
		Headline: "三计数在线口径与租约心跳",
		Changes: []visibilityChange{
			{Kind: "added", Area: "panel", Title: "版本号旁改为「当前在线 · 7日活跃 · 历史安装数」三个计数", Detail: "在线=399 分钟租约内；7日=最近 7 天有上报；安装=历史累计安装事件（重装重复计数）。取数失败逐项显示 —。", Audiences: []string{audienceUser}},
			{Kind: "changed", Area: "community", Title: "心跳改为 399 分钟租约 + 3 小时广播周期：排队、随机时刻、三次补投、过期归零", Detail: "服务端为每台机器在周期 55%–95% 区间分配回执时刻，未回执按 4 分钟窗口补投三次，仍未回执则放回队列；客户端启动后 1–11 秒随机领租约，400 分钟无成功续约则由看门狗随机重连。", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "changed", Area: "community", Title: "安装数按安装事件累计：安装目录写入 .install-token，重装即换 token 再计一次", Detail: "不做机器校验，一台机器反复安装反复计数；目录只读时降级为路径哈希，此时重装不再增加。", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "added", Area: "ops", Title: "统计服务源码与部署说明入库 stats-service/，服务端状态升级为 v2 并兼容迁移 v1 状态文件", Audiences: []string{audienceOps, audienceDev}},
			{Kind: "fixed", Area: "release", Title: "修复 15 分钟在线窗口与 6 小时心跳错位导致面板长期显示在线 0", Audiences: []string{audienceUser, audienceOps}},
		},
	},
	{
		Version:  "2.0.3",
		Date:     "2026-12-01",
		Headline: "macOS/Linux 内置 CLI 可执行位自愈",
		Changes: []visibilityChange{
			{Kind: "fixed", Area: "release", Title: "修复 npm 包在 Windows 打包导致 macOS/Linux 内置 CLI 丢失可执行位：安装后面板报「CLI 尚未响应 / CLI 未就绪」", Detail: "解析内置二进制时检查 X_OK，缺失则 chmod 0755；只读目录仍由 runCli 报出 EACCES。Windows 不受影响。", Audiences: []string{audienceUser, audienceOps}},
			{Kind: "added", Area: "test", Title: "新增 0644 → 0755 的回归用例，Linux CI 覆盖自愈路径", Audiences: []string{audienceDev}},
		},
	},
}

type semver struct{ major, minor, patch int }

func parseSemver(raw string) (semver, error) {
	text := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(raw), "v"))
	parts := strings.Split(text, ".")
	if len(parts) != 3 {
		return semver{}, fmt.Errorf("%q is not a MAJOR.MINOR.PATCH version", raw)
	}
	var out semver
	for index, part := range parts {
		if part == "" {
			return semver{}, fmt.Errorf("%q is not a MAJOR.MINOR.PATCH version", raw)
		}
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 {
			return semver{}, fmt.Errorf("%q is not a MAJOR.MINOR.PATCH version", raw)
		}
		switch index {
		case 0:
			out.major = n
		case 1:
			out.minor = n
		default:
			out.patch = n
		}
	}
	return out, nil
}

func (v semver) less(other semver) bool {
	if v.major != other.major {
		return v.major < other.major
	}
	if v.minor != other.minor {
		return v.minor < other.minor
	}
	return v.patch < other.patch
}

func (v semver) String() string { return fmt.Sprintf("%d.%d.%d", v.major, v.minor, v.patch) }

// audienceSet normalises `--audience` into the three known audiences, in the
// canonical order, so the rendered columns never depend on argument order.
func audienceSet(raw string) (map[string]bool, string, error) {
	text := strings.TrimSpace(strings.ToLower(raw))
	if text == "" || text == "all" {
		return map[string]bool{audienceUser: true, audienceOps: true, audienceDev: true}, "all", nil
	}
	requested := map[string]bool{}
	for _, part := range strings.Split(text, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if part != audienceUser && part != audienceOps && part != audienceDev {
			return nil, "", fmt.Errorf("--audience must be all|user|ops|dev (comma separated), got %q", part)
		}
		requested[part] = true
	}
	if len(requested) == 0 {
		return nil, "", fmt.Errorf("--audience must be all|user|ops|dev (comma separated)")
	}
	return requested, strings.Join(orderedAudiences(requested), ","), nil
}

func orderedAudiences(set map[string]bool) []string {
	out := make([]string, 0, len(set))
	for _, name := range visibilityAudiences {
		if set[name] {
			out = append(out, name)
		}
	}
	return out
}

type matrixRow struct {
	Version  string         `json:"version"`
	Date     string         `json:"date"`
	Headline string         `json:"headline"`
	Changes  int            `json:"changes"`
	Visible  map[string]int `json:"visible"`
	Total    int            `json:"total"`
}

type versionsReport struct {
	Schema    int                 `json:"schema"`
	Product   string              `json:"product"`
	From      string              `json:"from"`
	To        string              `json:"to"`
	Audience  string              `json:"audience"`
	Releases  []visibilityRelease `json:"releases"`
	Matrix    []matrixRow         `json:"matrix"`
	Totals    map[string]int      `json:"totals"`
	Changes   int                 `json:"changes"`
	Generated string              `json:"generatedBy"`
}

// buildVersionsReport selects the requested slice of history and computes the
// per-audience matrix. It never mutates the compiled dataset.
func buildVersionsReport(o options) (versionsReport, error) {
	audiences, audienceLabel, err := audienceSet(o.audience)
	if err != nil {
		return versionsReport{}, err
	}
	if len(versionVisibility) == 0 {
		return versionsReport{}, fmt.Errorf("no release history compiled in")
	}
	low, err := parseSemver(versionVisibility[0].Version)
	if err != nil {
		return versionsReport{}, err
	}
	high := low
	for _, release := range versionVisibility[1:] {
		v, err := parseSemver(release.Version)
		if err != nil {
			return versionsReport{}, err
		}
		if v.less(low) {
			low = v
		}
		if high.less(v) {
			high = v
		}
	}
	if strings.TrimSpace(o.fromVersion) != "" {
		if low, err = parseSemver(o.fromVersion); err != nil {
			return versionsReport{}, fmt.Errorf("--from: %w", err)
		}
	}
	if strings.TrimSpace(o.toVersion) != "" {
		if high, err = parseSemver(o.toVersion); err != nil {
			return versionsReport{}, fmt.Errorf("--to: %w", err)
		}
	}
	if high.less(low) {
		return versionsReport{}, fmt.Errorf("--from %s is newer than --to %s", low, high)
	}

	report := versionsReport{
		Schema:    visibilitySchema,
		Product:   "@twinsearth/ai-prison-dsh-plugin",
		From:      low.String(),
		To:        high.String(),
		Audience:  audienceLabel,
		Totals:    map[string]int{},
		Generated: "aiprison versions",
	}
	for _, release := range versionVisibility {
		v, err := parseSemver(release.Version)
		if err != nil {
			return versionsReport{}, err
		}
		if v.less(low) || high.less(v) {
			continue
		}
		selected := visibilityRelease{Version: release.Version, Date: release.Date, Headline: release.Headline}
		row := matrixRow{Version: release.Version, Date: release.Date, Headline: release.Headline, Visible: map[string]int{}}
		for _, change := range release.Changes {
			if !hasAudience(change, audiences) {
				continue
			}
			selected.Changes = append(selected.Changes, change)
			row.Changes++
			for _, audience := range visibilityAudiences {
				if containsString(change.Audiences, audience) && audiences[audience] {
					row.Visible[audience]++
					row.Total++
					report.Totals[audience]++
					report.Changes++
				}
			}
		}
		report.Releases = append(report.Releases, selected)
		report.Matrix = append(report.Matrix, row)
	}
	if len(report.Releases) == 0 {
		return versionsReport{}, fmt.Errorf("no releases inside %s → %s", report.From, report.To)
	}
	return report, nil
}

func hasAudience(change visibilityChange, audiences map[string]bool) bool {
	for _, audience := range change.Audiences {
		if audiences[audience] {
			return true
		}
	}
	return false
}

func containsString(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}

func runVersions(o options) int {
	format := strings.ToLower(strings.TrimSpace(o.format))
	if format == "" {
		format = "text"
	}
	switch format {
	case "text", "json", "markdown", "md", "html":
	default:
		fmt.Fprintf(os.Stderr, "versions: --format must be text|json|markdown|html, got %q\n", o.format)
		return 2
	}
	report, err := buildVersionsReport(o)
	if err != nil {
		fmt.Fprintln(os.Stderr, "versions:", err)
		return 2
	}
	var rendered string
	switch format {
	case "json":
		payload, err := json.MarshalIndent(report, "", "  ")
		if err != nil {
			fmt.Fprintln(os.Stderr, "versions:", err)
			return 1
		}
		rendered = string(payload) + "\n"
	case "markdown", "md":
		rendered = renderVersionsMarkdown(report)
	case "html":
		rendered = renderVersionsHTML(report)
	default:
		rendered = renderVersionsText(report)
	}
	if _, err := fmt.Fprint(os.Stdout, rendered); err != nil {
		fmt.Fprintln(os.Stderr, "versions:", err)
		return 1
	}
	return 0
}

func changeGlyph(kind string) string {
	switch kind {
	case "added":
		return "+"
	case "fixed":
		return "~"
	case "changed":
		return "*"
	case "removed":
		return "-"
	case "packaging":
		return "="
	default:
		return "·"
	}
}

func audienceTag(audience string) string {
	switch audience {
	case audienceUser:
		return "user"
	case audienceOps:
		return "ops"
	default:
		return "dev"
	}
}

func renderVersionsText(report versionsReport) string {
	var b strings.Builder
	fmt.Fprintf(&b, "AI Prison — version visibility\n")
	fmt.Fprintf(&b, "range %s → %s · %d release(s) · %d audience-visible change(s) · audience %s\n\n",
		report.From, report.To, len(report.Releases), report.Changes, report.Audience)
	fmt.Fprintf(&b, "%-7s %-11s %5s %4s %4s %8s  %s\n", "VERSION", "DATE", "USER", "OPS", "DEV", "CHANGES", "HEADLINE")
	for _, row := range report.Matrix {
		fmt.Fprintf(&b, "%-7s %-11s %5d %4d %4d %8d  %s\n",
			row.Version, row.Date, row.Visible[audienceUser], row.Visible[audienceOps], row.Visible[audienceDev], row.Changes, row.Headline)
	}
	fmt.Fprintf(&b, "%-7s %-11s %5d %4d %4d\n\n", "TOTAL", "", report.Totals[audienceUser], report.Totals[audienceOps], report.Totals[audienceDev])

	for _, release := range report.Releases {
		if len(release.Changes) == 0 {
			continue
		}
		fmt.Fprintf(&b, "%s  %s  %s\n", release.Version, release.Date, release.Headline)
		for _, change := range release.Changes {
			tags := make([]string, 0, len(change.Audiences))
			for _, audience := range orderedAudiences(toSet(change.Audiences)) {
				tags = append(tags, audienceTag(audience))
			}
			fmt.Fprintf(&b, "  %s [%s] %s  (%s)\n", changeGlyph(change.Kind), change.Area, change.Title, strings.Join(tags, "/"))
			if change.Detail != "" {
				fmt.Fprintf(&b, "      %s\n", change.Detail)
			}
		}
		fmt.Fprintln(&b)
	}
	return b.String()
}

func toSet(list []string) map[string]bool {
	out := map[string]bool{}
	for _, item := range list {
		out[item] = true
	}
	return out
}

func renderVersionsMarkdown(report versionsReport) string {
	var b strings.Builder
	fmt.Fprintf(&b, "# AI Prison version visibility\n\n")
	fmt.Fprintf(&b, "Range **%s → %s** · %d release(s) · %d audience-visible change(s) · audience `%s`.\n\n",
		report.From, report.To, len(report.Releases), report.Changes, report.Audience)
	fmt.Fprintf(&b, "| Version | Date | User | Ops | Dev | Changes | Headline |\n|---|---|---:|---:|---:|---:|---|\n")
	for _, row := range report.Matrix {
		fmt.Fprintf(&b, "| `%s` | %s | %d | %d | %d | %d | %s |\n",
			row.Version, row.Date, row.Visible[audienceUser], row.Visible[audienceOps], row.Visible[audienceDev], row.Changes, row.Headline)
	}
	fmt.Fprintf(&b, "| **total** | | **%d** | **%d** | **%d** | | |\n\n",
		report.Totals[audienceUser], report.Totals[audienceOps], report.Totals[audienceDev])
	for _, release := range report.Releases {
		fmt.Fprintf(&b, "## %s — %s\n\n", release.Version, release.Headline)
		fmt.Fprintf(&b, "_%s_\n\n", release.Date)
		for _, change := range release.Changes {
			fmt.Fprintf(&b, "- `%s` **%s** — %s _(%s)_\n", change.Kind, change.Area, change.Title, strings.Join(change.Audiences, "/"))
			if change.Detail != "" {
				fmt.Fprintf(&b, "  %s\n", change.Detail)
			}
		}
		fmt.Fprintln(&b)
	}
	return b.String()
}

// renderVersionsHTML emits a standalone page: no fonts, scripts or images are
// fetched from the network. The embedded JSON is the same report the other
// formats render, so the page can be filtered without a server.
func renderVersionsHTML(report versionsReport) string {
	payload, err := json.Marshal(report)
	if err != nil {
		payload = []byte("{}")
	}
	safeJSON := strings.ReplaceAll(string(payload), "</", "<\\/")

	var rows strings.Builder
	for _, row := range report.Matrix {
		fmt.Fprintf(&rows, "<tr><td class=\"v\">%s</td><td>%s</td><td class=\"n\">%d</td><td class=\"n\">%d</td><td class=\"n\">%d</td><td class=\"n\">%d</td><td>%s</td></tr>\n",
			html.EscapeString(row.Version), html.EscapeString(row.Date),
			row.Visible[audienceUser], row.Visible[audienceOps], row.Visible[audienceDev], row.Changes,
			html.EscapeString(row.Headline))
	}

	var cards strings.Builder
	for _, release := range report.Releases {
		fmt.Fprintf(&cards, "<article class=\"card\" data-version=\"%s\">\n", html.EscapeString(release.Version))
		fmt.Fprintf(&cards, "<header><span class=\"ver\">%s</span><span class=\"date\">%s</span><h2>%s</h2></header>\n",
			html.EscapeString(release.Version), html.EscapeString(release.Date), html.EscapeString(release.Headline))
		fmt.Fprintf(&cards, "<ul>\n")
		for _, change := range release.Changes {
			tags := make([]string, 0, len(change.Audiences))
			for _, audience := range orderedAudiences(toSet(change.Audiences)) {
				tags = append(tags, fmt.Sprintf("<i class=\"tag %s\">%s</i>", audience, audience))
			}
			fmt.Fprintf(&cards, "<li data-audiences=\"%s\" data-text=\"%s\"><b class=\"kind %s\">%s</b> <code>%s</code> %s <span class=\"tags\">%s</span>",
				html.EscapeString(strings.Join(change.Audiences, " ")),
				html.EscapeString(strings.ToLower(change.Title+" "+change.Detail+" "+change.Area)),
				html.EscapeString(change.Kind), html.EscapeString(change.Kind), html.EscapeString(change.Area), html.EscapeString(change.Title),
				strings.Join(tags, ""))
			if change.Detail != "" {
				fmt.Fprintf(&cards, "<p class=\"detail\">%s</p>", html.EscapeString(change.Detail))
			}
			fmt.Fprintf(&cards, "</li>\n")
		}
		fmt.Fprintf(&cards, "</ul></article>\n")
	}

	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AI Prison 版本可见性 ` + html.EscapeString(report.From) + ` → ` + html.EscapeString(report.To) + `</title>
<style>
:root{--bg:#0b0e14;--card:#141a24;--line:#253040;--text:#e6edf7;--muted:#8b9bb4;--user:#4cc2ff;--ops:#f5a524;--dev:#7ee787;--accent:#8b5cf6}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 20% -10%,#1b2436 0%,var(--bg) 55%);color:var(--text);font:14px/1.6 -apple-system,"Segoe UI",system-ui,"Microsoft YaHei",sans-serif}
main{max-width:1180px;margin:0 auto;padding:36px 22px 64px}
header.top{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;justify-content:space-between;margin-bottom:22px}
h1{margin:0;font-size:26px;letter-spacing:.2px}
.sub{color:var(--muted);margin:6px 0 0}
.pill{display:inline-flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:999px;padding:6px 12px;color:var(--muted);font-size:12px}
.stats{display:flex;gap:10px;flex-wrap:wrap}
.stat{border:1px solid var(--line);background:var(--card);border-radius:12px;padding:10px 14px;min-width:104px}
.stat b{display:block;font-size:20px}
.stat span{color:var(--muted);font-size:12px}
.toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0 18px}
button{background:#1b2331;color:var(--text);border:1px solid var(--line);border-radius:999px;padding:7px 14px;cursor:pointer;font:inherit}
button.on{border-color:var(--accent);background:#241b3d}
input{background:#0f141d;border:1px solid var(--line);border-radius:999px;padding:8px 14px;color:var(--text);font:inherit;min-width:220px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.06em}
td.v{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--user)}
td.n{text-align:right;font-variant-numeric:tabular-nums}
tr:last-child td{border-bottom:none}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:14px;margin-top:18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 16px 6px}
.card header{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:6px}
.ver{font-family:ui-monospace,monospace;color:var(--user);font-size:16px}
.date{color:var(--muted);font-size:12px}
.card h2{font-size:15px;margin:0;width:100%;color:#cfd9ea}
ul{list-style:none;margin:8px 0 0;padding:0}
li{padding:9px 0;border-top:1px solid var(--line);font-size:13px}
li.hide{display:none}
code{color:var(--muted);font-size:12px}
.kind{font-family:ui-monospace,monospace;font-size:11px;border-radius:6px;padding:1px 6px;margin-right:6px;background:#1d2634}
.kind.added{color:var(--dev)}.kind.fixed{color:var(--ops)}.kind.changed{color:var(--user)}
.tags{margin-left:6px}
.tag{font-style:normal;font-size:11px;border-radius:999px;padding:1px 7px;margin-left:4px;border:1px solid var(--line);color:var(--muted)}
.tag.user{color:var(--user);border-color:#1d4f6b}.tag.ops{color:var(--ops);border-color:#5a4217}.tag.dev{color:var(--dev);border-color:#25502c}
.detail{color:var(--muted);margin:6px 0 0;font-size:12px}
.empty{display:none;color:var(--muted);padding:16px;text-align:center}
footer{color:var(--muted);font-size:12px;margin-top:22px}
@media (prefers-color-scheme:light){:root{--bg:#f7f9fc;--card:#fff;--line:#e2e8f2;--text:#10203a;--muted:#5b6b83}}
</style>
</head>
<body>
<main>
  <header class="top">
    <div>
      <h1>AI Prison 版本可见性</h1>
      <p class="sub">` + html.EscapeString(report.From) + ` → ` + html.EscapeString(report.To) + ` · 每个版本改了什么、谁能感知</p>
    </div>
    <div class="stats">
      <div class="stat"><b>` + strconv.Itoa(len(report.Releases)) + `</b><span>版本</span></div>
      <div class="stat"><b>` + strconv.Itoa(report.Changes) + `</b><span>受众可见变更</span></div>
      <div class="stat"><b>` + strconv.Itoa(report.Totals[audienceUser]) + `</b><span>用户可见</span></div>
      <div class="stat"><b>` + strconv.Itoa(report.Totals[audienceOps]) + `</b><span>运维可见</span></div>
      <div class="stat"><b>` + strconv.Itoa(report.Totals[audienceDev]) + `</b><span>开发可见</span></div>
    </div>
  </header>
  <div class="toolbar">
    <button data-audience="all" class="on">全部</button>
    <button data-audience="user">用户</button>
    <button data-audience="ops">运维</button>
    <button data-audience="dev">开发</button>
    <input id="q" placeholder="搜索版本、区域或变更…">
  </div>
  <table>
    <thead><tr><th>版本</th><th>日期</th><th style="text-align:right">用户</th><th style="text-align:right">运维</th><th style="text-align:right">开发</th><th style="text-align:right">变更</th><th>主题</th></tr></thead>
    <tbody>
` + rows.String() + `    </tbody>
  </table>
  <div class="grid">
` + cards.String() + `  </div>
  <p class="empty" id="empty">没有匹配的变更。</p>
  <footer>由 ` + html.EscapeString(report.Generated) + ` 生成 · schema ` + strconv.Itoa(report.Schema) + ` · 数据与 <code>aiprison versions --format json</code> 完全一致</footer>
</main>
<script type="application/json" id="report">` + safeJSON + `</script>
<script>
(function(){
  var audience='all', query='';
  var items=[].slice.call(document.querySelectorAll('li[data-audiences]'));
  var cards=[].slice.call(document.querySelectorAll('article.card'));
  function apply(){
    var visible=0;
    items.forEach(function(li){
      var okA=audience==='all'||(' '+li.dataset.audiences+' ').indexOf(' '+audience+' ')>-1;
      var okQ=!query||(li.dataset.text||'').indexOf(query)>-1;
      li.classList.toggle('hide',!(okA&&okQ));
      if(okA&&okQ)visible++;
    });
    cards.forEach(function(card){
      card.style.display=card.querySelectorAll('li:not(.hide)').length?'':'none';
    });
    document.getElementById('empty').style.display=visible?'none':'block';
  }
  document.querySelectorAll('button[data-audience]').forEach(function(btn){
    btn.addEventListener('click',function(){
      audience=btn.dataset.audience;
      document.querySelectorAll('button[data-audience]').forEach(function(b){b.classList.toggle('on',b===btn)});
      apply();
    });
  });
  document.getElementById('q').addEventListener('input',function(e){query=(e.target.value||'').trim().toLowerCase();apply()});
})();
</script>
</body>
</html>
`
}

// sortedVersions returns the compiled versions in ascending order. Used by tests
// and by future range checks; the dataset itself stays in release order.
func sortedVersions() []string {
	out := make([]string, 0, len(versionVisibility))
	for _, release := range versionVisibility {
		out = append(out, release.Version)
	}
	sort.Slice(out, func(i, j int) bool {
		left, _ := parseSemver(out[i])
		right, _ := parseSemver(out[j])
		return left.less(right)
	})
	return out
}
