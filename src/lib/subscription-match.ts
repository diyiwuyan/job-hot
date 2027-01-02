/**
 * 订阅关键词/筛选匹配的纯逻辑（从 scripts/match-subscriptions.ts 抽出，行为保持一致）。
 *
 * 供 GitHub Actions 中的 match-subscriptions.ts 使用，同时可被单元测试覆盖。
 */

// ─── Types ───────────────────────────────────────────────────
export interface FeedItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  channel: string;
  category: string;
  companyType?: string;
  location?: string;
  deadline?: string;
  tags: string[];
  score: number;
  createdAt: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  keywords: string[];
  categories: string[];
  company_types: string[];
  cities: string[];
  channels: string[];
  push_frequency: string;
  is_active: boolean;
}

export interface MatchResult {
  reasons: string[];
  score: number;
}

/**
 * 判断单个 feed 条目是否命中订阅条件。
 * 规则：
 * - 有关键词但一个都没命中 → 不匹配
 * - 关键词命中加分；行业/企业类型/频道/城市筛选命中加分，不符则排除
 * - 完全没有任何筛选条件 → 不匹配（避免全量匹配）
 * - 24 小时内更新的条目额外加分
 */
export function matchItem(item: FeedItem, sub: Subscription): MatchResult | null {
  const matchedKeywords: string[] = [];
  const reasons: string[] = [];
  let score = 10;

  // Keyword matching (against title, summary, tags, source)
  const searchText = [item.title, item.summary, ...item.tags, item.source, item.location || ''].join(' ').toLowerCase();
  const titleText = item.title.toLowerCase();

  for (const kw of sub.keywords) {
    if (searchText.includes(kw.toLowerCase())) {
      matchedKeywords.push(kw);
    }
  }

  // If keywords are set but none matched, skip
  if (sub.keywords.length > 0 && matchedKeywords.length === 0) {
    return null;
  }
  if (matchedKeywords.length > 0) {
    const titleHits = matchedKeywords.filter((keyword) => titleText.includes(keyword.toLowerCase())).length;
    score += Math.min(50, 25 + matchedKeywords.length * 8 + titleHits * 5);
    reasons.push(...matchedKeywords.slice(0, 4));
  }

  // Category filter
  if (sub.categories.length > 0 && !sub.categories.includes(item.category)) {
    return null;
  }
  if (sub.categories.includes(item.category)) {
    score += 10;
    reasons.push('行业匹配');
  }

  // Company type filter
  if (sub.company_types.length > 0 && item.companyType && !sub.company_types.includes(item.companyType)) {
    return null;
  }
  if (item.companyType && sub.company_types.includes(item.companyType)) {
    score += 10;
    reasons.push('企业类型匹配');
  }

  // Channel filter
  if (sub.channels.length > 0 && !sub.channels.includes(item.channel)) {
    return null;
  }
  if (sub.channels.includes(item.channel)) {
    score += 10;
    reasons.push(item.channel === 'intern' ? '实习' : item.channel === 'campus' ? '校招' : item.channel);
  }

  // City filter
  if (sub.cities.length > 0 && item.location) {
    const locationLower = item.location.toLowerCase();
    const cityMatch = sub.cities.some(city => locationLower.includes(city.toLowerCase()));
    if (!cityMatch) return null;
    const matchedCity = sub.cities.find((city) => locationLower.includes(city.toLowerCase()));
    if (matchedCity) {
      score += 10;
      reasons.push(matchedCity);
    }
  }

  // If no keywords set but filters match, still count it
  // (but only if at least one filter is active to avoid matching everything)
  if (sub.keywords.length === 0 &&
      sub.categories.length === 0 &&
      sub.company_types.length === 0 &&
      sub.channels.length === 0 &&
      sub.cities.length === 0) {
    return null; // No criteria set at all
  }

  const ageHours = Math.max(0, (Date.now() - new Date(item.createdAt).getTime()) / 3600000);
  score += ageHours <= 24 ? 10 : 5;
  if (ageHours <= 24) reasons.push('24小时内更新');

  return {
    reasons: reasons.length > 0 ? Array.from(new Set(reasons)).slice(0, 6) : ['方向筛选匹配'],
    score: Math.min(100, score),
  };
}

/**
 * 从标题提取公司名。标题通常是 "公司名 — 岗位/描述"。
 */
export function extractCompanyName(title: string): string {
  const parts = title.split(' — ');
  return parts[0] || title;
}
