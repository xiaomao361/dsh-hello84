import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { createHostBridge } from '../src/host-bridge.js'
import { mountHello84 } from '../src/desktop.js'
import { getPrefs } from '../src/prefs.js'

test('open model forms reflect saves from either window, including connection changes', t => {
  const { window } = new JSDOM('<body></body>', { url: 'https://example.test' })
  const widget = mountHello84(window, createHostBridge(window), '')
  t.after(() => {
    widget.destroy()
    window.close()
  })
  widget.setExpanded(true)
  widget.openApp('settings')
  const mini = widget.shadow.querySelector('[data-app="mini-dsh"]')
  const panel = widget.shadow.querySelector('[data-app="settings"]')
  panel.querySelector('[data-stab="model"]').click()
  mini.querySelector('[data-tab="sidecar"]').click()
  mini.querySelector('[data-act="toggle-cfg"]').click()

  const miniModel = mini.querySelector('[data-field="model"]')
  const panelModel = panel.querySelector('[data-mfield="model"]')
  const panelKey = panel.querySelector('[data-mfield="apiKey"]')
  panelKey.value = 'unsaved-test-value'
  miniModel.value = 'first-model'
  mini.querySelector('[data-act="save-cfg"]').click()
  assert.equal(panelModel.value, 'first-model')
  assert.equal(panelKey.value, 'unsaved-test-value')

  mini.querySelector('[data-act="toggle-cfg"]').click()
  const provider = panel.querySelector('[data-mfield="provider"]')
  provider.value = 'anthropic'
  provider.dispatchEvent(new window.Event('change'))
  panelKey.value = 'new-test-value'
  panel.querySelector('[data-set-act="save-model"]').click()
  assert.equal(mini.querySelector('[data-field="provider"]').value, 'anthropic')
  assert.equal(mini.querySelector('[data-field="protocol"]').value, 'anthropic')
  assert.equal(mini.querySelector('[data-field="apiKey"]').value, 'new-test-value')
  assert.equal(mini.querySelector('[data-field="baseUrl"]').value, panel.querySelector('[data-mfield="baseUrl"]').value)
  assert.equal(miniModel.value, panelModel.value)

  miniModel.value = 'second-model'
  mini.querySelector('[data-act="save-cfg"]').click()
  panel.querySelector('[data-set-act="save-model"]').click()
  assert.equal(getPrefs(window).get('minidsh.config.v1').model, 'second-model')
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
})
