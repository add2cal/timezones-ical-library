const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tzlib_get_ical_block, tzlib_get_timezones } = require('../dist/cjs/index.js');
const { fixedAliases, rejectedAliases } = require('./alias-cases.cjs');
const catalog = require('../demo/dist/api/zones.json');

assert.deepEqual([...catalog].sort(), tzlib_get_timezones().slice().sort(), 'static and JS catalogs list the same names');
for (const zone of rejectedAliases) {
  assert.ok(!catalog.includes(zone), `static catalog excludes ${zone}`);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed test fixtures
  assert.ok(!fs.existsSync(`demo/dist/api/${zone}.ics`), `no static ICS for ${zone}`);
}
for (const [zone, target, offset] of [...fixedAliases, ['GMT+0530', 'GMT+0530', '+0530'], ['UTC', 'Etc/UTC', '+0000'], ['IST', 'Asia/Kolkata', '+0530'], ['Asia/Kolkata', 'Asia/Kolkata', '+0530'], ['NPT', 'Asia/Kathmandu', '+0545']]) {
  assert.ok(catalog.includes(zone), `static catalog lists ${zone}`);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed test fixtures
  const ics = fs.readFileSync(`demo/dist/api/${zone}.ics`, 'utf8').trimEnd().replace(/\r?\n/g, '\r\n');
  assert.equal(ics, tzlib_get_ical_block(zone)[0], `${zone} API and JS blocks match`);
  assert.ok(ics.includes(`\r\nTZID:${target}\r\n`));
  assert.ok(ics.includes(`\r\nTZOFFSETFROM:${offset}\r\nTZOFFSETTO:${offset}\r\n`));
}
console.log('Static API and library catalogs and fixed-offset VTIMEZONE blocks agree');
