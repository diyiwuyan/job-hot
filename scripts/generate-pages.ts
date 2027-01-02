/**
 * Pre-generate paginated JSON files for the /all page.
 *
 * Instead of bundling all 21K+ items into the client JS bundle,
 * this script generates small JSON files at build time:
 *   public/api/feed/all-all-1.json   (channel-category-page)
 *   public/api/feed/campus-all-1.json
 *   ...
 *
 * The client fetches only the current page's JSON (~30 items),
 * reducing initial load from ~17MB to ~50KB.
 *
 * Run: npx tsx scripts/generate-pages.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import type { FeedItem } from '../src/lib/types';
import { inferMajors } from '../src/lib/majors';
import {
  ITEMS_PER_PAGE,
  FEED_CUTOFF_DATE,
  CHANNELS,
  CATEGORIES,
  toBeijingDateKey,
  getTimestamp,
  dedupByScore,
  retagTalkChannels,
  sortByCreatedAtDesc,
  filterByChannel,
  filterByCategory,
  sortItems,
  paginateFeed,
  compactUrl,
  compactDate,
  detailBucketOf,
  extractTopCities,
  urlPrefixMap,
  type PageData,
} from '../src/lib/feed-core';

// ─── Import and merge data (same logic as data.ts) ──────────────────
const dataDir = path.join(__dirname, '..', 'src', 'lib');

function loadJson(filename: string): FeedItem[] {
  const filepath = path.join(dataDir, filename);
  if (!fs.existsSync(filepath)) return [];
  return JSON.parse(fs.readFileSync(filepath, 'utf8'));
}

const cutoffDate = FEED_CUTOFF_DATE;

// Filter out items with createdAt in the future
const now = new Date();
console.log(`[generate-pages] Build time (UTC): ${now.toISOString()}`);

const allItems: FeedItem[] = [
  ...loadJson('campus-data.json'),
  ...loadJson('nowcoder-data.json'),
  ...loadJson('deepoffer-data.json'),
  ...loadJson('guopin-data.json'),
  ...loadJson('yingjiesheng-data.json'),
  ...loadJson('official-campus-data.json'),
  ...loadJson('campus2027-data.json'),
  ...loadJson('picrew-campus-data.json'),
].filter(item => {
  const t = new Date(item.createdAt);
  return t >= cutoffDate && t <= now;
});

console.log(`[generate-pages] Items after filtering (future excluded): ${allItems.length}`);

// Deduplicate (keep highest score per id)
const deduped = dedupByScore(allItems);

// Re-tag items with "宣讲会" tag as channel='talk' (was 'campus')
retagTalkChannels(deduped);

const feedItems = sortByCreatedAtDesc(deduped);

// ─── 分页生成（纯逻辑在 src/lib/feed-core.ts）─────────────────────
const outDir = path.join(__dirname, '..', 'public', 'api', 'feed');
fs.mkdirSync(outDir, { recursive: true });

// Clean old files
const oldFiles = fs.readdirSync(outDir).filter(f => f.endsWith('.json'));
for (const f of oldFiles) {
  fs.unlinkSync(path.join(outDir, f));
}

let fileCount = 0;

// Pre-sort each channel×category combination once, then paginate from cache
const sortedCache = new Map<string, FeedItem[]>();

for (const channel of CHANNELS) {
  for (const category of CATEGORIES) {
    const key = `${channel}-${category}`;
    let filtered = feedItems;
    filtered = filterByChannel(filtered, channel);
    filtered = filterByCategory(filtered, category);

    if (filtered.length === 0) continue;

    const sorted = sortItems(filtered);
    sortedCache.set(key, sorted);

    const totalPages = Math.ceil(sorted.length / ITEMS_PER_PAGE);

    for (let page = 1; page <= totalPages; page++) {
      const data: PageData = paginateFeed(sorted, page);
      const filename = `${channel}-${category}-${page}.json`;
      fs.writeFileSync(
        path.join(outDir, filename),
        JSON.stringify(data),
        'utf8'
      );
      fileCount++;
    }

    if (fileCount % 100 === 0) {
      console.log(`  [progress] ${fileCount} files generated...`);
    }
  }
}

// ─── Generate search index (columnar format for minimal size) ────────
// Instead of one giant JSON array of objects (11+ MB), we use a columnar
// format that eliminates repeated key names (saves ~50% of file size):
//
//   { k: ["id","title",...],       // field names (once)
//     u: {"W":"https://mp.weixin.qq.com",...},  // URL prefix map
//     s: {"gp":"国聘",...},         // source code map
//     c: {"c":"campus",...},        // channel code map
//     g: {"int":"internet",...},    // category code map
//     d: [["id1","title1",...], ...] // data rows (arrays, not objects)
//   }
//
// Client reconstructs objects from rows + header. Sharded by channel.
// Each shard is cached in memory after first download.

// Source name → short code mapping
const sourceCodeMap: Record<string, string> = {
  '国聘': 'gp',
  '应届生求职网': 'yjs',
  'DeepOffer': 'do',
  '牛客网': 'nk',
  '企业官方招聘': 'of',
  '公开招聘平台': 'op',
  '公共就业服务': 'ps',
  'GitHub 校招索引': 'gh',
  'GitHub 校招精选': 'pc',
};

// Channel → short code
const channelCodeMap: Record<string, string> = {
  'campus': 'c',
  'intern': 'i',
  'talk': 't',
};

// Category → short code
const categoryCodeMap: Record<string, string> = {
  'internet': 'int',
  'foreign': 'for',
  'game': 'gam',
  'auto_ic': 'aut',
  'finance': 'fin',
  'security': 'sec',
  'other': 'oth',
};

// 专业大类 → 短码（用于压缩搜索分片体积）
const majorCodeMap: Record<string, string> = {
  unlimited: 'X', cs: 'cs', ee: 'ee', auto: 'au', mech: 'me', civil: 'ci',
  material: 'ma', math: 'mt', physics: 'ph', bio: 'bi', medical: 'md',
  finance: 'fi', management: 'mg', law: 'la', literature: 'li', art: 'ar',
  agri: 'ag', education: 'ed',
};

// Field order in columnar data rows
const searchFields = ['id', 'title', 'summary', 'url', 'source', 'channel', 'category', 'tags', 'createdAt', 'companyType', 'location', 'deadline', 'majors'];

const channelShards: Record<string, typeof feedItems> = {
  all: feedItems,
  campus: feedItems.filter(i => i.channel === 'campus'),
  intern: feedItems.filter(i => i.channel === 'intern'),
  talk: feedItems.filter(i => i.channel === 'talk'),
};

// Reverse maps for client-side restoration (code → full name)
const sourceReverseMap = Object.fromEntries(Object.entries(sourceCodeMap).map(([k, v]) => [v, k]));
const channelReverseMap = Object.fromEntries(Object.entries(channelCodeMap).map(([k, v]) => [v, k]));
const categoryReverseMap = Object.fromEntries(Object.entries(categoryCodeMap).map(([k, v]) => [v, k]));
const urlReverseMap = Object.fromEntries(Object.entries(urlPrefixMap).map(([k, v]) => [v, k]));
const majorReverseMap = Object.fromEntries(Object.entries(majorCodeMap).map(([k, v]) => [v, k]));

for (const [ch, items] of Object.entries(channelShards)) {
  const rows = items.map(item => [
    item.id,
    item.title,
    item.summary.length > 50 ? item.summary.slice(0, 50) + '…' : item.summary,
    compactUrl(item.url),
    sourceCodeMap[item.source] || item.source,
    channelCodeMap[item.channel] || item.channel,
    categoryCodeMap[item.category] || item.category,
    // Tags as pipe-separated string (saves ~3.7 MB vs JSON arrays across 21K items)
    item.tags.join('|'),
    compactDate(item.createdAt),
    item.companyType || '',
    item.location || '',
    item.deadline || '',
    // 专业大类：管道分隔的短码（构建时推断）
    inferMajors(item.title, item.summary, item.tags)
      .map(m => majorCodeMap[m] || m)
      .join('|'),
  ]);

  const shard = {
    k: searchFields,
    u: urlReverseMap,   // code → prefix (for client restoration)
    s: sourceReverseMap,
    c: channelReverseMap,
    g: categoryReverseMap,
    m: majorReverseMap, // major code → full name
    d: rows,
  };

  fs.writeFileSync(
    path.join(outDir, `search-${ch}.json`),
    JSON.stringify(shard),
    'utf8'
  );

  const size = fs.statSync(path.join(outDir, `search-${ch}.json`)).size;
  console.log(`  search-${ch}.json: ${(size / 1024 / 1024).toFixed(1)} MB (${items.length} items)`);
}

// 注：已移除冗余的 search-index.json（曾是 search-all.json 的完整拷贝，约 9MB）。
// 前端不再引用该文件，删除可减少仓库体积与构建产物。

// ─── 详情页轻量索引（按 id 哈希分桶）────────────────────────────
// 详情页 /item?id=xxx 只需按 id 查一条，过去要整包下载 9MB 的 search-all.json。
// 这里按 id 的哈希均匀分散到 64 个小桶，详情页只需下载对应桶（每桶通常 <50KB）。
// 详情桶保留完整摘要及来源提供的 JD 字段；招聘列表仍使用轻量短摘要。
const detailFields = ['title', 'summary', 'url', 'source', 'channel', 'category', 'tags', 'createdAt', 'companyType', 'location', 'deadline', 'recruitmentType', 'educationRequired', 'majorRequired', 'salaryRange', 'headcount', 'benefits', 'description', 'requirements'];

const detailBuckets: Record<string, { k: string[]; u: Record<string, string>; s: Record<string, string>; c: Record<string, string>; g: Record<string, string>; d: Record<string, (string | number)[]> }> = {};

for (const item of feedItems) {
  const bucket = detailBucketOf(item.id);
  if (!detailBuckets[bucket]) {
    detailBuckets[bucket] = {
      k: detailFields,
      u: urlReverseMap,
      s: sourceReverseMap,
      c: channelReverseMap,
      g: categoryReverseMap,
      d: {},
    };
  }
  detailBuckets[bucket].d[item.id] = [
    item.title,
    item.summary,
    compactUrl(item.url),
    sourceCodeMap[item.source] || item.source,
    channelCodeMap[item.channel] || item.channel,
    categoryCodeMap[item.category] || item.category,
    item.tags.join('|'),
    compactDate(item.createdAt),
    item.companyType || '',
    item.location || '',
    item.deadline || '',
    item.recruitmentType || '',
    item.educationRequired || '',
    item.majorRequired || '',
    item.salaryRange || '',
    item.headcount || '',
    item.benefits || '',
    item.description || '',
    item.requirements || '',
  ];
}

const detailDir = path.join(outDir, 'detail');
if (!fs.existsSync(detailDir)) fs.mkdirSync(detailDir, { recursive: true });
for (const [bucket, data] of Object.entries(detailBuckets)) {
  fs.writeFileSync(path.join(detailDir, `${bucket}.json`), JSON.stringify(data), 'utf8');
  const kb = (fs.statSync(path.join(detailDir, `${bucket}.json`)).size / 1024).toFixed(0);
  console.log(`  detail/${bucket}.json: ${kb} KB (${Object.keys(data.d).length} items)`);
}

// ─── Generate daily digest JSON ─────────────────────────────────────
const dailyGrouped = new Map<string, FeedItem[]>();
const dailySorted = [...feedItems].sort(
  (a, b) => getTimestamp(b.createdAt) - getTimestamp(a.createdAt)
);

for (const item of dailySorted) {
  const key = toBeijingDateKey(item.createdAt);
  if (!dailyGrouped.has(key)) dailyGrouped.set(key, []);
  dailyGrouped.get(key)!.push(item);
}

const dailyDigest = Array.from(dailyGrouped.entries())
  .sort((a, b) => b[0].localeCompare(a[0]))
  .slice(0, 7)
  .map(([key, items]) => {
    const [y, m, d] = key.split('-').map(Number);
    const label = `${y}年${m}月${d}日`;
    const topItems = items.sort((a, b) => b.score - a.score).slice(0, 10);
    return { date: key, label, items: topItems };
  });

fs.writeFileSync(
  path.join(outDir, 'daily-digest.json'),
  JSON.stringify(dailyDigest),
  'utf8'
);

// ─── Generate home page data JSON ───────────────────────────────────
const featuredItems = feedItems
  .filter(item => item.featured)
  .sort((a, b) => b.score - a.score)
  .slice(0, 10);

// ─── Extract city list from summary for city filter ─────────────────
const topCities = extractTopCities(feedItems, 30);

console.log(`[generate-pages] Top cities (${topCities.length}): ${topCities.slice(0, 10).join(', ')}...`);

// Write city list for client-side filter
fs.writeFileSync(
  path.join(outDir, 'cities.json'),
  JSON.stringify(topCities),
  'utf8'
);

// Count unique companies (extract from first tag which is typically company name)
const companySet = new Set<string>();
for (const item of feedItems) {
  if (item.tags.length > 0) companySet.add(item.tags[0]);
}

// Count data sources
const sourceSet = new Set<string>();
for (const item of feedItems) {
  sourceSet.add(item.source);
}

// Today's update count (Beijing time)
const todayKey = toBeijingDateKey(now.toISOString());
const todayCount = feedItems.filter(i => toBeijingDateKey(i.createdAt) === todayKey).length;

const homeData = {
  featuredItems,
  totalItems: feedItems.length,
  campusCount: feedItems.filter(i => i.channel === 'campus').length,
  internCount: feedItems.filter(i => i.channel === 'intern').length,
  talkCount: feedItems.filter(i => i.channel === 'talk').length,
  companyCount: companySet.size,
  sourceCount: sourceSet.size,
  todayCount,
};

fs.writeFileSync(
  path.join(outDir, 'home.json'),
  JSON.stringify(homeData),
  'utf8'
);

console.log(`Generated ${fileCount} paginated JSON files in public/api/feed/`);
console.log(`Daily digest: ${dailyDigest.length} days`);
console.log(`Total items: ${feedItems.length}`);
