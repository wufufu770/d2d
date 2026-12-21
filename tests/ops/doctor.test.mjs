// 测试范围: 2.1 — scripts/ops/doctor.mjs §8 安装预检(runPreflight 纯函数)。
// 落位说明: 照 tests/ops/verify-dsh-version.test.mjs 既有注入范式(mocha 裸 describe/it,
//   os.tmpdir() mkdtemp 夹具, 绝不读真实 ~/.d2d-data/~/.dsh, 绝不用真实 key、不调 LLM)。
// 覆盖: 占位逐项 / 健康零 findings / key 三处来源(env/start-all/credentials) /
//   前缀不一致 / web-headless 漂移 / patch 缺段 / policies 损坏或缺失 / start-all 缺失 /
//   统一格式 / import 守卫(本文件 import doctor.mjs 即证明 import 不执行主流程)。
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  runPreflight, formatFinding, resolveDoctorPaths, DOCTOR_ROLES,
} from '../../scripts/ops/doctor.mjs'

const _tmpdirs = []
function mkTmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doctor-preflight-'))
  _tmpdirs.push(dir)
  return dir
}
function writeFile(root, rel, content) {
  const abs = path.join(root, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
  return abs
}

const POLICIES_PLACEHOLDER = {
  default: { primary: '<provider>/<model>', backup: '' },
  roles: {
    discovery: { primary: '<provider>/<model>', backup: '' },
    deep: { primary: '<provider>/<model>', backup: '' },
    creative: { primary: '<provider>/<model>', backup: '' },
    verify: { primary: '<provider>/<model>', backup: '' },
    study: { primary: '<provider>/<model>', backup: '' },
    xring: { primary: '<provider>/<model>', backup: '', allowlist: ['<provider>/<frontier-model>'] },
  },
}
const POLICIES_HEALTHY = {
  default: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
  roles: {
    discovery: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
    deep: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
    creative: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
    verify: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
    study: { primary: 'minimax-cn/MiniMax-M3', backup: 'minimax-cn/MiniMax-M2.7' },
    xring: { primary: 'minimax-cn/MiniMax-M3', backup: '', allowlist: ['minimax-cn/MiniMax-M3'] },
  },
}
function patchText({ provider = 'minimax-cn', model = 'MiniMax-M3', apiKeyEnv = 'MINIMAX_CN_API_KEY', models = ['MiniMax-M3', 'MiniMax-M2.7'], extraProvider = null } = {}) {
  const extra = extraProvider
    ? [
      `      ${extraProvider.name}:`,
      `        apiKeyEnv: ${extraProvider.apiKeyEnv}`,
      '        models:',
      ...extraProvider.models.map((m) => `          - id: ${m}`),
    ].join('\n') + '\n'
    : ''
  return [
    '- id: llm-pi-ai',
    '  name: "@deepseek-ai/dsh-llm-pi-ai"',
    '  config:',
    '    providers:',
    `      ${provider}:`,
    `        apiKeyEnv: ${apiKeyEnv}`,
    '        models:',
    ...models.map((m) => `          - id: ${m}`),
    extra,
    '- id: agent-default-model',
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    '  config:',
    `    provider: ${provider}`,
    `    model: ${model}`,
    '',
  ].join('\n')
}
function startAllText({ commented = true, envName = 'MINIMAX_CN_API_KEY' } = {}) {
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    ...(commented
      ? [`# export ${envName}=<你的 key>`]
      : [`export ${envName}=sk-test-fake-value`]),
    '',
  ].join('\n')
}
// fixture 仓库: policies + web/headless patch + start-all + credentials 四件, 全部可替换。
function mkHome({ policies = POLICIES_PLACEHOLDER, webPatch = patchText(), headlessPatch = null, startAll = startAllText(), credentials = null } = {}) {
  const root = mkTmp()
  const paths = {
    policiesPath: writeFile(root, 'config/model-policies.json', typeof policies === 'string' ? policies : JSON.stringify(policies, null, 2)),
    webPatch: writeFile(root, 'web/cordis.patch.yml', webPatch),
    headlessPatch: writeFile(root, 'headless/cordis.patch.yml', headlessPatch ?? webPatch),
    startAllPath: writeFile(root, 'ops/start-all.sh', startAll),
    credentialsPath: writeFile(root, '.credentials.yaml', credentials ?? ''),
  }
  return { root, paths }
}
function runOn(home, { env = {} } = {}) {
  return runPreflight({ paths: home.paths, env })
}
const codes = (r) => r.findings.map((f) => f.code)
const byCode = (r, code) => r.findings.find((f) => f.code === code)

describe('2.1 doctor §8 安装预检(注入范式, 不读真实配置)', () => {
  it('全占位: 五角色 + xring + allowlist 逐项列出, 统一格式含缺/改/改成', () => {
    const r = runOn(mkHome())
    for (const role of DOCTOR_ROLES) assert.ok(codes(r).includes(`model-占位-${role}`), `缺 model-占位-${role}`)
    assert.ok(codes(r).includes('model-占位-xring'))
    assert.ok(codes(r).includes('xring-allowlist-占位'))
    for (const f of r.findings) {
      assert.match(formatFinding(f), /^缺：.+ — 改：.+ — 改成：.+$/, f.code)
      assert.ok(f.file.length > 0 && f.example.length > 0, f.code)
    }
    const deep = byCode(r, 'model-占位-deep')
    assert.ok(deep.file.endsWith('model-policies.json'), deep.file)
    assert.ok(deep.example.includes('roles.deep.primary'), deep.example)
  })

  it('健康配置 + env 有 key: 零 findings', () => {
    const r = runOn(mkHome({ policies: POLICIES_HEALTHY }), { env: { MINIMAX_CN_API_KEY: 'sk-test-fake' } })
    assert.deepEqual(r.findings, [])
  })

  it('key 缺失: 三处均无时逐项列出 key 名、在哪改、改成什么', () => {
    const r = runOn(mkHome({ policies: POLICIES_HEALTHY }))
    const f = byCode(r, 'key-缺失-MINIMAX_CN_API_KEY')
    assert.ok(f, 'key-缺失-MINIMAX_CN_API_KEY 在位')
    assert.ok(f.what.includes('MINIMAX_CN_API_KEY'), f.what)
    assert.ok(f.file.endsWith('start-all.sh'), f.file)
    assert.ok(f.example.includes('export MINIMAX_CN_API_KEY='), f.example)
    assert.ok(f.example.includes('勿提交入库'), f.example)
  })

  it('key 只在 start-all.sh 注释行: 仍判缺失; 取消注释后通过', () => {
    const commented = runOn(mkHome({ policies: POLICIES_HEALTHY, startAll: startAllText({ commented: true }) }))
    assert.ok(codes(commented).includes('key-缺失-MINIMAX_CN_API_KEY'))
    const live = runOn(mkHome({ policies: POLICIES_HEALTHY, startAll: startAllText({ commented: false }) }))
    assert.ok(!codes(live).includes('key-缺失-MINIMAX_CN_API_KEY'), '取消注释的 export 即算 key 在位')
  })

  it('key 只在 .credentials.yaml 里: 不判缺失(只查名, 不读值)', () => {
    const r = runOn(mkHome({
      policies: POLICIES_HEALTHY,
      credentials: 'MINIMAX_CN_API_KEY: sk-test-fake-value\n',
    }))
    assert.ok(!codes(r).includes('key-缺失-MINIMAX_CN_API_KEY'))
  })

  it('前缀不一致: 角色 primary 用 patch 里没有的厂商 → 指名文件与已有厂商', () => {
    const policies = JSON.parse(JSON.stringify(POLICIES_HEALTHY))
    policies.roles.deep.primary = 'other-inc/Other-Model-X'
    const r = runOn(mkHome({ policies }))
    const f = byCode(r, '前缀-角色-deep')
    assert.ok(f, '前缀-角色-deep 在位')
    assert.ok(f.what.includes('other-inc'), f.what)
    assert.ok(f.file.endsWith('model-policies.json'), f.file)
    assert.ok(f.example.includes('minimax-cn') || f.what.includes('minimax-cn'), '提示已有厂商名')
  })

  it('web/headless 默认模型不一致 → 漂移项, 指名 headless 文件', () => {
    const r = runOn(mkHome({
      policies: POLICIES_HEALTHY,
      headlessPatch: patchText({ model: 'MiniMax-M2.7' }),
    }))
    const f = byCode(r, 'cordis-web/headless-不一致')
    assert.ok(f, 'cordis-web/headless-不一致 在位')
    assert.ok(f.what.includes('MiniMax-M3') && f.what.includes('MiniMax-M2.7'), f.what)
    assert.ok(f.file.includes('headless'), f.file)
  })

  it('patch 缺 agent-default-model 段 → 记为 findings, 不抛错', () => {
    const r = runOn(mkHome({ policies: POLICIES_HEALTHY, webPatch: '- id: llm-pi-ai\n  name: x\n' }))
    assert.ok(codes(r).includes('cordis-web-无默认模型段'))
    assert.ok(!codes(r).includes('key-缺失-MINIMAX_CN_API_KEY'), '无默认模型时不连带误报 key')
  })

  it('policies JSON 损坏 / 文件缺失 → finding 带原因, 不静默', () => {
    const bad = runOn(mkHome({ policies: '{不是 json' }))
    const f1 = byCode(bad, 'model-policies-解析失败')
    assert.ok(f1 && f1.what.includes('原因'), f1?.what ?? '无 finding')
    const root = mkTmp()
    const paths = {
      policiesPath: path.join(root, 'nope', 'model-policies.json'),
      webPatch: writeFile(root, 'web/cordis.patch.yml', patchText()),
      headlessPatch: writeFile(root, 'headless/cordis.patch.yml', patchText()),
      startAllPath: writeFile(root, 'ops/start-all.sh', startAllText()),
      credentialsPath: writeFile(root, '.credentials.yaml', ''),
    }
    const r2 = runPreflight({ paths, env: {} })
    const f2 = byCode(r2, 'model-policies-不可读')
    assert.ok(f2 && f2.what.includes('原因'), f2?.what ?? '无 finding')
  })

  it('start-all.sh 缺失 → 单独立项, 不与 key 缺失混淆', () => {
    const home = mkHome({ policies: POLICIES_HEALTHY })
    fs.rmSync(home.paths.startAllPath)
    const r = runOn(home)
    assert.ok(codes(r).includes('start-all-缺失'))
    assert.ok(codes(r).includes('key-缺失-MINIMAX_CN_API_KEY'), '脚本缺失时 key 仍判缺失(无处可查)')
  })

  it('apiKeyEnv 未声明 → 指名 patch 文件, 不误报 key 缺失', () => {
    const r = runOn(mkHome({ policies: POLICIES_HEALTHY, webPatch: patchText({ apiKeyEnv: '' }) }))
    assert.ok(codes(r).includes('apiKeyEnv-未声明-minimax-cn'))
    assert.ok(!codes(r).some((c) => c.startsWith('key-缺失-')), 'apiKeyEnv 未声明时不连带报 key')
  })

  it('守卫与 seam: import 不执行主流程; resolveDoctorPaths 缺省回落真实路径', () => {
    assert.equal(typeof runPreflight, 'function')
    assert.deepEqual(DOCTOR_ROLES, ['discovery', 'deep', 'creative', 'verify', 'study'])
    const p = resolveDoctorPaths({ D2D_DATA_DIR: '/tmp/fake-data', DSH_HOME: '/tmp/fake-dsh', D2D: '/tmp/fake-repo' })
    assert.equal(p.policiesPath, path.join('/tmp', 'fake-data', 'config', 'model-policies.json'))
    assert.equal(p.webPatch, path.join('/tmp', 'fake-dsh', 'profiles', 'web', 'cordis.patch.yml'))
    assert.equal(p.startAllPath, path.join('/tmp', 'fake-repo', 'ops', 'start-all.sh'))
    const real = resolveDoctorPaths({})
    assert.ok(real.policiesPath.endsWith(path.join('.d2d-data', 'config', 'model-policies.json')), real.policiesPath)
  })
})

after(() => {
  for (const dir of _tmpdirs) fs.rmSync(dir, { recursive: true, force: true })
})
