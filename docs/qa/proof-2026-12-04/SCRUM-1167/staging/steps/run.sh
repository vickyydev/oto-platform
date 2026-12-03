#!/usr/bin/env bash
# post a step file to the harness
curl -s --max-time 1200 -X POST --data-binary @"$1" http://127.0.0.1:48211/run
echo
