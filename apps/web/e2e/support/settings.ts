import { expect, type Page } from '@playwright/test';

export type SettingsTab = 'general' | 'model' | 'token';

export async function openSettingsTab(page: Page, tab: SettingsTab = 'general') {
  const trigger = page.getByTestId('open-settings-btn').filter({ visible: true });
  await expect(trigger).toHaveCount(1);
  await trigger.click();
  const modal = page.getByTestId('settings-modal').filter({ visible: true });
  await expect(modal).toBeVisible();
  const tabButton = modal.getByTestId(`settings-tab-${tab}`);
  if (tab !== 'general') {
    await tabButton.click();
  }
  await expect(tabButton).toHaveAttribute('aria-selected', 'true');
}

export async function expectSavedModel(page: Page, expected: string) {
  await openSettingsTab(page, 'model');
  const modal = page.getByTestId('settings-modal').filter({ visible: true });
  await expect(modal.getByTestId('model-current-summary')).toContainText(expected);
  await modal.getByTestId('close-settings-btn').click();
}

export async function logoutFromSettings(page: Page) {
  await openSettingsTab(page, 'general');
  const modal = page.getByTestId('settings-modal').filter({ visible: true });
  await modal.getByTestId('settings-logout-btn').click();
  await expect(modal).toBeHidden();
}
