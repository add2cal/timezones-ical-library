const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const esbuild = require('esbuild');
const ICAL = require(process.argv[2]).default;

// UTC seconds adjacent to the retained and the omitted source transitions.
const fixtures = {
  'America/Havana': {
    '2025-11-02T04:59:59Z': -4, '2025-11-02T05:00:00Z': -5,
    '2026-03-08T04:59:59Z': -5, '2026-03-08T05:00:00Z': -4,
    '2026-11-01T04:59:59Z': -4, '2026-11-01T05:00:00Z': -4,
    '2026-12-01T12:00:00Z': -4,
    '2027-03-14T04:59:59Z': -4, '2027-03-14T05:00:00Z': -4,
    '2027-11-07T04:59:59Z': -4, '2027-11-07T05:00:00Z': -5,
    '2028-03-12T04:59:59Z': -5, '2028-03-12T05:00:00Z': -4,
    '2028-11-05T04:59:59Z': -4, '2028-11-05T05:00:00Z': -5,
  },
  'Asia/Jerusalem': {
    '2027-03-25T23:59:59Z': 2, '2027-03-26T00:00:00Z': 3,
    '2028-03-23T23:59:59Z': 2, '2028-03-24T00:00:00Z': 3,
    '2028-03-25T12:00:00Z': 3,
    '2028-03-31T00:00:00Z': 3,
    '2028-10-28T22:59:59Z': 3, '2028-10-28T23:00:00Z': 2,
    '2029-03-22T23:59:59Z': 2, '2029-03-23T00:00:00Z': 3,
  },
};
const aliases = { 'America/Havana': ['Cuba'], 'Asia/Jerusalem': ['Asia/Tel_Aviv', 'Israel'] };
const moduleObject = { exports: {} };
vm.runInNewContext(esbuild.buildSync({ entryPoints: ['src/bundled-offset.ts'], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text, { module: moduleObject, exports: moduleObject.exports });
const { bundled_model } = moduleObject.exports;
const unfolded = (text) => text.replace(/\r?\n[ \t]/g, '');
const normalize = (text) => text.replace(/^LAST-MODIFIED:[^\r\n]+/m, 'LAST-MODIFIED:');
const readBlock = (dir, zone) => fs.readFileSync(path.join(dir, zone + '.ics'), 'utf8');

function check(label, read) {
  let failures = 0;
  for (const [zone, dates] of Object.entries(fixtures)) {
    const block = read(zone);
    for (const alias of aliases[zone]) {
      if (read(alias) !== block) {
        console.log(`${label} ${alias}: does not match ${zone}`);
        failures++;
      }
    }
    // ICAL.js expands the observances to UTC transitions. Comparing these
    // instants avoids interpreting an ambiguous local wall clock at a fold.
    const tz = new ICAL.Timezone(new ICAL.Component(ICAL.parse(block)));
    tz.utcOffset(ICAL.Time.fromString('2029-12-31T00:00:00'));
    for (const [text, expected] of Object.entries(dates)) {
      const target = Date.parse(text);
      const transition = tz.changes.findLast(({ year, month, day, hour, minute, second }) => Date.UTC(year, month - 1, day, hour, minute, second) <= target);
      const actual = transition?.utcOffset / 3600;
      if (actual !== expected) {
        console.log(`${label} ${zone} ${text}: expected ${expected}, got ${actual}`);
        failures++;
      }
    }
  }
  console.log(`${label}: ${failures} failures / ${Object.values(fixtures).reduce((n, dates) => n + Object.keys(dates).length, 0) + 3} assertions`);
  return failures;
}

function report(dir) {
  const files = fs.readdirSync(dir, { recursive: true }).filter((file) => file.endsWith('.ics')).sort();
  const blocks = new Map(files.map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')]));
  let bytes = 0;
  let observances = 0;
  let maxObservances = 0;
  let maxBytes = 0;
  let maxLineBytes = 0;
  let foldedLines = 0;
  let oversizedLines = 0;
  let rdateFiles = 0;
  let untilFiles = 0;
  let bymonthdayFiles = 0;
  let modelFiles = 0;
  for (const text of blocks.values()) {
    const full = unfolded(text);
    const n = [...full.matchAll(/^BEGIN:(STANDARD|DAYLIGHT)/gm)].length;
    observances += n;
    maxObservances = Math.max(maxObservances, n);
    bytes += Buffer.byteLength(text);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(text));
    if (/^RDATE[;:]/m.test(full)) rdateFiles++;
    if (/;UNTIL=/.test(full)) untilFiles++;
    if (/;BYMONTHDAY=/.test(full)) bymonthdayFiles++;
    if (bundled_model(full.replace(/\r?\n/g, '<br>'))) modelFiles++;
    for (const line of text.split(/\r?\n/)) {
      const n = Buffer.byteLength(line);
      maxLineBytes = Math.max(maxLineBytes, n);
      if (/^[ \t]/.test(line)) foldedLines++;
      if (n > 75) oversizedLines++;
    }
  }
  console.log(dir, { files: files.length, bytes, observances, maxObservances, maxBytes, maxLineBytes, foldedLines, oversizedLines, rdateFiles, untilFiles, bymonthdayFiles, modelFiles });
  for (const zone of Object.keys(fixtures)) {
    const block = readBlock(dir, zone);
    console.log(zone, Buffer.byteLength(block), block.split(/\r?\n/).filter((line) => /^(?:RRULE|RDATE)/.test(line)).length, 'recurrence lines');
    console.log(unfolded(block).split(/\r?\n/).filter((line) => /^RRULE/.test(line) && /BYMONTH=(?:3|11)(?:;|$)/.test(line)).join('\n'));
  }
  return { blocks, files: files.length, bytes, observances, maxObservances, maxBytes, maxLineBytes, foldedLines, oversizedLines, rdateFiles, untilFiles, bymonthdayFiles, modelFiles };
}

const actions = (key, value) => fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
const summarize = (r) => `${r.files} zones, ${r.bytes} B, ${r.observances} obs max ${r.maxObservances}, max file ${r.maxBytes} B, max line ${r.maxLineBytes} B, ${r.foldedLines} folds, ${r.oversizedLines} over 75 B, ${r.modelFiles} modelable`;

if (process.argv[3] === 'baseline') {
  const { tzlib_get_ical_block } = require('..');
  const failures = check('committed static ICS', (zone) => readBlock('demo/public/api', zone)) + check('built npm CJS', (zone) => tzlib_get_ical_block(zone)[0]);
  process.exitCode = failures ? 1 : 0;
} else if (process.argv[3]) {
  const [mode, dir] = process.argv.slice(3);
  const { tzlib_get_ical_block } = require('..');
  const stat = fs.statSync('src/db/zonesdb.json');
  const gzip = zlib.gzipSync(fs.readFileSync('dist/cjs/index.js')).length;
  const coverage = require('../src/db/offset-coverage.json');
  const staticFailures = check(mode + ' static', (zone) => readBlock(dir, zone));
  const npmFailures = check(mode + ' built npm CJS', (zone) => tzlib_get_ical_block(zone)[0]);
  const previous = require('../baseline-coverage.json');
  const zoneRanges = ({ ranges }) => new Map(ranges.flatMap(([start, end, names]) => names.split('|').map((name) => [name, `${start}/${end}`])));
  const old = zoneRanges(previous);
  const now = zoneRanges(coverage);
  const lost = [...old].filter(([name]) => !now.has(name)).length;
  const changed = [...old].filter(([name, range]) => now.has(name) && now.get(name) !== range).length;
  actions(mode + '_bundle', `db ${stat.size} B, CJS gzip ${gzip} B, certified ${now.size}, lost ${lost}, changed ${changed}, mismatches static ${staticFailures} npm ${npmFailures}`);
} else {
  const defaults = report('default-output');
  const pure = report('pure-output');
  const changed = [...defaults.blocks].filter(([name, text]) => normalize(text) !== normalize(pure.blocks.get(name) || '')).length;
  actions('default_static', summarize(defaults));
  actions('pure_static', summarize(pure));
  actions('diff', `${changed} changed, pure RDATE ${pure.rdateFiles}, UNTIL ${pure.untilFiles}, BYMONTHDAY ${pure.bymonthdayFiles}`);
}
