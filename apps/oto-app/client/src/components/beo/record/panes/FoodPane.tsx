import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { foodPaneOf, type PaneRead } from "../paneModel";
import { AllergyLineView, AttentionDot, DishRows, GroupTitle } from "./parts";

/**
 * SCRUM-1094 (B4; BUILD_PLAN.md 4.3, 4.6, boards/C-Overview "FOOD & DRINKS (read)", C-Tablet):
 * Food & Drinks, read-only, every part open on one screen (the sales team's P10): the slips line;
 * the full allergy line (the record's one full allergy mention, read only from the read's one
 * value: never "all clear"); then two columns as in board C1: the kids' menu (a set menu's
 * choices, a choice not made in red, "Always included"), kitchen notes; the adults' food (own
 * menu, same as kids, none, or not chosen yet: D6), the bar, setup and table, the cake. The
 * columns stack on an upright tablet and a phone (recordStyles.ts `.br-col`).
 */
export function FoodPane() {
  const { beo, attention, reads } = useRecord();
  const pane = foodPaneOf(beo as PaneRead, attention, reads.now);
  const adultsExtra = pane.adults.mode === "own"
    ? `, own menu${pane.adults.served ? `, served ${pane.adults.served}` : ""}`
    : pane.adults.mode === "same"
      ? `, same as kids${pane.adults.served ? `, served ${pane.adults.served}` : ""}`
      : "";
  return (
    <>
      <PartHeading part="food" />
      {pane.slips ? <p className="br-pane-sub" data-testid="beo-record-food-slips">{pane.slips}</p> : null}
      <AllergyLineView allergy={pane.allergy} attention={pane.allergyAttention} />
      <div className="br-cols" data-testid="beo-record-food-columns">
        <div className="br-col">
          {pane.food ? (
            <div data-testid="beo-record-food-kids">
              <GroupTitle title={pane.kids.title} extra={pane.kids.served ? `, served ${pane.kids.served}` : null} />
              {pane.kids.setMenu ? <p className="br-pane-sub" style={{ marginBottom: 8 }}>{pane.kids.setMenu}</p> : null}
              <DishRows rows={pane.kids.rows} testId="beo-record-food-kids-dishes" empty={pane.kids.open.length || pane.kids.included.length ? undefined : "No dishes yet."} />
              {pane.kids.open.map((choice) => (
                <div key={choice.key} className="br-choice-open" data-testid="beo-record-food-open-choice">
                  <span>{choice.words}</span>
                  <AttentionDot />
                </div>
              ))}
              {pane.kids.included.length > 0 ? (
                <>
                  <div className="br-included-label">Always included</div>
                  <DishRows rows={pane.kids.included} testId="beo-record-food-included" />
                </>
              ) : null}
            </div>
          ) : (
            <p className="br-val br-empty" style={{ margin: 0 }} data-testid="beo-record-food-none">No food for this party. The kitchen gets no slip for it.</p>
          )}
          <div data-testid="beo-record-food-kitchen-notes">
            <GroupTitle title="Kitchen notes" />
            <p className={`br-val br-pre${pane.kitchenNotes ? "" : " br-empty"}`} style={{ margin: 0 }}>{pane.kitchenNotes ?? "None"}</p>
          </div>
        </div>
        <div className="br-col">
          {pane.food ? (
            <div data-testid="beo-record-food-adults" data-mode={pane.adults.mode}>
              <GroupTitle title="Adults' food" extra={adultsExtra || null} attention={pane.adults.attention} />
              {pane.adults.mode === "own" ? <DishRows rows={pane.adults.rows} testId="beo-record-food-adults-dishes" /> : null}
              {pane.adults.line ? <p className={`br-val${pane.adults.mode === "unset" ? "" : " br-empty"}`} style={{ margin: 0 }}>{pane.adults.line}</p> : null}
              {pane.adults.preorder ? <p className="br-foot" style={{ textAlign: "right" }} data-testid="beo-record-food-preorder">{pane.adults.preorder}</p> : null}
            </div>
          ) : null}
          {pane.bar.shown ? (
            <div data-testid="beo-record-food-bar">
              <GroupTitle title="Bar" extra={pane.bar.served ? `, served ${pane.bar.served}` : null} />
              <DishRows rows={pane.bar.rows} testId="beo-record-food-bar-drinks" empty="No drinks yet." />
            </div>
          ) : null}
          <div data-testid="beo-record-food-setup">
            <GroupTitle title="Setup & table" extra={pane.setup.readyBy ? `, ready by ${pane.setup.readyBy}` : null} />
            {pane.setup.required ? (
              <div role="list">
                {pane.setup.rows.map((r) => (
                  <div key={r.id} role="listitem" className="br-sr" data-testid={`beo-record-food-setup-${r.id}`}>
                    <span className="br-lb">
                      <span>{r.label}</span>
                      {r.attention ? <AttentionDot /> : null}
                    </span>
                    <span className={`br-val br-pre${r.empty ? " br-empty" : ""}`}>{r.value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="br-val br-empty" style={{ margin: 0 }}>No setup for this party.</p>
            )}
          </div>
          <div data-testid="beo-record-food-cake">
            <GroupTitle title="Cake" extra={pane.cake.at ? `, ${pane.cake.at}` : null} />
            <div className="br-dr"><span className={`br-val${pane.cake.empty ? " br-empty" : ""}`}>{pane.cake.line}</span></div>
          </div>
        </div>
      </div>
    </>
  );
}
