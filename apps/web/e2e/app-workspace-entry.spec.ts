import { expect, test } from '@playwright/test';

test.describe('/app workspace entry', () => {
  test('guest can enter the full workbench and target a built-in demo via /app', async ({
    page,
  }) => {
    await page.goto('/app');

    await expect(page.getByTestId('workbench-root')).toBeVisible();
    await expect(page.getByTestId('session-demo-dijkstra')).toBeVisible();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();

    await page.goto('/app?demo=raft');
    await expect(page.getByTestId('session-demo-raft')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
  });
});
