import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { bundleClient } from '../dev/build-client.mjs';

const script = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('单文件设置页与 ui/ 源文件一致', () => {
  assert.ok(script === bundleClient(), '请先执行 npm run build:client');
});

test('宿主加载设置页、注入样式与注册入口，缺少可选组件时仍可加载', () => {
  let loaded, registration;
  const styles = new Map();
  const document = {
    getElementById: (id) => styles.get(id),
    createElement: () => ({}),
    head: { appendChild(el) { assert.ok(!styles.has(el.id)); styles.set(el.id, el); } },
  };
  const window = { __ModuleLoader__: { load(spec) { loaded = spec; } } };
  vm.runInNewContext(script, { window, document });
  assert.equal(loaded.id, 'dsh-bili-eyes');
  const React = { createContext: () => ({}), Component: class {}, createElement() {} };
  for (const prim of [false, true]) {
    const client = loaded.factory((name) => {
      if (name === 'react') return React;
      if (prim && name === '@deepseek-ai/dsh-client-ui-primitives') return {};
      throw Error('缺少 ' + name);
    });
    assert.deepEqual([...client.inject], ['slots']);
    client.apply({ slots: {
      inject(slot, fn) { assert.equal(slot, 'settings.section'); fn(); },
      register(spec, component) { registration = { spec, component }; },
    } });
    assert.equal(registration.component, client.BiliEyes);
    assert.equal(registration.spec.label(), 'B站伙伴');
    assert.equal(registration.spec.order, 117);
  }
  assert.equal(styles.size, 1);
  assert.match(styles.get('dsh-bili-eyes-style').textContent, /\.be-tabs/);
});
