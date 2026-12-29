#!/bin/sh
# Gives every script and style sheet of the site a new address, so that browsers
# do not mix the new pages with old files they have saved.
# Run it before publishing any change in docs/*.js or docs/*.css.
set -e
cd "$(dirname "$0")/../docs"
version=$(date -u +%Y%m%d%H%M)
sed -i -E "s/\"([a-z-]+\.(js|css))(\?v=[0-9]+)?\"/\"\1?v=$version\"/g" \
  index.html bateria.html termo.html placas.html \
  app.js heater.js home.js worker.js heater-worker.js home-worker.js
