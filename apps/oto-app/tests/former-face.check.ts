import assert from "node:assert/strict";
import { currentFaceAfterFormer } from "../server/lib/former-face-match";

const first = {
  success: true, isMatch: true, employeeId: "former", faceId: "former-face", confidence: 99,
  nextCandidate: {employeeId: "current", faceId: "current-face", confidence: 97},
};
const link = {formerFace: "former-face", currentId: "current"};
const enrolled = [{id: "current", faceId: "current-face"}];
assert.equal(currentFaceAfterFormer(first, link, enrolled).employeeId, "current");
assert.equal(currentFaceAfterFormer(first, link, enrolled).confidence, 97);
for (const rejected of [
  currentFaceAfterFormer(first, undefined, enrolled),
  currentFaceAfterFormer(first, {formerFace: "other", currentId: "current"}, enrolled),
  currentFaceAfterFormer(first, {formerFace: "former-face", currentId: "someone-else"}, enrolled),
  currentFaceAfterFormer(first, link, []),
  currentFaceAfterFormer(first, link, [{id: "current", faceId: "replaced-face"}]),
  currentFaceAfterFormer({...first, nextCandidate: undefined}, link, enrolled),
  currentFaceAfterFormer({...first,nextCandidate:{...first.nextCandidate,confidence:79}},link,enrolled),
]) assert.equal(rejected.employeeId, "former");
console.log("Former enrollment fallback passed one authorized match and seven refusal cases.");
