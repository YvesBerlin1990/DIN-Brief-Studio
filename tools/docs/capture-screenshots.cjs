const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright-core');
const project = path.resolve(__dirname, '../..');
const output = path.join(project, 'docs/screenshots');

(async () => {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1080 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.STUDIO_PREVIEW_URL || 'http://127.0.0.1:4173');
    await page.locator('#libraryPage').waitFor();
    const dateParts = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const date = ['year', 'month', 'day'].map(type => dateParts.find(part => part.type === type).value).join('-');
    const letter = {
      senderName: 'Lena Winter', senderStreet: 'Ahornweg 12', senderCity: '12345 Musterstadt',
      senderWindowMode: 'auto', senderContact: 'lena.winter@example.invalid',
      recipient: 'Hausverwaltung Beispielhof\nTechnische Betreuung\nRosenweg 8\n12345 Musterstadt',
      place: 'Musterstadt', date, subject: 'Reparaturtermin für die Heizung',
      salutation: 'Sehr geehrte Damen und Herren,',
      bodyText: 'vielen Dank für Ihre Rückmeldung zu meiner Nachricht. Die Heizung im Wohnzimmer wird weiterhin nur teilweise warm.\n\nBitte teilen Sie mir mit, wann eine Fachkraft die Anlage überprüfen kann. Am Dienstag und Donnerstag bin ich jeweils ab 16 Uhr zu Hause.\n\nIch freue mich über eine kurze Terminbestätigung.',
      closing: 'Mit freundlichen Grüßen', layoutMode: 'formB', bodyFont: 'sans', bodyFontSize: 12,
      showMarks: true, showPunch: true, customerId: 'K-2026-123',
    };
    await page.locator('#importWorkspace').setInputFiles({ name: 'Fiktiver-Brief.dinbrief', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, letter })) });
    await page.locator('[data-step="letter"]').click();
    await page.locator('#documentTitle').fill('Rückmeldung an die Hausverwaltung');
    await page.locator('#openLibrary').click();
    await page.evaluate(() => document.fonts.ready);
    const capture = async name => {
      await page.evaluate(() => document.activeElement?.blur());
      await page.mouse.move(0, 0);
      await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled' });
    };
    await capture('meine-briefe');
    await page.locator('.document-open').click();
    await page.setViewportSize({ width: 1600, height: 1200 });
    await page.locator('#previewZoom').selectOption('0.85');
    await page.waitForFunction(() => document.getElementById('letterPage').dataset.pagination === 'ready');
    await capture('schreiben');
    await page.locator('[data-step="export"]').click();
    await page.waitForFunction(() => document.getElementById('reviewSummary').textContent === 'Dein Brief ist bereit zum Speichern und Drucken.');
    await capture('fertigstellen');
    await page.setViewportSize({ width: 1440, height: 1080 });
    await page.locator('#openTemplates').click();
    await page.locator('#templateCategory').selectOption('Ämter und Behörden');
    await page.locator('[data-template-entry="behoerde-unterlagen"]').click();
    await capture('vorlagen');
    if (errors.length) throw new Error(errors.join('; '));
    console.log(JSON.stringify({ screenshots: ['meine-briefe', 'schreiben', 'fertigstellen', 'vorlagen'], fictitiousData: true, readyLetter: true, errors }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
