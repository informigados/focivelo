import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('persists the counter effect and disables motion on request', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const effect = page.getByRole('combobox', { name: 'Efeito do contador', exact: true });
  await effect.selectOption('fade');
  await expect(page.locator('html')).toHaveAttribute('data-counter', 'fade');
  const preview = page.getByRole('button', { name: 'Reproduzir prévia', exact: true });
  await preview.click();
  await expect(preview).toBeDisabled();
  await expect(page.locator('.counter-preview .clock-fade')).toHaveText('25:00');
  await page.reload();
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await expect(effect).toHaveValue('fade');
  await page.getByRole('button', { name: 'Foco', exact: true }).first().click();
  await page.getByRole('button', { name: 'Iniciar foco' }).click();
  const digits = page.getByRole('timer').locator('.clock-fade');
  await expect(digits).toHaveCSS('animation-name', 'clock-fade');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(digits).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('timer')).toHaveAttribute('aria-live', 'off');
});

test('fills the desktop workspace and keeps navigation labels in one row when narrowed', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('button', { name: 'Tarefas', exact: true }).click();
  const main = page.getByRole('main');
  const tasks = main.getByRole('region', { name: 'Tarefas' });
  expect((await tasks.boundingBox())!.width / (await main.boundingBox())!.width).toBeGreaterThan(0.9);
  await expect(tasks.getByRole('button', { name: 'Arquivadas' })).toHaveCSS('white-space', 'nowrap');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toContainText(`${await page.evaluate(() => new Date().getFullYear())} © Focivelo`);
  await expect(footer.getByRole('link', { name: 'INformigados' })).toHaveAttribute('href', 'https://informigados.com.br/');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const settings = page.getByRole('navigation', { name: 'Seções de ajustes' });
  const first = settings.getByRole('link').first();
  const last = settings.getByRole('link').last();
  expect((await first.boundingBox())!.y).toBe((await last.boundingBox())!.y);
  await page.screenshot({ path: info.outputPath('settings-1920.png') });
  await page.setViewportSize({ width: 320, height: 740 });
  await last.press('Enter');
  await expect(page.getByRole('heading', { name: 'Dados e privacidade' })).toBeFocused();
  expect(await settings.evaluate(nav => nav.scrollWidth > nav.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('persists display controls and respects the keyboard shortcut preference', async ({ page, browserName }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Mais', exact: true }).click();
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ajustes', exact: true })).toBeFocused();
  const root = page.locator('html');
  await page.getByRole('combobox', { name: 'Aparência' }).selectOption('dark');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('combobox', { name: 'Fundo' }).selectOption('soft');
  await expect(root).toHaveAttribute('data-backdrop', 'soft');
  await page.getByRole('combobox', { name: 'Contraste' }).selectOption('high');
  await expect(root).toHaveAttribute('data-contrast', 'high');
  await page.getByRole('combobox', { name: 'Tamanho do texto' }).selectOption('extra_large');
  await expect(root).toHaveCSS('font-size', '20px');
  await page.getByRole('checkbox', { name: 'Reduzir movimento' }).press('Space');
  await expect(root).toHaveAttribute('data-motion', 'reduce');
  const shortcut = page.getByRole('checkbox', { name: 'Usar Espaço como atalho do timer' });
  await shortcut.press('Space');
  await expect(shortcut).not.toBeChecked();
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-contrast', 'high');
  await expect(root).toHaveAttribute('data-backdrop', 'soft');
  await expect(root).toHaveCSS('font-size', '20px');
  await page.evaluate(() => window.scrollTo(0, 0));
  const initialStart = page.getByRole('button', { name: 'Iniciar foco', exact: true });
  await expect.poll(() => initialStart.evaluate(button => {
    const navigation = document.querySelector('.sidebar nav');
    return Boolean(navigation && button.getBoundingClientRect().bottom <= navigation.getBoundingClientRect().top);
  })).toBe(true);
  const mode = page.getByRole('button', { name: 'Modo foco', exact: true });
  await mode.click();
  const start = page.getByRole('button', { name: 'Iniciar foco', exact: true });
  await expect(start).not.toHaveAttribute('aria-keyshortcuts', 'Space');
  await page.locator('h1').press('Space');
  await expect(start).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Foco');
  await start.press('Space');
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mode).toBeFocused();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  if (browserName === 'chromium') {
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  }
  await page.screenshot({ path: info.outputPath('focus-high-contrast.png'), fullPage: true });
});

test('adapts the timer dial to forced system colors', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Forced colors are not emulated in WebKit.');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  const dial = await page.locator('.dial-progress').evaluate(progress => ({
    forced: matchMedia('(forced-colors: active)').matches,
    progress: getComputedStyle(progress).stroke,
    track: getComputedStyle(document.querySelector('.dial-track')!).stroke,
  }));
  expect(dial.forced).toBe(true);
  expect(dial.progress).not.toBe(dial.track);
});

test('provides keyboard section links, a scoped reset and offline help', async ({ page, context, browserName }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Mais', exact: true }).click();
  const more = page.getByRole('navigation', { name: 'Mais', exact: true });
  await more.getByRole('link', { name: 'Sobre o Focivelo' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Sobre o Focivelo' })).toBeFocused();
  await page.getByText('Licença MIT', { exact: true }).press('Enter');
  await expect(page.locator('pre')).toContainText('Copyright (c) 2026 INformigados');
  await expect(page.locator('pre')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const settings = page.getByRole('navigation', { name: 'Seções de ajustes' });
  await settings.getByRole('link', { name: 'Acessibilidade' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Acessibilidade', exact: true })).toBeFocused();
  await page.getByRole('combobox', { name: 'Contraste' }).selectOption('high');
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  await page.getByRole('combobox', { name: 'Tamanho do texto' }).selectOption('extra_large');
  await expect(page.locator('html')).toHaveCSS('font-size', '20px');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  if (browserName === 'chromium') {
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  }
  await page.screenshot({ path: info.outputPath('settings-accessibility.png'), fullPage: true });
  const reset = page.getByRole('button', { name: 'Restaurar aparência e acessibilidade' });
  await reset.press('Enter');
  await expect(page.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(reset).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('font-size', '20px');
  await reset.press('Enter');
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.locator('html')).toHaveCSS('font-size', '16px');
  await expect(page.getByRole('combobox', { name: 'Contraste' })).toHaveValue('system');
});

test('keeps an imported image local and suppresses it in high contrast', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const chooser = page.locator('input[accept="image/jpeg,image/png,image/webp"]');
  const backdrop = page.getByRole('combobox', { name: 'Fundo', exact: true });
  await chooser.setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') });
  await expect(page.getByRole('alert')).toContainText('Não foi possível salvar a imagem');
  await expect(backdrop).toHaveValue('plain');

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2000;
    canvas.height = 100;
    canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await chooser.setInputFiles({ name: 'personal.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(backdrop).toHaveValue('custom');
  await expect(page.getByRole('status')).toHaveText('Imagem de fundo salva neste dispositivo.');
  const image = page.locator('.workspace-background');
  await expect(image).toHaveJSProperty('naturalWidth', 1600);
  await expect(image).toHaveJSProperty('naturalHeight', 80);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(image).toHaveJSProperty('naturalWidth', 1600);

  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const contrast = page.getByRole('combobox', { name: 'Contraste' });
  await contrast.selectOption('high');
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  await expect(image).toHaveCount(0);
  await page.getByRole('button', { name: 'Remover imagem de fundo' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Importar imagem de fundo' })).toBeFocused();
  await expect(backdrop).toHaveValue('plain');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-backdrop', 'plain');
});
test('switches between four locales, keeps the timer usable and restores the selected locale', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('lang', 'pt-BR');
  await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'INformigados');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await page.getByRole('combobox', { name: 'Idioma' }).selectOption('pt-PT');
  await expect(root).toHaveAttribute('lang', 'pt-PT');
  await expect(page.getByRole('heading', { name: 'Definições', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Idioma' }).selectOption('en');
  await expect(root).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('es');
  await expect(root).toHaveAttribute('lang', 'es');
  await page.reload();
  await expect(root).toHaveAttribute('lang', 'es');
  const start = page.getByRole('button', { name: 'Iniciar concentración', exact: true });
  await start.press('Enter');
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
});

test('opens About with offline portraits and keeps navigation rows separated on mobile', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Mais', exact: true }).click();
  const sections = page.getByRole('navigation', { name: 'Mais', exact: true });
  const quick = page.locator('.compact-navigation');
  await expect.poll(async () => {
    const [nav, actions] = await Promise.all([sections.boundingBox(), quick.boundingBox()]);
    return nav && actions ? nav.y - (actions.y + actions.height) : 0;
  }).toBeGreaterThanOrEqual(16);
  await sections.getByRole('link', { name: 'Sobre o Focivelo' }).press('Enter');
  const about = page.locator('.about-panel');
  await expect(about.getByRole('link', { name: 'Repositório no GitHub' })).toHaveAttribute('href', 'https://github.com/informigados/focivelo');
  for (const [name, handle] of [['INformigados', 'informigados'], ['Alex Brito', 'alexbritodev']]) {
    const author = about.getByRole('link', { name: new RegExp(name, 'i') });
    await expect(author).toHaveAttribute('href', `https://github.com/${handle}`);
    const photo = author.locator('img');
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect.poll(() => photo.evaluate(image => image.getBoundingClientRect().width)).toBeGreaterThanOrEqual(58);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
