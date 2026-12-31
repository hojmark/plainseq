#!/usr/bin/env bash
# Prints the beta after the highest one tagged, 1.0.0-beta.3 to 1.0.0-beta.4. One-off versions such as
# 1.0.0-test.1 do not count.
set -euo pipefail

# Version sorting puts beta.10 above beta.9.
tags=$(git tag --list 'v[0-9]*' --sort=-v:refname)
last=$(grep -E '^v[0-9]+\.[0-9]+\.[0-9]+-beta\.[0-9]+$' <<< "$tags" | sed -n 1p || true)

if [[ -z "$last" ]]; then
  echo "1.0.0-beta.1"
  exit
fi

version=${last#v}
echo "${version%.*}.$((${version##*.} + 1))"
