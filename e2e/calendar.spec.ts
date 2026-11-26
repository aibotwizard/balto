import { expect, test, type Page } from '@playwright/test';
import { createTeam, shot, unique, uniqueDomain } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the sign-in outbox, which a deployed Balto does not have.');

/** A date some days from today, as the date fields take it. Far enough ahead that it is never in the past. */
function daysAhead(n: number): string {
  const date = new Date(Date.now() + n * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

async function openAvailability(page: Page) {
  await page.getByRole('button', { name: /Change your availability/ }).filter({ visible: true }).first().click();
  return page.getByRole('dialog', { name: 'Your availability' });
}

test('UC-12: add time off and see what it affects, go away now, and read the team calendar', async ({ page }, info) => {
  await createTeam(page, null, { email: unique('teo', uniqueDomain()) });
  await page.goto('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  await expect(page.getByText('Mon to Fri · 9:00 to 17:00')).toBeVisible();
  await shot(page, info, 't1-my-calendar');

  // UC-12 step 3 and 4: the effect shows before anything is saved.
  await page.getByRole('button', { name: 'Add time off' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Time off' });
  await sheet.getByLabel('From').fill(daysAhead(8));
  await sheet.getByLabel('To').fill(daysAhead(9));
  await sheet.getByLabel('Reason (optional)').fill('Dentist');
  await expect(sheet.getByRole('region', { name: 'This affects' })).toContainText(/working day/);
  await shot(page, info, 't1-time-off-sheet');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Time off saved.')).toBeVisible();
  await expect(page.getByText('Dentist')).toBeVisible();

  // UC-12 E4: an end before the start is refused and Save waits for a fix.
  await page.getByRole('button', { name: 'Add time off' }).first().click();
  await sheet.getByLabel('From').fill(daysAhead(20));
  await sheet.getByLabel('To').fill(daysAhead(19));
  await expect(sheet.getByText('The end is before the start.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Cancel' }).click();

  // UC-12 A2: away now, from the avatar, on every layout.
  let availability = await openAvailability(page);
  // Choosing it opens the second step; nothing is saved yet.
  await availability.getByRole('radio', { name: /Away until/ }).click();
  const away = page.getByRole('dialog', { name: 'Away until' });
  await away.getByLabel('From now until').fill(daysAhead(2));
  await expect(away.getByRole('region', { name: 'This affects' })).toBeVisible();
  await shot(page, info, 'availability-away-until');
  await away.getByRole('button', { name: 'Set away' }).click();
  availability = page.getByRole('dialog', { name: 'Your availability' });
  await expect(availability.getByRole('radio', { name: /Away until/ })).toBeChecked();
  await expect(availability.getByRole('button', { name: 'I am back' })).toBeVisible();
  await shot(page, info, 'availability-sheet');
  await availability.getByRole('button', { name: 'I am back' }).click();
  await expect(availability.getByRole('radio', { name: 'Available' })).toBeChecked();
  await availability.getByRole('button', { name: 'Done' }).click();

  // UC-12 step 6: the team calendar is a list under 600 px and a table from there on.
  await page.getByRole('navigation', { name: 'Calendar' }).getByRole('link', { name: 'Team' }).click();
  await expect(page).toHaveURL(/\/calendar\/team$/);
  if (info.project.name === 'phone') {
    await expect(page.getByRole('list', { name: 'Days' })).toBeVisible();
    await expect(page.getByRole('table')).toBeHidden();
  } else {
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Days' })).toBeHidden();
  }
  // Teammates see dates only.
  await expect(page.getByText('Dentist')).toHaveCount(0);
  await shot(page, info, 't2-team-calendar');
});
