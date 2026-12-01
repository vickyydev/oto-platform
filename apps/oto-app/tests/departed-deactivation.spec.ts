// seed: full
import { test, expect, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { db } from "../server/db";
import { employees } from "../shared/schema";
import { login, createStaffWithLogin, loginAsStaff } from "./helpers";

/**
 * Bug #16: User accounts not deactivated on departure.
 *
 * When an employee's lastWorkingDay passes, their login should reach nothing
 * of the app but their own pay. SCRUM-769: the scheduled step no longer
 * switches the login off; it puts it in pay only, so /api/user still answers
 * and every other route answers 403 EMPLOYMENT_ENDED. A departure date set in
 * the past at Offboard puts the login in pay only at once; it is never switched
 * off at Offboard.
 */

async function goToEmployeeProfile(page: Page, fullName: string) {
  await page.getByRole("button", { name: "HR" }).click();
  await expect(page.getByText("Welcome back")).toBeVisible({ timeout: 10000 });
  await page.getByTestId("branch-selector-trigger").click();
  await page.locator("[data-testid^='branch-option-branch-']", { hasText: "Bangkok" }).click();
  await page.waitForTimeout(500);

  const empNav = page.getByTestId("nav-employees");
  if (!(await empNav.isVisible())) {
    await page.getByTestId("section-toggle-people-and-hr").click();
  }
  await empNav.click();
  await expect(page.getByTestId("text-employees-title")).toBeVisible({ timeout: 10000 });

  await page.waitForLoadState("networkidle");
  const empLink = page.getByRole("link", { name: fullName }).first();
  const count = await empLink.count();
  if (count === 0) {
    throw new Error(`Employee "${fullName}" not found in employee list`);
  }
  await empLink.click();
  await expect(page.getByText("Update employee information")).toBeVisible({ timeout: 10000 });
}

async function offboardEmployee(page: Page, lastWorkingDay: Date) {
  await page.getByRole("button", { name: "Offboard" }).click();

  await page.locator("[data-testid='select-reason-code']").click();
  await page.getByRole("option", { name: "Personal reasons" }).click();

  await page.getByTestId("input-last-working-day").click();

  const targetMonth = lastWorkingDay.toLocaleString("en-US", { month: "long" });
  const targetYear = lastWorkingDay.getFullYear();
  const targetDay = lastWorkingDay.getDate();

  const calendarCaption = page.locator(".rdp-caption_label, [class*='caption']");
  const currentCaption = await calendarCaption.textContent();

  if (currentCaption && !currentCaption.includes(`${targetMonth} ${targetYear}`)) {
    const targetTime = lastWorkingDay.getTime();
    const now = new Date();
    if (targetTime < now.getTime()) {
      await page
        .locator("button[name='previous-month'], [aria-label*='previous'], .rdp-nav_button_previous")
        .click();
    } else {
      await page
        .locator("button[name='next-month'], [aria-label*='next'], .rdp-nav_button_next")
        .click();
    }
  }

  await page
    .locator("button:not(.day-outside)")
    .filter({ hasText: new RegExp(`^${targetDay}$`) })
    .first()
    .click();

  // SCRUM-1091: Details, Letter, Check and confirm; only the confirm writes.
  await page.getByTestId("button-offboarding-next").click();
  await page.getByTestId("radio-letter-none").click({ timeout: 10000 });
  await page.getByTestId("button-offboarding-letter-next").click();
  await page.getByTestId("checkbox-offboarding-checked").click({ timeout: 10000 });
  await page.getByTestId("button-confirm-offboarding").click();
  await page.getByTestId("button-done").click({ timeout: 10000 });
}

test.describe.serial("departed employee deactivation", () => {
  test("scheduled task limits a departed employee's account to their pay", async ({ browser }) => {
    test.setTimeout(90000);
    const adminContext = await browser.newContext();
    const staffContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const staffPage = await staffContext.newPage();

    try {
      await login(adminPage);
      const { fullName, email, tempPassword, finalPassword } = await createStaffWithLogin(adminPage);

      // Staff logs in and changes temp password
      await loginAsStaff(staffPage, email, tempPassword, finalPassword);

      // Navigate to employee profile and offboard with last working day = tomorrow
      await goToEmployeeProfile(adminPage, fullName);
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      await offboardEmployee(adminPage, tomorrow);

      // Verify staff can still log in (departure hasn't passed)
      const beforeStatus = await staffPage.evaluate(async () => {
        const res = await fetch("/api/user", { cache: "no-store" });
        return res.status;
      });
      expect(beforeStatus).toBe(200);

      // Move departure date to yesterday in the isolated app schema.
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      await db.update(employees).set({ lastWorkingDay: yesterday }).where(eq(employees.email, email));

      // Trigger the departed step
      const body = await adminPage.evaluate(async () => {
        const res = await fetch("/api/admin/run-departed-deactivation", { method: "POST" });
        if (!res.ok) throw new Error(`Departed step failed: ${res.status}`);
        return res.json();
      });
      expect(body.payOnly).toBeGreaterThanOrEqual(1);

      // Staff still sign in, to their pay alone: everything else is refused
      const after = await staffPage.evaluate(async () => {
        const me = await fetch("/api/user", { cache: "no-store" });
        const other = await fetch("/api/employees", { cache: "no-store" });
        return { me: me.status, accessMode: (await me.json()).accessMode, other: other.status, reason: (await other.json()).reasonCode };
      });
      expect(after).toEqual({ me: 200, accessMode: "pay_only", other: 403, reason: "EMPLOYMENT_ENDED" });
    } finally {
      await adminContext.close();
      await staffContext.close();
    }
  });

  test("setting departure date to yesterday immediately blocks login", async ({ browser }) => {
    test.setTimeout(90000);
    const adminContext = await browser.newContext();
    const staffContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    const staffPage = await staffContext.newPage();

    try {
      await login(adminPage);
      const { fullName, email, tempPassword, finalPassword } = await createStaffWithLogin(adminPage);

      // Staff logs in and changes temp password
      await loginAsStaff(staffPage, email, tempPassword, finalPassword);

      // Navigate to employee profile and offboard with last working day = yesterday
      await goToEmployeeProfile(adminPage, fullName);
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      await offboardEmployee(adminPage, yesterday);

      // Staff should be immediately blocked
      const status = await staffPage.evaluate(async () => {
        const res = await fetch("/api/user", { cache: "no-store" });
        return res.status;
      });
      expect(status).toBe(401);
    } finally {
      await adminContext.close();
      await staffContext.close();
    }
  });
});
