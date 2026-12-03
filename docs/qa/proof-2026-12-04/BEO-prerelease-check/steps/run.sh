#!/usr/bin/env bash
# post a step file to the harness
curl -s --max-time 900 -X POST --data-binary @"$1" http://127.0.0.1:48204/run
echo
