#!/bin/bash
# run-showdown.sh — detached 4-arm sb40 Claude Code showdown.
# Legs run in order inside `bench profile run model-round`; each leg gets a GPU
# hard-reset + warmup gate before its first instance (bench/profiles.py::_warmup).
# Terminal states are marked in logs/ so the watchdog and the operator can tell
# DONE / FAIL without parsing logs. One telegram message per terminal state.
set -u
cd /home/rapha/harnessbench || exit 1
mkdir -p logs
LOG="logs/showdown-$(date -u +%Y%m%d).log"
MARK="logs/showdown.state"
rm -f "$MARK".done "$MARK".fail "$MARK".reported logs/.stalled
echo $$ > logs/showdown.pid

notify() {
  local tok
  tok=$(cat /home/rapha/monitoring/.kuma_tg_token 2>/dev/null) || true
  [ -n "$tok" ] || return 0
  curl -s -m 10 "https://api.telegram.org/bot${tok}/sendMessage" \
    --data-urlencode "chat_id=7067765618" \
    --data-urlencode "text=showdown: $1" >/dev/null 2>&1 || true
}

echo "=== SHOWDOWN_START $(date -u +%FT%TZ) pid=$$ ===" >> "$LOG"
notify "started (4 arms x sb40, claude-code, effort=high)"

HB_EVAL_PYTHON=/home/rapha/agentswe/.venv/bin/python \
HB_RUNTIME_DIR=/home/rapha/hb \
HB_TIMEOUT=2700 \
HB_MODEL_ARGS="llama-swap managed load/unload; per-leg serving flags in /opt/llama-swap-config/config.yaml; effort pinned high (strata_qwen4: --effort high; 27b-high: template kwargs high; qwen4 llama: template default high; iq3s: native xhigh)" \
  python3 -m bench profile run model-round >> "$LOG" 2>&1
rc=$?

if [ "$rc" -eq 0 ]; then
  touch "$MARK".done
else
  touch "$MARK".fail
fi
rm -f logs/showdown.pid
if [ "$rc" -eq 0 ]; then
  notify "DONE rc=0 — records in runs/, publish next"
else
  notify "FAIL rc=$rc — see $LOG"
fi
echo "=== SHOWDOWN_END rc=$rc $(date -u +%FT%TZ) ===" >> "$LOG"
exit "$rc"