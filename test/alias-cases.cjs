// Expected public contract for signed UTC aliases.
const fixedAliases = [];
for (let hour = -12; hour <= 14; hour++) {
  if (hour === 0) continue;
  const sign = hour > 0 ? '+' : '-';
  const magnitude = Math.abs(hour);
  const alias = `UTC${sign}${magnitude}`;
  const target = `Etc/GMT${hour > 0 ? '-' : '+'}${magnitude}`;
  fixedAliases.push([alias, target, `${sign}${String(magnitude).padStart(2, '0')}00`]);
}
fixedAliases.push(['UTC+0', 'Etc/GMT', '+0000'], ['UTC-0', 'Etc/GMT', '+0000'], ['UTC+5:30', 'GMT+0530', '+0530'], ['GMT+0545', 'GMT+0545', '+0545'], ['UTC+05:45', 'GMT+0545', '+0545'], ['UTC+5:45', 'GMT+0545', '+0545']);

const rejectedAliases = ['UTC-13', 'UTC-14'];

module.exports = { fixedAliases, rejectedAliases };
