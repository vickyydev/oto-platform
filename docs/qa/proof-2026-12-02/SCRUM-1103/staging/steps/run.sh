#!/usr/bin/env bash
# post one step to the proof harness; with several files, they are joined in order (lib-look.js, then the step)
cat "$@" | curl -s -X POST --data-binary @- http://127.0.0.1:47961/run
echo
