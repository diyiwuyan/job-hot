import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ThemeToggle } from './ThemeToggle';

describe('ThemeToggle', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-mode');
  });

  it('默认渲染主题切换按钮（aria-haspopup）', () => {
    render(<ThemeToggle />);
    const trigger = screen.getByRole('button', { name: /主题/ });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('点击展开菜单，再点关闭', () => {
    render(<ThemeToggle />);
    const trigger = screen.getByRole('button', { name: /主题/ });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: '选择页面主题' })).toBeTruthy();
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('选择主题后写入 localStorage 并设置 data-theme', () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: /主题/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /深色/ }));

    expect(localStorage.getItem('jobhot-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme-mode')).toBe('dark');
  });

  it('选择浅色主题生效', () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: /主题/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /浅色/ }));

    expect(localStorage.getItem('jobhot-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('已保存的主题在下次渲染时生效（useSyncExternalStore 快照）', () => {
    localStorage.setItem('jobhot-theme', 'mint');
    render(<ThemeToggle />);
    expect(document.documentElement.getAttribute('data-theme')).toBe('mint');
  });

  it('按 Esc 关闭菜单', () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole('button', { name: /主题/ }));
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
