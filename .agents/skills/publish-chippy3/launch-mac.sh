#!/bin/sh
set -eu
: "${CHIPPY_APP:?}" "${T3CODE_HOME:?}"
case "$T3CODE_HOME" in
  */t3-desktop-launch-*/t3) ;;
  *) echo 'Expected the smoke test fixture directory' >&2; exit 1 ;;
esac
export HOME="$(dirname "$T3CODE_HOME")"
export CFFIXED_USER_HOME="$HOME"
mkdir -p "$HOME/Library/Application Support" "$HOME/.chippy3/userdata"
cp "$T3CODE_HOME/userdata/statev2.sqlite" "$HOME/.chippy3/userdata/"
unset T3CODE_HOME ELECTRON_RUN_AS_NODE NODE_OPTIONS T3CODE_DESKTOP_HOST_SCOPE T3CODE_CLI_PATH T3CODE_THREAD_ID
cd "$HOME"
exec "$CHIPPY_APP/Contents/MacOS/Chippy3" --use-mock-keychain "$@"
