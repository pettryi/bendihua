# 方案 5.2：GitHub 仓库内自包含订阅结构（真实源版）

本目录是一套**自包含**的 TVBox / 影视仓订阅配置：入口只有一个 URL，单仓、配套资源（assets）、直播全部放在本仓库内，用**绝对直链**互相引用。仓库推送到 GitHub 后，影视仓填一个地址即可。

> 来源：`site/real/` 由 `pettryi/yingshicang@gh-pages` 的真实订阅产物转写而来（`scripts/gen-real.mjs`），按方案 5.2 规则本地化。含 12 个常规源 + **成人仓**（`adult.json` / `adult-mirror.json`，各 130 站点），成人仓资源独立放在 `adult-assets/` 与 `jar/`。
>
> 成人仓另提供 **外链 jar 变体**（`proxy/adult-extjar.json` / `adult-mirror-extjar.json`）：站点接口仍全带代理前缀，但所有 jar 全部用回源仓库原始外部链接（既不加代理、也不换本仓托管）。与标准版并存，不覆盖。
>
> 外链变体再派生 **兜底版**（`proxy/adult-extjar-safe.json`）：用确定性映射表把已知失效的外链 jar 换成本仓镜像；映射与策略见 `real/jar-fallback/map.json`，详见「三·8」。

## 一、目录结构

```
site/
├── depot.json              # ★ 多仓入口（影视仓填这个），35 项 = 4 占位 + 30 真实 + 1 兜底
├── real/                   # 真实订阅区（转写产物）
│   ├── proxy/              # 代理通道单仓（gh-proxy 前缀）
│   │   ├── all.json        #   全部合集（3866 站点 / 172 直播 / 258 解析）
│   │   ├── live.json       #   直播专区
│   │   ├── <分仓>.json     #   肥猫/王二小/老刘备/小马/4K小盒子/… 共 12 个
│   │   ├── adult*.json     #   成人仓 + 镜像（各 130 站点，jar 本仓托管）
│   │   ├── adult*-extjar.json # 成人仓外链 jar 变体（jar 用回原始外链）
│   │   └── adult-extjar-safe.json # 兜底版（失效 jar 换本仓镜像，见 jar-fallback/）
│   ├── jar-fallback/       # 兜底镜像 jar + 映射表 map.json
│   ├── raw/                # 直连通道单仓（raw 原链，内容与 proxy 版仅 URL 前缀不同）
│   ├── assets/             # 2013 个配套 js/json（爬虫规则），两通道共用同一份
│   ├── adult-assets/       # 93 个成人仓爬虫规则（独立前缀）
│   └── jar/                # 10 个成人仓爬虫包（独立前缀）
├── vod*.json               # 占位示例（example.com），保留供结构演示，depot 已不引用
├── jar/spider.jar          # 占位本地化爬虫包（带 md5 pin）
├── live/live.txt           # 占位直播
├── lib/                    # 预留
└── README.md
```

## 二、订阅地址（推送到 GitHub 后生效）

仓库 `pettryi/bendihua/main`。两条通道互为备份，影视仓填其中一个 depot 地址即可：

| 通道 | 多仓入口 |
|---|---|
| **代理通道（国内可达优先，推荐）** | `https://gh-proxy.com/https://raw.githubusercontent.com/pettryi/bendihua/main/site/depot.json` |
| **直连通道（无第三方依赖）** | `https://raw.githubusercontent.com/pettryi/bendihua/main/site/depot.json` |

填任意一个 depot，客户端都会看到全部 35 个入口（4 占位 + 30 真实 + 1 兜底）。单仓直链形如：
`.../site/real/proxy/all.json`、`.../site/real/raw/adult.json`。
外链 jar 变体直链形如：`.../site/real/proxy/adult-extjar.json`；兜底版：`.../site/real/proxy/adult-extjar-safe.json`。

> ⚠️ depot 内含成人入口。若设备是儿童/公共场景使用，可改用只含常规源的旧版 depot（提交前版本），或手动删除成人项。

## 三、转写规则（关键）

1. **必改（常规源）**：`sites[].api/ext` 指向 `yingshicang/assets/xxx.js`，共 11740 处 → 本仓 `site/real/assets/` 绝对 URL。
2. **必改（成人仓）**：`adult*.json` 引用 `yingshicang/adult-assets/`（93 处）与 `yingshicang/jar/`（119 处）→ 本仓 `site/real/adult-assets/` 与 `site/real/jar/` 绝对 URL，两通道共新增 848 处重写。
3. **保留**：各站自己的外部 jar URL、全局 spider 图片 URL —— 不依赖 yingshicang，改了反而破坏站点。
4. **保留**：`ext.json` 内的 `./json/xxx`（采集器内部相对路径语法，含 `$$$db$$$` 等占位符），绝对化会破坏采集规则。
5. **去重**：原 multi.json 的「全部合集」与其「加速版」指向同一 all.json，只保留一项。
6. **双通道自洽**：proxy/raw 两套单仓内容仅 URL 前缀不同，assets/adult-assets/jar 物理文件共用一份。
7. **外链 jar 变体**：`adult*-extjar.json` 由成人仓 proxy 版再派生，仅把 `sites[].jar` 全部还原为源仓库原始链接（不加代理、不本地化），其余字段（api/ext/spider/logo/wallpaper）保持代理前缀不变。脚本自检：jar 逐条与源一致、接口 http 全带代理。
8. **外链 jar 兜底**：见下方专章。

### 三·8 外链 jar 源站失效兜底方案

**问题**：静态订阅无法在客户端运行时降级；外链 jar 变体的 12 个外链里，`raw.iqiq.io` 域名不通、`Dong-learn9/TVBox-zyjk` 的 Yoursmile.jar 已删（404），共 2 个失效。

**设计**：兜底在生成阶段完成，分三层，探测与决策解耦：

| 层 | 脚本/文件 | 职责 |
|---|---|---|
| 探测（告警用） | `scripts/probe-jar-health.mjs` → `.cache/jar-health.json` | 定期 Range GET 判活（206/200=可达），直连→gh-proxy→域名翻译互切。**只告警，不参与兜底决策**——Pages 偶发 403/限流会误伤 |
| 映射（确定性） | `site/real/jar-fallback/map.json` | 人工审核的「失效 URL → 本仓镜像（带 md5）」表；含站点级 api/ext 补丁与已知未决项 |
| 生成 | `scripts/gen-fallback.mjs` → `adult-extjar-safe.json` | 读 extjar 版 + 映射表，命中项换本仓镜像、可达外链保持不变，并入 depot |

**当前兜底内容**：
- `drpy_js_18av`：jar → 本仓 `Yoursmile-6a090957.jar`（同源历史版，带 md5 pin）
- `drpy_js_18av_2`：jar → 本仓 `Yoursmile-69dadb9a.jar`；api/ext → 站点1 的本地等价资源（其原 api/ext 也在失效域名上）
- 其余 10 个可达外链 jar 保持原始链接；119 条 jar 原样保留
- 已知未决：`csp_xBPQ_新香蕉麻豆女优` 的 ext 在失效域名且无法找回同源，保守保留（见 map.json `knownUnresolved`）

**维护**：新增失效源时，先跑探测确认，再把映射写进 `map.json` 并重跑 `gen-fallback.mjs`。兜底脚本自检：失效 URL 必须消失、至少一项被替换、jar 均为合法 URL。

## 四、更新流程

转写脚本 `scripts/gen-real.mjs` 幂等（内容不变沿用旧时间戳，不产生 diff）：

```bash
# 1. 下载并解压源产物到默认输入目录
curl -sL -H "Authorization: Bearer <TOKEN>" \
  https://api.github.com/repos/pettryi/yingshicang/tarball/gh-pages -o .tmp-yc/ghpages.tar.gz
mkdir -p .tmp-yc/ycpkg && tar xzf .tmp-yc/ghpages.tar.gz -C .tmp-yc/ycpkg --strip-components=1

# 2. 转写（自动算 URL、复制 assets、生成 depot、内置自检）
node scripts/gen-real.mjs

# 3. 提交（.tmp-yc/ 已 gitignore，不会入库）
git add site/ && git commit -m "chore(real): refresh transcribed subscriptions" && git push
```

脚本参数：可传自定义源目录 `node scripts/gen-real.mjs <dir>`。
环境变量：`LOCALIZED_PROXY` 覆盖代理前缀，`GITHUB_REPOSITORY` 自动注入仓库名。

> 注意：`real/` 是静态转写产物，**不进 Actions 自动构建**（避免每次构建下载 24MB 源包）。需要更新时手动跑上面的流程。占位区 `vod*.json` 仍由 `gen-localized.mjs` 在 Actions 里自动维护。

## 五、自检清单

- [ ] `depot.json` 35 项（4 占位 + 30 真实 + 1 兜底）全部指向本仓、子节点均为单仓（无 `urls` 套娃）
- [ ] `site/real/proxy/` 与 `site/real/raw/` 各 14 个单仓（含 adult / adult-mirror），JSON 严格合法
- [ ] 单仓内无 `yingshicang/` 残留；assets / adult-assets / jar 引用零缺失
- [ ] `site/real/assets/` 2013、`adult-assets/` 93、`jar/` 10 个文件齐全
- [ ] 代理/直连入口浏览器打开返回 JSON（不是 HTML）
- [ ] 真机（影视仓）刷新验证后再推给全屋设备
