#!/usr/bin/env bash

# Runs the active-tab suite against each extension build given, one after another, and keeps each
# build's report and videos in `active-tab-results/<build directory name>`.
#
#   npm run test:active-tab -- ../extension-builds/main ../extension-builds/branch
#
# Paths are relative to the repository root. With no arguments, runs against the EXTENSION_BUILD_PATH
# of the environment or `.env`, and leaves the results in the usual places.
#
# The tests need window focus. Leave the browser in front, and the screen unlocked, while they run.

cd "$(git rev-parse --show-toplevel)" || exit 1

# No window has the focus while the screen is locked, so every test would fail.
if [[ "$(uname)" == "Darwin" ]] &&
    ioreg -n Root -d1 | grep -q '"CGSSessionScreenIsLocked"=Yes'; then
    echo "The screen is locked. Unlock it, and leave the browser in front." >&2
    exit 1
fi

export NODE_EXTRA_CA_CERTS=ssl.crt

npm run pretest || exit 1

if [[ $# -eq 0 ]]; then
    exec npx playwright test tests/active-tab
fi

for build in "$@"; do
    if [[ ! -f "$build/manifest.json" ]]; then
        echo "No extension build at $build" >&2
        exit 1
    fi
done

status=0
for build in "$@"; do
    results="active-tab-results/$(basename "$build")"
    rm -rf "$results" test-summary tests-out/videos
    mkdir -p "$results"

    EXTENSION_BUILD_PATH="$build" npx playwright test tests/active-tab || status=1

    for output in test-summary tests-out/videos; do
        [[ -d "$output" ]] && mv "$output" "$results/"
    done
done

exit $status
