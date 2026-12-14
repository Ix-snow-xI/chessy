import { expect, test } from '@playwright/test';

test.describe('Chess Lab smoke', () => {
  test('loads starter repertoires, supports keyboard shortcuts, lesson, drill, mistakes, and PWA manifest', async ({
    page,
    request,
  }) => {
    await page.goto('/');

    // 1. Starter repertoires seeded
    await expect(page.getByRole('heading', { name: 'Chess Lab' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Spanish Opening (Ruy Lopez)' })).toBeVisible();
    await expect(page.getByText("Alekhine's Defense")).toBeVisible();

    // 2. Shortcuts modal opens with ? and closes with Escape
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeHidden();

    // 3. Drill mode renders board and H triggers hint
    await expect(page.getByRole('button', { name: /Hint/i })).toBeVisible();
    await page.keyboard.press('h');
    await expect(page.getByRole('button', { name: /Hint/i })).toBeDisabled();

    // 4. Lesson mode keyboard stepping (ArrowRight -> E editor -> Escape -> Home)
    await page.getByRole('button', { name: /Learn/i }).click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('e');
    await expect(page.getByRole('button', { name: /Save/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Save/i })).toBeHidden();
    await page.keyboard.press('Home');

    // 5. Mistakes tab loads cleanly
    await page.getByRole('button', { name: /My Mistakes/i }).click();
    await expect(page.getByRole('heading', { name: 'Personal Mistake Loop' })).toBeVisible();

    // 6. PWA manifest served and valid
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBeTruthy();
    const manifest = (await manifestRes.json()) as { name?: string; display?: string };
    expect(manifest.name).toBe('Chess Lab');
    expect(manifest.display).toBe('standalone');
  });
});
