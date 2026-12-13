# 方案 5.2：GitHub 仓库内自包含订阅结构（真实源版）

本目录是一套**自包含**的 TVBox / 影视仓订阅配置：入口只有一个 URL，单仓、配套资源（assets）、直播全部放在本仓库内，用**绝对直链**互相引用。仓库推送到 GitHub 后，影视仓填一个地址即可。

> 来源：`site/real/` 由 `pettryi/yingshicang@gh-pages` 的真实订阅产物转写而来（`scripts/gen-real.mjs`），按方案 5.2 规则本地化。**未包含成人仓**（原 multi.json 就不含）。

## 一、目录结构

```
site/
├── depot.json              # ★ 多仓入口（影视仓填这个），24 项 = 12 源 × 2 通道
├── real/                   # 真实订阅区（转写产物）
│   ├── proxy/              # 代理通道单仓（gh-proxy 前缀）
│   │   ├── all.json        #   全部合集（3866 站点 / 172 直播 / 258 解析）
│   │   ├── live.json       #   直播专区
│   │   └── <分仓>.json     #   肥猫/王二小/老刘备/小马/4K小盒子/… 共 12 个
│   ├── raw/                # 直连通道单仓（raw 原链，内容与 proxy 版仅 URL 前缀不同）
│   └── assets/             # 2013 个配套 js/json（爬虫规则），两通道共用同一份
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

填任意一个 depot，客户端都会看到全部 24 个入口（12 源 × 代理/直连）。单仓直链形如：
`.../site/real/proxy/all.json`、`.../site/real/raw/src9-4135.json`。

## 三、转写规则（关键）

1. **必改**：原单仓 `sites[].api/ext` 指向 `yingshicang/assets/xxx.js`，共 11740 处 → 改为本仓 `site/real/assets/xxx.js` 的绝对 URL（代理/直连各一套）。否则客户端 404。
2. **保留**：各站自己的外部 jar URL（59 种）、全局 spider 图片 URL —— 不依赖 yingshicang，改了反而破坏站点。
3. **保留**：`ext.json` 内的 `./json/xxx`（采集器内部相对路径语法，含 `$$$db$$$` 等占位符），不是订阅自身资源引用，绝对化会破坏采集规则。
4. **去重**：原 multi.json 的「全部合集」与其「加速版」指向同一 all.json，只保留一项。
5. **合规**：不转写 `adult.json` / `adult-mirror.json`。
6. **双通道自洽**：proxy/raw 两套单仓内容仅 URL 前缀不同，assets 物理文件共用一份。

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

- [ ] `depot.json` 24 项全部指向本仓、子节点均为单仓（无 `urls` 套娃）
- [ ] `site/real/proxy/` 与 `site/real/raw/` 各 12 个单仓，JSON 严格合法
- [ ] 单仓内无 `yingshicang/assets/` 残留；assets 引用零缺失
- [ ] `site/real/assets/` 2013 个文件齐全
- [ ] 代理/直连入口浏览器打开返回 JSON（不是 HTML）
- [ ] 真机（影视仓）刷新验证后再推给全屋设备
