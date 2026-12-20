#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./manifest.json').version")"

# 语法校验所有根目录 JS 文件
for f in background.js default-config.js content.js translator.js popup.js options.js; do
  if [ -f "$f" ]; then
    node --check "$f"
  fi
done

# 校验 JSON 文件
node -e "
const fs = require('fs');
const files = [
  'manifest.json',
  '_locales/en/messages.json',
  '_locales/zh_CN/messages.json',
  '_locales/ja/messages.json',
];
for (const f of files) {
  JSON.parse(fs.readFileSync(f, 'utf8'));
}
console.log('JSON & JS validation passed.');
"

rm -rf dist
mkdir -p dist
OUT="dist/mini-translate-${VERSION}.zip"

zip -r -q "$OUT" \
  manifest.json \
  _locales \
  icons \
  background.js \
  default-config.js \
  content.js \
  translator.js \
  popup.html \
  popup.js \
  options.html \
  options.js

echo "Built: $OUT"
if unzip -p "$OUT" | grep -qE "(sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{20,}|\"apiKey\": *\"[^\"]+\")"; then
  echo "ERROR: possible API key in package"
  rm -f "$OUT"
  exit 1
fi
echo "Secret scan passed."
unzip -l "$OUT"
