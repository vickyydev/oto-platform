import { Pencil } from "lucide-react";
import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { foodPaneOf, type PaneRead } from "../paneModel";
import { Chip, Note } from "../Tone";
import { AllergyLineView, AttentionDot, DishRows, GroupTitle, OnATablet } from "./parts";

/**
 * SCRUM-1094 (B4, B6; BUILD_PLAN.md 4.3, 4.4 "On a phone", 4.6, boards/C-Overview "FOOD & DRINKS
 * (read)", C-Tablet, C-TabletUpright, C-Phone): Food & Drinks, read-only, every part open on one
 * screen (the sales team's P10): the slips line; the full allergy line (the record's one full
 * allergy mention, read only from the read's one value: never "all clear"); then two columns as
 * in board C1: the kids' menu (a set menu's choices, a choice not made in red, "Always included"),
 * kitchen notes; the adults' food (own menu, same as kids, none, or not chosen yet: D6), the bar,
 * setup and table, the cake. The columns stack on an upright tablet and a phone (recordStyles.ts
 * `.br-col`). On a tablet and a phone the kitchen notes come first (C-Tablet, C-TabletUpright,
 * C-Phone); on a phone the allergy and the kitchen notes carry their way in and the rest says it
 * is changed on a tablet or computer (D3).
 */
export function FoodPane() {
  const { beo, attention, reads, layout, mode, canEdit, edit } = useRecord();
  // SCRUM-1097 (E4, D7): the POS's own total for the adults' preorder, from the billing answer the record reads.
  const pane = foodPaneOf(beo as PaneRead, attention, reads.now, reads.till);
  const phone = mode === "record" && layout === "phone";
  const kitchenFirst = layout !== "wide";
  const adultsExtra = pane.adults.mode === "own"
    ? `, own menu${pane.adults.served ? `, served ${pane.adults.served}` : ""}`
    : pane.adults.mode === "same"
      ? `, same as kids${pane.adults.served ? `, served ${pane.adults.served}` : ""}`
      : "";
  const kitchenNotes = (
    <div data-testid="beo-record-food-kitchen-notes">
      {phone ? (
        <div className="br-ph-group">
          <h3 className="br-h3">Kitchen notes</h3>
          {canEdit ? (
            <button type="button" className="br-ib" onClick={() => edit("food", "kitchenNotes")} aria-label="Edit the kitchen notes" data-testid="beo-record-kitchen-notes-edit">
              <Pencil size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : (
        <GroupTitle title="Kitchen notes" />
      )}
      <p className={`br-val br-pre${pane.kitchenNotes ? "" : " br-empty"}`} style={{ margin: 0 }}>{pane.kitchenNotes ?? "None"}</p>
      {phone ? <p className="br-mu" style={{ margin: 0 }}>Printed at the top of the kitchen block</p> : null}
    </div>
  );
  return (
    <>
      <PartHeading part="food" />
      {pane.slips ? <p className="br-pane-sub" data-testid="beo-record-food-slips">{pane.slips}</p> : null}
      <AllergyLineView allergy={pane.allergy} attention={pane.allergyAttention} onEdit={phone && canEdit ? () => edit("food") : undefined} />
      {phone ? <div style={{ marginTop: 24 }}>{kitchenNotes}</div> : null}
      {phone ? <OnATablet boxed words="Menus, the bar, setup and the cake are changed on a tablet or computer." testId="beo-record-food-on-a-tablet" /> : null}
      <div className="br-cols" data-testid="beo-record-food-columns">
        <div className="br-col">
          {kitchenFirst && !phone ? kitchenNotes : null}
          {pane.food ? (
            <div data-testid="beo-record-food-kids">
              <GroupTitle title={pane.kids.title} extra={pane.kids.served ? `, served ${pane.kids.served}` : null} />
              {pane.kids.setMenuParts ? (
                <p className="br-pane-sub" style={{ marginBottom: 8 }} data-testid="beo-record-food-set-menu">
                  {pane.kids.setMenuParts.name} · <Chip tone={pane.kids.setMenuParts.tone}>{pane.kids.setMenuParts.state}</Chip>
                </p>
              ) : null}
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
          {kitchenFirst ? null : kitchenNotes}
        </div>
        <div className="br-col">
          {pane.food ? (
            <div data-testid="beo-record-food-adults" data-mode={pane.adults.mode}>
              <GroupTitle title="Adults' food" extra={adultsExtra || null} attention={pane.adults.attention} />
              {pane.adults.mode === "own" ? <DishRows rows={pane.adults.rows} testId="beo-record-food-adults-dishes" /> : null}
              {pane.adults.line && pane.adults.lineTone ? <Note tone={pane.adults.lineTone}>{pane.adults.line}</Note> : null}
              {pane.adults.line && !pane.adults.lineTone ? <p className="br-val br-empty" style={{ margin: 0 }}>{pane.adults.line}</p> : null}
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
