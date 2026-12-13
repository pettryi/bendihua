// 探测成人仓外链 jar 的可达性：直连 → 代理 → 域名翻译，逐通道重试。
// 静态订阅无法在客户端运行时降级，所以兜底必须在「生成阶段」决定；
// 本脚本定期探测，产出 .cache/jar-health.json，供 gen-real.mjs 应用兜底映射。
//
// 用法：node scripts/probe-jar-health.mjs [订阅文件] [输出报告]
//   默认订阅：site/real/proxy/adult-extjar.json
//   默认报告：.cache/jar-health.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DEVNULL = process.platform === 'win32' ? 'NUL' : '/dev/null';
const PROXY = process.env.LOCALIZED_PROXY ?? 'https://gh-proxy.com/';
const SUB = process.argv[2] ?? join(ROOT, 'site/real/proxy/adult-extjar.json');
const OUT = process.argv[3] ?? join(ROOT, '.cache/jar-health.json');
const TIMEOUT = Number(process.env.JAR_PROBE_TIMEOUT ?? 15000);

const strip = (u) => String(u).split(';')[0];

// 候选通道：原链 → gh-proxy → 备用代理；iqiq.io 失效时翻译回同源 GitHub raw
function candidates(url) {
  const list = [url];
  if (url.includes('raw.iqiq.io')) {
    const m = url.match(/raw\.iqiq\.io\/([^/]+)\/([^/]+)\/(.*)/);
    if (m) {
      const gh = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
      list.push(gh, PROXY + gh);
    }
    list.push(PROXY + url);
  } else {
    list.push(PROXY + url, 'https://ghfast.top/' + url);
  }
  return [...new Set(list)];
}

// Range GET 取前 1KB 判活：206(Partial Content)/200 都是可达，且秒回不下载整包。
// 关键：不要加自定义 UA —— GitHub Pages 对非默认 UA 一律返回 403，会误判。
async function hit(url) {
  const args = [
    '-s', '-o', DEVNULL, '-w', '%{http_code} %{size_download}',
    '--ssl-no-revoke', '-k', '-L',
    '--max-time', String(Math.ceil(TIMEOUT / 1000)),
    '-r', '0-1023', url,
  ];
  try {
    const { stdout } = await run('curl', args, { timeout: TIMEOUT + 4000 });
    const [code, size] = stdout.trim().split(/\s+/).map(Number);
    return { status: code || 0, bytes: size || 0 };
  } catch (e) {
    return { status: 0, bytes: 0, error: String(e.message || e).slice(0, 120) };
  }
}

async function probe(url) {
  const tried = [];
  for (const u of candidates(url)) {
    const r = await hit(u);
    tried.push({ via: u === url ? 'direct' : u, status: r.status, bytes: r.bytes });
    // 206(Partial Content)/200 且确实返回字节（>100 排除 "404: Not Found" 短文本）
    if ((r.status === 200 || r.status === 206) && r.bytes > 100) {
      return { ok: true, via: u === url ? 'direct' : 'proxy', status: r.status, bytes: r.bytes, tried };
    }
  }
  return { ok: false, via: null, status: tried.at(-1)?.status ?? 0, bytes: 0, tried };
}

// 并发池，避免 12 个 jar 串行过慢
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}

const obj = JSON.parse(readFileSync(SUB, 'utf8'));
const urls = [...new Set((obj.sites || []).map((s) => s.jar).filter(Boolean).map(strip))];
console.log(`探测 ${urls.length} 个外链 jar（每个最多 ${candidates('x').length} 通道）…`);
const CONCURRENCY = Number(process.env.JAR_PROBE_CONCURRENCY ?? 1); // 默认串行：Pages 并发限流会误报 403
const results = await pool(urls, CONCURRENCY, async (u) => {
  const r = await probe(u);
  console.log(` ${r.ok ? 'OK  ' : 'FAIL'} [${r.via ?? '--'}] ${r.status} ${u}`);
  return { url: u, ...r };
});

const report = {
  generatedAt: new Date().toISOString(),
  source: SUB.replace(ROOT + '/', ''),
  summary: {
    total: results.length,
    ok: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
  },
  results,
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
console.log(`健康报告：${OUT.replace(ROOT + '/', '')}（${report.summary.ok}/${report.summary.total} 可达，${report.summary.failed} 失效）`);
