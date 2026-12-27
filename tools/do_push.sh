cd /downloads/alfihrist
TOKEN_FILE=/home/sandbox/.vault/github-token-mazazeek-deploy-953122/password
if [ ! -f "$TOKEN_FILE" ]; then
  echo "NO_TOKEN_FILE: اطلب نسخة جديدة بـ tools vault write-file --name \"GitHub token (mazazeek deploy)\" --key password"
  echo "PUSH_EXIT=99"
  exit 99
fi
TOKEN="$(cat "$TOKEN_FILE")"
GIT_TERMINAL_PROMPT=0 GIT_HTTP_LOW_SPEED_LIMIT=0 git push "https://x-access-token:$TOKEN@github.com/osamafwz/alfihrist.git" main
echo "PUSH_EXIT=$?"
rm -f "$TOKEN_FILE"
