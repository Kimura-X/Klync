// Test-only independent reader for the Mac v1 archive. No user files are accepted.
// Use built-in APIs so the same test can run on Windows, macOS and Linux.
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const samples = require('./mac-v1.3.2.json');
const magic = Buffer.from('KLYNCB1\n');

function derive(header, password) {
  return crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), header.subarray(8), 600000, 32, 'sha256');
}

function open(bytes, password) {
  assert.ok(bytes.length > 52 && bytes.length <= 128 * 1024 * 1024);
  assert.deepEqual(bytes.subarray(0, 8), magic);
  const header = bytes.subarray(0, 24);
  const decipher = crypto.createDecipheriv('aes-256-gcm', derive(header, password), bytes.subarray(24, 36));
  decipher.setAAD(header);
  decipher.setAuthTag(bytes.subarray(-16));
  // Only return data after the authentication tag has been verified.
  return Buffer.concat([decipher.update(bytes.subarray(36, -16)), decipher.final()]);
}

function seal(plain, password) {
  const header = Buffer.concat([magic, crypto.randomBytes(16)]);
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', derive(header, password), nonce);
  cipher.setAAD(header);
  return Buffer.concat([header, nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

function check() {
  const password = samples.testPassword;
  const reversed = {};
  for (const scope of ['standard', 'connections']) {
    const original = Buffer.from(samples[scope], 'base64');
    const raw = open(original, password);
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    assert.equal(data.format, 'Klync');
    assert.equal(data.version, 1);
    assert.equal(data.connections, scope === 'connections');
    assert.equal(data.workspace.watch[1].name, '上证指数');
    assert.equal(data.workspace.watchGroups[0].name, '中文分组');
    assert.equal(data.workspace.appearance.privacyMode, true);
    assert.equal(data.workspace.positions['binance:ETH/USDT'].qty, 2);
    assert.equal(data.workspace.drawings['binance:ETH/USDT'].length, 1);
    assert.equal(data.workspace.alerts.length, 1);
    assert.equal(data.configs['scripts.json'].items[0].id, 'example');
    assert.equal(data.ledger.trades.length, 1);
    assert.deepEqual(data.ledger.orders.map(row => row[9]).sort(), ['filled', 'open']);
    assert.equal(data.reports['示例/样例.md'], '期末示例\n第二行\n');
    if (data.connections) {
      assert.equal(data.configs['ai-config.json'].apiKey, 'EXAMPLE-ONLY-NO-CREDENTIAL');
    } else {
      assert.ok(!Object.hasOwn(data.configs, 'ai-config.json'));
      assert.ok(!raw.includes('EXAMPLE-ONLY-NO-CREDENTIAL'));
    }
    const changed = Buffer.from(original);
    changed[36] ^= 1;
    assert.throws(() => open(changed, password));
    assert.throws(() => open(original, password + '-wrong'));
    // Re-encrypt the original bytes to preserve the exact JSON numeric representation.
    const encoded = seal(raw, password);
    assert.notDeepEqual(encoded, original);
    assert.deepEqual(open(encoded, password), raw);
    reversed[scope] = encoded.toString('base64');
  }
  return reversed;
}

if (require.main === module) {
  const result = check();
  if (process.argv.includes('--emit-synthetic')) process.stdout.write(JSON.stringify(result));
  else console.log('PASS Mac v1.3.2 samples, both scopes, UTF-8, paper ledger, wrong password, tampering and round trip');
}
