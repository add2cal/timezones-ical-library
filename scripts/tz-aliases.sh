#!/bin/sh
# Add artificial aliases to vzic output, or materialize fractional Pages files.
set -eu
cd "$1"

link() {
  test -f "$2.ics"
  ln -s "$2.ics" "$1.ics"
}

if [ "${2:-}" != pages ]; then
  for pair in PT:PST8PDT MT:MST7MDT CT:CST6CDT ET:EST5EDT; do
    # Keep the existing policy if vzic already supplies the abbreviation.
    alias_name=${pair%%:*}
    target=${pair#*:}
    if [ -f "$target.ics" ] && [ ! -e "$alias_name.ics" ]; then
      link "$alias_name" "$target"
    fi
  done
  link IST Asia/Kolkata
  link NPT Asia/Kathmandu
  link IDT Asia/Jerusalem
  link UTC+0 Etc/GMT
  link UTC-0 Etc/GMT
  # POSIX Etc/GMT names use the opposite sign from UTC offsets.
  hour=1
  while [ "$hour" -le 14 ]; do
    link "UTC+$hour" "Etc/GMT-$hour"
    if [ "$hour" -le 12 ]; then link "UTC-$hour" "Etc/GMT+$hour"; fi
    hour=$((hour + 1))
  done

  # IANA has no fixed Etc/GMT zones for these fractional offsets.
  for offset in +0530 +0545; do
    zone="GMT$offset"
    printf '%s\r\n' BEGIN:VTIMEZONE "TZID:$zone" "X-LIC-LOCATION:$zone" LAST-MODIFIED:19700101T000000Z \
      BEGIN:STANDARD "TZNAME:$offset" "TZOFFSETFROM:$offset" "TZOFFSETTO:$offset" \
      DTSTART:19700101T000000 END:STANDARD END:VTIMEZONE > "$zone.ics"
  done
fi

# Only generated output and the Pages artifact may contain colons in filenames.
cp GMT+0530.ics UTC+5:30.ics
cp GMT+0545.ics UTC+05:45.ics
cp GMT+0545.ics UTC+5:45.ics