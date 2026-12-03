#!/usr/bin/env bash
# post a step file to the SCRUM-1139 proof harness
curl -s -X POST --data-binary @"$1" http://127.0.0.1:48530/run
echo
