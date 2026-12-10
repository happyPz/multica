# happyPz 扩展维护架构

本维护版使用编译时内置扩展。上游 Multica 继续负责账号、任务、Agent、工作流和实时消息；
无需自行部署服务端，也不加载来源不明的远程插件。

## 目录与职责

| 分层 | 位置 | 职责 |
| --- | --- | --- |
| Core | `packages/core/extensions/happypz/` | 文件系统协议、人工审核路由规则、通知渠道适配 |
| Views | `packages/views/extensions/happypz/` | 文件树、预览和编辑、审核 UI、WeLink 配置 |
| Views 接口 | `packages/views/extensions/contracts.ts` | 补充面板和自定义评论提交契约 |
| Views 注册 | `packages/views/extensions/registry.tsx`、`workflow-registry.ts`、`notification-registry.tsx` | 将静态扩展接入任务、通知设置和工作流编辑器 |
| Desktop Main | `apps/desktop/src/main/extensions/happypz/` | 本地文件权限验证、IPC、通知凭据和网络发送 |
| Desktop Preload | `apps/desktop/src/preload/extensions/happypz.ts` | 窄接口桥接；保留已有 IPC 协议 |
| Desktop Renderer | `apps/desktop/src/renderer/src/extensions/happypz/` | 注册桌面专属通知渠道 |
| i18n | `packages/views/locales/<locale>/happypz.json` | 独立扩展语言命名空间 |
| 发布 | `apps/desktop/electron-builder.happypz.yml` | 继承官方打包配置，覆盖独立标识与更新源 |
| 发布 | `.github/workflows/happypz-windows-release.yml` | 独立 Windows 构建、校验和发布 |
| 发布 | `apps/desktop/src/shared/extensions/happypz/release-channel.ts`、`server/internal/cli/release_channel_happypz.go` | 桌面、CLI 更新源与身份 |

保持现有依赖方向：Views 依赖 Core/UI，Desktop 负责原生宿主；不让共享 UI 导入
Electron。复用原版通用编辑器、文件树工具、附件预览和 Query API，不复制上游实现。

## 上游合并时需要核对的接口

- `issue-detail.tsx`：补充面板、主内容覆盖层、评论输入框包装。
- `comment-input.tsx`：通用 `CommentSubmitMode`，不包含审核业务。
- `handoff-form.tsx`、`workflow-editor-page.tsx`：扩展返回阶段与保存策略。
- `use-realtime-sync.ts`：发布通用收件箱事件；观察者失败不能影响收件箱。
- `notifications-tab.tsx`：渲染扩展通知配置。
- Electron `main/index.ts`、`preload/index.ts`、renderer `main.tsx`：各层注册入口。
- `daemon-manager.ts`：只向主进程提供活动 daemon profile 快照；文件读取、校验和写入在扩展内。
- 更新配置、打包包装器、包导出、语言资源注册：保留独立维护的版本渠道。

以上仍是有限的上游适配点，不能宣称完全零冲突。官方数据结构、权限或 UI 宿主改变时，
只在这些接口适配，不在各个功能中复制上游逻辑。

## 添加功能

- 新的通知渠道实现 `InboxEventObserver`，在桌面 renderer 扩展注册表注册。
  原生网络请求和凭据保存在主进程；不要在共享实时逻辑中新增渠道分支。
- 新的编辑/审核提交策略实现 `CommentSubmitMode`，不修改普通评论的乐观发送路径。
- 新的任务侧栏内容实现补充面板接口；保留现有移动端、Peek 和 Web 的兼容行为。
- 新增自有文案写入 `happypz.json`，不要塞回官方 issues/settings 文案。
- 新增扩展使用独立单元测试；涉及共享宿主时补上集成回归测试。

## 升级流程

使用 `upstream` 只读远程，先取上游源码，在独立维护分支合并；不要覆盖已发布版本标签。
处理冲突时优先恢复上游原有实现，只在扩展接口重新接线。打包必须用仓库的
`pnpm --filter @multica/desktop run package` 包装器，它显式应用
`electron-builder.happypz.yml`，不要直接调用 electron-builder 使用上游默认更新源。

验证：

```powershell
pnpm --filter @multica/core typecheck
pnpm --filter @multica/views typecheck
pnpm --filter @multica/desktop typecheck
pnpm --filter @multica/core test extensions/happypz realtime/inbox-events.test.ts
pnpm --filter @multica/views test extensions/happypz issues/components/comment-composers.test.tsx workflows/handoff-form.test.tsx locales/copy-hygiene.test.ts
pnpm --filter @multica/desktop test src/main/extensions/happypz scripts/package.test.mjs
node --test scripts/happypz-extension-boundaries.test.mjs scripts/fork-release-config.test.mjs
pnpm check:ui-tokens
```

发布前按 [独立版本维护](happypz-release.md) 走完整 CI。
文件系统需要始终校验账号、工作空间、运行目录及 revision；审核失败需要保留草稿或已保存反馈；
通知需保持账号和工作空间隔离、凭据加密、无隐式群消息发送。不能为合并方便而移除这些保护。
