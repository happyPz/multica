# happyPz 独立 Windows 版本维护

## 范围和版本

此分支基于 Multica，保留原品牌、许可证与现有 Multica 账号/API 服务。
桌面端和随安装包发布的 CLI 更新源指向 `happyPz/multica` 的 GitHub Releases，
不再从官方仓库获取新版安装包。当前独立发布仅支持 Windows x64 和 ARM64；
其他平台暂不发布。首个稳定版本计划为 `v1.0.0`，此后使用语义化版本：
修复 `v1.0.1`，功能升级 `v1.1.0`，不兼容升级 `v2.0.0`。

## 日常开发与同步

- `origin`：自己的仓库 `https://github.com/happyPz/multica.git`。
- `upstream`：官方源码 `https://github.com/multica-ai/multica.git`。
- 在独立分支合并上游代码，处理冲突并测试，特别检查登录、任务目录、工作流、更新源。
- 不要直接同步上游版本标签或覆盖自己的发布配置。

```powershell
git remote add upstream https://github.com/multica-ai/multica.git
git fetch upstream --no-tags
# 检查 upstream/main 的更新，再在维护分支合并；不要直接覆盖本地改动。
```

## 发布流程

确认差异、测试和提交后，由维护者将审核通过的提交合并并推送到自己的 main。
首次发布时（以下命令会触发远端构建及发布，确认准备完成后执行）：

```powershell
git push origin main
git tag -a v1.0.0 -m "Multica happyPz v1.0.0"
git push origin v1.0.0
```

`.github/workflows/happypz-windows-release.yml` 仅在自己的仓库收到稳定版本标签时执行：
1. 核对标签与 main 的关系，执行 Go、TypeScript、桌面测试及发布配置校验。
2. 在 Windows runner 从同一源码、同一版本构建 x64/ARM64 安装包与 CLI。
3. 校验更新元数据、安装包 SHA-512、CLI SHA-256 和独立更新源配置。
4. 校验成功后上传草稿 Release；确认全部文件上传完整后设为 Latest。
   已发布的版本不可覆盖，也不允许低版本替换 Latest。

Release 包含两个 EXE、对应的 latest.yml/latest-arm64.yml、可用的 blockmap、
两种架构的 CLI ZIP（版本化和兼容文件名）及 checksums.txt。
GitHub Actions 必须在 fork 中启用，发布作业需要仓库允许 GITHUB_TOKEN 写入内容。
当前安装包未配置商业代码签名，Windows 可能出现 SmartScreen 提示；
正式大规模部署前应增加签名证书与签名验证。

## 本地打包（不发布）

安装仓库要求的 Node 22、pnpm 和 Go 工具链后，在项目根目录运行：

```powershell
pnpm install --frozen-lockfile
$env:MULTICA_BUILD_VERSION = '1.0.0'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
pnpm --filter @multica/desktop run package -- --win --x64 --publish never
Remove-Item Env:MULTICA_BUILD_VERSION
```

打包包装器显式加载 `electron-builder.happypz.yml`（继承官方配置）；不要直接运行 electron-builder，否则可能使用官方更新源。
输出位于 `apps/desktop/dist/win-x64/`。本地测试包不要作为未经校验的正式发布。
CI 使用标签确定版本，并通过同一打包脚本将版本传给 CLI 和 Desktop。

## 用户端

首次安装独立安装包（官方客户端不会自动切换到本仓库）。
后续复用原有 electron-updater 下载/重启安装机制；账号仍使用既有 Multica 服务。
独立安装标识、可执行文件、应用数据目录 `Multica-happyPz` 和更新缓存与官方版分开，
首次登录不自动搬运旧版凭据。开发版数据目录保持不变。
由于目前仍共用官方登录回调协议及同一 API 对应的 daemon profile，
请不要同时运行官方桌面版和本维护版。单独的 CLI 安装脚本不在本次维护范围内。

若新版存在回归，修复或回退代码后使用更高的补丁版本重新发布，
不要覆盖旧资产或把 Latest 指回低版本。保留原版 LICENSE、NOTICE 及原有署名。

扩展目录及上游接口清单见 [扩展维护架构](happypz-extension-architecture.md)。
