# 方案 5.2：GitHub 仓库内自包含订阅结构

本目录是一套**自包含**的 TVBox / 影视仓订阅配置：入口只有一个 URL，jar、直播、子仓全部放在本仓库内，用**绝对直链**互相引用，不依赖任何外部站点目录。仓库推送到 GitHub 后，影视仓填一个地址即可。

> 合规说明：本目录只提供配置结构与占位示例（`example.com`），**不含任何真实片源**。实际站点/直播请填你有权使用的内容。

## 一、目录结构

```
site/
├── depot.json          # ★ 多仓入口（影视仓填这个地址，含 4 个通道入口）
├── vod.json            # 单仓·代理通道：主用（加载快，国内可达优先）
├── vod-all.json        # 单仓·代理通道：全量（备用）
├── vod-raw.json        # 单仓·直连通道：主用（raw 原链，无第三方依赖）
├── vod-all-raw.json    # 单仓·直连通道：全量（备用）
├── jar/
│   └── spider.jar      # 本地化爬虫包（已带 md5 pin）
├── live/
│   └── live.txt        # 本地化直播列表（占位，待替换）
├── lib/                # 预留：站点 ext/api 引用的 js/json 规则文件
└── README.md           # 本说明

注：两套单仓文件内容各自自洽——代理版内的 jar/live URL 走 gh-proxy，
raw 版内的 jar/live URL 走 raw 原链；二者互为备份，MD5 pin 相同。
```

## 二、订阅地址（推送到 GitHub 后生效）

仓库 owner/repo/branch 为 `pettryi/bendihua/main`。提供**两条通道**，互为备份；影视仓只需填一个入口，切通道在客户端完成。

| 通道 | 多仓入口（填这个） |
|---|---|
| **代理通道（国内可达优先，推荐）** | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/depot.json` |
| **直连通道（无第三方依赖，海外/透明代理）** | `https://raw.githubusercontent.com/pettryi/bendihua/main/site/depot.json` |

单个 `depot.json` 内已同时列出 4 个入口（代理主/全 + 直连主/全），填任意一个入口都能在客户端看到全部 4 个选项。其它直链：

| 用途 | 代理通道 | 直连通道 |
|---|---|---|
| 主用单仓 | `.../site/vod.json` | `.../site/vod-raw.json` |
| 全量单仓 | `.../site/vod-all.json` | `.../site/vod-all-raw.json` |
| 直播源 | `.../site/live/live.txt` | 同左（内容一致，URL 前缀不同） |
| spider.jar（带 pin） | `.../site/jar/spider.jar;md5;eed040a62...` | 同左（同一文件、同一 MD5） |

`...` = 代理通道前缀 `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main` 或直连前缀 `https://raw.githubusercontent.com/pettryi/bendihua/main`。

## 三、关键设计（对应方案 5.2 要点）

1. **入口唯一**：只在客户端填 `depot.json`；切仓在客户端完成，不用重新粘贴地址。
2. **绝对化引用**：`spider` / `lives[].url` / `depot.urls[].url` / 站点 `jar` 全是完整 URL。深层目录用 `./` 相对路径必然 404，本结构已全部消除。
3. **jar 本地化 + MD5 pin**：jar 放在本仓 `site/jar/`，`spider` 字段带 `;md5;<hex>`。**换 jar 必须同步改 md5**，否则客户端命中旧缓存。
4. **双通道冗余**：`depot.json` 含 4 项（代理主/全 + 直连主/全）。代理通道国内可达优先但依赖第三方，直连通道无第三方依赖；任一通道失效，在客户端切到另一通道的入口即可。静态 JSON 无法在客户端运行时自动探测降级，故采用「双入口可选」而非自动切换。
5. **版本可回退**：需要回滚时，保留上一次可用的 `vod.json` 为 `vod-bak.json`，并把 `depot.json` 对应项临时指向它。

## 四、更新流程（已接入 Actions，无需手动跑）

`npm run build` 的定时任务（每天 UTC 21:30 / 北京 05:30）会自动做这些事，不需要手动执行脚本：

1. **生成**：`scripts/gen-localized.mjs` 自动算出 jar 的 MD5、拼好绝对 URL、重新生成本目录全部 JSON 与 live.txt，并内置自检（拒绝相对路径、拒绝多仓套娃）。
2. **幂等**：内容没变化时沿用旧时间戳，不产生 diff，不会每次都触发无意义提交。
3. **提交**：生成结果随账本一起由 Actions 自动 `git add -A .cache site` 并推送回 `main`（commit 带 `[skip ci]`，不会触发循环构建）。

工作流位置：`.github/workflows/build.yml` → 「生成本地化自包含结构」步骤 + 「提交状态账本与本地化配置」步骤。

脚本的仓库名/分支从 `GITHUB_REPOSITORY` / `GITHUB_ACTIONS` 自动推断，无需手改。仅需调整时可用环境变量覆盖：

| 环境变量 | 作用 | 默认 |
|---|---|---|
| `LOCALIZED_BRANCH` | 覆盖分支 | Actions 下固定 `main` |
| `LOCALIZED_PROXY` | 覆盖代理前缀；设为空串走 raw 直连 | `https://gh-proxy.com/` |

本地手动调试仍可跑 `node scripts/gen-localized.mjs`（产物与线上一致）。

## 五、待确认项（⚠️ 上线前必做）

- **type:3 占位站点**：`vod.json` / `vod-all.json` 里 `key=csp_REPLACE_ME` 的站点是占位。需要替换成 `site/jar/spider.jar` 内**真实类名**（`csp_` 开头、大小写一致）。静态扫描 dex 未能可靠提取类名，需在 Android 环境或源码工程里确认。
  - 若暂时没有可用 type:3 站点，可先删除该占位对象，主仓仍能加载（其余为 type:1）。
- **直播占位**：`live/live.txt` 是 `example.com` 占位，替换为你有权使用的频道。
- **代理前缀可用性**：`gh-proxy.com` 国内偶有波动；此时直接用**直连通道入口**（depot 第 3、4 项），无需改脚本。若要换代理镜像，设 `LOCALIZED_PROXY=https://gh-proxy.net/` 后重新生成。
- **raw 直连可达性**：仓库需为 Public，分支为 `main`，推送后直链才会返回 JSON（不是 HTML 页面）。国内直连 raw 可能较慢或被墙，属正常，此时改用代理通道。

## 六、自检清单

- [ ] 浏览器打开 `depot.json` 返回 JSON 文本（不是 HTML）
- [ ] `depot.urls` 子项都是单仓（含 `sites`），无多仓套娃
- [ ] `spider` 的 md5 与当前 jar 一致
- [ ] 所有内部引用为绝对 URL，无 `./`
- [ ] type:3 站点 `api` 与 jar 内类名一致（或已删除占位）
- [ ] 真机（影视仓）刷新验证后再推给全屋设备
