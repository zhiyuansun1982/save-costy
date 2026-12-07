#!/bin/zsh

cd "$(dirname "$0")" || exit 1

if ! curl -sS -o /dev/null "http://127.0.0.1:4173/"; then
  nohup npm run dev >/tmp/local-ledger-server.log 2>&1 &
  sleep 1
fi

open -a "Google Chrome" "http://127.0.0.1:4173/"
