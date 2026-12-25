"use client";

import { useCallback, useMemo } from "react";
import { DataGrid, type GridColumn, type Option } from "@/components/grid/data-grid";
import { useSheet, type SheetRow } from "@/components/grid/use-sheet";
import { RowStatusCell } from "@/components/grid/row-status";
import { GROUPS } from "@/lib/books/constants";
import { OTHER_SERIES, VCH_SERIES } from "@/lib/books/voucher";
import { deleteTxnType, saveTxnType } from "@/lib/books/actions";

export interface RuleRow extends SheetRow {
  name: string;
  fromGroups: string[];
  toGroups: string[];
  needsQty: boolean;
  needsBill: boolean;
  needsBatch: boolean;
  needsParty: boolean;
  needsNarration: boolean;
  vchSeries: string;
  isActive: boolean;
  used: number;
}

const GROUP_OPTIONS: Option[] = GROUPS.map((g) => ({ value: g, label: g }));

export function RulesSheet({ rows }: { rows: RuleRow[] }) {
  const sheet = useSheet<RuleRow>({
    saved: rows,
    isEmpty: (r) => !r.name.trim(),
    blank: (key) => ({ key, id: null, name: "", fromGroups: [], toGroups: [], needsQty: false, needsBill: false, needsBatch: false, needsParty: false, needsNarration: false, vchSeries: OTHER_SERIES, isActive: true, used: 0 }),
    save: (r) => saveTxnType({ ...r }),
    remove: deleteTxnType,
    describe: (r) => `transaction type "${r.name}"`,
  });

  const columns = useMemo<GridColumn<RuleRow>[]>(() => {
    const flag = (key: keyof RuleRow, header: string, title: string, width = 70): GridColumn<RuleRow> => ({
      key: key as string,
      header,
      title,
      width,
      kind: "checkbox",
      align: "center",
      text: (r) => (r[key] ? "Yes" : ""),
      value: (r) => !!r[key],
      choose: (r, v) => ({ ...r, [key]: !!v }),
    });
    return [
      { key: "name", header: "Transaction Type", width: 210, kind: "text", text: (r) => r.name, parse: (r, s) => (s.trim() ? { ...r, name: s.trim() } : "Name cannot be blank") },
      {
        key: "from",
        header: "FROM account must be",
        width: 270,
        kind: "multiselect",
        text: (r) => r.fromGroups.join(" or ") || "anything",
        value: (r) => r.fromGroups,
        options: () => GROUP_OPTIONS,
        choose: (r, v) => ({ ...r, fromGroups: (v as string[]) ?? [] }),
      },
      {
        key: "to",
        header: "TO account must be",
        width: 270,
        kind: "multiselect",
        text: (r) => r.toGroups.join(" or ") || "anything",
        value: (r) => r.toGroups,
        options: () => GROUP_OPTIONS,
        choose: (r, v) => ({ ...r, toGroups: (v as string[]) ?? [] }),
      },
      flag("needsQty", "Quantity?", "Check asks for a quantity - only where goods physically move"),
      flag("needsBill", "Bill No?", "Check asks for the Bill No (credit sales)"),
      flag("needsBatch", "Batch No?", "Check asks for the Batch No (mill charges)"),
      flag("needsParty", "Party?", "Check asks for the Party (e.g. the lender on Interest Paid)"),
      flag("needsNarration", "Narration?", "Check asks for a narration - where the type alone does not say what it was for", 80),
      {
        key: "series",
        header: "Numbering",
        title: "Which numbers its Daybook entries get: S-0001, P-0001 or V-0001. A change here is for new entries only.",
        width: 116,
        kind: "select",
        text: (r) => VCH_SERIES.find((s) => s.value === r.vchSeries)?.label ?? "",
        value: (r) => r.vchSeries,
        options: () => VCH_SERIES.map((s) => ({ ...s })),
        choose: (r, v) => ({ ...r, vchSeries: (v as string) || OTHER_SERIES }),
      },
      flag("isActive", "Active", "Untick to hide from the Daybook dropdown", 56),
      { key: "used", header: "Entries", width: 64, kind: "readonly", align: "right", text: (r) => (r.used ? String(r.used) : "") },
    ];
  }, []);

  const ref = useMemo(() => ({ rows: sheet.rows }), [sheet.rows]);
  const onChange = useCallback((_: number, r: RuleRow) => sheet.onChange(r), [sheet.onChange]);
  const onRowLeave = useCallback((i: number) => sheet.onRowLeave(ref.rows[i]), [sheet.onRowLeave, ref]);
  const st = sheet.status;
  const rowEnd = useCallback(
    (r: RuleRow) => <RowStatusCell status={st.get(r.key)} canDelete={(!!r.id && !r.used) || st.has(r.key)} onDelete={() => sheet.onDelete(r)} />,
    [st, sheet.onDelete],
  );

  return (
    <section className="flex h-[62vh] min-h-[380px] flex-col">
      <div className="mb-2 flex flex-wrap items-baseline gap-3">
        <h1 className="page-title">Rules — which kind of account belongs on each side</h1>
        <span className="hidden text-sm text-gray-500 md:inline">
          The Daybook Check column reads this table, and the FROM / TO dropdowns list the allowed accounts first. It warns; it never blocks.
          Add a new transaction type on the blank row.
        </span>
      </div>
      <DataGrid className="flex-1" rows={sheet.rows} columns={columns} rowKey={(r) => r.key} onChange={onChange} onRowLeave={onRowLeave} status={sheet.status} rowEnd={rowEnd} rowEndWidth={44} />
    </section>
  );
}
