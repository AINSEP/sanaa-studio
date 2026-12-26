import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFile, readFile } from 'node:fs/promises';
// Run with CRAFT_E2E_ROOT set to development/craft-e2e/ (absolute, ending in /), from this folder.
const root=process.env.CRAFT_E2E_ROOT;
const { studioHost } = await import(root+'lib/host.mjs');
const { seedEngines } = await import(root+'lib/engines.mjs');
const { activateModules } = await import(root+'lib/modules.mjs');
const { chromium } = createRequire(root+'../../package.json')('playwright');
const S=process.cwd();
const only = process.argv.slice(2);
const sel = [{command:'select.all',params:{}}];
const txt = [{command:'select.all',params:{}}];
const tests = [
 ['align.horizontalLeft', sel], ['align.verticalTop', sel], ['align.horizontalCenter', sel],
 ['align.distributeHorizontalCenter', sel], ['align.toArtboard', sel], ['align.toSelection', sel],
 ['artboard.selectAll', []], ['css.copy', sel], ['type.bold', txt], ['type.alignCenter', txt],
 ['view.zoomIn', []], ['view.outline', []], ['view.rulers', []], ['view.fitArtboard', []],
 ['select.recall1', [...sel, {command:'select.save',params:{name:'probe'}}, {command:'select.none',params:{}}]],
 ['pathfinder.repeat', [...sel, {command:'object.pathfinder.unite',params:{}}, {command:'edit.undo',params:{}}, ...sel]],
 ['effect.applyLast', [...sel, {command:'effect.apply',params:{effect:'distort.zigZag'}}, ...sel]], ['file.documentSetup', []], ['edit.preferences', []],
 ['toolbar.show', [], {control:'drawMode', on:false}], ['shortcuts.list', [], {query:'align'}], ['app.home', []],
];
const host = studioHost({ logPath: S+'/studio.log' });
let browser; const rows=[];
try {
  const { studio } = await host.start(d => seedEngines(d, ['vectorcraft']));
  await activateModules(studio, ['vectorcraft']);
  browser = await chromium.launch({ args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport:{width:1400,height:900} });
  await page.goto(studio.baseUrl+'/modules/vectorcraft/editor', {waitUntil:'load'});
  const { uploadId } = await studio.stage(S+'/art.svg');
  const asset = randomUUID();
  await studio.call('asset.import', { id: asset, uploadId, name:'art.svg', folderId:null });
  const edit = steps => studio.call('vector.document.edit', { steps });
  const text = r => (r.content??[]).filter(c=>c.type==='text').map(c=>c.text).join(' ');
  const saved = async () => { const id=randomUUID(); const r = await studio.call('vector.document.save',{id}); const p=S+'/saved.bin'; await studio.download(id,p); return createHash('sha256').update(await readFile(p)).digest('hex').slice(0,12) + '|' + (await readFile(p,'utf8')); };
  for (const [command, setup, params={}] of tests) {
    if (only.length && !only.includes(command)) continue;
    const row = { command };
    try {
      await studio.call('vector.document.open', { assetId: asset });
      for (const s of setup) await edit([s]);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: S+'/'+command+'.before.png' });
      const before = await saved();
      try { const r = await edit([{command,params}]); row.ok = !r.isError; row.said = text(r).slice(0,900); }
      catch (e) { row.ok=false; row.said=e.message; }
      await page.waitForTimeout(1500);
      await page.screenshot({ path: S+'/'+command+'.after.png' });
      const after = await saved();
      row.documentChanged = before.slice(13) !== after.slice(13);
      await writeFile(S+'/'+command+'.after.svg', after.slice(13));
      await page.keyboard.press('Escape');
    } catch (e) { row.setupError = e.message; }
    rows.push(row); console.log(JSON.stringify(row));
  }
} finally { await browser?.close(); await host.close(); await writeFile(S+'/rows.json', JSON.stringify(rows,null,1)); }
