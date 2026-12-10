#!/usr/bin/env bash
# 매달 태그 에이전트의 Claude 로그인 — 서버에서 한 번 실행한다. 로그인은 1년 간다 (docs/MonthlyTags.md).
set -euo pipefail
umask 077

dir="$HOME/.config/porr"
claude=$(command -v claude || echo "$HOME/.local/bin/claude")
[ -x "$claude" ] || { echo "claude 명령이 없습니다. docs/MonthlyTags.md의 '설치'를 먼저 해 주세요."; exit 1; }
mkdir -p "$dir/claude"
export CLAUDE_CONFIG_DIR="$dir/claude" DISABLE_AUTOUPDATER=1

echo "[1/3] 곧 나오는 주소를 브라우저에서 열어 승인하고, 코드가 나오면 여기에 붙여넣으세요."
"$claude" setup-token

echo
echo "[2/3] 방금 나온 토큰(sk-ant-oat로 시작하는 긴 글자)을 붙여넣고 Enter를 두 번 누르세요."
echo "      (입력한 글자는 화면에 보이지 않습니다.)"
token=""
while IFS= read -rs line && [ -n "$line" ]; do token+="$line"; done  # 토큰이 여러 줄로 복사돼도 이어 붙인다
token=$(printf '%s' "$token" | tr -d '[:space:]' | grep -oE 'sk-ant-oat[A-Za-z0-9_-]+' || true)
if [ -z "$token" ]; then
  echo "토큰이 아닙니다. 아무것도 저장하지 않았으니 다시 실행해 주세요."
  exit 1
fi

echo "[3/3] 확인하는 중..."
if ! CLAUDE_CODE_OAUTH_TOKEN="$token" "$claude" -p --restricted --strict-mcp-config --tools "" \
    --no-session-persistence "OK라고만 답해 주세요."; then
  echo "이 토큰으로는 로그인되지 않습니다. 아무것도 저장하지 않았으니 다시 실행해 주세요."
  exit 1
fi
printf 'CLAUDE_CODE_OAUTH_TOKEN=%s\n' "$token" > "$dir/claude.env"
echo "로그인됐습니다. 매달 1일 태그 에이전트가 이 로그인을 씁니다."
