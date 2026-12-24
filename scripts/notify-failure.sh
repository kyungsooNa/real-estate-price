#!/usr/bin/env bash
# 수집 실패를 이슈로 알린다. 열린 이슈가 있으면 댓글만 달아 이슈가 매일 쌓이지 않게 한다.
set -euo pipefail

title="실거래가 수집 실패"
body="수집이 실패했습니다. 실패한 달은 이전 데이터가 그대로 남아 있습니다. 로그: ${RUN_URL}"

number=$(gh issue list --state open --limit 200 --json number,title \
  --jq "map(select(.title == \"${title}\")) | .[0].number // empty")

if [[ -n "$number" ]]; then
  gh issue comment "$number" --body "$body"
else
  gh issue create --title "$title" --body "$body"
fi
