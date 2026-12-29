import type { Page } from '@playwright/test';

/** Session et compte fictifs : le serveur n’est jamais joint. */
export const SERVER = 'https://klkptrgpmdgitleteuml.supabase.co';
export async function fakeSession(page: Page) {
  await page.route(`${SERVER}/**`, (route) => (route.request().url().includes('/rest/v1/profiles')
    ? route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: { role: 'owner', status: 'approved', pulse_id: 'PLS-ESSAI000', display_name: 'Essai' } })
    : route.abort()));
  await page.addInitScript(() => localStorage.setItem('sb-klkptrgpmdgitleteuml-auth-token', JSON.stringify({
    access_token: 'essai', refresh_token: 'essai', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800,
    user: { id: '00000000-0000-0000-0000-000000000000', email: 'essai@test.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  })));
}
