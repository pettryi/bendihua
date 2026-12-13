// 方案 5.2：在仓库内生成一套「自包含」的 TVBox / 影视仓订阅结构。
//
// 目标：入口只暴露一个 URL；内部引用（jar / live / 子仓）全部用本仓库的绝对直链，
// 不出现 ./ 相对路径（深层目录相对路径必然 404）。
//
// 双通道冗余（本版新增）：
//   - 代理通道：默认 gh-proxy.com 前缀，国内可达优先（jsDelivr 封禁 .jar，故不用它）
//   - 直连通道：raw.githubusercontent.com 原链，无第三方依赖
// 两条通道各自生成一套自洽的单仓文件（vod.json / vod-all.json 与 vod-raw.json /
// vod-all-raw.json），文件内所有 URL 与所在通道一致；depot.json 同时列出两套入口，
// 用户按网络情况在影视仓里切换。静态 JSON 无法在运行时自动降级，故采用「双入口可选」。
//
// 用法： node scripts/gen-localized.mjs
//       Actions 自动注入 GITHUB_REPOSITORY / GITHUB_REF_NAME，无需手改仓库名。
// 产物： site/depot.json / site/{vod,vod-all,vod-raw,vod-all-raw}.json / site/live/live.txt
//       site/jar/spider.jar（维护者放入，本脚本只读它算 md5，不下载不执行）
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'site');
const JAR = join(SITE, 'jar', 'spider.jar');

// —— 配置：优先读 GitHub Actions 注入的仓库/分支；本地跑才用默认值 ——
const SLUG = process.env.GITHUB_REPOSITORY ?? 'pettryi/bendihua';
const [OWNER, REPO] = SLUG.split('/');
const BRANCH = process.env.LOCALIZED_BRANCH ?? (process.env.GITHUB_ACTIONS ? 'main' : (process.env.GITHUB_REF_NAME ?? 'main'));
// 代理前缀：设为 LOCALIZED_PROXY='' 可只生成直连通道（单一入口）。
const PRIMARY_PROXY = process.env.LOCALIZED_PROXY ?? 'https://gh-proxy.com/';
const RAW_BASE = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/site`;
const makeAbs = (prefix) => (path) => (prefix ? prefix + RAW_BASE + '/' + path : RAW_BASE + '/' + path);

function jarMd5() {
  if (!existsSync(JAR)) {
    console.error(`缺少 ${JAR}，请先放入 spider.jar`);
    process.exit(1);
  }
  return createHash('md5').update(readFileSync(JAR)).digest('hex');
}
const md5 = jarMd5();

// 通道定义：suffix 用于区分文件名，prefix 决定文件内 URL 走哪条链路。
const channels = [
  { id: 'proxy', label: '代理通道(国内优)', prefix: PRIMARY_PROXY, suffix: '' },
  { id: 'raw', label: '直连通道(无第三方)', prefix: '', suffix: '-raw' },
].filter((c, i, arr) => {
  // 代理为空时只保留直连，避免生成两个完全相同的入口
  if (c.id === 'proxy' && !c.prefix) return false;
  // 兜底去重（即便有人把 LOCALIZED_PROXY 设成 raw 原链）
  return arr.findIndex((x) => x.prefix === c.prefix && x.id === c.id) === i;
});

// 单仓站点骨架：以 type:1 采集站为主体（保证能加载）；type:3 仅占位，须替换成 jar 内真实类名。
// 占位站点用 example.com，仅演示结构，不含任何真实片源。
const sitesMain = [
  { key: 'demo_vod', name: '示例采集(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/', searchable: 1, quickSearch: 1, filterable: 1 },
  { key: 'demo_m3u8', name: '示例M3U8(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/from/m3u8/at/json', searchable: 1, quickSearch: 0, filterable: 1 },
];

// 幂等：内容与上次一致时沿用旧时间戳，避免每次 Actions 运行都产生无意义提交。
function keepStamp(name, obj) {
  const file = join(SITE, name);
  if (!existsSync(file)) return obj;
  try {
    const prev = JSON.parse(readFileSync(file, 'utf-8'));
    const strip = (o) => JSON.stringify(o, (k, v) => (k === '_generated' ? undefined : v));
    if (strip(prev) === strip(obj)) return { ...obj, _generated: prev._generated ?? obj._generated };
  } catch {
    /* 旧文件坏了就按新生成处理 */
  }
  return obj;
}

// 按通道生成一套自洽文件：文件名带 suffix，文件内 URL 由该通道 prefix 决定。
function buildChannel(ch) {
  const abs = makeAbs(ch.prefix);
  const url = {
    vod: abs(`vod${ch.suffix}.json`),
    vodAll: abs(`vod-all${ch.suffix}.json`),
    jar: abs('jar/spider.jar'),
    live: abs('live/live.txt'),
  };

  // type:3 占位：api 必须 csp_ 开头且与 jar 内类名一致（大小写敏感）。
  // 静扫 dex 拿不到可靠类名，故显式标注，待维护者确认后替换。
  const siteSpiderPlaceholder = {
    key: 'csp_REPLACE_ME',
    name: '爬虫站(替换类名后启用)',
    type: 3,
    api: 'csp_REPLACE_ME',
    ext: '',
    searchable: 1,
    quickSearch: 0,
    filterable: 1,
    jar: url.jar,
  };

  const vod = {
    spider: `${url.jar};md5;${md5}`,
    wallpaper: '',
    sites: [siteSpiderPlaceholder, ...sitesMain],
    lives: [{ name: '本地直播示例', type: 0, url: url.live, group: '示例' }],
    parses: [{ name: '示例解析', type: 1, url: 'https://example.com/jx/?url=' }],
    _generated: new Date().toISOString(),
    _channel: ch.id,
    _note: 'type:3 站点为占位，api 需替换为 jar 内真实类名（csp_ 开头、大小写一致）；jar 已带 md5 pin，换包必须同步改 md5。',
    _jar_md5: md5,
  };

  const vodAll = {
    ...structuredClone(vod),
    sites: [
      siteSpiderPlaceholder,
      ...sitesMain,
      { key: 'demo_json', name: '示例JSON站(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/?ac=list', searchable: 1, quickSearch: 0, filterable: 1 },
    ],
    _note: '全量仓：在保留主仓站点基础上追加；同样须替换 type:3 占位类名。',
  };

  return {
    files: [
      [`vod${ch.suffix}.json`, vod],
      [`vod-all${ch.suffix}.json`, vodAll],
    ],
    depotEntries: [
      { name: `主用单仓(${ch.label})`, url: url.vod },
      { name: `全量单仓(${ch.label})`, url: url.vodAll },
    ],
    vod,
  };
}

const built = channels.map(buildChannel);
const allFiles = built.flatMap((b) => b.files);

// depot 合并：本脚本只负责占位示例（vod*.json）入口；真实源入口与成人仓兜底入口
// 由 gen-real.mjs / gen-fallback.mjs 维护。若直接覆盖，会把它们清空（历史 bug）。
// 因此读取已有 depot，保留其中「非占位」的 url，与本脚本的占位入口合并去重。
const depotPath = join(SITE, 'depot.json');
let existingUrls = [];
if (existsSync(depotPath)) {
  try {
    const prev = JSON.parse(readFileSync(depotPath, 'utf8'));
    // 保留指向 site/real/ 的真实入口（含 adult-extjar-safe），丢弃旧的占位入口
    existingUrls = (prev.urls || []).filter((u) => u.url && u.url.includes('/site/real/'));
  } catch { /* 坏文件按空处理 */ }
}
const freshUrls = built.flatMap((b) => b.depotEntries);
const seenUrls = new Set(freshUrls.map((u) => u.url));
const depot = {
  urls: [...freshUrls, ...existingUrls.filter((u) => !seenUrls.has(u.url))],
  _generated: built[0].vod._generated,
  _note: '影视仓填本文件的 url 即可切换仓；子节点均为单仓、不套娃。含占位结构 + 真实源 + 成人仓兜底入口。代理通道国内可达优先，raw 直连无第三方依赖，二者互为备份。',
};

// —— 落盘前自检 ——
function assertAbsolute(v, label) {
  if (typeof v === 'string' && (v.startsWith('./') || v.startsWith('../') || v.startsWith('/'))) {
    throw new Error(`${label} 出现相对路径：${v}`);
  }
}
for (const [, vod] of allFiles) {
  assertAbsolute(vod.spider, `vod.spider(${vod._channel})`);
  for (const s of vod.sites) {
    assertAbsolute(s.jar, `site ${s.key}.jar`);
    assertAbsolute(s.api, `site ${s.key}.api`);
  }
  for (const l of vod.lives) assertAbsolute(l.url, `live ${l.name}`);
  if (!Array.isArray(vod.sites)) throw new Error('单仓缺少 sites');
}
for (const u of depot.urls) assertAbsolute(u.url, `depot ${u.name}`);

// 落盘（全部带幂等时间戳）
for (const [fileName, obj] of [...allFiles, ['depot.json', depot]]) {
  const out = keepStamp(fileName, obj);
  JSON.parse(JSON.stringify(out));
  writeFileSync(join(SITE, fileName), JSON.stringify(out, null, 2) + '\n', 'utf-8');
}

const liveTxt = [
  '#EXTM3U',
  '# 本地化直播占位示例。替换为你有权使用的频道；本文件由部署者维护，随订阅同仓发布。',
  '#EXTINF:-1,示例频道1',
  'https://example.com/live/ch1.m3u8',
  '#EXTINF:-1,示例频道2',
  'https://example.com/live/ch2.m3u8',
  '',
].join('\n');
writeFileSync(join(SITE, 'live', 'live.txt'), liveTxt, 'utf-8');

console.log('方案5.2 结构已生成（双通道冗余）：');
console.log('  ' + makeAbs(PRIMARY_PROXY)('depot.json'));
for (const [, vod] of allFiles) console.log(`  [${vod._channel}] ${vod.spider}`);
