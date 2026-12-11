import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordedCustomerTypes, type RecordedCustomerType } from "./recorded-customer-types";

test("free adults, guest counts and revenue are shown independently of tier", () => {
  const row: RecordedCustomerType = { tierCode: "thai", type: "Thai", kidTickets: 1, adultTickets: 4, totalGuests: 5,
    paidKids: 1, freeKids: 0, paidAdults: 0, freeAdults: 4, paidGuests: 1, freeGuests: 4, revenue: 12.34 };
  const render = (rows: RecordedCustomerType[]) => renderToStaticMarkup(<RecordedCustomerTypes coverage="complete" rows={rows} />);
  const html = render([row, {...row,type:"Unclassified",tierCode:"unknown",revenue:-12.34}]);
  assert.match(html,/Adults: 0 paid/);
  assert.match(html,/4 free/);
  assert.match(html,/12\.34/);
  assert.match(html,/customer-type-unclassified/);
  assert.doesNotMatch(html,/Share of recorded admission revenue/);
  assert.match(render([row]),/100%/);
  const interactive = renderToStaticMarkup(<RecordedCustomerTypes rows={[row]} coverage="complete"
    onSelect={() => {}} comparison={tier => <span>Previous period for {tier.type}</span>} />);
  assert.match(interactive, /<button type="button"/);
  assert.match(interactive, /Previous period for Thai/);
  assert.match(render([]),/No ticket admissions in this period/);
  assert.match(renderToStaticMarkup(<RecordedCustomerTypes coverage="partial" rows={[row]} />),/only part of this selection/);
  assert.match(renderToStaticMarkup(<RecordedCustomerTypes coverage="unavailable" rows={[]} />),/were not recorded/);
});
