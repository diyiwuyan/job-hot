import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Pagination } from './Pagination';

describe('Pagination', () => {
  it('totalPages <= 1 时不渲染', () => {
    const { container } = render(<Pagination currentPage={1} totalPages={1} baseUrl="/all" />);
    expect(container.firstChild).toBeNull();
  });

  it('当前页标记 aria-current，页码齐全（小页数）', () => {
    render(<Pagination currentPage={2} totalPages={3} baseUrl="/all" />);
    const current = screen.getByText('2');
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('大页数时首页/尾页固定，中间用省略号', () => {
    render(<Pagination currentPage={5} totalPages={20} baseUrl="/all" />);
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('20')).toBeTruthy();
    expect(screen.getAllByText('…').length).toBe(2);
  });

  it('首页不显示"上一页"，末页不显示"下一页"', () => {
    const { container } = render(<Pagination currentPage={1} totalPages={5} baseUrl="/all" />);
    expect(container.textContent).not.toContain('上一页');
    expect(container.textContent).toContain('下一页');
  });

  it('中间页同时显示上一页/下一页', () => {
    const { container } = render(<Pagination currentPage={3} totalPages={5} baseUrl="/all" />);
    expect(container.textContent).toContain('上一页');
    expect(container.textContent).toContain('下一页');
  });

  it('链接包含 page 参数并保留其他 searchParams', () => {
    // 组件生成 "/all/?..."（带尾斜杠，GitHub Pages 需要），
    // next/link 渲染时会把尾斜杠规范化掉，DOM 里看到的是 "/all?..."。
    render(<Pagination currentPage={2} totalPages={5} baseUrl="/all" searchParams={{ channel: 'campus' }} />);
    const next = screen.getByText('下一页 ›').closest('a')!;
    expect(next.getAttribute('href')).toBe('/all?channel=campus&page=3');
  });

  it('首页路径 baseUrl="/" 时不重复斜杠', () => {
    render(<Pagination currentPage={1} totalPages={5} baseUrl="/" />);
    const next = screen.getByText('下一页 ›').closest('a')!;
    expect(next.getAttribute('href')).toBe('/?page=2');
  });
});
