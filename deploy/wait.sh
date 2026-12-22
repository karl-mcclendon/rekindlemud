#!/usr/bin/env bash
set -euo pipefail
run=${1##*/}
job=${2:?Expected job name}
[[ "$run" =~ ^[0-9]+$ ]]
failures=0
while true; do
  if state=$(gh run view "$run" --json status --jq .status 2>&1); then
    failures=0
    [[ "$state" != completed ]] || break
  else
    failures=$((failures + 1))
    if (( failures >= 5 )); then
      echo "$state" >&2
      exit 1
    fi
  fi
  sleep 5
done
result=$(gh run view "$run" --json jobs --jq ".jobs[] | select(.name==\"$job\") | .conclusion")
echo "$job finished with ${result:-no result}"
[[ "$result" == success ]]
