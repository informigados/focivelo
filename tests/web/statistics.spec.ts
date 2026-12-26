import { expect, test, type Download, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ timezoneId: 'America/New_York' });

async function downloadFrom(page: Page, button: string): Promise<Download> {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  return download;
}

async function contents(file: Download) {
  const chunks: Buffer[] = [];
  for await (const bytes of await file.createReadStream()) chunks.push(bytes);
  return Buffer.concat(chunks).toString();
}

function session(id: number, ended: string, active: number, focus?: number) {
  const timestamp = Date.parse(ended);
  return {
    id, phase: 'focus', context: 'work', method: 'adaptive', task_id: null, planned: 1_500_000,
    active, started_utc: timestamp - active, ended_utc: timestamp, result: 'interrupted',
    uncertain: false, after_focus: null, feedback: focus ? { focus, fatigue: 2 } : null,
  };
}

test('compares equal calendar days across DST and exports only the selected sessions', async ({ page, browserName }, info) => {
  await page.clock.setFixedTime(new Date('2026-12-25T17:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Seu ritmo, seu foco.' })).toBeVisible();
  const skip = page.getByRole('link', { name: 'Ir ao conteúdo' });
  if (browserName === 'webkit') await skip.focus();
  else await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('#content')).toBeFocused();
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const backup = JSON.parse(await contents(await downloadFrom(page, 'Baixar JSON')));
  backup.data.serial = 4;
  backup.data.sessions = [
    session(1, '2026-03-08T04:59:59Z', 60_000),
    session(2, '2026-03-08T05:00:00Z', 120_000, 4),
    { ...session(3, '2026-03-09T03:59:59Z', 180_000), context: 'study' },
    session(4, '2026-03-09T04:00:00Z', 360_000, 2),
  ];
  const restore = page.getByRole('button', { name: 'Restaurar backup JSON' });
  await expect(restore.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await page.getByLabel('Restaurar backup JSON', { exact: true }).setInputFiles({
    name: 'fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Backup restaurado.')).toBeVisible();

  await page.getByRole('button', { name: 'Estatísticas', exact: true }).first().click();
  await page.getByRole('combobox', { name: 'Período', exact: true }).selectOption('custom');
  await page.getByLabel('Data inicial').fill('2026-03-09');
  await page.getByLabel('Data final').fill('2026-03-08');
  await page.getByRole('button', { name: 'Aplicar período' }).click();
  await expect(page.getByRole('alert')).toContainText('data inicial');
  await page.getByLabel('Data inicial').fill('2026-03-08');
  await page.getByRole('button', { name: 'Aplicar período' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Comparar com o período anterior' }).check();
  const table = page.getByRole('table', { name: 'Comparar com o período anterior' });
  await expect(table.getByRole('row', { name: /Tempo de foco/ }).getByRole('cell')).toHaveText(['5 min', '1 min']);
  await expect(table.getByRole('row', { name: /Concentração média/ }).getByRole('cell')).toHaveText(['4/5', 'Sem avaliações']);
  await expect(table.getByRole('row', { name: /Avaliações registradas/ }).getByRole('cell')).toHaveText(['1', '0']);

  const csv = await contents(await downloadFrom(page, 'Baixar CSV do período'));
  expect(csv.split('\r\n').slice(1).map(row => row.split(',')[0])).toEqual(['2', '3']);
  const context = page.getByRole('combobox', { name: 'Contexto' });
  await context.selectOption('study');
  await expect(table.getByRole('row', { name: /Tempo de foco/ }).getByRole('cell')).toHaveText(['3 min', '0 min']);
  const source = page.getByRole('combobox', { name: 'Origem da sessão' });
  await source.selectOption('manual');
  await expect(table.getByRole('row', { name: /Tempo de foco/ }).getByRole('cell')).toHaveText(['0 min', '0 min']);
  await source.selectOption('');
  await context.selectOption('');
  await page.screenshot({ path: info.outputPath('estatisticas.png'), fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(table).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(accessibility.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
  await page.screenshot({ path: info.outputPath('estatisticas-320.png'), fullPage: true });
});
