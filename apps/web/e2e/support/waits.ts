import { expect, type Page } from '@playwright/test';

/**
 * 等待客户端水合完成且 Mermaid 图表渲染出 SVG。
 * Mermaid 是动态 import，并发执行时可能超过 Playwright 默认的 5 秒断言超时。
 * @param page Playwright 页面
 * @returns
 */
export async function expectMermaidRendered(page: Page): Promise<void> {
  await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible({
    timeout: 15_000,
  });
}
