import { describe, expect, it } from 'vitest';
import type { FeedItem } from './types';
import {
  toBeijingDateKey,
  formatDateCN,
  dedupByScore,
  retagTalkChannels,
  sortByCreatedAtDesc,
  filterByChannel,
  filterByCategory,
  sortItems,
  groupByDate,
  paginateFeed,
  compactUrl,
  compactDate,
  detailBucketOf,
  DETAIL_BUCKET_COUNT,
  extractTopCities,
} from './feed-core';

function item(partial: Partial<FeedItem> & { id: string; createdAt: string }): FeedItem {
  return {
    title: '测试岗位',
    summary: '摘要',
    url: 'https://example.com',
    source: '测试源',
    channel: 'campus',
    category: 'other',
    tags: [],
    score: 0,
    ...partial,
  };
}

// ─── 北京时间日期转换 ─────────────────────────────────────────
describe('toBeijingDateKey', () => {
  it('UTC 16:00 之前仍属于当天（北京 +8）', () => {
    // 2026-07-01T15:59:59Z = 北京 2026-07-01 23:59:59
    expect(toBeijingDateKey('2026-07-01T15:59:59Z')).toBe('2026-07-01');
  });

  it('UTC 16:00 起进入北京次日', () => {
    // 2026-07-01T16:00:00Z = 北京 2026-07-02 00:00:00
    expect(toBeijingDateKey('2026-07-01T16:00:00Z')).toBe('2026-07-02');
  });

  it('日期键可排序（YYYY-MM-DD 字典序即时间序）', () => {
    const keys = ['2026-07-10', '2026-07-02', '2026-06-30'];
    expect([...keys].sort((a, b) => b.localeCompare(a))).toEqual(['2026-07-10', '2026-07-02', '2026-06-30']);
  });
});

describe('formatDateCN', () => {
  it('输出中文月日（北京时间）', () => {
    expect(formatDateCN('2026-07-01T15:59:59Z')).toBe('7月1日');
    expect(formatDateCN('2026-07-01T16:00:00Z')).toBe('7月2日');
  });
});

// ─── 去重与频道修正 ───────────────────────────────────────────
describe('dedupByScore', () => {
  it('同 id 保留 score 更高的条目', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-07-01T00:00:00Z', score: 10 }),
      item({ id: 'b', createdAt: '2026-07-02T00:00:00Z', score: 99 }),
      item({ id: 'a', createdAt: '2026-07-03T00:00:00Z', score: 20 }),
    ];
    const deduped = dedupByScore(items);
    expect(deduped).toHaveLength(2);
    const a = deduped.find(i => i.id === 'a')!;
    expect(a.score).toBe(20);
    expect(a.createdAt).toBe('2026-07-03T00:00:00Z');
  });

  it('不修改原数组', () => {
    const items = [item({ id: 'a', createdAt: '2026-07-01T00:00:00Z' })];
    dedupByScore(items);
    expect(items).toHaveLength(1);
  });
});

describe('retagTalkChannels', () => {
  it('带"宣讲会" tag 的条目改为 talk 频道', () => {
    const items = [
      item({ id: 'talk1', createdAt: '2026-07-01T00:00:00Z', tags: ['宣讲会', '某公司'] }),
      item({ id: 'campus1', createdAt: '2026-07-01T00:00:00Z', tags: ['校招'] }),
    ];
    retagTalkChannels(items);
    expect(items.find(i => i.id === 'talk1')!.channel).toBe('talk');
    expect(items.find(i => i.id === 'campus1')!.channel).toBe('campus');
  });
});

// ─── 过滤 ─────────────────────────────────────────────────────
describe('filterByChannel / filterByCategory', () => {
  const items = [
    item({ id: 'a', createdAt: '2026-07-01T00:00:00Z', channel: 'campus', category: 'internet' }),
    item({ id: 'b', createdAt: '2026-07-01T00:00:00Z', channel: 'intern', category: 'finance' }),
    item({ id: 'c', createdAt: '2026-07-01T00:00:00Z', channel: 'campus', category: 'finance' }),
  ];

  it('channel=all 不过滤', () => {
    expect(filterByChannel(items, 'all')).toHaveLength(3);
  });
  it('按频道过滤', () => {
    expect(filterByChannel(items, 'campus').map(i => i.id)).toEqual(['a', 'c']);
  });
  it('按分类过滤', () => {
    expect(filterByCategory(items, 'finance').map(i => i.id)).toEqual(['b', 'c']);
  });
  it('不修改原数组', () => {
    filterByChannel(items, 'campus');
    expect(items).toHaveLength(3);
  });
});

// ─── 排序 ─────────────────────────────────────────────────────
describe('sortItems', () => {
  const items = [
    item({ id: 'old', createdAt: '2026-07-01T00:00:00Z', score: 50 }),
    item({ id: 'new-low', createdAt: '2026-07-03T00:00:00Z', score: 10 }),
    item({ id: 'new-high', createdAt: '2026-07-03T00:00:00Z', score: 90 }),
    item({ id: 'featured', createdAt: '2026-07-03T00:00:00Z', score: 1, featured: true }),
  ];

  it('按北京日期倒序 → featured → score → 时间', () => {
    const sorted = sortItems(items).map(i => i.id);
    expect(sorted).toEqual(['featured', 'new-high', 'new-low', 'old']);
  });

  it('返回新数组，不修改入参', () => {
    const before = items.map(i => i.id);
    sortItems(items);
    expect(items.map(i => i.id)).toEqual(before);
  });
});

describe('sortByCreatedAtDesc', () => {
  it('严格按时间倒序', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-07-01T00:00:00Z' }),
      item({ id: 'b', createdAt: '2026-07-05T00:00:00Z' }),
      item({ id: 'c', createdAt: '2026-07-03T00:00:00Z' }),
    ];
    expect(sortByCreatedAtDesc(items).map(i => i.id)).toEqual(['b', 'c', 'a']);
  });
});

// ─── 分组 ─────────────────────────────────────────────────────
describe('groupByDate', () => {
  it('按北京时间日期分组，天倒序排列', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-07-01T15:59:59Z' }), // 北京 7月1日
      item({ id: 'b', createdAt: '2026-07-01T16:00:00Z' }), // 北京 7月2日
      item({ id: 'c', createdAt: '2026-07-02T10:00:00Z' }), // 北京 7月2日
    ];
    const days = groupByDate(items);
    expect(days).toHaveLength(2);
    expect(days[0].date).toBe('7月2日');
    expect(days[0].items.map(i => i.id)).toEqual(['b', 'c']);
    expect(days[1].date).toBe('7月1日');
  });
});

// ─── 分页 ─────────────────────────────────────────────────────
describe('paginateFeed', () => {
  const many = Array.from({ length: 75 }, (_, i) =>
    item({ id: `i${i}`, createdAt: '2026-07-01T00:00:00Z', score: i })
  );

  it('每页 30 条', () => {
    const page1 = paginateFeed(many, 1);
    expect(page1.totalPages).toBe(3);
    expect(page1.currentPage).toBe(1);
    expect(page1.days[0].items).toHaveLength(30);
  });

  it('末页返回剩余条目', () => {
    const page3 = paginateFeed(many, 3);
    expect(page3.days[0].items).toHaveLength(15);
  });

  it('页码越界时钳制到有效范围', () => {
    expect(paginateFeed(many, 99).currentPage).toBe(3);
    expect(paginateFeed(many, 0).currentPage).toBe(1);
    expect(paginateFeed(many, -5).currentPage).toBe(1);
  });

  it('空数据时 totalPages=0 且不越界', () => {
    const empty = paginateFeed([], 1);
    expect(empty.totalPages).toBe(0);
    expect(empty.currentPage).toBe(1);
    expect(empty.days).toEqual([]);
  });
});

// ─── 压缩格式 ─────────────────────────────────────────────────
describe('compactUrl', () => {
  it('已知前缀压缩为单字符码', () => {
    expect(compactUrl('https://mp.weixin.qq.com/s/abc')).toBe('W/s/abc');
    expect(compactUrl('https://www.iguopin.com/job/1')).toBe('G/job/1');
  });

  it('未知前缀原样返回', () => {
    expect(compactUrl('https://unknown.example.com/x')).toBe('https://unknown.example.com/x');
  });

  it('前缀匹配按 map 顺序，短前缀不误伤长前缀', () => {
    // 'https://campus.51job.com' 与 'https://xyz.51job.com' 是不同条目
    expect(compactUrl('https://xyz.51job.com/foo')).toBe('j/foo');
    expect(compactUrl('https://campus.51job.com/foo')).toBe('J/foo');
  });
});

describe('compactDate', () => {
  it('截取日期前 10 位', () => {
    expect(compactDate('2026-07-01T16:00:00Z')).toBe('2026-07-01');
  });
});

// ─── 详情页哈希分桶 ───────────────────────────────────────────
describe('detailBucketOf', () => {
  it('输出 b0..b63 之间的桶号', () => {
    const ids = ['guopin-221680066273215958', 'nk-123', 'yjs-abc', 'a', 'b', 'c'];
    for (const id of ids) {
      const bucket = detailBucketOf(id);
      expect(bucket).toMatch(/^b\d+$/);
      const idx = Number(bucket.slice(1));
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(DETAIL_BUCKET_COUNT);
    }
  });

  it('哈希稳定：同 id 恒落在同一桶', () => {
    expect(detailBucketOf('guopin-221680066273215958')).toBe(detailBucketOf('guopin-221680066273215958'));
  });

  it('分布不会全挤在一个桶', () => {
    const buckets = new Set(Array.from({ length: 500 }, (_, i) => detailBucketOf(`id-${i}`)));
    expect(buckets.size).toBeGreaterThan(30);
  });
});

// ─── 城市提取 ─────────────────────────────────────────────────
describe('extractTopCities', () => {
  it('从"工作地点：X"提取并按频次排序', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-07-01T00:00:00Z', summary: '工作地点：北京。薪资高。' }),
      item({ id: 'b', createdAt: '2026-07-01T00:00:00Z', summary: '工作地点：上海。' }),
      item({ id: 'c', createdAt: '2026-07-01T00:00:00Z', summary: '工作地点：北京、深圳。' }),
    ];
    expect(extractTopCities(items)).toEqual(['北京', '上海', '深圳']);
  });

  it('支持"城市："格式与多城市分隔符', () => {
    const items = [
      item({ id: 'a', createdAt: '2026-07-01T00:00:00Z', summary: '城市：杭州/南京。' }),
    ];
    expect(extractTopCities(items)).toEqual(['杭州', '南京']);
  });

  it('无匹配时返回空数组', () => {
    const items = [item({ id: 'a', createdAt: '2026-07-01T00:00:00Z', summary: '没有地点信息' })];
    expect(extractTopCities(items)).toEqual([]);
  });
});
