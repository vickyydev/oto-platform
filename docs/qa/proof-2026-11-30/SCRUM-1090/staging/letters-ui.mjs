// The employee's "Leaving & property" tab, Offboarding section open, the
// Letters row in view; a click on the letter's Download as a person clicks it.
import { origins } from './session.mjs';

export async function openLetters(s, employeeId, letterId) {
  await s.page.goto(`${origins.app}/employees/${employeeId}?tab=leaving`);
  await s.page.getByTestId('tab-leaving').click();
  const button = s.page.getByTestId(`button-download-letter-${letterId}`);
  if (!(await button.isVisible().catch(() => false))) {
    await s.page.getByText('Offboarding', { exact: true }).first().click();
  }
  await button.waitFor({ state: 'visible' });
  await button.scrollIntoViewIfNeeded();
  await s.page.waitForTimeout(800);
  return button;
}

/** Clicks Download; returns the new tab (Download opens one, as window.open does). */
export async function clickDownload(s, button) {
  const [tab] = await Promise.all([s.context.waitForEvent('page'), button.click()]);
  return tab;
}
