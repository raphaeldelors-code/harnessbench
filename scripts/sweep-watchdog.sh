#!/bin/bash
# sweep-watchdog.sh — terminal-state + stall alerts for the showdown sweep.
# Installed in rapha's crontab (*/5). Idempotent: every alert fires once per
# state; after a terminal marker is reported the watchdog stays silent until
# the operator clears logs/showdown.state.reported.
cd /home/rapha/harnessbench/logs 2>/dev/null || exit 0
MARK=showdown.state
[ -f "$MARK".reported ] && exit 0
# Not launched yet (no orchestrator log at all) -> stay silent.
if [ ! -f "$MARK".done ] && [ ! -f "$MARK".fail ] && ! ls showdown-*.log >/dev/null 2>&1; then
  exit 0
fi
tok=$(cat /home/rapha/monitoring/.kuma_tg_token 2>/dev/null) || exit 0

notify() {
  curl -s -m 10 "https://api.telegram.org/bot${tok}/sendMessage" \
    --data-urlencode "chat_id=7067765618" \
    --data-urlencode "text=showdown-watch: $1" >/dev/null 2>&1 || true
}

ts=$(date -u +%s)
if [ -f "$MARK".done ] || [ -f "$MARK".fail ]; then
  notify "terminal marker seen — check runs/ + logs/$(ls -t showdown-*.log 2>/dev/null | head -1)"
  touch "$MARK".reported
  exit 0
fi

if [ -f showdown.pid ] && kill -0 "$(cat showdown.pid)" 2>/dev/null; then
  newest=$(ls -t showdown-*.log 2>/dev/null | head -1)
  if [ -n "$newest" ]; then
    age=$(( ts - $(stat -c %Y "$newest") ))
    if [ "$age" -gt 5400 ] && [ ! -f .stalled ]; then
      notify "log idle ${age}s (pid alive) — possible stall, check $newest"
      touch .stalled
    elif [ "$age" -le 5400 ] && [ -f .stalled ]; then
      rm -f .stalled
    fi
  fi
  exit 0
fi

notify "orchestrator gone with no terminal marker — check logs/showdown-*.log"
touch "$MARK".reported
exit 0