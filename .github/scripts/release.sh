#!/usr/bin/env bash
# Releases DEPLOY_SHA with the next semantic version derived from the titles of
# pull requests merged since the latest tag: a breaking change (`type!:` or a
# BREAKING CHANGE footer) is major, `feat` minor, `fix`/`perf` patch. Anything
# else releases nothing. DRY_RUN=1 prints the release instead of creating it.
set -euo pipefail

: "${DEPLOY_SHA:?DEPLOY_SHA is required}"
REPO=${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}

LAST=$(git tag --list 'v*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)
if [[ -z $LAST ]]; then
  echo "No release tag found" >&2
  exit 1
fi
# A late event for an older deployment must not tag behind the latest release.
if ! git merge-base --is-ancestor "$LAST" "$DEPLOY_SHA"; then
  echo "$DEPLOY_SHA is not after $LAST; nothing to release"
  exit 0
fi

breaking_re='^[a-z]+(\([^)]*\))?!:'
feat_re='^feat(\([^)]*\))?:'
fix_re='^(fix|perf)(\([^)]*\))?:'

level=0 # 0 none, 1 patch, 2 minor, 3 major
migrations=""
seen=" "

# First-parent commits are one merge or squash commit per pull request.
while read -r sha; do
  pr=$(gh api "repos/$REPO/commits/$sha/pulls" \
    --jq '[.[] | select(.merged_at != null and .base.ref == "main")][0] // empty | {number, title, body}')
  if [[ -n $pr ]]; then
    number=$(jq -r .number <<<"$pr")
    [[ $seen == *" $number "* ]] && continue
    seen+="$number "
    title=$(jq -r .title <<<"$pr")
    body=$(jq -r '.body // ""' <<<"$pr" | tr -d '\r')
    ref=" (#$number)"
  else
    title=$(git log -1 --format=%s "$sha")
    body=$(git log -1 --format=%b "$sha")
    ref=" (${sha:0:7})"
  fi

  echo "${title}${ref}"
  if [[ $title =~ $breaking_re ]] || grep -qE '^BREAKING[ -]CHANGE:' <<<"$body"; then
    level=3
    notes=$(awk '/^## Migration notes/ { on = 1; next } /^## / { on = 0 } on' <<<"$body" |
      sed -e '/./,$!d')
    migrations+="### ${title}${ref}"$'\n\n'"${notes:-See the pull request for migration notes.}"$'\n\n'
  elif [[ $title =~ $feat_re ]]; then
    ((level < 2)) && level=2
  elif [[ $title =~ $fix_re ]]; then
    ((level < 1)) && level=1
  fi
done < <(git rev-list --first-parent --reverse "$LAST..$DEPLOY_SHA")

if ((level == 0)); then
  echo "No feat, fix or breaking change since $LAST; nothing to release"
  exit 0
fi

IFS=. read -r major minor patch <<<"${LAST#v}"
case $level in
  3) TAG="v$((major + 1)).0.0" ;;
  2) TAG="v$major.$((minor + 1)).0" ;;
  1) TAG="v$major.$minor.$((patch + 1))" ;;
esac

args=(--target "$DEPLOY_SHA" --title "$TAG" --generate-notes --notes-start-tag "$LAST")
if [[ -n $migrations ]]; then
  args+=(--notes "## Breaking changes"$'\n\n'"$migrations")
fi

if [[ ${DRY_RUN:-} == 1 ]]; then
  echo "Would release $TAG after $LAST at $DEPLOY_SHA"
  [[ -n $migrations ]] && printf '%s' "$migrations"
  exit 0
fi
gh release create "$TAG" "${args[@]}"
