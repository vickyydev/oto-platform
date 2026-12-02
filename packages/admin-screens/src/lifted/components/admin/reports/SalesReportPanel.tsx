import { useAdminScreenRuntime } from '../../../runtime/AdminScreenRuntime';
import { useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table";
import { type SalesReport } from "@oto/shared";
import { downloadCsv } from "../../../lib/csv";
import { type BranchOption, type EventCampRevenueRow, type ReportFilters } from "../../../lib/reporting";
import type { SalesReportPorts } from '../../../runtime/reports';

import { ReportFilterBar, ReportFilterBarWithPorts, ReportCard, ExportCsvButton, EmptyRow, ReportLoadError, ShellBanner, csvBaht, thbFromSatang, categoryLabel, usePlatformReportWithPorts } from "./shared";

/** No figures yet, or none for the range. */
export const EMPTY_SALES_REPORT: SalesReport = {
  from: '',
  to: '',
  branches: [],
  omitted: [],
  categories: [],
  payments: [],
  tiers: [],
  ticketTypes: [],
  weekdayWeekend: [],
  dropOffNanny: [],
  fnbItems: [],
  merchItems: [],
};

/**
 * Event / camp revenue. The prototype estimated it from its mock events
 * (attendees × today's entry price); the plan does not port the estimate
 * (§4), and the platform has no event or camp pass sale to read yet — no
 * register sells one (`event_pass` matches nothing, `@oto/shared`
 * discount.ts). The card keeps its place and words, with no rows.
 */
const EVENT_CAMP_ROWS: EventCampRevenueRow[] = [];

/**
 * Sales report — revenue by taxable category, payment mix, ticket tier split
 * and top F&B/merch items. S2-15b round 4: every figure is the platform's,
 * read from the daily report rows the rollup writes from the sales ledger
 * (`GET /analytics/reports/sales`), summed in satang and drawn in baht only by
 * `thbFromSatang`; the look, words and columns are the prototype's.
 */
export function SalesReportPanel() {
  const runtime = useAdminScreenRuntime();
  return <SalesReportPanelWithPorts ports={{ contextKey: runtime.session,
    defaultFilters: runtime.domain.reporting.defaultReportFilters, branchOptions: runtime.domain.reporting.getBranchOptions(),
    queryForFilters: runtime.domain.reporting.platformReportQuery, api: runtime.api.analyticsReports,
  }} />;
}

export function SalesReportPanelWithPorts({ ports }: { ports: SalesReportPorts }) {
  const [filters, setFilters] = useState(ports.defaultFilters);
  const { data, error, loading } = usePlatformReportWithPorts(filters, ports.api.sales, EMPTY_SALES_REPORT, ports);
  return <SalesReportView filters={filters} onFiltersChange={setFilters} report={data} error={error} loading={loading} branchOptions={ports.branchOptions} />;
}

/** The panel as drawn from one answer. */
export function SalesReportView({
  filters,
  onFiltersChange,
  report,
  error = null,
  loading = false,
  branchOptions,
}: {
  filters: ReportFilters;
  onFiltersChange: (next: ReportFilters) => void;
  report: SalesReport;
  error?: string | null;
  loading?: boolean;
  branchOptions?: readonly BranchOption[];
}) {
  const categories = report.categories;
  const payments = report.payments;
  const tiers = report.tiers;
  const fnbItems = report.fnbItems.slice(0, 15);
  const merchItems = report.merchItems.slice(0, 15);
  const ticketTypes = report.ticketTypes;
  const weekdayWeekend = report.weekdayWeekend;
  const events = EVENT_CAMP_ROWS;
  const dropOffNanny = report.dropOffNanny;

  const totalGross = categories.reduce((s, c) => s + c.grossRevenueSatang, 0);

  return (
    <div className="flex flex-col gap-5">
      {branchOptions ? <ReportFilterBarWithPorts filters={filters} onChange={onFiltersChange} ports={{ branchOptions }} /> : <ReportFilterBar filters={filters} onChange={onFiltersChange} />}
      <ReportLoadError error={error} loading={loading} />

      <ReportCard
        title={`Revenue by category — ${thbFromSatang(totalGross)} total`}
        action={
          <ExportCsvButton
            disabled={loading || !!error}
            onExport={() =>
              downloadCsv(
                `sales-by-category_${filters.startDate}_${filters.endDate}`,
                ['Category', 'Gross Revenue', '% of total', 'Tax Collected', 'Service Charge', 'Transactions'],
                categories.map((c) => [
                  c.category === 'drop_off' ? 'Drop-off care fees' : categoryLabel(c.category),
                  csvBaht(c.grossRevenueSatang),
                  c.pctShare.toFixed(1),
                  csvBaht(c.taxCollectedSatang),
                  csvBaht(c.serviceChargeSatang),
                  c.count,
                ])
              )
            }
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Gross</TableHead>
              <TableHead className="text-right">% of total</TableHead>
              <TableHead className="text-right">Tax</TableHead>
              <TableHead className="text-right">Service</TableHead>
              <TableHead className="text-right">Txns</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {categories.length === 0 && <EmptyRow colSpan={6} />}
            {categories.map((c) => (
              <TableRow key={c.category}>
                <TableCell>{c.category === 'drop_off' ? 'Drop-off care fees' : categoryLabel(c.category)}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(c.grossRevenueSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{c.pctShare.toFixed(1)}%</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(c.taxCollectedSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(c.serviceChargeSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{c.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <ReportCard
        title="Payment method mix by original tender"
        action={
          <ExportCsvButton
            disabled={loading || !!error}
            onExport={() =>
              downloadCsv(
                `payment-mix_${filters.startDate}_${filters.endDate}`,
['Original payment method', 'Sales mix amount (THB)', 'Count'],
                payments.map((p) => [p.method, csvBaht(p.amountSatang), p.count])
              )
            }
          />
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">
          {report.electronicRefundsInCashSatang !== undefined && (
            <strong>QR and card refunds handed back in cash: {thbFromSatang(report.electronicRefundsInCashSatang)}. </strong>
          )}
          End of Day deducts these refunds from expected cash. Use the same branch and business date to reconcile the drawer.
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Original payment method</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Count</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {payments.length === 0 && <EmptyRow colSpan={3} />}
            {payments.map((p) => (
              <TableRow key={p.method}>
                <TableCell className="capitalize">{p.method.replace('_', ' ')}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(p.amountSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{p.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <ReportCard
        title="Ticket sales by tier"
        action={
          <ExportCsvButton
            disabled={loading || !!error}
            onExport={() =>
              downloadCsv(
                `ticket-sales-by-tier_${filters.startDate}_${filters.endDate}`,
                ['Tier', 'Ticket Revenue', 'Drop-off Revenue', 'Sale Count'],
                tiers.map((t) => [t.tier, csvBaht(t.ticketRevenueSatang), csvBaht(t.dropOffRevenueSatang), t.saleCount])
              )
            }
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tier</TableHead>
              <TableHead className="text-right">Ticket revenue</TableHead>
              <TableHead className="text-right">Drop-off revenue</TableHead>
              <TableHead className="text-right">Sales</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tiers.length === 0 && <EmptyRow colSpan={4} />}
            {tiers.map((t) => (
              <TableRow key={t.tier}>
                <TableCell className="capitalize">{t.tier}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(t.ticketRevenueSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(t.dropOffRevenueSatang)}</TableCell>
                <TableCell className="text-right tabular-nums">{t.saleCount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <ReportCard
        title="Ticket type breakdown"
        action={
          <ExportCsvButton
            disabled={loading || !!error}
            onExport={() =>
              downloadCsv(
                `ticket-type-breakdown_${filters.startDate}_${filters.endDate}`,
                ['Ticket type', 'Lines', 'Kids', 'Adults', 'Revenue'],
                ticketTypes.map((t) => [t.name, t.lineCount, t.kids, t.adults, csvBaht(t.revenueSatang)])
              )
            }
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ticket type</TableHead>
              <TableHead className="text-right">Lines</TableHead>
              <TableHead className="text-right">Kids</TableHead>
              <TableHead className="text-right">Adults</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ticketTypes.length === 0 && <EmptyRow colSpan={5} />}
            {ticketTypes.map((t) => (
              <TableRow key={t.ticketTypeId}>
                <TableCell>{t.name}</TableCell>
                <TableCell className="text-right tabular-nums">{t.lineCount}</TableCell>
                <TableCell className="text-right tabular-nums">{t.kids}</TableCell>
                <TableCell className="text-right tabular-nums">{t.adults}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(t.revenueSatang)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <div className="grid gap-5 md:grid-cols-2">
        <ReportCard
          title="Weekday / weekend split"
          action={
            <ExportCsvButton
              disabled={loading || !!error}
              onExport={() =>
                downloadCsv(
                  `weekday-weekend-split_${filters.startDate}_${filters.endDate}`,
                  ['Mode', 'Sales', 'Revenue'],
                  weekdayWeekend.map((w) => [w.mode, w.saleCount, csvBaht(w.revenueSatang)])
                )
              }
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mode</TableHead>
                <TableHead className="text-right">Sales</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {weekdayWeekend.length === 0 && <EmptyRow colSpan={3} />}
              {weekdayWeekend.map((w) => (
                <TableRow key={w.mode}>
                  <TableCell className="capitalize">{w.mode}</TableCell>
                  <TableCell className="text-right tabular-nums">{w.saleCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{thbFromSatang(w.revenueSatang)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ReportCard>

        <ReportCard
          title="Drop-off / nanny sessions"
          action={
            <ExportCsvButton
              disabled={loading || !!error}
              onExport={() =>
                downloadCsv(
                  `dropoff-nanny_${filters.startDate}_${filters.endDate}`,
                  ['Service', 'Sessions', 'Hours', 'Fees'],
                  dropOffNanny.map((d) => [d.service, d.sessionCount, d.totalHours, csvBaht(d.feesSatang)])
                )
              }
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Service</TableHead>
                <TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Hours</TableHead>
                <TableHead className="text-right">Fees</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dropOffNanny.length === 0 && <EmptyRow colSpan={4} />}
              {dropOffNanny.map((d) => (
                <TableRow key={d.service}>
                  <TableCell className="capitalize">{d.service.replace('_', ' ')}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.sessionCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.totalHours}</TableCell>
                  <TableCell className="text-right tabular-nums">{thbFromSatang(d.feesSatang)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ReportCard>
      </div>

      <ReportCard
        title="Event / camp revenue (estimate)"
        action={
          <ExportCsvButton
            disabled={loading || !!error}
            onExport={() =>
              downloadCsv(
                `event-camp-revenue_${filters.startDate}_${filters.endDate}`,
                ['Event', 'Type', 'Date', 'Passes sold', 'Attended', 'Est. revenue'],
                events.map((e) => [e.name, e.type, e.date, e.passesSold, e.attended, csvBaht(e.estimatedRevenueSatang)])
              )
            }
          />
        }
      >
        <ShellBanner>
          Estimate, not a ledger total: till-sold event passes carry no back-link to the event they were
          bought for, so revenue here is passes sold × the event's current entry price — not re-derived from
          the sales ledger.
        </ShellBanner>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Event</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Date</TableHead>
              <TableHead className="text-right">Passes sold</TableHead>
              <TableHead className="text-right">Attended</TableHead>
              <TableHead className="text-right">Est. revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.length === 0 && <EmptyRow colSpan={6} />}
            {events.map((e) => (
              <TableRow key={e.eventId}>
                <TableCell>{e.name}</TableCell>
                <TableCell className="capitalize">{e.type}</TableCell>
                <TableCell>{e.date}</TableCell>
                <TableCell className="text-right tabular-nums">{e.passesSold}</TableCell>
                <TableCell className="text-right tabular-nums">{e.attended}</TableCell>
                <TableCell className="text-right tabular-nums">{thbFromSatang(e.estimatedRevenueSatang)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ReportCard>

      <div className="grid gap-5 md:grid-cols-2">
        <ReportCard
          title="Top F&B items"
          action={
            <ExportCsvButton
              disabled={loading || !!error}
              onExport={() =>
                downloadCsv(
                  `fnb-sales-by-item_${filters.startDate}_${filters.endDate}`,
                  ['Item', 'Qty', 'Revenue'],
                  fnbItems.map((i) => [i.name, i.qty, csvBaht(i.revenueSatang)])
                )
              }
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fnbItems.length === 0 && <EmptyRow colSpan={3} />}
              {fnbItems.map((i) => (
                <TableRow key={i.itemId}>
                  <TableCell>{i.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{i.qty}</TableCell>
                  <TableCell className="text-right tabular-nums">{thbFromSatang(i.revenueSatang)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ReportCard>

        <ReportCard
          title="Top merch items"
          action={
            <ExportCsvButton
              disabled={loading || !!error}
              onExport={() =>
                downloadCsv(
                  `merch-sales-by-item_${filters.startDate}_${filters.endDate}`,
                  ['Item', 'Qty', 'Revenue'],
                  merchItems.map((i) => [i.name, i.qty, csvBaht(i.revenueSatang)])
                )
              }
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {merchItems.length === 0 && <EmptyRow colSpan={3} />}
              {merchItems.map((i) => (
                <TableRow key={i.itemId}>
                  <TableCell>{i.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{i.qty}</TableCell>
                  <TableCell className="text-right tabular-nums">{thbFromSatang(i.revenueSatang)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ReportCard>
      </div>
    </div>
  );
}
