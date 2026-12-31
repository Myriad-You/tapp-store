const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const page = read('page.css');
const widget = read('widget.css');

test('light is the default palette and dark is an explicit override', () => {
  for (const css of [page, widget]) {
    assert.match(css, /:root\{color-scheme:light/);
    assert.match(css, /body\.dark,html\.dark,\.dark\{color-scheme:dark/);
  }
  assert.doesNotMatch(page, /:root\{color-scheme:dark/);
  assert.doesNotMatch(widget, /:root\{color-scheme:dark/);
});

test('panels set their own foreground so a host body.light rule cannot win', () => {
  assert.match(page, /\.shell\{[^}]*color:var\(--text\)/);
  assert.match(page, /\.manual-copy-card\{[^}]*color:var\(--text\)/);
  assert.match(widget, /\.mc-widget\{[^}]*color:var\(--text\)/);
});

test('interactive accent follows the wallpaper primary with a fallback', () => {
  for (const css of [page, widget]) {
    assert.match(css, /--mc-accent:var\(--tapp-primary,#[0-9a-f]{6}\)/i);
  }
  assert.match(page, /\.tabs button\.active,\.primary\{[^}]*var\(--mc-accent\)/);
  assert.match(page, /button:focus-visible[^{]*\{[^}]*var\(--mc-accent\)/);
  assert.match(page, /\.player-platforms button\.active\{[^}]*var\(--mc-accent\)/);
  assert.match(widget, /\.widget-controls button\{[^}]*var\(--mc-accent\)/);
});

test('selected states keep readable text instead of accent-on-white text', () => {
  assert.match(page, /\.tabs button\.active,\.primary\{[^}]*color:var\(--text\)/);
  assert.match(page, /\.player-platforms button\.active\{[^}]*color:var\(--text\)/);
  assert.match(widget, /\.widget-controls button\{[^}]*color:var\(--text\)/);
});

test('widget fills its container and respects the host font scale', () => {
  assert.match(widget, /\.mc-widget\{[^}]*height:100%/);
  assert.doesNotMatch(widget, /height:100vh/);
  assert.match(widget, /var\(--tapp-font-scale,1\)/);
});

test('backgrounds use theme tokens instead of a hard-coded dark sky', () => {
  assert.match(page, /html,body\{[^}]*background:var\(--sky/);
  assert.match(widget, /html,body\{[^}]*background:var\(--sky/);
  assert.doesNotMatch(page, /background:#101e2d!important/);
  assert.doesNotMatch(widget, /background:#101e2d!important/);
});
