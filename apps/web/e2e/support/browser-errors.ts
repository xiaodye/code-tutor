import type { Page } from '@playwright/test';

/** 页面运行期间收集到的浏览器错误 */
export interface BrowserErrorCollector {
  /** 所有 `console.error` 消息文本 */
  consoleErrors: string[];
  /** 所有未捕获页面异常消息 */
  pageErrors: string[];
}

/**
 * 统一收集控制台错误与未捕获异常，避免各用例重复绑定 `console`/`pageerror` 监听。
 * 页面预期处于已登录状态时应先安装 `installE2eApiFixture`，保证不会产生访客探测 401。
 * @param page Playwright 页面
 * @returns 可断言为空的错误收集结果
 */
export function collectBrowserErrors(page: Page): BrowserErrorCollector {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  return { consoleErrors, pageErrors };
}
