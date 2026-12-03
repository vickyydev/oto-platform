#!/usr/bin/env bash
# post a step file to the proof harness
curl -s -X POST --data-binary @"$1" http://127.0.0.1:47911/run
echo
