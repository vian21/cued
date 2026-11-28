#!/usr/bin/env sh
# Publishes Cued to GitHub Pages at https://vian21.github.io/cued/
# Builds the app for the /cued/ path and force-pushes the build to the
# gh-pages branch of vian21/cued. Pages must be set to deploy from gh-pages.

# abort on errors
set -e

# run from the repository root, wherever the script is called from
cd "$(dirname "$0")"
ROOT="$(pwd)"

# remove the build output however the script ends
trap 'rm -rf "$ROOT/dist"' EXIT

echo "☐ Testing"
npm test
echo "✓ Tests passed"

echo "☐ Building for /cued/"
npm run build -- --base=/cued/
echo "✓ Built"

# navigate into the build output directory
cd dist

# place .nojekyll to bypass Jekyll processing
echo > .nojekyll

# if you are deploying to a custom domain
# echo 'www.example.com' > CNAME

git init -q
git checkout -q -b main
git add -A
git commit -q -m 'deploy'

# deploying to https://vian21.github.io/cued
git push -f git@github.com:vian21/cued.git main:gh-pages

cd "$ROOT"
echo "✓ Deployed to https://vian21.github.io/cued/"
