#!/usr/bin/env bash
# post a step file to the verification harness
curl -s -X POST --data-binary @"$1" http://127.0.0.1:48310/run
echo
