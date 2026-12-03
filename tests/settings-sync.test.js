import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'
import { getPrefs } from '../src/prefs.js'

test('Control Panel is the unified Model Hub for Mini DSH and InnerLife (including dedicated override)', t => {
  const { window } = new JSDOM('<body></body>', { url: 'https://example.test' })
  const widget = mountHello84(window, createHostBridge(window), '')
  t.after(() => {
    widget.destroy()
    window.close()
  })
  widget.setExpanded(true)
  widget.openApp('innerlife')
  const mini = widget.shadow.querySelector('[data-app="mini-dsh"]')
  const ilWin = widget.shadow.querySelector('[data-app="innerlife"]')

  // Clicking API button in Mini DSH jumps directly to Control Panel -> Model tab
  mini.querySelector('[data-tab="sidecar"]').click()
  mini.querySelector('[data-act="open-model-settings"]').click()
  const panel = widget.shadow.querySelector('[data-app="settings"]')
  assert.ok(panel)
  assert.equal(panel.querySelector('[data-spane="model"]').hidden, false)

  // Saving primary model in Control Panel immediately syncs Mini DSH badge & InnerLife status
  const provider = panel.querySelector('[data-mfield="provider"]')
  provider.value = 'anthropic'
  provider.dispatchEvent(new window.Event('change'))
  panel.querySelector('[data-mfield="apiKey"]').value = 'sk-ant-unified'
  panel.querySelector('[data-mfield="model"]').value = 'claude-sonnet-4-5'
  panel.querySelector('[data-set-act="save-model"]').click()

  assert.equal(getPrefs(window).get('minidsh.config.v1').model, 'claude-sonnet-4-5')
  assert.match(mini.querySelector('[data-model-badge]').textContent, /claude-sonnet-4-5 · ANT/)
  assert.equal(widget.innerLife.getSnapshot().modelName, 'claude-sonnet-4-5')
  assert.equal(widget.innerLife.getSnapshot().hasApiKey, true)

  // InnerLife dedicated override lives in the same Control Panel -> Model tab
  const ilFollow = panel.querySelector('[data-il-follow]')
  assert.equal(ilFollow.checked, true)
  ilFollow.checked = false
  ilFollow.dispatchEvent(new window.Event('change'))
  assert.equal(panel.querySelector('[data-il-model-form]').hidden, false)
  panel.querySelector('[data-il-field="apiKey"]').value = 'sk-il-only'
  panel.querySelector('[data-il-field="model"]').value = 'deepseek-chat'
  panel.querySelector('[data-set-act="save-il-model"]').click()
  assert.equal(widget.innerLife.getSnapshot().followSidecar, false)
  assert.equal(widget.innerLife.getSnapshot().modelName, 'deepseek-chat')

  // Clicking Model/Proto in InnerLife focuses Control Panel -> Model tab
  panel.querySelector('[data-stab="general"]').click()
  ilWin.querySelector('[data-act="open-model-settings"]').click()
  assert.equal(panel.querySelector('[data-spane="model"]').hidden, false)
})

test('switching the control panel language keeps its open tab and unsaved model', t => {
  const { window } = new JSDOM('<body></body>', { url: 'https://example.test' })
  const widget = mountHello84(window, createHostBridge(window), '')
  t.after(() => {
    widget.destroy()
    window.close()
  })
  widget.openApp('settings')
  const panel = widget.shadow.querySelector('[data-app="settings"]')
  const tab = panel.querySelector('[data-stab="model"]')
  tab.click()
  const model = panel.querySelector('[data-mfield="model"]')
  model.value = 'unsubmitted-model'
  widget.applyLang('en')
  assert.equal(widget.shadow.querySelector('[data-mfield="model"]'), model)
  assert.equal(model.value, 'unsubmitted-model')
  assert.equal(tab.textContent, 'Model & API')
  assert.equal(panel.querySelector('[data-spane="model"]').hidden, false)
  assert.equal(panel.querySelector('[data-set-lang="en"]').classList.contains('is-active'), true)
  assert.match(panel.querySelector('[data-mfield="proxyUrl"]').placeholder, /direct/i)
})

test('the connection test reports success only for an actual assistant reply', async t => {
  const { window } = new JSDOM('<body></body>', { url: 'https://example.test' })
  const widget = mountHello84(window, createHostBridge(window), '')
  t.after(() => {
    widget.destroy()
    window.close()
  })
  widget.openApp('settings')
  const panel = widget.shadow.querySelector('[data-app="settings"]')
  panel.querySelector('[data-stab="model"]').click()
  const testButton = panel.querySelector('[data-set-act="test-model"]')
  const status = panel.querySelector('[data-test-status]')

  for (const invalid of [{}, { choices: [{ message: { role: 'assistant', content: ' ' } }] }]) {
    window.fetch = async () => Response.json(invalid)
    testButton.click()
    await new Promise(resolve => setImmediate(resolve))
    assert.match(status.textContent, /^ERR: /)
  }

  window.fetch = async () => Response.json({ choices: [{ message: { role: 'assistant', content: 'OK' } }] })
  testButton.click()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(status.textContent, '连接成功！ (OK)')

  // Reasoning models (e.g. deepseek-reasoner) may spend short max_tokens inside reasoning_content
  window.fetch = async () => Response.json({
    choices: [{ message: { role: 'assistant', content: '', reasoning_content: 'User asks to reply OK.' } }],
  })
  testButton.click()
  await new Promise(resolve => setImmediate(resolve))
  assert.match(status.textContent, /^连接成功！ \(reasoning:/)
})
