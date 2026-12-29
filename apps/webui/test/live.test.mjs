import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/api/client.ts', import.meta.url))],
  bundle: true, format: 'esm', write: false,
});
const { CompanionConsoleClient } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('one overview snapshot supplies all counters while the timeline keeps only its latest 50 observations', async t => {
  const observations = Array.from({length: 100}, (_,i) => ({
    roleId: 'role', sessionId: 's', personId: 'member', audienceId: 'im:qq:group:g',
    occurredAt: new Date(1_800_000_000_000 - i * 1000).toISOString(),
    outcomeCode: i === 76 ? 'DELIVERED_OK' : 'VOLUNTARY_SILENCE_RULE',
    missingnessClass: 'OPEN_OBSERVED', notesJson: i === 0 ? 'null' : i === 1 ? '{' : '{"generationTraceId":"x"}',
  }));
  const health = {status:'ok'};
  const data = {health, roles:[], l0: {roleId:'role',renderedL0Text:''}, observations, governanceSnapshots:[],
    p6Summary:{total:100}, contextReport:{providerUsage:{reasoningTokens:0}}, telemetrySummary:{workerReasoningTokens:0},
    telemetry:[{traceId:'x',roleId:'role',audienceId:'im:qq:group:g',sessionId:'s',sidecarTraceJson:'null'}],
    evolution:{cycles:[],summary:{}}, config:{experiment:{}}, snaGraph:{nodes:[],edges:[]}};
  let extraRequests = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/health')) return Response.json(health);
    if (url.endsWith('/overview')) return Response.json(data);
    if (url.includes('/governance/observations')) { extraRequests++; return Response.json({ observations }); }
    return new Response(null, {status:404});
  });
  const client = new CompanionConsoleClient({baseUrl:'http://127.0.0.1',authToken:''});
  for (const legacy of [false,true]) {
    if (legacy) delete data.observations;
    const res = await client.loadLiveDataset();
    assert.ok(res.connected, res.error);
    assert.equal(extraRequests, Number(legacy));
    assert.equal(res.dataset.turnMetrics.length,50);
    assert.equal(res.dataset.summary.totalTurns,100);
    assert.equal(res.dataset.summary.deliveredReplies,1);
    assert.equal(res.dataset.summary.voluntarySkips,99);
    assert.equal(res.dataset.turnMetrics.some(t => t.botReply),false);
  }
});
