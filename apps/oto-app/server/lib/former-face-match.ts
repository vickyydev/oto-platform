import type { FaceMatchResult } from "../face-recognition";

// An archived top hit never authenticates on its own. Only an independent
// match for the current enrollment of that exact same person can be used.
export function currentFaceAfterFormer(
  first: FaceMatchResult,
  link: { formerFace: string; currentId: string } | undefined,
  enrolled: { id: string; faceId: string | null }[],
): FaceMatchResult {
  const next = first.nextCandidate;
  if (!first.success || !first.isMatch || !link || !first.faceId || link.formerFace !== first.faceId ||
      !next || next.employeeId !== link.currentId || !Number.isFinite(next.confidence) || next.confidence < 80 ||
      !enrolled.some(employee => employee.id === link.currentId && employee.faceId === next.faceId)) return first;
  return { success: true, isMatch: true, employeeId: next.employeeId, faceId: next.faceId, confidence: next.confidence };
}
