import { test, expect, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
}

test('upgrades IndexedDB from the previous version and keeps existing tasks', async ({ page }) => {
  await page.goto('/brand/Inter-LICENSE.txt');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('focivelo', 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('app').put(JSON.stringify({
        revision: 1, serial: 1, tasks: [{ id: 1, title: 'Tarefa antiga', done: false, archived: false }],
      }), 'state');
    };
    request.onsuccess = () => { request.result.close(); resolve(); };
  }));
  await open(page);
  await expect(page.getByRole('checkbox', { name: 'Tarefa antiga' })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).find(db => db.name === 'focivelo')?.version)).toBe(5);
});

test('loads the app, fonts and Rust engine offline and persists tasks after reload', async ({ page, context }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Revisar fórmulas');
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Revisar fórmulas' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Revisar fórmulas' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Iniciar foco' }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
});

test('serves the install manifest and official icons at their declared sizes', async ({ page }) => {
  await open(page);
  const assets = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!;
    const manifest = await (await fetch(link.href)).json();
    const icons = await Promise.all(manifest.icons.map(async (icon: { src: string }) => {
      const bitmap = await createImageBitmap(await (await fetch(icon.src)).blob());
      return [bitmap.width, bitmap.height];
    }));
    return { name: manifest.name, display: manifest.display, icons };
  });
  expect(assets).toEqual({ name: 'Focivelo', display: 'standalone', icons: [[192, 192], [512, 512]] });
});

test('restores a version 4 JSON backup and retains it in IndexedDB', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Tarefa atual');
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Tarefa atual' })).toBeVisible();
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar JSON', exact: true }).click();
  const download = await saved;
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const backup = JSON.parse(Buffer.concat(chunks).toString());
  expect(backup.schema_version).toBe(5);
  backup.schema_version = 4;
  delete backup.data.tasks[0].details.repeat_days;
  backup.data.tasks[0].title = 'Tarefa restaurada';
  await page.getByLabel('Restaurar backup JSON', { exact: true }).setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click();
  await expect(page.getByText('Backup restaurado.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Tarefa restaurada' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Tarefa atual' })).toHaveCount(0);
});

test('pauses a running timer after a clock gap and restores a confirmed checkpoint', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-25T13:00:00Z') });
  await open(page);
  await page.getByRole('button', { name: 'Iniciar foco' }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
  await page.clock.runFor(2300);
  await expect(page.getByRole('timer')).not.toHaveText('25:00');
  await page.clock.fastForward(65_000);
  await expect(page.getByText('Timer pausado após uma interrupção.', { exact: false })).toBeVisible();
  const paused = await page.getByRole('timer').innerText();
  expect(Number(paused.split(':')[0])).toBe(24);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveText(paused);
});

test('reserves a single browser timer and takes over after the original tab closes', async ({ page, context }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Ler artigo');
  await page.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(page.getByRole('checkbox', { name: 'Ler artigo' })).toBeVisible();
  await page.getByRole('button', { name: 'Iniciar foco' }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();

  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('alert')).toContainText('aberto em outra aba');
  await page.close();
  const retry = second.getByRole('button', { name: 'Tentar novamente' });
  const restoredTask = second.getByRole('checkbox', { name: 'Ler artigo' });
  await expect.poll(async () => {
    if (await restoredTask.isVisible()) return true;
    if (await retry.isVisible()) await retry.press('Enter');
    return false;
  }).toBe(true);
  await expect(second.getByRole('button', { name: 'Continuar' })).toBeVisible();
  await expect(second.getByRole('timer')).toHaveText('25:00');
});
