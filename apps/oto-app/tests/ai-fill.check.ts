// The Event Assistant still reads a JSON object. BEO confirmations use the structured reader
// exercised in beo-fill-engine.check.ts. Check the same recorded proposals through approval here.
import assert from "node:assert/strict";
import { EventExtractionSchema, AI_FILL_MESSAGES, runAiHelper, runLogFields } from "../server/lib/aiFill";
import { DEFAULT_AI_MODEL } from "../server/lib/anthropic";
import { normaliseName, proposeTeam, type TeamCandidates } from "../server/lib/beoTeamProposals";
import { approveBodyOf, initialReviewState, readHeadlineOf, reviewTotalsOf } from "../client/src/lib/beo-ai-review";
import { BeoAiApproveBodySchema, type BeoAiReview } from "../shared/beoAiFill";
import { proposalOfRecorded, type FillPark } from "./fixtures/ai-fill/fills";

async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  console.log(name);
}

await check("event read validates, normalises, and keeps text out of logs", async () => {
  for (const user of ["ZZ TEST birthday", "ZZ TEST день рождения", "ZZ TEST วันเกิด"]) {
    const run = await runAiHelper({
      configured: () => true,
      complete: async call => {
        assert.equal(call.model, DEFAULT_AI_MODEL);
        assert.equal(call.user, user);
        assert.ok(call.system.includes("Thai, English or Russian"));
        return JSON.stringify({ extracted: { event_type: "Birthday", start_time: "9.30", total_value: "1,500" } });
      },
    }, { schema: EventExtractionSchema, user, inputChars: user.length });
    assert.ok(run.ok);
    assert.deepEqual([run.value.extracted.event_type,run.value.extracted.start_time,run.value.extracted.total_value], ["birthday","09:30",1500]);
    assert.ok(!JSON.stringify(runLogFields(run.facts)).includes(user));
  }
  for (const [status, reason] of [[401, "not_configured"], [429,"quota"], [529,"model_error"], [200,"unreadable"]] as const) {
    const run = await runAiHelper({ configured: () => true, complete: async () => {
      if (status !== 200) throw Object.assign(new Error("provider"), { status });
      return '{"extracted":{"num_children":"many"}}';
    } }, { schema: EventExtractionSchema, user: "ZZ TEST", inputChars: 7 });
    assert.ok(!run.ok);
    assert.equal(run.reason, reason);
    assert.equal(run.message, AI_FILL_MESSAGES[reason]);
  }
});

await check("all nine recorded confirmations survive review and approval validation", () => {
  for (const message of ["m1","m2","m3"]) {
    const park: FillPark = message === "m2" ? "floresta" : "chalong";
    for (const lang of ["ru","en","th"]) {
      const { proposal, lines, catalogue } = proposalOfRecorded(`${message}-${lang}`, park);
      const review: BeoAiReview = {
        proposal, catalogue, origin: "pasted", finalMessage: null, ruling: null,
        replaces: [], parentSelection: null, transcript: { lines: lines.length, cut: false },
        read: { mode: "confirmation", seconds: 1, lines, confirmationKey: "a".repeat(32) },
      };
      const state = initialReviewState(review, { bookedDate: "2026-09-12" });
      const body = BeoAiApproveBodySchema.parse(approveBodyOf(review,state,{conversationId:null,messageId:null}));
      if (message === "m3") {
        const drink = body.menuLines.find(l => l.menu === "bar");
        assert.ok(drink?.confirmationLineKey, "the two decanters keep their source identity");
        assert.equal(body.extras?.filter(l => l.confirmationLineKey).length, 4);
        assert.equal(new Set(body.extras?.map(l => l.confirmationLineKey)).size, 4);
      }
      assert.equal(readHeadlineOf(review,state)?.words, "Everything in the message was placed");
      assert.equal(body.menuLines.length, proposal.menuLines.length);
      assert.equal(body.extras?.length ?? 0, proposal.extras?.length ?? 0);
      assert.deepEqual(body.menuLines.map(l => [l.menu,l.quantity,l.price ?? null]), proposal.menuLines.map(l => [l.menu,l.quantity,l.chatPrice]));
      assert.equal(body.package?.templateId, proposal.package?.templateId);
      assert.ok(reviewTotalsOf(review,state).every(total => !total.differs));
      if (message === "m1") {
        assert.equal(body.entertainment[0]?.total,1400);
        assert.equal(body.typedDeposit?.amountThb,3000);
      } else {
        assert.equal(body.typedDeposit,undefined);
      }
    }
  }
});

await check("a workshop on the park list keeps its instructions on approval", () => {
  const { proposal, catalogue } = proposalOfRecorded("m1-en", "chalong");
  const show = proposal.entertainment[0]!;
  assert.ok(show.templateId);
  show.note = "ZZ TEST prepare fourteen craft kits";
  const review: BeoAiReview = {
    proposal, catalogue, origin: "pasted", finalMessage: null, ruling: null, replaces: [], parentSelection: null,
    transcript: { lines: 1, cut: false },
  };
  const body = approveBodyOf(review, initialReviewState(review), { conversationId: null, messageId: null });
  assert.equal(body.entertainment[0]?.notes, show.note);
});

await check("teamProposals", () => {
    const people: TeamCandidates = {
      hostSource: "employee",
      employees: [
        { id: "e-zeta", names: ["Zeta", "ZZ TEST Lead", "น้องทดสอบ"], label: "Zeta (ZZ TEST Lead)" },
        { id: "e-zed", names: ["Zed", "ZZ TEST Second"], label: "Zed (ZZ TEST Second)" },
        { id: "e-bee1", names: ["ZZ Twin", "ZZ Twin One"], label: "ZZ Twin (ZZ Twin One)" },
        { id: "e-bee2", names: ["ZZ Twin", "ZZ Twin Two"], label: "ZZ Twin (ZZ Twin Two)" },
      ],
      departments: [{ id: "d-ent", names: ["Entertainment"], label: "Entertainment (Dept)" }],
    };
    const p = proposeTeam(
      { partyHost: "Zeta", entertainmentHost: "zed", setupResponsible: "Entertainment team" },
      people,
    );
    assert.deepEqual(p.partyHost, { asked: "Zeta", match: { kind: "employee", id: "e-zeta", label: "Zeta (ZZ TEST Lead)" }, why: null });
    assert.equal(p.entertainmentHost?.match?.id, "e-zed");
    assert.deepEqual(p.setupResponsible?.match, { kind: "department", id: "d-ent", label: "Entertainment (Dept)" });
    // The Thai name, and the editor's own label, name the same person.
    assert.equal(proposeTeam({ partyHost: "น้องทดสอบ" }, people).partyHost?.match?.id, "e-zeta");
    assert.equal(proposeTeam({ partyHost: "Zeta (ZZ TEST Lead)" }, people).partyHost?.match?.id, "e-zeta");
    // Two people of one name: neither.
    assert.deepEqual(proposeTeam({ partyHost: "ZZ Twin" }, people).partyHost, { asked: "ZZ Twin", match: null, why: "several" });
    // Nobody of this park by that name: the name stays as written, flagged.
    assert.deepEqual(proposeTeam({ setupResponsible: "ZZ TEST Missing" }, people).setupResponsible, {
      asked: "ZZ TEST Missing",
      match: null,
      why: "no_match",
    });
    // A role the park has no department for is no match either: no guessing at "the animator".
    assert.equal(proposeTeam({ partyHost: "our animator" }, people).partyHost?.match, null);
    // The entertainment host is never the party host.
    assert.equal(proposeTeam({ partyHost: "Zeta", entertainmentHost: "Zeta" }, people).entertainmentHost?.why, "same_as_party_host");
    // A park group whose host fields list users, not employees: no host proposed.
    assert.equal(proposeTeam({ partyHost: "Zeta" }, { ...people, hostSource: "user" }).partyHost?.why, "host_list_not_employees");
    // Nothing named, nothing proposed.
    assert.deepEqual(proposeTeam({}, people), { partyHost: null, entertainmentHost: null, setupResponsible: null });
    assert.equal(normaliseName('  "Zeta"  '), "zeta");
    assert.equal(normaliseName("Kitchen Department"), "kitchen");

    // SCRUM-786: a role word, "the" or a Thai honorific before the name is not the name.
    const roster: TeamCandidates = {
      ...people,
      employees: [...people.employees, { id: "e-gm", names: ["ZZ GM", "ZZ TEST General Manager"], label: "ZZ GM (ZZ TEST General Manager)" }, { id: "e-theo", names: ["Theorem"], label: "Theorem" }],
      departments: [...people.departments, { id: "d-event", names: ["Event Department"], label: "Event Department (Dept)" }],
    };
    const host = (asked: string) => proposeTeam({ partyHost: asked }, roster).partyHost;
    const who = (asked: string) => proposeTeam({ setupResponsible: asked }, roster).setupResponsible;
    assert.deepEqual(host("พิธีกร ZZ GM"), { asked: "พิธีกร ZZ GM", match: { kind: "employee", id: "e-gm", label: "ZZ GM (ZZ TEST General Manager)" }, why: null });
    assert.deepEqual(who("the Event Department")?.match, { kind: "department", id: "d-event", label: "Event Department (Dept)" });
    for (const asked of ["Host: Zeta", "host Zeta", "MC Zeta", "the host Zeta", "พิธีกร: Zeta", "พิธีกรน้องทดสอบ", "คุณทดสอบ", "พี่ทดสอบ", "ведущий Zeta", "аниматор Zeta", "Аниматор: Zeta"]) {
      assert.equal(host(asked)?.match?.id, "e-zeta", `${asked}: Zeta`);
    }
    assert.equal(who("the Entertainment team")?.match?.id, "d-ent");
    // Only before a name: "Theorem" is a name, and a role word alone names nobody.
    assert.equal(host("Theorem")?.match?.id, "e-theo");
    assert.equal(normaliseName("Host"), "host");
    assert.equal(normaliseName("the"), "the");
    // Still an exact match after the clean-up: a near name, or a name in another script than the roster's, is none.
    assert.deepEqual(host("พิธีกร ZZ G"), { asked: "พิธีกร ZZ G", match: null, why: "no_match" });
    assert.deepEqual(host("ведущий Зета"), { asked: "ведущий Зета", match: null, why: "no_match" });
    assert.equal(host("the animator")?.match, null, "a role with no name is no match");
    assert.equal(normaliseName("พิธีกร พี่ทดสอบ"), "ทดสอบ");
  });
