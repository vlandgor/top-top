#!/usr/bin/env bash
# SHIP — check, commit, push this branch and wait until Top Top Dev has it. One line per step.
#   npm run ship "What changed, for the player"
# Never commits to main: merging is Vlad's call.
cd "$(dirname "$0")/.." || exit 1
branch=$(git branch --show-current)
[ -z "$1" ] && { echo 'usage: npm run ship "message"'; exit 1; }
[ "$branch" = main ] && { echo "On main: make a branch first (git checkout -b name)"; exit 1; }
bash tools/check.sh || exit 1
git add -A
if ! git diff --cached --quiet; then
  git -c user.name="${GIT_NAME:-Claude}" -c user.email="${GIT_EMAIL:-noreply@anthropic.com}" commit -q -m "$1" || exit 1
fi
git -c push.negotiate=true push -q -u origin "$branch" 2>&1 | grep -E "rejected|error|fatal" && { echo "PUSH FAILED"; exit 1; }
sha=$(git rev-parse HEAD)
[ "$(git ls-remote origin "refs/heads/$branch" | cut -f1)" = "$sha" ] || { echo "PUSH FAILED: the branch on GitHub is not at ${sha:0:7}"; exit 1; }
echo "Pushed ${sha:0:7} to $branch"
for _ in $(seq 1 60); do
  run=$(gh run list -R vlandgor/top-top --workflow dev-web.yml --commit "$sha" -L 1 --json databaseId,status,conclusion --jq '.[0] | "\(.databaseId) \(.status) \(.conclusion)"' 2>/dev/null)
  read -r id status result <<< "$run"
  if [ "$status" = completed ]; then
    [ "$result" = success ] && { echo "Live in Top Top Dev: ${sha:0:7}"; exit 0; }
    echo "DEPLOY $result"; gh run view "$id" -R vlandgor/top-top --log-failed 2>/dev/null | cut -f3- | grep -iE "error|fail|✗|×" | head -20; exit 1
  fi
  [ -z "$id" ] && [ $((++none)) -ge 6 ] && { echo "No deploy started. Expected if only docs, skills or the Lab changed; otherwise check GitHub Actions"; exit 0; }
  sleep 10
done
echo "Still deploying after 10 minutes: gh run list -R vlandgor/top-top"; exit 1
