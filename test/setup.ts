import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// vitest 配置 globals:false 时 Testing Library 不会自动清理，
// 这里显式在每个测试后卸载组件，避免 DOM 跨测试残留。
afterEach(() => {
  cleanup();
});
