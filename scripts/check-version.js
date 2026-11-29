#!/usr/bin/env node
/**
 * 版本号一致性检查（单一来源 = package.json）。
 *
 * 为什么单独写成脚本：
 *   旧 CI 把 `document` mock 成「返回 package.json 的版本」，再断言浏览器端 VERSION
 *   等于 package.json 版本——这是自己证明自己：把 HTML 属性写错、删掉，检查照样绿。
 *   真正要验的是「index.html 里的属性 = package.json」「浏览器读该属性 = package.json」
 *   「CLI --version = package.json」三件事，属性必须从文件里读，不能 mock。
 *
 * 退出码：0 = 三处一致；1 = 有不一致，不许发版。
 */
'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const problems = [];

let pkgVersion = null;
try {
  pkgVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
} catch (e) {
  console.error('读不到 package.json：' + e.message);
  process.exit(1);
}

/* 1. CLI --version */
try {
  const out = cp.execFileSync(process.execPath, [path.join(root, 'cli.js'), '--version'], { encoding: 'utf8' }).trim();
  if (out !== pkgVersion) problems.push('cli.js --version = ' + out + '，package.json = ' + pkgVersion);
} catch (e) {
  problems.push('cli.js --version 执行失败：' + e.message);
}

/* 2. index.html 的 data-locagate-version 属性（从文件文本取，不 mock） */
let attr = '';
try {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const m = html.match(/data-locagate-version="([^"]*)"/);
  if (!m) problems.push('index.html 缺少 data-locagate-version 属性');
  else {
    attr = m[1];
    if (attr !== pkgVersion) problems.push('index.html 属性 = ' + attr + '，package.json = ' + pkgVersion);
  }
  if (html.indexOf('v' + pkgVersion) < 0) problems.push('index.html 页脚未展示当前版本 v' + pkgVersion);
} catch (e) {
  problems.push('读不到 index.html：' + e.message);
}

/* 3. 浏览器端读到的 VERSION（用 2 里取到的真实属性值注入） */
try {
  const sandbox = { console: console };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.document = { documentElement: { getAttribute: () => attr } };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'core/index.js'), 'utf8'), sandbox);
  const got = sandbox.LocaCore && sandbox.LocaCore.VERSION;
  if (got !== pkgVersion) problems.push('浏览器端 VERSION = ' + got + '（注入属性「' + attr + '」），package.json = ' + pkgVersion);
} catch (e) {
  problems.push('浏览器端加载失败：' + e.message);
}

if (problems.length) {
  console.error('版本一致性检查未通过（' + problems.length + ' 项）：');
  problems.forEach(p => console.error('  ✘ ' + p));
  process.exit(1);
}
console.log('版本一致性检查通过：package.json / index.html 属性 / 浏览器 VERSION / CLI --version = ' + pkgVersion);
