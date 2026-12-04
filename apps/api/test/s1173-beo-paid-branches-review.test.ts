import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const server = new URL('../../oto-app/server/', import.meta.url);
const source = (file: string) => readFileSync(new URL(file, server), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');

describe('SCRUM-1173 paid quantities belong to the saved party', () => {
  it.each([
    ['beo-routes.ts', 'existingEvent'],
    ['beo-part-routes.ts', 'party'],
    ['directory/kitchenPlanRoutes.ts', 'party'],
    ['ai-routes.ts', '{ id: event.id, tenantId: event.tenantId, branchId: event.branchId, eventType: event.eventType }'],
  ])('%s checks the stored event at the shared reader', (file, event) => {
    expect(source(file)).toContain(`paidBeoQuantitiesOf(${event},`);
  });

  it('uses the server-side branch setting only after checking a successful reading', () => {
    expect(source('lib/beoPaidLinesRead.ts')).toMatch(
      /if \(reading\.status === "ok"\) return paidQuantitiesOf\(reading\.billing\.beoLines\);\s*if \(reading\.status === "not_reachable" && await posTakesDepositsAt\(event\)\) return null;\s*return new Map\(\);/,
    );
  });
});
