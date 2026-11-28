/** Run after npm run build with Electron. All writes use a temporary role library. */
const { app, BrowserWindow, protocol, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { QwsService } = require('../dist-electron/main/storage/service');
const { registerIpc } = require('../dist-electron/main/ipc/registerIpc');
const { handleQwsRequest } = require('../dist-electron/main/protocol/qwsProtocol');
const { encodePng } = require('../dist-electron/main/seed/png');
const { AI_DEFAULTS } = require('../dist-electron/shared/ai');

protocol.registerSchemesAsPrivileged([
  { scheme: 'qws', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const scratch = process.env.QWS_AI_TEST_ROOT;
if (
  !scratch ||
  path.dirname(scratch) !== os.tmpdir() ||
  !path.basename(scratch).startsWith('qws-ai-ui-')
)
  throw Error('Run npm run test:ai-ui');
app.setPath('userData', path.join(scratch, 'profile'));
let window;
async function until(check, description) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await delay(80);
  }
  throw Error(
    'Timed out: ' + description + ' ' + (await evaluate('document.body.innerText')).slice(-700),
  );
}
const evaluate = (expression) => window.webContents.executeJavaScript(expression);
const button = (label) =>
  `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
async function click(label) {
  await until(() => evaluate('!!' + button(label) + ' && !' + button(label) + '.disabled'), label);
  await evaluate(button(label) + '.click()');
}
async function test() {
  const { jpeg } = require('../dist-electron/main/ai/jpeg');
  // A red GIF frame followed by blue. Only the first frame may reach the provider.
  const gif = Buffer.from(
    '47494638396101000100800000ff00000000ff' +
      '21f90400050000002c0000000001000100000202440100' +
      '21f90400050000002c00000000010001000002024c01003b',
    'hex',
  );
  const frame = nativeImage.createFromDataURL(await jpeg(gif, 2048, new AbortController().signal));
  assert.deepEqual(frame.getSize(), { width: 1, height: 1 });
  assert.ok(frame.toBitmap()[2] > 245 && frame.toBitmap()[0] < 10);
  const original = nativeImage
    .createFromBuffer(encodePng(40, 20, () => [255, 0, 0, 255]))
    .toJPEG(90);
  const rotation = Buffer.from(
    'ffe1002245786966000049492a0008000000010012010300010000000600000000000000',
    'hex',
  );
  const rotated = nativeImage.createFromDataURL(
    await jpeg(
      Buffer.concat([original.subarray(0, 2), rotation, original.subarray(2)]),
      2048,
      new AbortController().signal,
    ),
  );
  assert.deepEqual(rotated.getSize(), { width: 20, height: 40 });
  const service = new QwsService(path.join(scratch, 'data'));
  await service.settings.ensure();
  const bundle = await service.characters.create({ name: '验收角色' });
  const id = bundle.meta.id;
  const library = await service.terms.save({
    name: '灯笼袖',
    kind: 'garmentPart',
    summary: '原有摘要',
  });
  const png = encodePng(4096, 2048, (x, y) =>
    Math.abs(x - 3072) < 20 && Math.abs(y - 512) < 20 ? [255, 0, 0, 255] : [0, 0, 0, 0],
  );
  const imported = await service.images.importBytes(
    { kind: 'character', characterId: id },
    { originalName: '透明立绘.png', bytes: png, pixelWidth: 4096, pixelHeight: 2048 },
  );
  bundle.doc.elements.push({
    id: 'ref',
    type: 'image',
    x: 0,
    y: 0,
    width: 400,
    height: 200,
    z: 1,
    ...imported,
  });
  bundle.doc.categories.push({
    id: 'chapter',
    name: '服装',
    kind: 'outfit',
    typeLabel: null,
    aliases: [],
    sourceNote: '',
    note: '',
    order: 1,
    disabled: false,
    checklist: [{ id: 'check', name: '领口', order: 1, note: '', checked: false }],
  });
  bundle.doc.containers.push({
    id: 'section',
    title: '配饰',
    categoryId: 'chapter',
    note: '',
    order: 1,
    colorIndex: 0,
    elementIds: ['ref'],
    shape: { kind: 'rect', x: 0, y: 0, width: 400, height: 200 },
  });
  await service.characters.save(id, bundle);
  const settings = { ...AI_DEFAULTS, enabled: true, apiKey: 'fixture-key-for-ui' };
  const labels = ['灯笼袖', '金属扣', '灯笼袖'].map((name, i) => ({
    name,
    type: 'garmentPart',
    bbox: [0.1 + i * 0.2, 0.2, 0.1, 0.1],
    note: '候选说明',
    confidence: 0.95,
  }));
  let calls = 0;
  global.fetch = async (url, init) => {
    assert.equal(url, AI_DEFAULTS.baseUrl + '/chat/completions');
    calls++;
    const payload = JSON.parse(init.body);
    const jpeg = nativeImage.createFromDataURL(payload.messages[0].content[1].image_url.url);
    assert.deepEqual(jpeg.getSize(), { width: 2048, height: 1024 });
    const pixels = jpeg.toBitmap();
    assert.ok(
      pixels.subarray(0, 3).every((v) => v >= 249),
      'transparent background composited on white',
    );
    const offset = 4 * (256 * 2048 + 1536);
    assert.ok(pixels[offset + 2] > 245 && pixels[offset] < 20, 'small accessory retains position');
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ labels }) } }],
    });
  };
  window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.resolve(__dirname, '../dist-electron/preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  registerIpc({ service, getWindow: () => window });
  protocol.handle('qws', (request) => handleQwsRequest(service.root, service.characters, request));
  async function open(route) {
    await window.loadURL('about:blank');
    await window.loadFile(path.resolve(__dirname, '../dist/index.html'), { hash: route });
  }
  await service.settings.save({
    ...AI_DEFAULTS,
    enabled: true,
    apiKey: 'fixture-key-for-ui',
  });
  await open('/character/' + id + '/workspace?focus=ref');
  await until(() => evaluate('!!' + button('识别标签')), 'selection');
  const publicSettings = await evaluate('window.qws.settings.get()');
  assert.equal(publicSettings.data.ai.hasKey, true);
  assert.ok(!JSON.stringify(publicSettings).includes(settings.apiKey));
  assert.equal(calls, 0);
  const read = () => service.characters.load(id);
  const count = async (n) => (await read()).doc.elements.length === n;
  await click('识别标签');
  const waitRows = () =>
    until(
      () => evaluate('document.querySelectorAll(".ai-review section").length===3'),
      'three candidates',
    );
  await waitRows();
  assert.equal(await evaluate('document.querySelectorAll(".ai-review input:checked").length'), 0);
  await evaluate(`const row=document.querySelectorAll('.ai-review section')[1];
    row.querySelector('input[type=checkbox]').nextElementSibling.click();`);
  assert.ok(await evaluate('document.querySelectorAll(".ai-review section")[1].classList.contains("active")'));
  assert.equal(await evaluate('document.querySelectorAll(".ai-review input:checked").length'), 0);
  await evaluate(`row.querySelector('input[type=checkbox]').click();row.querySelector('p').click();`);
  assert.equal(await evaluate('document.querySelectorAll(".ai-review input:checked").length'), 1);
  await click('取消');
  assert.ok(await count(1));
  await click('识别标签');
  await waitRows();
  assert.ok(await evaluate('document.body.innerText.includes("上次的结果")'));
  assert.equal(calls, 1);
  // Opening an already selected image must leave the cache and canvas intact
  // even when a provider ignores abort and eventually returns success.
  const immediateFetch = global.fetch;
  let finish;
  global.fetch = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await click('强制重新识别');
  await until(() => typeof finish === 'function', 'pending refresh');
  await click('取消');
  finish(
    Response.json({
      choices: [
        { message: { content: JSON.stringify({ labels: [{ ...labels[0], name: '迟到结果' }] }) } },
      ],
    }),
  );
  await click('识别标签');
  await waitRows();
  global.fetch = immediateFetch;
  assert.equal(calls, 1);
  assert.ok(await count(1));
  await click('全选');
  await evaluate(`const choices=document.querySelectorAll('select[aria-label="生成方式"]');
    choices[1].value='new';choices[1].dispatchEvent(new Event('change',{bubbles:true}));
    choices[2].value='text';choices[2].dispatchEvent(new Event('change',{bubbles:true}));
    document.querySelector('.ai-review section').click();`);
  await until(
    () => evaluate('document.querySelector(".ai-preview img").naturalWidth===2048'),
    'preview',
  );
  await evaluate(`const slider=document.querySelector('.ai-zoom input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'2');
    slider.dispatchEvent(new Event('input',{bubbles:true}));`);
  await until(
    () => evaluate('document.querySelector(".ai-zoom").textContent.includes("200%")'),
    'preview zoom',
  );
  await evaluate(`const box=document.querySelector('.ai-preview img').getBoundingClientRect();
    document.querySelector('.ai-preview').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:box.left+0.75*box.width,clientY:box.top+0.25*box.height}));`);
  await evaluate(
    `const confirmButton=${button('生成标注')};confirmButton.click();confirmButton.click();`,
  );
  await until(() => count(7), 'persisted batch');
  const saved = await read();
  const arrows = saved.doc.elements.filter((e) => e.type === 'arrow');
  assert.equal(arrows.length, 3);
  assert.equal(await evaluate('document.querySelectorAll(".qws-canvas-arrow__label").length'), 0);
  assert.ok(
    arrows.every(
      (a) => a.endElementId === 'ref' && saved.doc.elements.some((e) => e.id === a.startElementId),
    ),
  );
  assert.ok(saved.doc.elements.slice(1).every((e) => e.aiOrigin?.model === AI_DEFAULTS.model));
  assert.ok(
    Math.abs(arrows[0].end.x - 300) < 3 && Math.abs(arrows[0].end.y - 50) < 3,
    'corrected tip',
  );
  assert.deepEqual(saved.doc.containers[0].elementIds, ['ref']);
  assert.equal(saved.doc.categories[0].checklist[0].checked, false);
  const terms = await service.terms.listWithStats();
  assert.equal(terms.length, 2);
  assert.ok(terms.every((t) => t.referenceCount === 1));
  assert.equal(terms.find((t) => t.id === library.term.id).summary, '原有摘要');
  const newTerm = terms.find((t) => t.name === '金属扣');
  assert.equal(newTerm.summary, '');
  assert.deepEqual(newTerm.points, []);
  await click('撤销');
  await until(() => count(1), 'undo');
  assert.ok((await service.terms.listWithStats()).every((t) => t.referenceCount === 0));
  await click('重做');
  await until(() => count(7), 'redo');
  assert.deepEqual((await read()).doc.elements, saved.doc.elements);
  await open('/character/' + id + '/report');
  await until(() => evaluate('document.body.innerText.includes("未归档")'), 'report');
  assert.ok(await evaluate('document.body.innerText.includes("共 6 个")'));
  await window.loadURL('about:blank');
  saved.doc.containers[0].elementIds = saved.doc.elements.map((e) => e.id);
  await service.characters.save(id, saved);
  const exportDir = path.join(scratch, 'export');
  await fs.mkdir(exportDir);
  process.env.QWS_EXPORT_DIR = exportDir;
  for (const mark of [true, false]) {
    await service.settings.save({ ...settings, markAiInReport: mark });
    await open('/character/' + id + '/report');
    const line = '金属扣 → 图 1：金属扣';
    await until(
      () =>
        evaluate(
          `document.body.innerText.includes(${JSON.stringify(line)}) && document.body.innerText.includes('（AI）')===${mark}`,
        ),
      'report AI toggle',
    );
    await click('导出 Markdown');
    await until(async () => {
      const file = (await fs.readdir(exportDir)).find((f) => f.endsWith('.md'));
      if (!file) return false;
      const md = await fs.readFile(path.join(exportDir, file), 'utf8');
      return md.includes(line) && md.includes('（AI）') === mark;
    }, 'exported AI toggle');
  }
  assert.ok((await read()).doc.elements.slice(1).every((e) => e.aiOrigin));
  await open('/character/' + id + '/workspace?focus=ref');
  await click('识别标签');
  await waitRows();
  await click('全选');
  await evaluate(`const inputs=document.querySelectorAll('input[aria-label="标签名称"]');
    function rename(input,value){
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    rename(inputs[0],'新词甲');rename(inputs[1],'新词乙');`);
  await evaluate(`const selects=document.querySelectorAll('select[aria-label="生成方式"]');
    for(const s of [selects[0],selects[1]]){s.value='new';s.dispatchEvent(new Event('change',{bubbles:true}))}`);
  const originalSave = service.terms.save.bind(service.terms);
  let failOnce = true;
  service.terms.save = async (input) => {
    if (input.name === '新词乙' && failOnce) {
      failOnce = false;
      throw Error('模拟第二个词条写入失败');
    }
    return originalSave(input);
  };
  await click('生成标注');
  await until(
    () => evaluate('document.body.innerText.includes("模拟第二个词条写入失败")'),
    'partial term creation',
  );
  assert.ok(await count(7));
  await click('生成标注');
  await until(() => count(13), 'retry');
  const afterRetry = await service.terms.listWithStats();
  assert.equal(afterRetry.filter((t) => t.name === '新词甲').length, 1);
  assert.equal(afterRetry.find((t) => t.name === '新词甲').referenceCount, 1);
  await click('识别标签');
  await waitRows();
  let late,
    aborted = false;
  global.fetch = (_url, init) =>
    new Promise((resolve) => {
      late = resolve;
      init.signal.addEventListener('abort', () => {
        aborted = true;
      });
    });
  await click('强制重新识别');
  await until(() => typeof late === 'function', 'request before switch');
  const other = await service.characters.create({ name: '另一个角色' });
  await evaluate('location.hash=' + JSON.stringify('/character/' + other.meta.id + '/workspace'));
  await until(() => aborted, 'request aborted on role switch');
  late(Response.json({ choices: [{ message: { content: JSON.stringify({ labels }) } }] }));
  assert.equal((await service.characters.load(other.meta.id)).doc.elements.length, 0);

  // P6c：场景品类使用 scene termKinds；AI 候选类型下拉必须能显示/选中。
  const scene = await service.characters.create({ name: '场景验收', kindId: 'scene' });
  const sceneImage = await service.images.importBytes(
    { kind: 'character', characterId: scene.meta.id },
    { originalName: '场景图.png', bytes: png, pixelWidth: 4096, pixelHeight: 2048 },
  );
  await service.characters.save(scene.meta.id, {
    meta: scene.meta,
    doc: {
      characterId: scene.meta.id,
      categories: [],
      containers: [],
      elements: [
        {
          id: 'scene-img',
          type: 'image',
          x: 0,
          y: 0,
          width: 400,
          height: 200,
          z: 1,
          fileName: sceneImage.fileName,
          originalName: '场景图.png',
          pixelWidth: 4096,
          pixelHeight: 2048,
          byteSize: sceneImage.byteSize,
        },
      ],
    },
  });
  global.fetch = async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              labels: [
                {
                  name: '石阶',
                  type: 'scene.structure',
                  bbox: [0.1, 0.2, 0.2, 0.2],
                  note: '前景',
                  confidence: 0.9,
                },
                {
                  name: '树影',
                  type: 'scene.vegetation',
                  bbox: [0.4, 0.2, 0.2, 0.2],
                  note: '中景',
                  confidence: 0.85,
                },
                {
                  name: '侧光',
                  type: 'scene.lighting',
                  bbox: [0.7, 0.2, 0.2, 0.2],
                  note: '主光',
                  confidence: 0.8,
                },
              ],
            }),
          },
        },
      ],
    });
  await open('/character/' + scene.meta.id + '/workspace?focus=scene-img');
  await click('识别标签');
  await waitRows();
  const sceneSelect = await evaluate(`
    (() => {
      const select = document.querySelector('.ai-review select[aria-label="类型"]');
      if (!select) return null;
      return {
        value: select.value,
        options: [...select.options].map((option) => ({ value: option.value, text: option.textContent })),
      };
    })()
  `);
  assert.ok(sceneSelect, '场景 AI 候选类型下拉不存在');
  assert.ok(
    sceneSelect.options.some(
      (option) => option.value === 'scene.structure' && option.text === '建筑构件',
    ),
    '场景 AI 类型下拉缺少 scene.structure/建筑构件：' + JSON.stringify(sceneSelect),
  );
  assert.equal(sceneSelect.value, 'scene.structure');
  await click('取消');

  console.log(
    'PASS Electron recognition, preview, corrected tip, double click, undo/redo, saved references, report preview and Markdown; scene AI types',
  );
}

app.on('window-all-closed', () => {
  /* Encoder tests also create short-lived windows. */
});
app
  .whenReady()
  .then(test)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error);
      app.exit(1);
    },
  );
