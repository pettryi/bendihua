// 外链 jar 兜底生成器：读 adult-extjar.json（接口全代理 + jar 全外链），
// 按 site/real/jar-fallback/map.json 把「已知失效」的 jar 替换为本地镜像，
// 生成 adult-extjar-safe.json。可达的外链 jar 保持原样。
//
// 设计约束：
//   - 兜底是确定性的（映射表人工审核），不读 .cache/jar-health.json 的瞬时探测结果；
//     探测脚本只做告警，避免 Pages 偶发 403/限流误伤正常 jar。
//   - 保留 ;md5; 针脚语法，本地镜像带 md5 pin。
//   - 幂等：内容不变不重写。
// 用法：node scripts/gen-fallback.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const REAL = join(ROOT, 'site/real');
const PROXY = process.env.LOCALIZED_PROXY ?? 'https://gh-proxy.com/';
const OWNER = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? 'pettryi';
const REPO = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'bendihua';
const BRANCH = process.env.GITHUB_ACTIONS ? 'main' : (process.env.GITHUB_REF_NAME ?? 'main');
const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/site/real`;

const SRC = join(REAL, 'proxy/adult-extjar.json');
const MAP = join(REAL, 'jar-fallback/map.json');
const OUT = join(REAL, 'proxy/adult-extjar-safe.json');

if (!existsSync(SRC) || !existsSync(MAP)) {
  console.error('缺少源订阅或映射表，请先运行 gen-real.mjs');
  process.exit(1);
}

const src = JSON.parse(readFileSync(SRC, 'utf8'));
const map = JSON.parse(readFileSync(MAP, 'utf8'));

// 原始 URL（去 ;md5;）→ 本仓绝对 URL + md5 pin，走代理通道
const replacement = new Map();
for (const e of map.entries || []) {
  const u = e.original.split(';')[0];
  replacement.set(u, `${PROXY}${RAW}/${e.replacement.file};md5;${e.replacement.md5}`);
}
// 站点级补丁（api/ext 也随源失效的整站）
const overrides = new Map();
for (const o of map.siteOverrides || []) {
  for (const k of o.keys) overrides.set(k, o.patch);
}

const obj = JSON.parse(JSON.stringify(src)); // 深拷贝
const stats = { jarReplaced: 0, sitePatched: 0, jarKept: 0 };

for (const s of obj.sites || []) {
  // 站点级补丁：api/ext 指向本仓 adult-assets（同样走代理）
  const patch = overrides.get(s.key);
  if (patch) {
    for (const k of ['api', 'ext']) {
      if (patch[k]) {
        s[k] = `${PROXY}${RAW}/${patch[k]}`;
        stats.sitePatched++;
      }
    }
  }
  // jar 兜底：命中映射表 → 本地镜像；否则保持原始外链
  if (s.jar) {
    const key = s.jar.split(';')[0];
    if (replacement.has(key)) {
      s.jar = replacement.get(key);
      stats.jarReplaced++;
    } else {
      stats.jarKept++;
    }
  }
}

obj._fallback = {
  note: '外链 jar 兜底版：已知失效 jar 用本仓本地镜像替换，可达外链保持不变；映射见 site/real/jar-fallback/map.json',
  mapVersion: map._generated ?? 'unversioned',
  jarReplaced: stats.jarReplaced,
  sitePatched: stats.sitePatched,
};

// 自检：失效 URL 必须已从产物中消失，jar 必须是合法 URL
const resultText = JSON.stringify(obj);
for (const e of map.entries || []) {
  if (resultText.includes(e.original)) throw new Error(`兜底失败：失效 URL 仍残留 ${e.original}`);
}
for (const s of obj.sites || []) {
  if (s.jar && !/^https?:\/\//.test(s.jar.split(';')[0])) throw new Error(`jar 非 URL：${s.jar}`);
}
// 至少要有替换发生，否则说明映射表失效
if (stats.jarReplaced === 0 && stats.sitePatched === 0) {
  throw new Error('兜底未生效：没有任何 jar/站点被替换，请检查 map.json');
}

const text = JSON.stringify(obj, null, 2) + '\n';
if (existsSync(OUT) && readFileSync(OUT, 'utf8') === text) {
  console.log('产物无变化，跳过写入（幂等）');
} else {
  writeFileSync(OUT, text, 'utf8');
  console.log(`已生成：${OUT.replace(ROOT + '/', '')}`);
}
console.log(`兜底统计：jar 替换 ${stats.jarReplaced}，站点补丁 ${stats.sitePatched}，保留外链 ${stats.jarKept}`);

// —— 把 safe 入口并入 depot.json（幂等：已存在则不重复添加）—— //
const depotPath = join(ROOT, 'site/depot.json');
const safeUrl = `${PROXY}${RAW}/proxy/adult-extjar-safe.json`;
if (existsSync(depotPath)) {
  const depot = JSON.parse(readFileSync(depotPath, 'utf8'));
  if (!depot.urls.some((u) => u.url === safeUrl)) {
    depot.urls.push({ name: '成人仓(代理·兜底jar)', url: safeUrl });
    writeFileSync(depotPath, JSON.stringify(depot, null, 2) + '\n', 'utf8');
    console.log('depot 已加入兜底入口：成人仓(代理·兜底jar)');
  } else {
    console.log('depot 兜底入口已存在，跳过');
  }
}
