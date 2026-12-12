// 方案 5.2：在仓库内生成一套「自包含」的 TVBox / 影视仓订阅结构。
//
// 目标：入口只暴露一个 URL；内部引用（jar / live / 子仓）全部用本仓库的绝对直链，
// 不出现 ./ 相对路径（深层目录相对路径必然 404）。jar 走 gh-proxy（jsDelivr 已封禁 .jar）。
//
// 用法： node scripts/gen-localized.mjs
//       GitHub Actions 会自动注入 GITHUB_REPOSITORY / GITHUB_REF_NAME，无需手改仓库名。
// 产物： site/depot.json / site/vod.json / site/vod-all.json / site/live/live.txt
//       site/jar/spider.jar（由维护者放入，本脚本只读取它算 md5，不下载不执行）
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'site');
const JAR = join(SITE, 'jar', 'spider.jar');

// —— 配置：优先读 GitHub Actions 注入的仓库/分支；本地跑才用默认值 ——
const SLUG = process.env.GITHUB_REPOSITORY ?? 'pettryi/bendihua'; // "owner/repo"
const [OWNER, REPO] = SLUG.split('/');
// Actions 里产物发布到 gh-pages，但订阅入口/配置放在 main 分支的 site/ 下，故固定 main；
// 仅本地调试可用 GITHUB_REF_NAME 覆盖。
const BRANCH = process.env.LOCALIZED_BRANCH ?? (process.env.GITHUB_ACTIONS ? 'main' : (process.env.GITHUB_REF_NAME ?? 'main'));
const PROXY = process.env.LOCALIZED_PROXY ?? 'https://gh-proxy.com/'; // jar 必须走代理（jsDelivr 封禁 .jar）；设为空字符串则用 raw 直连

const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/site`;
const abs = (path) => (PROXY ? PROXY + RAW + '/' + path : RAW + '/' + path);

function jarMd5() {
  if (!existsSync(JAR)) {
    console.error(`缺少 ${JAR}，请先放入 spider.jar`);
    process.exit(1);
  }
  return createHash('md5').update(readFileSync(JAR)).digest('hex');
}

const md5 = jarMd5();
const url = {
  depot: abs('depot.json'),
  vod: abs('vod.json'),
  vodAll: abs('vod-all.json'),
  jar: abs('jar/spider.jar'),
  live: abs('live/live.txt'),
};

// 单仓骨架：以 type:1 采集站为主体（保证能加载）；type:3 仅占位，须替换成 jar 内真实类名。
// 占位站点用 example.com，仅演示结构，不含任何真实片源。
const sitesMain = [
  { key: 'demo_vod', name: '示例采集(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/', searchable: 1, quickSearch: 1, filterable: 1 },
  { key: 'demo_m3u8', name: '示例M3U8(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/from/m3u8/at/json', searchable: 1, filterable: 1 },
];

// type:3 占位：api 必须 csp_ 开头且与 jar 内类名一致（大小写敏感）。
// 静扫 dex 拿不到可靠类名，故此处显式标注，待维护者确认后替换。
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

const vod = {
  spider: `${url.jar};md5;${md5}`,
  wallpaper: '',
  sites: [siteSpiderPlaceholder, ...sitesMain],
  lives: [{ name: '本地直播示例', type: 0, url: url.live, group: '示例' }],
  parses: [{ name: '示例解析', type: 1, url: 'https://example.com/jx/?url=' }],
  _generated: new Date().toISOString(),
  _note: 'type:3 站点为占位，api 需替换为 jar 内真实类名（csp_ 开头、大小写一致）；jar 已带 md5 pin，换包必须同步改 md5。',
  _jar_md5: md5,
};

const vodAll = {
  ...structuredClone(vod),
  sites: [
    siteSpiderPlaceholder,
    ...sitesMain,
    { key: 'demo_json', name: '示例JSON站(占位)', type: 1, api: 'https://example.com/api.php/provide/vod/?ac=list', searchable: 1, quickSearch: 1 },
  ],
  _note: '全量仓：在保留主仓站点基础上追加；同样须替换 type:3 占位类名。',
};

const depot = {
  urls: [
    { name: '主用单仓(本地化)', url: url.vod },
    { name: '全量单仓(备用)', url: url.vodAll },
  ],
  _generated: vod._generated,
  _note: '影视仓填本文件的 url 即可切换仓；子节点均为单仓、不套娃。',
};

// —— 落盘前自检 ——
function assertAbsolute(v, label) {
  if (typeof v === 'string' && (v.startsWith('./') || v.startsWith('../') || v.startsWith('/'))) {
    throw new Error(`${label} 出现相对路径：${v}`);
  }
}
assertAbsolute(vod.spider, 'vod.spider');
for (const s of [...vod.sites, ...vodAll.sites]) {
  assertAbsolute(s.jar, `site ${s.key}.jar`);
  assertAbsolute(s.api, `site ${s.key}.api`);
}
for (const l of [...vod.lives, ...vodAll.lives]) assertAbsolute(l.url, `live ${l.name}`);
for (const u of depot.urls) assertAbsolute(u.url, `depot ${u.name}`);
// 多仓不得指向多仓：子节点必须含 sites（单仓特征）
for (const file of [vod, vodAll]) {
  if (!Array.isArray(file.sites)) throw new Error('单仓缺少 sites');
}
for (const [name, obj0] of [['depot.json', depot], ['vod.json', vod], ['vod-all.json', vodAll]]) {
  const obj = keepStamp(name, obj0);
  JSON.parse(JSON.stringify(obj)); // 严格可序列化
  writeFileSync(join(SITE, name), JSON.stringify(obj, null, 2) + '\n', 'utf-8');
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

console.log('方案5.2 结构已生成：');
console.log('  ' + url.depot);
console.log('  ' + url.vod);
console.log('  ' + url.vodAll);
console.log('  ' + url.live);
console.log('  ' + url.jar + `;md5;${md5}`);
