// 方案 5.2（真实源版）：把 yingshicang 的实际订阅产物转写进本仓库，
// 按「自包含 + 双通道 + 绝对 URL + depot 多仓入口」重新组织到 site/。
//
// 转写规则（来自对 yingshicang gh-pages 产物的实测分析）：
//   1. 必改：指向 pettryi.github.io/yingshicang/assets/ 的 1643 处 api/ext 引用
//      → 改成 bendihua 本仓 site/real/assets/ 的双通道绝对 URL（否则 404）。
//   2. 保留：各站自己的外部 jar URL（59 种）、spider 图片 URL —— 不依赖 yingshicang。
//   3. 保留：ext.json 里的 ./json/xxx（采集器内部相对路径语法，如 $$$db$$$），
//      盲目绝对化会破坏采集规则；它不是订阅自身的资源引用。
//   4. 成人仓单独处理：adult.json / adult-mirror.json 引用 adult-assets/ 与 jar/
//      两个独立前缀，映射到本仓 site/real/adult-assets/ 与 site/real/jar/。
//
// 用法： node scripts/gen-real.mjs [yingshicang-gh-pages目录]
//   默认读 .tmp-yc/ycpkg（由 gh-pages tarball 解压而来）。
// 产物： site/depot.json（真实多仓入口，双通道）
//        site/real/{proxy,raw}/{all,live,<分仓>}.json
//        site/real/assets/**（配套资源，复制一份）
//
// 幂等：内容不变则沿用旧文件，不产生 diff。
import { readFileSync, writeFileSync, existsSync, mkdirSync, cpSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SITE = join(ROOT, 'site');
const REAL = join(SITE, 'real');
const SRC = process.argv[2] ?? join(ROOT, '.tmp-yc', 'ycpkg');

const OWNER = process.env.GITHUB_REPOSITORY?.split('/')[0] ?? 'pettryi';
const REPO = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'bendihua';
const BRANCH = process.env.GITHUB_ACTIONS ? 'main' : (process.env.GITHUB_REF_NAME ?? 'main');
const PROXY = process.env.LOCALIZED_PROXY ?? 'https://gh-proxy.com/';

const RAW = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/site/real`;
const abs = (path, ch) => `${ch === 'proxy' ? PROXY : ''}${RAW}/${path}`;

if (!existsSync(join(SRC, 'site'))) {
  console.error(`找不到源目录 ${SRC}/site，请先解压 yingshicang gh-pages tarball 到该目录`);
  process.exit(1);
}

// 通道：proxy（gh-proxy 前缀）与 raw（直连），各自一套自洽单仓。
const channels = [{ id: 'proxy', useProxy: true }, { id: 'raw', useProxy: false }];
// 旧前缀（源仓库的直链）：普通资源、成人仓爬虫规则、成人仓爬虫包
const OLD_ASSETS = 'https://pettryi.github.io/yingshicang/assets/';
const OLD_ADULT_ASSETS = 'https://pettryi.github.io/yingshicang/adult-assets/';
const OLD_JAR = 'https://pettryi.github.io/yingshicang/jar/';

// —— 源清单：按原 multi.json 顺序，映射到本地文件 —— //
const multi = JSON.parse(readFileSync(join(SRC, 'multi.json'), 'utf8'));
const mapped = [];
// Pages URL 形如 https://<owner>.github.io/<repo>/site/src1-xxx.json；
// 只需从 URL 里取文件名，再按顺序在根目录/site 目录探测真实位置。
function findLocal(name) {
  const candidates = [join(SRC, name), join(SRC, 'site', name)];
  return candidates.find((p) => existsSync(p)) ?? null;
}
const seenFiles = new Set();
for (const item of multi.urls) {
  if (item.url.includes('/adult')) continue; // 合规：不转成人仓
  const name = item.url.split('/').pop();
  if (seenFiles.has(name)) continue; // "全部合集"与其加速版指向同一 all.json，去重
  const local = findLocal(name);
  if (!local) {
    console.warn(`跳过（源文件不存在）：${item.name} -> ${name}`);
    continue;
  }
  seenFiles.add(name);
  mapped.push({ name: item.name, file: relative(SRC, local), base: name });
}
console.log(`源入口 ${mapped.length} 个：${mapped.map((m) => m.name).join(' / ')}`);

// —— 成人仓：原 multi.json 不含，单独纳入（产物 adult.json / adult-mirror.json）—— //
const adultFiles = ['adult.json', 'adult-mirror.json'].filter((n) => existsSync(join(SRC, n)));
const adultMapped = adultFiles.map((n) => ({
  name: n === 'adult.json' ? '成人仓' : '成人仓(镜像)',
  file: n,
  base: n,
}));
console.log(`成人仓入口 ${adultMapped.length} 个：${adultMapped.map((m) => m.name).join(' / ')}`);

// —— 幂等写入 —— //
function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  writeFileSync(file, text, 'utf8');
  return true;
}

// —— 复制 assets（只复制一次，两通道共用同一份物理文件） —— //
const srcAssets = join(SRC, 'assets');
const dstAssets = join(REAL, 'assets');
if (existsSync(srcAssets)) {
  const count = readdirSync(srcAssets).length;
  console.log(`复制 assets：${count} 个文件 → site/real/assets/`);
  // 直接覆盖，不用 rmSync：沙箱会把删除拦截为回收站操作，大目录易超时
  mkdirSync(REAL, { recursive: true });
  cpSync(srcAssets, dstAssets, { recursive: true, force: true });
} else {
  console.warn('源无 assets 目录，跳过资源复制');
}

// —— 复制成人仓专属资源：adult-assets（爬虫规则）+ jar（爬虫包）—— //
// 两通道共用同一份物理文件，按 tar 实测 93 个 adult-assets + 10 个 jar。
for (const [srcName, dstName] of [['adult-assets', 'adult-assets'], ['jar', 'jar']]) {
  const s = join(SRC, srcName);
  const d = join(REAL, dstName);
  if (existsSync(s)) {
    const count = readdirSync(s).length;
    console.log(`复制 ${srcName}：${count} 个文件 → site/real/${dstName}/`);
    cpSync(s, d, { recursive: true, force: true });
  } else {
    console.warn(`源无 ${srcName} 目录，跳过`);
  }
}

// 代理通道：给成人仓「站点接口」里未走代理的外部 URL 加 gh-proxy 前缀。
// 只处理 sites[].api/ext/jar 与全局 spider/logo/wallpaper：
//   - 爬虫类名（csp_xxx，非 http URL）跳过——加代理会破坏类名解析
//   - 已走代理的（含 gh-proxy.com）跳过，避免重复前缀
//   - lives/parses 不处理——带参接口与 m3u8 分片经通用代理易失效
//   - ;md5; 针脚保留在 URL 之后
function proxifyAdult(obj, prefix, { skipJar = false } = {}) {
  let added = 0;
  const proxify = (u) => {
    if (typeof u !== 'string' || !/^https?:\/\//.test(u) || u.includes('gh-proxy.com/')) return u;
    const m = u.match(/^(https?:\/\/[^;]+)(;.*)?$/);
    if (!m) return u;
    added++;
    return prefix + m[1] + (m[2] || '');
  };
  for (const s of obj.sites || []) {
    for (const k of (skipJar ? ['api', 'ext'] : ['api', 'ext', 'jar'])) if (s[k]) s[k] = proxify(s[k]);
  }
  for (const k of ['spider', 'logo', 'wallpaper']) if (obj[k]) obj[k] = proxify(obj[k]);
  return { obj, added };
}

let rewrittenTotal = 0;
let proxyAddedTotal = 0;
const generated = [];

for (const ch of channels) {
  const dir = join(REAL, ch.id);
  mkdirSync(dir, { recursive: true });
  // 普通源：重写 assets 前缀
  for (const m of mapped) {
    let text = readFileSync(join(SRC, m.file), 'utf8');
    const hits = (text.match(/pettryi\.github\.io\/yingshicang\/assets\//g) || []).length;
    text = text.split(OLD_ASSETS).join(`${abs('assets', ch.id)}/`);
    rewrittenTotal += hits;
    JSON.parse(text);
    writeIfChanged(join(dir, m.base), text + '\n');
    generated.push({ ch: ch.id, file: m.base, hits });
  }
  // 成人仓：重写 adult-assets 与 jar 两个前缀
  for (const m of adultMapped) {
    let text = readFileSync(join(SRC, m.file), 'utf8');
    const hits = (text.match(/pettryi\.github\.io\/yingshicang\/(?:adult-assets|jar)\//g) || []).length;
    text = text
      .split(OLD_ADULT_ASSETS).join(`${abs('adult-assets', ch.id)}/`)
      .split(OLD_JAR).join(`${abs('jar', ch.id)}/`);
    rewrittenTotal += hits;
    // 代理通道：给站点接口的外部 URL 加代理前缀（类名/直播/解析不动）
    if (ch.id === 'proxy') {
      const parsed = JSON.parse(text);
      const { obj, added } = proxifyAdult(parsed, PROXY);
      proxyAddedTotal += added;
      text = JSON.stringify(obj, null, 2);
    }
    JSON.parse(text);
    writeIfChanged(join(dir, m.base), text + '\n');
    generated.push({ ch: ch.id, file: m.base, hits });
  }
}

// —— 成人仓 proxy 变体：站点接口全代理，jar 全部保留源仓库原始外链 —— //
// 需求：proxy 通道里 api/ext/spider/logo/wallpaper 全部带代理前缀，
//       但 sites[].jar 一律用回源文件的原始外部链接（既不加代理、也不换本仓托管）。
// 与标准 proxy 版并存，不覆盖；文件名加 -extjar 后缀。
const extJarFiles = [];
let extJarProxyAdded = 0;
for (const m of adultMapped) {
  let text = readFileSync(join(SRC, m.file), 'utf8');
  // 只重写 adult-assets（接口配套资源），jar 前缀 OLD_JAR 故意不动 → 保留源仓库原始外链
  text = text.split(OLD_ADULT_ASSETS).join(`${abs('adult-assets', 'proxy')}/`);
  const parsed = JSON.parse(text);
  const { obj, added } = proxifyAdult(parsed, PROXY, { skipJar: true });
  extJarProxyAdded += added;
  text = JSON.stringify(obj, null, 2);
  const base = m.base.replace(/\.json$/, '-extjar.json');
  writeIfChanged(join(REAL, 'proxy', base), text + '\n');
  extJarFiles.push(base);
}

// —— depot.json：真实多仓入口，双通道，子节点全为单仓（不套娃）—— //
const urls = [];
// 成人仓 extjar 变体入口（只在 proxy 通道，归到成人仓原入口旁边）
for (const base of extJarFiles) {
  const label = base.includes('mirror') ? '成人仓(镜像)(代理·外链jar)' : '成人仓(代理·外链jar)';
  urls.push({ name: label, url: abs(`proxy/${base}`, 'proxy') });
}
for (const ch of channels) {
  for (const m of [...mapped, ...adultMapped]) {
    const label = ch.id === 'proxy' ? '代理' : '直连';
    // 同名入口加通道后缀；"全部合集"保留原名便于识别
    const name = m.name === '全部合集' ? `全部合集(${label})` : `${m.name}(${label})`;
    urls.push({ name, url: abs(`${ch.id}/${m.base}`, ch.id) });
  }
}
// 兜底入口：safe 文件由 gen-fallback.mjs 生成，存在时纳入 depot（顺序无关）
const safePath = join(REAL, 'proxy/adult-extjar-safe.json');
if (existsSync(safePath)) {
  urls.push({ name: '成人仓(代理·兜底jar)', url: abs('proxy/adult-extjar-safe.json', 'proxy') });
}
const depotPath = join(SITE, 'depot.json');
const stripStamp = (o) => JSON.stringify(o, (k, v) => (k === '_generated' ? undefined : v));
const depotBase = {
  urls,
  _source: `pettryi/yingshicang@gh-pages（真实订阅产物转写，${mapped.length} 入口 × 2 通道）`,
  _note: '真实订阅源。代理通道国内可达优先、直连通道无第三方依赖；子节点均为单仓、不套娃。assets 已本地化，站点 jar 保持各自外部引用。',
};
let depotStamp = new Date().toISOString();
if (existsSync(depotPath)) {
  try {
    const prev = JSON.parse(readFileSync(depotPath, 'utf8'));
    if (stripStamp(prev) === stripStamp(depotBase)) depotStamp = prev._generated ?? depotStamp;
  } catch { /* 旧文件坏了按新生成 */ }
}
const depot = {
  ...depotBase,
  _generated: depotStamp,
};
writeIfChanged(depotPath, JSON.stringify(depot, null, 2) + '\n');

// —— 自检 —— //
function assertNoResidual(file, text) {
  if (text.includes('yingshicang/assets/')) throw new Error(`${file} 残留旧 assets 引用`);
  if (text.includes('yingshicang/adult-assets/')) throw new Error(`${file} 残留旧 adult-assets 引用`);
  if (text.includes('yingshicang/jar/')) throw new Error(`${file} 残留旧 jar 引用`);
  JSON.parse(text);
}
for (const g of generated) {
  assertNoResidual(join(REAL, g.ch, g.file), readFileSync(join(REAL, g.ch, g.file), 'utf8'));
}
// extjar 变体：故意保留原始 jar 外链，单独校验「接口全代理 + jar 零代理零本地化」
for (const base of extJarFiles) {
  const p = join(REAL, 'proxy', base);
  const obj = JSON.parse(readFileSync(p, 'utf8'));
  for (const s of obj.sites || []) {
    for (const k of ['api', 'ext']) {
      const v = s[k];
      if (typeof v === 'string' && /^https?:\/\//.test(v) && !v.startsWith(PROXY)) {
        throw new Error(`${base} 接口未加代理：${k}=${v}`);
      }
    }
    const j = s.jar;
    if (j && (j.startsWith(PROXY) || j.includes(`/${OWNER}/${REPO}/`))) {
      throw new Error(`${base} jar 被代理/本地化：${j}`);
    }
  }
  // jar 必须与源文件逐条一致（含 10 个 xiangguan + 2 个第三方）
  const src = JSON.parse(readFileSync(join(SRC, base.replace('-extjar.json', '.json')), 'utf8'));
  const srcJars = (src.sites || []).map((s) => s.jar || '');
  const outJars = (obj.sites || []).map((s) => s.jar || '');
  if (JSON.stringify(srcJars) !== JSON.stringify(outJars)) throw new Error(`${base} jar 与源仓库原始链接不一致`);
}
for (const u of urls) {
  if (!u.url.includes(`/${OWNER}/${REPO}/`)) throw new Error(`depot URL 未指向本仓：${u.url}`);
  // 代理与直连 URL 都含 /site/real/ 锚点，取其后相对路径即可定位本地文件
  const rel = u.url.split('/site/real/')[1];
  const p = join(REAL, rel);
  if (!existsSync(p)) throw new Error(`depot 指向的文件不存在：${rel}`);
  const sub = JSON.parse(readFileSync(p, 'utf8'));
  if (!Array.isArray(sub.sites) && !Array.isArray(sub.lives)) throw new Error(`子节点非单仓：${rel}`);
}

console.log(`转写完成：${mapped.length} 入口 × 2 通道，重写 assets 引用 ${rewrittenTotal} 处`);
console.log(`代理通道成人仓新增外部 URL 代理前缀 ${proxyAddedTotal} 处`);
console.log(`depot 入口总数：${urls.length}`);
console.log(`产物目录：site/real/{proxy,raw}/ + site/real/assets/ + site/depot.json`);
