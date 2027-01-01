#!/bin/sh
# Puts the website together in build/site: the front page, and the web version under app/
set -e; cd "$(dirname "$0")/.."; o=build/site; rm -rf $o; mkdir -p $o/app; cp site/* docs/*.png web/icon.svg $o/; cp -R web/fonts $o/; cp -R web/*.html web/*.css web/*.js web/*.svg web/*.png web/*.webmanifest web/thistle web/fonts web/starters web/moods web/themes $o/app/
csp="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; media-src 'self' data: blob: https:; connect-src 'self' ws: wss: blob: https://api.open-meteo.com https://geocoding-api.open-meteo.com https://api.github.com https://public.api.bsky.app https://cloudflare-dns.com; manifest-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'"
python3 - "$o/app" "$csp" "$(cat VERSION)" <<'P'
import sys; d, csp, v = sys.argv[1:]; p = d + '/index.html'; s = open(p).read(); s = s.replace('name="edx-core" content="maybe"', 'name="edx-core" content="no"').replace('<meta charset="utf-8">', f'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="{csp}"><meta name="referrer" content="no-referrer">'); open(p, 'w').write(s); p = d + '/sw.js'; s = open(p).read().replace('VERSION', v); open(p, 'w').write(s)
P
echo $o
