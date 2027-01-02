import type { FeedItem, FeedDay, Channel, Category } from './types';

/**
 * 构建期 feed 纯逻辑（从 scripts/generate-pages.ts 抽出，行为保持一致）。
 *
 * 与客户端 src/lib/feed.ts 的功能近似，但这是构建期版本：
 * - 日期分组使用不带年份的 "X月X日" 格式（generate-pages 的 formatDateCN）
 * - 不依赖 src/lib/data.ts（构建期数据从各 *-data.json 合并而来）
 */

export const ITEMS_PER_PAGE = 30;
export const FEED_CUTOFF_DATE = new Date('2026-06-01T00:00:00Z');

export const CHANNELS: Channel[] = ['all', 'campus', 'intern', 'talk'];
export const CATEGORIES: Category[] = ['all', 'internet', 'foreign', 'game', 'auto_ic', 'finance', 'security', 'other'];

// ─── Beijing time helpers (with memoization) ────────────────────────
const dateKeyCache = new Map<string, string>();
const dateCNCache = new Map<string, string>();
const dateTimestampCache = new Map<string, number>();

/** UTC ISO → 北京时间的日期键 "YYYY-MM-DD"（带缓存） */
export function toBeijingDateKey(dateString: string): string {
  let cached = dateKeyCache.get(dateString);
  if (cached !== undefined) return cached;
  const date = new Date(dateString);
  const bjTime = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const y = bjTime.getUTCFullYear();
  const m = String(bjTime.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bjTime.getUTCDate()).padStart(2, '0');
  cached = `${y}-${m}-${d}`;
  dateKeyCache.set(dateString, cached);
  return cached;
}

/** UTC ISO → 中文日期 "X月X日"（北京时间，带缓存） */
export function formatDateCN(dateString: string): string {
  let cached = dateCNCache.get(dateString);
  if (cached !== undefined) return cached;
  const date = new Date(dateString);
  const bjTime = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const m = bjTime.getUTCMonth() + 1;
  const d = bjTime.getUTCDate();
  cached = `${m}月${d}日`;
  dateCNCache.set(dateString, cached);
  return cached;
}

/** UTC ISO → 时间戳（带缓存） */
export function getTimestamp(dateString: string): number {
  let cached = dateTimestampCache.get(dateString);
  if (cached !== undefined) return cached;
  cached = new Date(dateString).getTime();
  dateTimestampCache.set(dateString, cached);
  return cached;
}

// ─── 去重与频道修正 ──────────────────────────────────────────────
/** 按 id 去重，同 id 保留 score 更高的条目 */
export function dedupByScore(items: FeedItem[]): FeedItem[] {
  const seen = new Map<string, FeedItem>();
  for (const item of items) {
    const existing = seen.get(item.id);
    if (!existing || item.score > existing.score) {
      seen.set(item.id, item);
    }
  }
  return [...seen.values()];
}

/** 带"宣讲会" tag 的条目修正为 channel='talk'（原为 'campus'） */
export function retagTalkChannels(items: FeedItem[]): FeedItem[] {
  for (const item of items) {
    if (item.tags.includes('宣讲会')) {
      item.channel = 'talk' as Channel;
    }
  }
  return items;
}

/** 按 createdAt 倒序（新→旧） */
export function sortByCreatedAtDesc(items: FeedItem[]): FeedItem[] {
  return [...items].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

// ─── 过滤 / 排序 / 分组 ──────────────────────────────────────────
export function filterByChannel(items: FeedItem[], channel: Channel): FeedItem[] {
  if (channel === 'all') return items;
  return items.filter(item => item.channel === channel);
}

export function filterByCategory(items: FeedItem[], category: Category): FeedItem[] {
  if (category === 'all') return items;
  return items.filter(item => item.category === category);
}

/**
 * 排序：北京日期（新→旧）→ 同日 featured 优先 → score 降序 → 精确时间倒序
 */
export function sortItems(items: FeedItem[]): FeedItem[] {
  return [...items].sort((a, b) => {
    const dayA = toBeijingDateKey(a.createdAt);
    const dayB = toBeijingDateKey(b.createdAt);
    if (dayA !== dayB) return dayB.localeCompare(dayA);
    if (a.featured && !b.featured) return -1;
    if (!a.featured && b.featured) return 1;
    if (b.score !== a.score) return b.score - a.score;
    return getTimestamp(b.createdAt) - getTimestamp(a.createdAt);
  });
}

/** 按中文日期（北京时间）分组（要求 items 已按时间倒序） */
export function groupByDate(items: FeedItem[]): FeedDay[] {
  const groups = new Map<string, FeedItem[]>();
  for (const item of items) {
    const dateKey = formatDateCN(item.createdAt);
    if (!groups.has(dateKey)) groups.set(dateKey, []);
    groups.get(dateKey)!.push(item);
  }

  const days: FeedDay[] = [];
  groups.forEach((dayItems, date) => {
    days.push({ date, items: dayItems });
  });

  days.sort((a, b) => {
    return getTimestamp(b.items[0].createdAt) - getTimestamp(a.items[0].createdAt);
  });

  return days;
}

// ─── 分页 ──────────────────────────────────────────────────────
export interface PageData {
  days: FeedDay[];
  currentPage: number;
  totalPages: number;
}

/**
 * 对已过滤条目分页（每页 ITEMS_PER_PAGE 条），
 * page 越界时钳制到 [1, totalPages]（totalPages 为 0 时视为 1）。
 */
export function paginateFeed(items: FeedItem[], page: number): PageData {
  const totalItems = items.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE);
  const validPage = Math.max(1, Math.min(page, totalPages || 1));
  const startIndex = (validPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedItems = items.slice(startIndex, endIndex);
  const days = groupByDate(paginatedItems);

  return { days, currentPage: validPage, totalPages };
}

// ─── 搜索索引压缩格式 ──────────────────────────────────────────
// URL prefix → single-char code (top domains by frequency)
export const urlPrefixMap: Record<string, string> = {
  'https://mp.weixin.qq.com': 'W',
  'https://www.iguopin.com': 'G',
  'https://app.mokahr.com': 'M',
  'https://my.yingjiesheng.com': 'Y',
  'https://wecruit.hotjob.cn': 'H',
  'https://campus.51job.com': 'J',
  'http://mp.weixin.qq.com': 'w',
  'https://www.wjx.cn': 'X',
  'https://xiaoyuan.zhaopin.com': 'Z',
  'https://recruit.cscec.com': 'C',
  'https://xyz.51job.com': 'j',
  'https://xym.51job.com': 'y',
};

/** 已知前缀 → 单字符码；未命中返回原 URL */
export function compactUrl(url: string): string {
  for (const [prefix, code] of Object.entries(urlPrefixMap)) {
    if (url.startsWith(prefix)) return code + url.slice(prefix.length);
  }
  return url;
}

/** ISO 时间 → 日期前 10 位（YYYY-MM-DD） */
export function compactDate(iso: string): string {
  return iso.slice(0, 10);
}

// ─── 详情页 id 哈希分桶 ────────────────────────────────────────
export const DETAIL_BUCKET_COUNT = 64;

/**
 * 简单稳定哈希（djb2），与客户端 bucketOf 保持完全一致。
 * 详情页 /item?id=xxx 按 id 定位到 64 个桶之一。
 */
export function detailBucketOf(id: string): string {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h << 5) + h + id.charCodeAt(i)) & 0xffffffff;
  const idx = Math.abs(h) % DETAIL_BUCKET_COUNT;
  return `b${idx}`;
}

// ─── 城市提取 ──────────────────────────────────────────────────
const CITY_PATTERN = /(?:城市|工作地点)[：:]\s*([^。\n]+)/;

/** 从摘要提取城市（"城市：X" / "工作地点：X"），按频次取前 limit 个 */
export function extractTopCities(items: FeedItem[], limit = 30): string[] {
  const cityCount = new Map<string, number>();
  for (const item of items) {
    const match = item.summary.match(CITY_PATTERN);
    if (match) {
      const cities = match[1].split(/[、，,/]/).map(c => c.trim()).filter(c => c.length > 0 && c.length <= 10);
      for (const city of cities) {
        cityCount.set(city, (cityCount.get(city) || 0) + 1);
      }
    }
  }
  return [...cityCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([city]) => city);
}
