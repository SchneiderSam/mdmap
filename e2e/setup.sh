#!/bin/sh
# Kept for existing habits: the setup is e2e/setup.js, which also runs on Windows and Linux.
exec node "$(dirname "$0")/setup.js" "$@"
