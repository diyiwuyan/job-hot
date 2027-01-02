import { describe, expect, it, vi, afterEach } from 'vitest';
import { matchItem, extractCompanyName, type FeedItem, type Subscription } from './subscription-match';

const now = Date.parse('2026-07-01T10:00:00Z');
vi.useFakeTimers();
vi.setSystemTime(now);

function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    id: 'i1',
    title: '华为 — 软件工程师',
    summary: '岗位：软件开发',
    url: 'https://example.com',
    source: '牛客网',
    channel: 'campus',
    category: 'internet',
    companyType: 'private',
    location: '北京',
    deadline: null as unknown as string,
    tags: ['华为'],
    score: 50,
    createdAt: '2026-06-30T10:00:00Z',
    ...overrides,
  };
}

function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 's1',
    user_id: 'u1',
    keywords: [],
    categories: [],
    company_types: [],
    cities: [],
    channels: [],
    push_frequency: 'daily',
    is_active: true,
    ...overrides,
  };
}

afterEach(() => {
  vi.setSystemTime(now);
});

describe('matchItem', () => {
  it('完全无筛选条件时不匹配任何条目', () => {
    expect(matchItem(item(), sub())).toBeNull();
  });

  it('关键词命中标题/摘要/标签返回匹配与原因', () => {
    const result = matchItem(item(), sub({ keywords: ['华为'] }));
    expect(result).not.toBeNull();
    expect(result!.reasons).toContain('华为');
    expect(result!.score).toBeGreaterThan(10);
  });

  it('关键词不命中时返回 null', () => {
    expect(matchItem(item(), sub({ keywords: ['腾讯'] }))).toBeNull();
  });

  it('关键词大小写不敏感', () => {
    const englishItem = item({ title: 'Huawei — Software Engineer' });
    expect(matchItem(englishItem, sub({ keywords: ['HUAWEI'] }))).not.toBeNull();
  });

  it('行业筛选不符时排除', () => {
    expect(matchItem(item(), sub({ categories: ['finance'] }))).toBeNull();
    const result = matchItem(item(), sub({ categories: ['internet'] }));
    expect(result).not.toBeNull();
    expect(result!.reasons).toContain('行业匹配');
  });

  it('企业类型筛选不符时排除', () => {
    expect(matchItem(item(), sub({ company_types: ['state'] }))).toBeNull();
  });

  it('企业类型为 undefined 时该筛选不生效', () => {
    const result = matchItem(item({ companyType: undefined }), sub({ keywords: ['华为'], company_types: ['state'] }));
    // 关键词命中应匹配，企业类型筛选在无值时跳过
    expect(result).not.toBeNull();
  });

  it('频道筛选不符时排除；命中时加分并记录原因', () => {
    expect(matchItem(item(), sub({ channels: ['intern'] }))).toBeNull();
    const result = matchItem(item(), sub({ channels: ['campus'] }));
    expect(result!.reasons).toContain('校招');
  });

  it('城市筛选：location 含订阅城市则匹配', () => {
    expect(matchItem(item(), sub({ cities: ['上海'] }))).toBeNull();
    const result = matchItem(item(), sub({ cities: ['北京'] }));
    expect(result).not.toBeNull();
  });

  it('城市筛选在 item 无 location 时跳过（不排除）', () => {
    const result = matchItem(item({ location: undefined }), sub({ keywords: ['华为'], cities: ['北京'] }));
    expect(result).not.toBeNull();
  });

  it('24 小时内更新的条目加分并标记', () => {
    const recent = item({ createdAt: '2026-07-01T08:00:00Z' });
    const result = matchItem(recent, sub({ keywords: ['华为'] }));
    expect(result!.reasons).toContain('24小时内更新');

    const old = item({ createdAt: '2026-06-28T08:00:00Z' });
    const oldResult = matchItem(old, sub({ keywords: ['华为'] }));
    expect(oldResult!.reasons).not.toContain('24小时内更新');
  });

  it('分数封顶 100', () => {
    const hot = item({
      title: '华为 — 软件工程师',
      summary: '华为 软件 开发 算法 北京',
      tags: ['华为'],
      location: '北京',
      createdAt: '2026-07-01T08:00:00Z',
    });
    const result = matchItem(
      hot,
      sub({ keywords: ['华为', '软件', '开发'], categories: ['internet'], channels: ['campus'], cities: ['北京'] })
    );
    expect(result!.score).toBeLessThanOrEqual(100);
  });

  it('reasons 去重且最多 6 条', () => {
    const result = matchItem(
      item({ title: '华为 华为 华为 — 软件工程师', summary: '华为 软件 开发' }),
      sub({ keywords: ['华为', '软件'], categories: ['internet'], channels: ['campus'] })
    );
    expect(result!.reasons.length).toBeLessThanOrEqual(6);
    expect(new Set(result!.reasons).size).toBe(result!.reasons.length);
  });

  it('只有筛选无关键词时也返回匹配', () => {
    const result = matchItem(item(), sub({ categories: ['internet'] }));
    expect(result).not.toBeNull();
  });
});

describe('extractCompanyName', () => {
  it('按 " — " 分割取公司名', () => {
    expect(extractCompanyName('华为 — 软件工程师')).toBe('华为');
    expect(extractCompanyName('中国银行 — 综合岗')).toBe('中国银行');
  });

  it('无分隔符时返回整个标题', () => {
    expect(extractCompanyName('校园宣讲会')).toBe('校园宣讲会');
  });
});
