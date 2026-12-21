#!/bin/sh
# Pass the directory containing the two official SDK files. No download or API key needed.
set -eu
sdk=${1:?Usage: sh verify.sh path/to/sdk}
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
(cd "$sdk" && shasum -a 256 -c "$here/SDK.sha256")
node "$here/controller.test.mjs"
for family in nature city bridge
do
  echo "## $family"
  node "$sdk/local-test.mjs" "$here/controller.js" --rules s3 --family "$family" \
    --vs brawler,holder,hunter --seeds 25 --quiet
done
