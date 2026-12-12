# 方案 5.2：GitHub 仓库内自包含订阅结构

本目录是一套**自包含**的 TVBox / 影视仓订阅配置：入口只有一个 URL，jar、直播、子仓全部放在本仓库内，用**绝对直链**互相引用，不依赖任何外部站点目录。仓库推送到 GitHub 后，影视仓填一个地址即可。

> 合规说明：本目录只提供配置结构与占位示例（`example.com`），**不含任何真实片源**。实际站点/直播请填你有权使用的内容。

## 一、目录结构

```
site/
├── depot.json          # ★ 多仓入口（影视仓填这个地址）
├── vod.json            # 单仓：主用（Top 结构，加载快）
├── vod-all.json        # 单仓：全量（备用）
├── jar/
│   └── spider.jar      # 本地化爬虫包（已带 md5 pin）
├── live/
│   └── live.txt        # 本地化直播列表（占位，待替换）
├── lib/                # 预留：站点 ext/api 引用的 js/json 规则文件
└── README.md           # 本说明
```

## 二、订阅地址（推送到 GitHub 后生效）

仓库 owner/repo/branch 为 `pettryi/bendihua/main`，统一走 gh-proxy 前缀（jar 必须走代理，jsDelivr 已封禁 `.jar`）。

| 用途 | 地址 |
|---|---|
| **多仓入口（推荐填这个）** | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/depot.json` |
| 主用单仓 | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/vod.json` |
| 全量单仓 | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/vod-all.json` |
| 直播源 | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/live/live.txt` |
| spider.jar（带 pin） | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/jar/spider.jar;md5;eed040a6247f375adbff7ec181f8e0d6` |

备用（无代理 raw 直连，适合海外/透明代理）：把 `https://gh-proxy.com/` 前缀去掉即可。

## 三、关键设计（对应方案 5.2 要点）

1. **入口唯一**：只在客户端填 `depot.json`；切仓在客户端完成，不用重新粘贴地址。
2. **绝对化引用**：`spider` / `lives[].url` / `depot.urls[].url` / 站点 `jar` 全是完整 URL。深层目录用 `./` 相对路径必然 404，本结构已全部消除。
3. **jar 本地化 + MD5 pin**：jar 放在本仓 `site/jar/`，`spider` 字段带 `;md5;<hex>`。**换 jar 必须同步改 md5**，否则客户端命中旧缓存。
4. **主备仓**：`depot.json` 第一项主仓、第二项全量仓，按稳定性排序；出问题可一键切。
5. **版本可回退**：需要回滚时，保留上一次可用的 `vod.json` 为 `vod-bak.json`，并把 `depot.json` 第二项临时指向它。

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
- **代理前缀可用性**：`gh-proxy.com` 国内偶有波动；失效时在 `gen-localized.mjs` 里把 `PROXY` 换成 `https://gh-proxy.net/` 等镜像后重新生成。
- **raw 直连可达性**：仓库需为 Public，分支为 `main`，推送后直链才会返回 JSON（不是 HTML 页面）。

## 六、自检清单

- [ ] 浏览器打开 `depot.json` 返回 JSON 文本（不是 HTML）
- [ ] `depot.urls` 子项都是单仓（含 `sites`），无多仓套娃
- [ ] `spider` 的 md5 与当前 jar 一致
- [ ] 所有内部引用为绝对 URL，无 `./`
- [ ] type:3 站点 `api` 与 jar 内类名一致（或已删除占位）
- [ ] 真机（影视仓）刷新验证后再推给全屋设备
