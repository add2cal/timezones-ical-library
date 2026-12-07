// Compare exact constant-offset partitions, including all source and bundle
// transition instants. No Intl comparison or calendar-date sampling is used.
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const esbuild = require('esbuild');
const [sourcePath, archiveDirectory, version, outputPath] = process.argv.slice(2);
const partitions = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
if (!/^[0-9]{4}[a-z0-9]{0,2}$/.test(version) || partitions.version !== version || fs.readFileSync(archiveDirectory + '/version', 'utf8').trim() !== version) {
  throw new Error('Source release does not match selected IANA version');
}
const source = partitions.zones;
const db = require('../src/db/zonesdb.json');
const moduleObject = { exports: {} };
vm.runInNewContext(esbuild.buildSync({ entryPoints: ['src/bundled-offset.ts'], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text, { module: moduleObject, exports: moduleObject.exports });
const { bundled_model } = moduleObject.exports;
const expand = (text) => {
  for (const [short, full] of Object.entries({ '<n>': '<br>', '<bs>': 'BEGIN:STANDARD', '<es>': 'END:STANDARD', '<bd>': 'BEGIN:DAYLIGHT', '<ed>': 'END:DAYLIGHT', '<of>': 'TZOFFSETFROM:', '<ot>': 'TZOFFSETTO:', '<s>': 'DTSTART:', '<r>': 'RRULE:', '<tz>': 'TZNAME:' })) text = text.replaceAll(short, full);
  return text;
};
const contents = db.details.map(expand);
const models = contents.map((content) => bundled_model(content));
const start = Date.UTC(1800, 0, 1);
const end = Date.UTC(2101, 0, 1);
const day = 86400000;
// Include the two-day UTC guard needed to certify local dates starting in 2020.
const correctionStart = Date.UTC(2020, 0, 1) - 2 * day;
const correctionGroups = new Map();
const groups = new Map();
const unresolved = [];
let certified = 0;
function walk(node, prefix = '') {
  for (const [key, entry] of Object.entries(node)) {
    const name = prefix + key;
    if (!Array.isArray(entry)) {
      walk(entry, name + '/');
      continue;
    }
    const model = models[entry[1]];
    const points = source[name];
    if (points?.some(([, offset]) => Math.abs(offset) >= day)) throw new Error('Source offset exceeds certification margin: ' + name);
    if (!model || !points || points[0][0] !== start) {
      unresolved.push(name);
      continue;
    }
    const bundleEvents = model.transitions(1798, 2101).filter(([when]) => when >= start && when < end);
    const boundaries = [...new Set([start, correctionStart, end, ...points.map(([when]) => when), ...bundleEvents.map(([when]) => when)])].sort((a, b) => a - b);
    const intervals = [];
    let sourceIndex = 0;
    for (let i = boundaries.indexOf(correctionStart); i < boundaries.length - 1; i++) {
      const when = boundaries[i];
      while (sourceIndex + 1 < points.length && points[sourceIndex + 1][0] <= when) sourceIndex++;
      const offset = points[sourceIndex][1];
      if (model.at(when) === offset) continue;
      const previous = intervals.at(-1);
      if (previous && previous[1] === when && previous[2] === offset) previous[1] = boundaries[i + 1];
      else intervals.push([when, boundaries[i + 1], offset]);
    }
    let corrected = model;
    if (intervals.length) {
      const key = JSON.stringify(intervals);
      if (!correctionGroups.has(key)) correctionGroups.set(key, []);
      correctionGroups.get(key).push(name);
      corrected = bundled_model(contents[entry[1]], intervals);
    }

    // Every correction endpoint is already in this union. Verify the actual
    // runtime evaluator on every constant-offset partition before certifying.
    let lastMismatchEnd = start;
    sourceIndex = 0;
    for (let i = 0; i < boundaries.length - 1; i++) {
      const when = boundaries[i];
      while (sourceIndex + 1 < points.length && points[sourceIndex + 1][0] <= when) sourceIndex++;
      if (corrected.at(when) !== points[sourceIndex][1]) {
        if (when >= correctionStart) throw new Error('Source offset correction failed for ' + name + ' at ' + new Date(when).toISOString());
        lastMismatchEnd = boundaries[i + 1];
      }
    }
    // Certify only a continuous matching tail. Two days on either side keep
    // wall-time candidates (including gaps/folds and date-line jumps) inside it.
    const lower = Math.ceil((lastMismatchEnd + 2 * day) / day) * day;
    const upper = end - 2 * day;
    if (lower >= upper) {
      unresolved.push(name);
      continue;
    }
    const keyRange = new Date(lower).toISOString().slice(0, 10) + '/' + new Date(upper).toISOString().slice(0, 10);
    if (!groups.has(keyRange)) groups.set(keyRange, []);
    groups.get(keyRange).push(name);
    certified++;
  }
}
walk(db.db);
const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const corrections = Object.fromEntries([...correctionGroups].map(([intervals, names]) => [names.sort().join('|'), JSON.parse(intervals)]));
const data = {
  tzdataVersion: version,
  source: `https://data.iana.org/time-zones/releases/tzdata${version}.tar.gz`,
  sourceSha256: digest(archiveDirectory + `/tzdata${version}.tar.gz`),
  code: `https://data.iana.org/time-zones/releases/tzcode${version}.tar.gz`,
  codeSha256: digest(archiveDirectory + `/tzcode${version}.tar.gz`),
  configuration: `zic ${version}; PACKRATDATA=backzone; PACKRATLIST=; UTC exact-transition partition comparison 1800-01-01/2101-01-01; two-day wall-time margins`,
  databaseSha256: digest('src/db/zonesdb.json'),
  evaluatorSha256: digest('src/bundled-offset.ts'),
  correctionsSha256: crypto.createHash('sha256').update(JSON.stringify(corrections)).digest('hex'),
  corrections,
  ranges: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([range, names]) => [...range.split('/'), names.sort().join('|')]),
  uncertified: unresolved.sort(),
};
fs.writeFileSync(outputPath, JSON.stringify(data, null, 2) + '\n');
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Source-certified offset coverage\n\n```json\n' + JSON.stringify(data, null, 2) + '\n```\n');
if (process.env.GITHUB_ACTIONS) {
  const text = JSON.stringify(data);
  for (let i = 0; i < text.length; i += 3000) console.log(`::notice title=Coverage metadata part ${i / 3000 + 1}::` + text.slice(i, i + 3000));
}
console.log(JSON.stringify({ certified, uncertified: unresolved.length, ranges: groups.size, bytes: fs.statSync(outputPath).size }));
