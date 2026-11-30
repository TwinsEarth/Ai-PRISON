# AI-PRISON v1.9.9 发布交付目录

- npm：`@twinsearth/ai-prison-dsh-plugin@1.9.9`，shasum `ae476a8db3f0f4d7e78842f498b468911d8773a6`
- GitHub：[`dsh-plugin-v1.9.9`](https://github.com/TwinsEarth/Ai-PRISON/releases/tag/dsh-plugin-v1.9.9)，commit `b955f8dd497c62ac057fa0300c364b51f7152a6b`
- CLI：`aiprison 1.0.9`，commit stamp `dsh-plugin-v1.9.9`
- 发布包：`RELEASE-PACKAGE/`，10 个资产（含 `SHA256SUMS`）+ `release-manifest.json`
- 校验：`VERIFICATION/asset-verification.json`，资产失配 `0`
- 报告：`AI-PRISON-1.9.9-三方发布报告.md`

## 取用

```powershell
npm install @twinsearth/ai-prison-dsh-plugin@1.9.9
aiprison version
aiprison versions --audience user
```

`RELEASE-PACKAGE` 为扁平目录；`SHA256SUMS` 仍保留发布目录结构（all-platform 在根，六个 lite 在 `platform-packs/`）。按 basename 校验：

```powershell
cd E:\DBH\AI-PRISON\AI-PRISON-v1.9.9\RELEASE-PACKAGE
Get-Content SHA256SUMS | ForEach-Object {
  $hash, $rel = $_ -split '  ', 2
  $name = Split-Path -Leaf $rel
  $actual = (Get-FileHash -LiteralPath (Join-Path (Get-Location).Path $name) -Algorithm SHA256).Hash.ToLower()
  [pscustomobject]@{ file = $name; match = ($actual -eq $hash) }
}
```

## 本版看点

- 面板「版本可见性」卡片从矩阵下方移到全部操作卡片之后，首屏回到运行状态。
- 右上角版本号变成按钮，点击平滑滚动到该卡片；带 `aria-controls` / `aria-label`。
- `aiprison versions`：1.9.2 → 1.9.9，8 个版本、52 条受众可见变更，user 12 / ops 15 / dev 25。

## 注意

- **tag 提交的 gofmt 失败未回写**：`b955f8d` 的 CI 在 `gofmt` 步骤失败；main 的 `70b701d` 仅修复换行并补文档说明，CI 已绿，但 tag 与 Release 资产未移动。
- **尺寸口径**：GitHub Release 正文与 tag 内 `SUPPLY-CHAIN.md` 写的是本地 Go 1.27 的 9.39 / 22.58 MB；实际发布件是 CI Go 1.24 的 7.79 / 18.98 MB。main 后续提交已补说明，Release 正文未改。交付源码树里的 `dsh-plugin/bin` 也是本地 Go 1.27 构建，仅用于本机门禁，不是 `RELEASE-PACKAGE` 里的 CI 资产。
- ~~**未在运行中的 DSH 内安装**~~ **已于 2026-11-30 05:50 装入 desktop profile**：`package.json` 依赖 `1.9.9`，`node_modules\@twinsearth\ai-prison-dsh-plugin` 为 1.9.9，`pnpm-lock.yaml` 与 `minimumReleaseAgeExclude` 均已含 1.9.9；w2m 已升 3.8.3（3.8.2 解析故障已解决）。DSH 05:59 启动后 watchdog 1.9.9 在 PID 21200 内运行（`run-1795989566070-21200.jsonl`，clean-boot，heap 119 MB）。**面板 UI（卡片顺序 + VersionPill 跳转）仍待用户点开确认**：自动化层看不到宿主渲染窗口，HTTP 层有宿主鉴权（401，未绕过）。详见 `AI-PRISON-1.9.9-全景梳理报告.md`。
- 真实 Windows ARM64 硬件测试仍为 out of scope，只验证交叉编译产物 PE machine `0xAA64`。
- 全景梳理：`AI-PRISON-1.9.9-全景梳理闭环表.xlsx`（8 子表：总览 / 版本进度 / Go模块质量 / Go基准 / 插件质量 / 功能性能实测 / 看门狗实机 / 问题闭环表）。
