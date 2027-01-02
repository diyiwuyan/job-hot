import { describe, expect, it } from 'vitest';
import { inferMajors } from './majors';

describe('inferMajors', () => {
  it('从标题/摘要关键词推断计算机类', () => {
    expect(inferMajors('腾讯 — 后端开发工程师', '岗位：后端开发', ['腾讯', '互联网'])).toContain('cs');
  });

  it('摘要中的岗位列表也能命中（金融）', () => {
    expect(inferMajors('某银行', '岗位：客户经理、风险管理', ['银行'])).toContain('finance');
  });

  it('一个条目可命中多个大类', () => {
    // '算法'/'机器学习' 归 cs，'量化' 归 math
    const majors = inferMajors('AI 算法工程师', '岗位：机器学习、量化策略', ['互联网']);
    expect(majors).toContain('cs');
    expect(majors).toContain('math');
  });

  it('宣讲会条目只用行业 tag 推断，不受学校名污染', () => {
    // 标题/摘要里的"科技师范大学"若参与推断会误命中 education
    const majors = inferMajors('某科技公司宣讲会', '地点：科技师范大学', ['宣讲会', '某科技公司']);
    expect(majors).not.toContain('education');
  });

  it('宣讲会条目仍可通过行业 tag 命中', () => {
    const majors = inferMajors('某银行宣讲会', '地点：某大学', ['宣讲会', '银行']);
    expect(majors).toContain('finance');
  });

  it('明确"专业不限"归入 unlimited', () => {
    expect(inferMajors('校园大使', '专业不限，欢迎各专业同学', ['某公司'])).toContain('unlimited');
  });

  it('通用岗关键词（管培生）归入 unlimited', () => {
    expect(inferMajors('综合管培生', '岗位：管理培训生', ['某公司'])).toContain('unlimited');
  });

  it('无任何命中时返回空数组', () => {
    expect(inferMajors('神秘岗位', '无关键词摘要', [])).toEqual([]);
  });
});
