// seed: none — no database, no browser. Usage, from apps/oto-app:
//   npx tsx tests/warning-letter.check.ts
//
// SCRUM-1199: the warning letter carries what the Issue Warning window asked.
//
//   1. The window's answers become the template's Warning fields: dates as
//      day/month/year, the reason and severity by their labels, the number
//      counted from the employee's earlier warning letters, the expiry one
//      year after the incident, the description in the two fields a template
//      prints it from.
//   2. A template that uses the branch's own fields (the park's template:
//      employee, position, branch, "Reason for Warning", issued date) comes
//      out complete, and typed text is escaped with its line breaks kept.
//   3. A warning made without a template gets the basic letter, escaped.
//   4. The window's answers are refused when a part is missing or not a date.
//   5. A letter's heading word follows its type; the letter route, the window
//      and the signing page use these one definitions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";
import {
  basicWarningLetterHtml,
  letterTypeWord,
  WARNING_PARAGRAPH_FIELDS,
  warningDetailsSchema,
  warningExpiryDay,
  warningLetterFacts,
  warningParagraphHtml,
  type WarningLetterFacts,
} from "../shared/warning-letter";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0;
const check = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const details = {
  severity: "written",
  reasonCode: "attendance",
  incidentDate: "2026-12-08",
  description: "ZZ TEST arrived 45 minutes late <b>twice</b>.\nNo call to the manager.",
  expectedImprovement: "Arrive on time & call before any delay.",
};

// The route's wrapping of the facts for the template: short values bold, typed paragraphs with their line breaks.
const forTemplate = (facts: WarningLetterFacts) =>
  Object.fromEntries(Object.entries(facts).map(([key, value]) => [
    key,
    WARNING_PARAGRAPH_FIELDS.includes(key as keyof WarningLetterFacts)
      ? new Handlebars.SafeString(warningParagraphHtml(value))
      : value ? new Handlebars.SafeString(`<strong>${Handlebars.escapeExpression(value)}</strong>`) : "",
  ]));

check("1. the window's answers become the template's Warning fields", () => {
  const facts = warningLetterFacts(details, "2026-12-09", 0);
  assert.equal(facts.issued_date, "09/12/2026");
  assert.equal(facts.violation_date, "08/12/2026");
  assert.equal(facts.violation_type, "Attendance/Punctuality");
  assert.equal(facts.reason, "Attendance/Punctuality");
  assert.equal(facts.warning_type, "Written Warning");
  assert.equal(facts.warning_number, "1");
  assert.equal(facts.warning_count, "1st");
  assert.equal(facts.expiry_date, "08/12/2027");
  assert.equal(facts.violation_details, details.description);
  assert.equal(facts.disciplinary_action, details.description);
  assert.equal(facts.expected_improvement, details.expectedImprovement);
  assert.equal(warningLetterFacts(details, "2026-12-09", 1).warning_count, "2nd");
  assert.equal(warningLetterFacts(details, "2026-12-09", 2).warning_number, "3");
  assert.equal(warningLetterFacts({ ...details, severity: "final" }, "2026-12-09", 2).warning_count, "Final");
  assert.equal(warningExpiryDay("2028-02-29"), "2029-02-28");
  assert.equal(warningLetterFacts({ ...details, reasonCode: "something_new" }, "2026-12-09", 0).reason, "something_new");
});

check("2. the park's own template comes out complete, typed text escaped", () => {
  const template =
    "<h1>WARNING LETTER</h1><p><strong>To:</strong> {{employee.full_name}}<br><strong>Position:</strong> {{contract.position_title}}<br><strong>Branch:</strong>{{branch.name}}</p>" +
    "<p><strong>Reason for Warning</strong></p><p>{{warning.disciplinary_action}}</p><p><strong>Date:</strong> {{warning.issued_date}}</p>" +
    "<p>{{warning.reason}} / {{warning.expected_improvement}} / {{termination.reason}}</p>";
  const html = Handlebars.compile(template)({
    employee: { full_name: "ZZ TEST Person" },
    contract: { position_title: "Host" },
    branch: { name: "ZZ TEST Branch" },
    termination: { reason: "" },
    warning: forTemplate(warningLetterFacts(details, "2026-12-09", 0)),
  });
  assert.ok(html.includes("<strong>Branch:</strong>ZZ TEST Branch"), html);
  assert.ok(html.includes("<p>ZZ TEST arrived 45 minutes late &lt;b&gt;twice&lt;/b&gt;.<br>No call to the manager.</p>"), html);
  assert.ok(html.includes("<strong>Date:</strong> <strong>09/12/2026</strong>"), html);
  assert.ok(html.includes("<strong>Attendance/Punctuality</strong> / Arrive on time &amp; call before any delay."), html);
  assert.ok(!html.includes("<b>twice</b>"), "typed HTML is never written into the letter");
});

check("3. a warning without a template gets the basic letter", () => {
  const html = basicWarningLetterHtml(warningLetterFacts(details, "2026-12-09", 1), {
    employeeName: "ZZ TEST <Person>",
    positionTitle: "Host",
    branchName: "ZZ TEST Branch",
  });
  assert.ok(html.startsWith("<h1>Written Warning</h1>"), html);
  assert.ok(html.includes("<strong>To:</strong> ZZ TEST &lt;Person&gt;<br>"));
  assert.ok(html.includes("<strong>Warning number:</strong> 2<br>"));
  assert.ok(html.includes("<strong>Date of incident:</strong> 08/12/2026<br>"));
  assert.ok(html.includes("<h2>What happened</h2><p>ZZ TEST arrived 45 minutes late &lt;b&gt;twice&lt;/b&gt;.<br>No call to the manager.</p>"));
  assert.ok(html.includes("<h2>Expected improvement</h2><p>Arrive on time &amp; call before any delay.</p>"));
  const bare = basicWarningLetterHtml(warningLetterFacts({ ...details, expectedImprovement: undefined }, "2026-12-09", 0), { employeeName: "ZZ TEST Person" });
  assert.ok(!bare.includes("Expected improvement"));
  assert.ok(!bare.includes("Position:"));
});

check("4. incomplete answers are refused", () => {
  assert.ok(warningDetailsSchema.safeParse(details).success);
  assert.ok(!warningDetailsSchema.safeParse({ ...details, description: "  " }).success);
  assert.ok(!warningDetailsSchema.safeParse({ ...details, incidentDate: "8 December" }).success);
  assert.ok(!warningDetailsSchema.safeParse({ ...details, severity: "" }).success);
  const { expectedImprovement: _none, ...withoutImprovement } = details;
  assert.ok(warningDetailsSchema.safeParse(withoutImprovement).success);
});

check("5. one definition for the route, the window and the signing page", () => {
  assert.equal(letterTypeWord("warning"), "Warning");
  assert.equal(letterTypeWord("resignation"), "Resignation");
  assert.equal(letterTypeWord("termination"), "Termination");
  const read = (...parts: string[]) => readFileSync(join(APP_DIR, ...parts), "utf8");
  const routes = read("server", "routes.ts");
  assert.ok(routes.includes("warning: warningDetailsSchema.optional(),"));
  assert.ok(routes.includes("warningFacts = warningLetterFacts(validatedData.warning, getLocalDateString(new Date(), \"Asia/Bangkok\"), earlier);"));
  assert.ok(routes.includes("termination: terminationData,"));
  assert.ok(routes.includes("templateSnapshotHtml = basicWarningLetterHtml(warningFacts, {"));
  assert.ok(routes.includes("summaryText: `${letterTypeWord(letter.letterType)} letter signed by ${getEmployeeDisplayName(employee)}`,"));
  // The signing page is public: the window's internal notes never travel with the letter.
  assert.ok(!Object.keys(warningDetailsSchema.shape).includes("notes"));
  const modal = read("client", "src", "components", "issue-warning-modal.tsx");
  assert.ok(modal.includes("expectedImprovement: values.expectedImprovement || undefined,"));
  assert.ok(!/warning:\s*\{[^}]*notes/.test(modal));
  const page = read("client", "src", "pages", "letter-signing-page.tsx");
  assert.ok(page.includes("const letterType = letterTypeWord(letterData?.letter.letterType);"));
  assert.ok(!page.includes('=== "resignation" ? "Resignation" : "Termination"'));
  const preview = read("client", "src", "pages", "template-preview-page.tsx");
  assert.ok(!preview.includes("aspectRatio"), "the preview sheet grows with its text");
});

console.log(`warning-letter.check: ${passed} checks passed`);
