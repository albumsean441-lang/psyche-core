import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defaultCompanionLabConfig } from '../src/config.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const require = createRequire(import.meta.url);

function loadClientModuleExports() {
  const clientPath = path.join(repoRoot, 'lib', 'client.js');
  const code = fs.readFileSync(clientPath, 'utf8');
  const webuiNm = path.join(repoRoot, 'apps', 'webui', 'node_modules');
  const React = require(path.join(webuiNm, 'react'));
  const ReactDOMServer = require(path.join(webuiNm, 'react-dom/server'));

  let loaded: { id: string; factory: (req: (id: string) => unknown) => any } | null = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry: { id: string; factory: (req: (id: string) => unknown) => any }) {
          loaded = entry;
        },
      },
    },
    document: {
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      head: { appendChild: () => {} },
    },
    navigator: { language: 'zh-CN' },
    console,
  };
  vm.runInNewContext(code, sandbox, { filename: 'lib/client.js' });
  assert.ok(loaded, 'window.__ModuleLoader__.load should be invoked');
  const mod = (loaded as { factory: (req: (id: string) => unknown) => any }).factory((spec: string) => {
    if (spec === 'react') return React;
    throw new Error(`Unexpected client external require: ${spec}`);
  });
  return { mod, ReactDOMServer, clientId: (loaded as { id: string }).id };
}

function createStrictCordisProxy(injectList: readonly string[], services: Record<string, any>) {
  const declared = new Set(injectList);
  const getService = (prop: string) => {
    if (prop === 'effect' || prop === 'get') return undefined;
    if (!declared.has(prop)) {
      throw new Error(`cannot get property "${prop}" without inject`);
    }
    return services[prop];
  };
  const target: Record<string, any> = {
    effect(fn: () => (() => void) | void) {
      return fn();
    },
    get(name: string) {
      if (!declared.has(name)) {
        throw new Error(`cannot get property "${name}" without inject`);
      }
      return services[name];
    },
  };
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (typeof prop !== 'string') return Reflect.get(obj, prop, receiver);
      if (Reflect.has(obj, prop)) return Reflect.get(obj, prop, receiver);
      return getService(prop);
    },
  });
}

test('dsh-companion-lab/client declares all accessed Cordis services and renders all snapshot states cleanly', () => {
  const { mod, ReactDOMServer, clientId } = loadClientModuleExports();
  assert.equal(clientId, 'dsh-companion-lab');
  assert.ok(Array.isArray(mod.inject), 'client plugin should export inject array');
  assert.ok(mod.inject.includes('slots'));
  assert.ok(mod.inject.includes('configForms'));
  assert.ok(mod.inject.includes('locale'));
  assert.ok(mod.inject.includes('remote'));
  assert.ok(mod.inject.includes('remote.session'));

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const clientDeps = pkg?.dsh?.client?.inject ?? [];
  assert.ok(clientDeps.includes('@deepseek-ai/dsh-api-remotes'), 'package.json dsh.client.inject must include @deepseek-ai/dsh-api-remotes');

  const registered = new Map<string, { meta: any; render: (props: any) => any }>();
  let currentStatus: 'loading' | 'unavailable' | 'ready' = 'loading';
  const readyValue = defaultCompanionLabConfig(':memory:');

  const ctx = createStrictCordisProxy(mod.inject, {
    slots: {
      inject: (_key: string, fn: () => () => void) => fn(),
      register: (meta: any, render: (props: any) => any) => {
        registered.set(`${meta.name}:${meta.id}`, { meta, render });
        return () => registered.delete(`${meta.name}:${meta.id}`);
      },
    },
    locale: {
      getLocale: () => ({ active: 'zh-CN', locales: ['zh-CN', 'en'], revision: 1 }),
      getSnapshot: () => ({ active: 'zh-CN', locales: ['zh-CN', 'en'], revision: 1 }),
    },
    remote: {
      session: {
        modelCatalog: async () => ({ ok: true, value: { groups: [] } }),
      },
    },
    'remote.session': {
      modelCatalog: async () => ({ ok: true, value: { groups: [] } }),
    },
    configForms: {
      whileServed: (_namespaces: string[], fn: () => () => void) => fn(),
      get: () => ({
        getSnapshot: () =>
          currentStatus === 'ready'
            ? { status: 'ready', writable: true, revision: 1, value: readyValue }
            : { status: currentStatus, writable: true },
        subscribe: () => () => {},
        mutate: async () => true,
      }),
    },
  });

  mod.apply(ctx);
  const section = registered.get('settings.section:dsh-companion-lab');
  const decisionSection = registered.get('settings.section:dsh-companion-lab-decision');
  const embeddingsSection = registered.get('settings.section:dsh-companion-lab-embeddings');
  assert.ok(section, 'settings.section entry should be registered');
  assert.ok(decisionSection, 'standalone decision settings.section entry should be registered');
  assert.ok(embeddingsSection, 'standalone embeddings settings.section entry should be registered');
  const pluginItem = registered.get('plugins.item:dsh-companion-lab');
  assert.ok(pluginItem, 'plugins.item entry should be registered');

  // Verify summary view
  assert.equal(typeof pluginItem.render({ view: 'summary' }), 'string');

  // Verify loading, unavailable, and full ready settings UI render across all 3 independent pages
  currentStatus = 'loading';
  const loadingHtml = ReactDOMServer.renderToString(section.render({}));
  assert.match(loadingHtml, /正在加载陪伴引擎设置/);

  currentStatus = 'unavailable';
  const unavailableHtml = ReactDOMServer.renderToString(section.render({}));
  assert.match(unavailableHtml, /未启用或未加载/);

  currentStatus = 'ready';
  const readyHtml = ReactDOMServer.renderToString(section.render({}));
  assert.match(readyHtml, /管理工具权限/);
  const toolSection = registered.get('settings.section:dsh-companion-lab-tools');
  assert.ok(toolSection);
  const toolsHtml = ReactDOMServer.renderToString(toolSection.render({}));
  assert.match(toolsHtml, /陪伴工具权限/);
  assert.match(toolsHtml, /普通私聊/);
  assert.match(toolsHtml, /主人私聊/);
  assert.match(toolsHtml, /刷新 DSH 工具/);
  assert.match(ReactDOMServer.renderToString(pluginItem.render({})), /工具权限/);
  assert.match(readyHtml, /主对话模型路由/);
  assert.match(readyHtml, /核心人设 L0/);
  assert.match(readyHtml, /群聊节奏与防抖合并/);
  assert.match(readyHtml, /认知引擎、护栏与边车/);

  const decisionHtml = ReactDOMServer.renderToString(decisionSection.render({}));
  assert.match(decisionHtml, /独立决策模型配置/);
  assert.match(decisionHtml, /Laya/);
  assert.match(decisionHtml, /JEV/);
  assert.match(decisionHtml, /fallbackToDshOnError/);

  const embeddingsHtml = ReactDOMServer.renderToString(embeddingsSection.render({}));
  assert.match(embeddingsHtml, /独立向量嵌入模型配置/);
  assert.match(embeddingsHtml, /Ollama/);
  assert.match(embeddingsHtml, /Gemini/);
  assert.match(embeddingsHtml, /DashScope/);
  assert.match(embeddingsHtml, /Cohere/);

  // Accessing remote.session from inside the strict proxy must not throw
  assert.doesNotThrow(() => {
    const remoteSession = ctx['remote.session'] ?? ctx.remote?.session ?? ctx.get('remote.session');
    assert.equal(typeof remoteSession.modelCatalog, 'function');
  });
});
