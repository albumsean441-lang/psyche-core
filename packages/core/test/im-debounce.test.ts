import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultCompanionLabConfig } from '../src/config.ts';
import { CompanionLabRuntime } from '../src/plugin.ts';

test('IM bridge keeps a caption window, then seals the burst according to the actual text', async t => {
  const config = defaultCompanionLabConfig(':memory:');
  const rt = new CompanionLabRuntime({ ...config, sidecar:{ ...config.sidecar, enabled:false },
    apiServer:{ ...config.apiServer, enabled:false } });
  t.after(() => rt.closeAsync());
  const delay = rt.createBridgeService().debounceDelay!;
  const group = { group:true, elapsedMs:0 };
  assert.equal(await delay({ ...group, parts:['图片上写了什么？'] }), 650);
  assert.equal(await delay({ ...group, parts:['图片上写了什么？'], directMentioned:true }), 350);
  assert.equal(await delay({ ...group, parts:['然后，'] }), 2500);
  assert.equal(await delay({ ...group, parts:['来了'] }), 1300);
  assert.equal(await delay({ ...group, parts:['来了'], directMentioned:true }), 650);
  assert.equal(await delay({ ...group, parts:[''], directMentioned:true }), 1300);
  assert.equal(await delay({ ...group, parts:[''], lastHasImage:true }), 1850);
  assert.equal(await delay({ ...group, parts:['','图片上写了什么？'], elapsedMs:1200 }), 650);
  assert.equal(await delay({ ...group, parts:['然后，','还有，'], elapsedMs:2300 }), 700);
  assert.equal(await delay({ ...group, parts:['然后，','还有，'], elapsedMs:3000 }), 0);
  assert.equal(await delay({ ...group, parts:['/help'] }), 0);
  assert.equal(await delay({ ...group, parts:['别回了'] }), 0);
  assert.equal(await delay({ ...group, group:false, parts:['收到。'] }), 1850);
  rt.debouncer.updatePolicy({ minMs:900, maxMs:900 });
  assert.equal(await delay({ ...group, parts:['收到。'] }), 900);
  rt.debouncer.updatePolicy({ enabled:false });
  assert.equal(await delay({ ...group, parts:[''], lastHasImage:true }), 0);
});
