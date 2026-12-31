# CDN 缓存刷新

## 简介

面向站点管理员的 CDN 缓存刷新工具，支持 Cloudflare、腾讯云 EdgeOne、阿里云 CDN 和 AWS CloudFront。可手动刷新指定 URL 或清理全站缓存，也可定期提交任务，或在 Phantasi 阅读订阅出现新条目、订阅源本身变化后自动刷新。此功能不监听站长自己发布的博客文章；当前 Tapp API 未提供博客文章列表或发布事件接口。凭证保存在当前用户的 Tapp 私有存储中。

## 使用说明

### 配置与手动刷新

1. 选择 CDN 服务商，填写站点 HTTPS 地址及对应凭证，然后点击“保存配置”。
   - Cloudflare：Zone ID、API Token。
   - EdgeOne：Zone ID、SecretId、SecretKey。
   - 阿里云 CDN：AccessKey ID、AccessKey Secret。
   - AWS CloudFront：Distribution ID、Access Key ID、Secret Access Key。
2. 每行输入一个完整 URL，点击“刷新这些 URL”；如需清理整站，点击“清理全站缓存”并确认。
3. 在刷新日志中查看任务提交结果。CDN 实际生效时间由服务商决定。

### 定期提交

在“定期提交与自动刷新”面板开启定期提交，设置间隔与提交范围：清理全站、刷新固定 URL 列表，或仅提交待处理队列。固定列表支持完整 URL 和以 `/` 开头的站内路径。最后点击“保存自动提交设置”。

### 内容变更自动刷新

在同一面板开启内容变更自动提交，设置核对间隔，并选择监听「Phantasi 阅读订阅出现新条目」或「订阅源本身变更」。可设置条目 URL 模板、同时刷新首页、固定附加地址和单次 URL 上限，然后保存设置。

数据来自 `Tapp.phantasiList`（需要 `phantasi:read`）：

- `phantasiList.list()` 返回 Phantasi 订阅中的**阅读条目**，`id` 只用于去重，不能据此推断 Myriad 博客的 `slug`。默认模板使用 API 返回的真实 `{link}`；插件只会提交与配置站点同源的 URL，通常会过滤掉指向外部发布站点的原文链接。
- `phantasiList.sources()` 只返回源元数据（id / name / url / item_count…），不含条目，因此「源变更」不产出文章地址，改为刷新站点首页与固定附加地址。
- 站点「博客」文章使用 `/blog/posts/{slug}/` 路由；它与 Phantasi 阅读订阅是不同数据。宿主目前**没有**提供博客文章列表或发布事件的 Tapp API，插件不会将阅读条目 ID 猜作博客 slug；如需刷新自定义站内页面，可在模板中填写你确认存在的路径。

首次核对默认只建立基线，不刷新已有内容；需要补刷时开启“首次运行时补刷”。未开启自动提交时，核对不会写任何状态（避免之后才开启时把安装以来的内容一次性刷掉）。面板也提供“立即核对一次”“立即提交队列”“立即清理全站”和“重置变更基线”。

## 权限

| 权限 | 用途 |
| --- | --- |
| `storage:read` / `storage:write` | 保存凭证、设置、队列与日志（仅当前登录用户） |
| `ui:notification` / `ui:confirm` / `ui:theme` | 结果提示、危险操作二次确认、跟随主题 |
| `network:fetch` | 调用四家 CDN 的刷新接口 |
| `scheduler:register` | 注册定期提交与内容变更核对任务（需要管理员登录） |
| `phantasi:read` | 读取 Phantasi 阅读订阅条目与源列表 |

`manifest.json` 的 `backgroundRequirements: ["scheduler"]` 会让宿主保持后台需求，但前端目标任务仍需至少一个在线 Myriad 标签页接收；关闭全部站点标签页时该次会跳过且不补跑。

## 架构

```
core.js        # 共享层 / headless 入口：配置、签名、提交、变更探测、调度注册（自启动）
page/index.js  # Page 入口
page/ui.js     # Page 界面层（管理员控制台、自动化面板、多语言）
i18n/          # zh-CN / zh-TW / en-US / ja-JP / ko-KR / fr-FR / de-DE（Tapp.i18n 注入）
tests/         # engine.test.mjs（共享层）、ui.test.mjs（界面）、i18n.test.mjs（七语完整性）
```

## 限制

- 当前宿主没有内容发布类事件（`system.*` 只有 theme、network、locale、visibility、navigation 五个环境主题），插件靠**增量核对**判断更新，不是事件推送。
- 定时任务由宿主推送执行；若站点没有任何打开的标签页，该次执行会被记为 `no_audience` 跳过且不补跑。
- 待提交队列上限 2000 条，按 FIFO 排队；队列满时先丢弃等待最久的旧条目，新探测到的内容不会被丢。
- 单次提交条数受各 CDN 套餐上限约束，插件按服务商取保守上限分批提交。
- 插件提交的是异步 CDN 刷新任务；实际生效时间取决于服务商。
- 全站清理可能造成大量请求回源，请谨慎使用。

## 多语言

与 Myriad `preview` 分支的 [宿主语言解析器](https://github.com/AnivataAI/Myriad/blob/preview/frontend/src/i18n/parseLocale.shared.js) 对齐，支持简体中文（zh-CN）、繁体中文（zh-TW）、英语（en-US）、日语（ja-JP）、韩语（ko-KR）、法语（fr-FR）、德语（de-DE）。宿主将 zh-HK、zh-MO 和 Hant 标签统一映射为 zh-TW，插件不另设重复字典。

界面使用 `Tapp.i18n` 和 `Tapp.ui.onLocaleChange` 跟随系统语言，不自行加载外部翻译。语言切换不重置未保存的表单；历史日志或服务商返回的原始错误文本不做机器翻译。未提供 i18n 的旧宿主和离线预览保留内置中文回退。

## 更新日志

### v1.3.0

- 界面接入 `Tapp.i18n` 并覆盖宿主全部七种语言（简中、繁中、英、日、韩、法、德）；静态文案、按钮、占位符、无障碍标签、服务商名称与动态状态随语言切换即时重绘。
- 补齐对应的应用名称、简介和商店说明；修复商店说明的换行转义。保持版本为 1.3.0，安装包包含全部七份字典。
- 校验与提示改为稳定的 `configErrorCode` / `autoErrorCode` 错误码，界面按当前语言渲染；核心层对既有调用仍返回中文文案，行为与测试契约不变。
- 自动提交原因（阅读订阅新条目、订阅源变更、首次运行、探测失败）在前端统一本地化。
- 将默认刷新目标修正为订阅条目真实 `{link}` 并经同源校验，迁移旧默认模板；不监听站长博客发布，也不猜测博客 slug。
- 未接入 i18n 的旧宿主或离线预览会自动回退到内置中文文案，不会显示键名。
- 修正调度说明：无需保持配置页打开，但没有 Myriad 标签页接收任务时会跳过该次执行，不会补跑；未更改此调度行为。

### v1.2.0

- 新增定期提交、内容变更自动刷新及后台任务支持。
- 支持文章路径模板、固定附加地址、队列及自动刷新日志。
- 内容变更探测统一走 `phantasiList`（宿主已硬切 Phantasi，`brew:*` / `Tapp.brewList` 会让安装校验 fail-closed）。
- 当时默认模板为 `/journal/articles/{id}`；此旧默认值在 v1.3.0 修正为真实 `{link}`。
- 未开启自动提交时核对不再写状态，保证「首次开启只建立基线」。
- 启动核对加跨沙箱租约，避免 Page 与 headless 重复提交同一批 URL。
- `minSystemVersion` 提升到 0.6.2（`phantasi:read` 自 0.6.0 起提供）。
- 修复 RSS 源变化未触发刷新、条目读取、调度间隔更新、管理员启动门禁和失败响应判断。
- 清除凭证时同步关闭自动刷新与定期提交。

### v1.1.2

- 恢复商店展示文案来源，修正索引对齐。

### v1.1.0

- 新增 AWS CloudFront 刷新；收紧 CDN 接口的管理员访问控制。

### v1.0.0

- 支持 Cloudflare、EdgeOne 和阿里云 CDN 的指定 URL 刷新与全站清理。
