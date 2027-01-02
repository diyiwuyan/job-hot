import { describe, expect, it } from 'vitest';
import { inferCompanyType } from '../../scripts/infer-company-type';

describe('inferCompanyType', () => {
  it('银行优先级最高（即使名称含国企特征）', () => {
    expect(inferCompanyType('中国工商银行')).toBe('bank');
    expect(inferCompanyType('招商银行股份有限公司')).toBe('bank');
  });

  it('中央国企前缀识别', () => {
    expect(inferCompanyType('中国石油天然气集团有限公司')).toBe('state');
    expect(inferCompanyType('国家电网有限公司')).toBe('state');
    expect(inferCompanyType('中国移动')).toBe('state');
  });

  it('通用国企模式（省市级）', () => {
    expect(inferCompanyType('上海城投集团')).toBe('state');
    expect(inferCompanyType('浙江能源集团')).toBe('state');
  });

  it('研究院/研究所归入 institution', () => {
    expect(inferCompanyType('中国科学院计算技术研究所')).toBe('institution');
    expect(inferCompanyType('国家气象局')).toBe('institution');
  });

  it('事业单位关键词但含"有限公司"时不误判为 institution', () => {
    // INSTITUTION_KEYWORDS 检查要求以关键词结尾且不含"有限公司"
    expect(inferCompanyType('某某研究院有限公司')).not.toBe('institution');
  });

  it('外企关键词识别', () => {
    expect(inferCompanyType('Microsoft 微软（中国）')).toBe('foreign');
    expect(inferCompanyType('Bosch 博世')).toBe('foreign');
  });

  it('英文名占多数时按启发式判为 foreign', () => {
    expect(inferCompanyType('SAP SE China')).toBe('foreign');
  });

  it('中文名长且无匹配时返回 undefined（不显示为民企）', () => {
    expect(inferCompanyType('深圳市某某科技有限责任公司')).toBeUndefined();
  });

  it('空输入返回 undefined', () => {
    expect(inferCompanyType('')).toBeUndefined();
    expect(inferCompanyType('   ')).toBeUndefined();
  });

  it('银行正则不误伤安全公司（Bank 但非银行）', () => {
    expect(inferCompanyType('Cybersecurity Bank')).not.toBe('bank');
  });
});
