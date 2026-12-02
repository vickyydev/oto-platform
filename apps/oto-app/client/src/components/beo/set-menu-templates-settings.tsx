import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogBody,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  ChevronDown,
  ChevronUp,
  X,
  ListChecks,
} from "lucide-react";
import { TillCodeMark, TillMenuContext, TillMenuPick, useTillMenu } from "./till-menu-picker";
import {
  KITCHEN_NAME_MAX,
  KITCHEN_NAMES_MISSING,
  KITCHEN_PORTIONS_MAX,
  kitchenNameOf,
  kitchenNamesMissingWords,
  portionsCount,
  portionsOf,
  setMenuKitchenNamesOf,
} from "@shared/setMenuKitchenNames";

/**
 * One item of a set menu (`beo_set_menu_templates.items`, documented beside the
 * table in server/db/coreSchema.ts). `productCode` is the till catalogue's code
 * (CF-24), `optionProductCodes` a choice group's code per option, `qty` the
 * portions the party gets and `note` a printed rule for the kitchen; all four
 * are optional, so an item saved before them reads as it always did.
 *
 * SCRUM-1098 (BEO redesign F4, D14 C): beside each item always included and
 * each option of a choice group, the kitchen's own name and its portions
 * (`kitchenName` / `portions`, `optionKitchenNames` / `optionPortions`), read
 * only by the kitchen's papers (shared/setMenuKitchenNames.ts). The option's
 * own words, its till code, the family's link and booked parties stay as they
 * are; a set menu prints the kitchen's names once every choice has one, and
 * says "Kitchen names missing" until then.
 */
type SetMenuItemExtras = {
  productCode?: string | null;
  qty?: number | null;
  note?: string | null;
  kitchenName?: string | null;
  portions?: number | null;
};

type SetMenuTemplateItem =
  | ({ id: string; type: "always_included"; label: string } & SetMenuItemExtras)
  | ({
      id: string;
      type: "choice_group";
      label: string;
      options: string[];
      allowMultiple: boolean;
      optionProductCodes?: Record<string, string | null>;
      optionKitchenNames?: Record<string, string | null>;
      optionPortions?: Record<string, number | null>;
    } & SetMenuItemExtras);

type SetMenuTemplate = {
  id: string;
  name: string;
  items: SetMenuTemplateItem[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

function newItemId() {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

const blankToNull = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** A kitchen name as it is saved: trimmed, single-spaced, at most its length; empty is none. */
const kitchenNameToSave = (value: string | null | undefined) => {
  const name = blankToNull(value)?.replace(/\s+/g, " ").slice(0, KITCHEN_NAME_MAX).trim();
  return name ? name : null;
};

/** What a box of portions holds: a whole number in its bounds, else none. */
const portionsFromBox = (value: string) => (value === "" ? null : Number(value));

/**
 * The item as it is saved: an empty code, quantity, note, kitchen name or
 * portions is left out rather than stored blank, and a choice group keeps
 * codes, kitchen names and portions only for options it still has.
 */
function cleanItem(item: SetMenuTemplateItem): SetMenuTemplateItem {
  const { productCode, qty, note, kitchenName, portions, ...rest } = item;
  const cleaned: SetMenuTemplateItem = { ...rest } as SetMenuTemplateItem;
  const code = blankToNull(productCode);
  if (code) cleaned.productCode = code;
  if (qty != null && Number.isInteger(qty) && qty > 0) cleaned.qty = qty;
  const cleanNote = blankToNull(note);
  if (cleanNote) cleaned.note = cleanNote;
  if (cleaned.type === "always_included") {
    const name = kitchenNameToSave(kitchenName);
    if (name) cleaned.kitchenName = name;
    const count = portionsCount(portions);
    if (count !== null) cleaned.portions = count;
  }
  if (cleaned.type === "choice_group") {
    const codes = Object.fromEntries(
      cleaned.options
        .map((option) => [option, blankToNull(cleaned.optionProductCodes?.[option])] as const)
        .filter(([, optionCode]) => optionCode),
    );
    if (Object.keys(codes).length > 0) cleaned.optionProductCodes = codes;
    else delete cleaned.optionProductCodes;
    const names = Object.fromEntries(
      cleaned.options
        .map((option) => [option, kitchenNameToSave(cleaned.optionKitchenNames?.[option])] as const)
        .filter(([, name]) => name),
    );
    if (Object.keys(names).length > 0) cleaned.optionKitchenNames = names;
    else delete cleaned.optionKitchenNames;
    const counts = Object.fromEntries(
      cleaned.options
        .map((option) => [option, portionsCount(cleaned.optionPortions?.[option])] as const)
        .filter(([, count]) => count !== null),
    );
    if (Object.keys(counts).length > 0) cleaned.optionPortions = counts;
    else delete cleaned.optionPortions;
  }
  return cleaned;
}

/** The kitchen's names of an item as the list shows them: "Margherita × 1 · Hawaiian × 1"; null for none. */
function kitchenNamesLine(item: SetMenuTemplateItem): string | null {
  const one = (option: string | null) => {
    const name = kitchenNameOf(item, option);
    const portions = portionsOf(item, option);
    return name ? `${name}${portions !== null ? ` × ${portions}` : ""}` : null;
  };
  const parts = item.type === "always_included" ? [one(null)] : item.options.map((option) => one(option));
  const named = parts.filter((part): part is string => part !== null);
  return named.length > 0 ? named.join(" · ") : null;
}

/** An option's per-option value moved to its new text when the option is retyped. */
function renamedKey<T>(map: Record<string, T> | undefined, from: string, to: string): Record<string, T> | undefined {
  if (!map || !(from in map)) return map;
  const next = { ...map, [to]: map[from]! };
  delete next[from];
  return next;
}

/**
 * SCRUM-1098 (F4): the kitchen's own name and portions for one item or option, under it. Read
 * only by the kitchen's papers; the family and the POS keep the option's own words.
 */
function KitchenNameRow({
  name,
  portions,
  onName,
  onPortions,
  testId,
  indent = "pl-2",
}: {
  name: string | null | undefined;
  portions: number | null | undefined;
  onName: (value: string) => void;
  onPortions: (value: number | null) => void;
  testId: string;
  indent?: string;
}) {
  return (
    <div className={`flex items-center gap-1 ${indent}`} data-testid={`row-set-menu-kitchen-${testId}`}>
      <span className="w-20 shrink-0 text-[10px] text-muted-foreground">Kitchen print</span>
      <Input
        className="flex-1 h-6 text-xs"
        value={name ?? ""}
        maxLength={KITCHEN_NAME_MAX}
        onChange={(e) => onName(e.target.value)}
        placeholder="Kitchen name (e.g. Chicken Fried Rice)"
        title="What the kitchen print calls it. Only the kitchen's papers read it."
        data-testid={`input-set-menu-kitchen-name-${testId}`}
      />
      <Input
        className="w-20 h-6 text-xs"
        type="number"
        min="1"
        max={String(KITCHEN_PORTIONS_MAX)}
        value={portions ?? ""}
        onChange={(e) => onPortions(portionsFromBox(e.target.value))}
        placeholder="Portions"
        title="How many portions the kitchen makes for one choice of it"
        data-testid={`input-set-menu-kitchen-portions-${testId}`}
      />
    </div>
  );
}

function ItemEditor({
  item,
  onChange,
  onRemove,
}: {
  item: SetMenuTemplateItem;
  onChange: (updated: SetMenuTemplateItem) => void;
  onRemove: () => void;
}) {
  const [newOption, setNewOption] = useState("");

  return (
    <div className="border rounded-md p-3 space-y-2 bg-muted/30">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border cursor-pointer transition-colors ${
            item.type === "always_included"
              ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/30 dark:text-emerald-400"
              : "bg-blue-500/15 text-blue-600 border-blue-500/30 dark:text-blue-400"
          }`}
          onClick={() =>
            onChange(
              item.type === "always_included"
                ? { id: item.id, type: "choice_group", label: item.label, options: [], allowMultiple: false }
                : { id: item.id, type: "always_included", label: item.label }
            )
          }
        >
          {item.type === "always_included" ? "ALWAYS INCL" : "CHOICE"}
        </button>
        <Input
          className="flex-1 h-7 text-xs"
          value={item.label}
          onChange={(e) => onChange({ ...item, label: e.target.value } as SetMenuTemplateItem)}
          placeholder={item.type === "always_included" ? "Item name (e.g. Pasta)" : "Group name (e.g. Pizza Flavour)"}
        />
        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={onRemove}>
          <X className="h-3 w-3" />
        </Button>
      </div>
      <div className="flex items-center gap-1 pl-2">
        <Input
          className="w-24 h-6 text-xs"
          value={item.productCode ?? ""}
          onChange={(e) => onChange({ ...item, productCode: e.target.value } as SetMenuTemplateItem)}
          placeholder={item.type === "choice_group" ? "Code (all)" : "Code"}
          title="Till product code, e.g. CF-24"
          data-testid={`input-set-menu-item-code-${item.id}`}
        />
        {/* SCRUM-905: the till's menu for this code; the item's own words are never renamed. */}
        <TillMenuPick
          code={item.productCode}
          onPick={(picked) =>
            onChange({
              ...item,
              productCode: picked.code,
              // An item with no name yet takes the till's; a choice group's name is its question, never a dish.
              label: item.label.trim() || item.type !== "always_included" ? item.label : picked.name,
            } as SetMenuTemplateItem)
          }
          onClear={() => onChange({ ...item, productCode: null } as SetMenuTemplateItem)}
          testId={`button-set-menu-item-till-${item.id}`}
        />
        <TillCodeMark code={item.productCode} testId={`text-set-menu-item-code-dead-${item.id}`} />
        <Input
          className="w-16 h-6 text-xs"
          type="number"
          min="1"
          value={item.qty ?? ""}
          onChange={(e) =>
            onChange({ ...item, qty: e.target.value === "" ? null : parseInt(e.target.value, 10) } as SetMenuTemplateItem)
          }
          placeholder="Qty"
          data-testid={`input-set-menu-item-qty-${item.id}`}
        />
        <Input
          className="flex-1 h-6 text-xs"
          value={item.note ?? ""}
          onChange={(e) => onChange({ ...item, note: e.target.value } as SetMenuTemplateItem)}
          placeholder="Kitchen note (optional)"
          data-testid={`input-set-menu-item-note-${item.id}`}
        />
      </div>
      {item.type === "always_included" && (
        <KitchenNameRow
          name={item.kitchenName}
          portions={item.portions}
          onName={(kitchenName) => onChange({ ...item, kitchenName } as SetMenuTemplateItem)}
          onPortions={(portions) => onChange({ ...item, portions } as SetMenuTemplateItem)}
          testId={item.id}
        />
      )}
      {item.type === "choice_group" && (
        <div className="pl-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <Switch
              checked={item.allowMultiple}
              onCheckedChange={(v) => onChange({ ...item, allowMultiple: v } as SetMenuTemplateItem)}
              id={`multi-${item.id}`}
            />
            <label htmlFor={`multi-${item.id}`} className="text-xs text-muted-foreground cursor-pointer">
              Allow multiple choices
            </label>
          </div>
          <div className="space-y-1">
            {item.options.map((opt, i) => (
              <div key={i} className="space-y-0.5">
              <div className="flex items-center gap-1">
                <span className="text-xs text-muted-foreground w-4 shrink-0">•</span>
                <Input
                  className="flex-1 h-6 text-xs"
                  value={opt}
                  onChange={(e) => {
                    const updated = [...item.options];
                    updated[i] = e.target.value;
                    const codes = { ...(item.optionProductCodes ?? {}) };
                    if (opt in codes) {
                      codes[e.target.value] = codes[opt];
                      delete codes[opt];
                    }
                    onChange({
                      ...item,
                      options: updated,
                      optionProductCodes: codes,
                      optionKitchenNames: renamedKey(item.optionKitchenNames, opt, e.target.value),
                      optionPortions: renamedKey(item.optionPortions, opt, e.target.value),
                    } as SetMenuTemplateItem);
                  }}
                  placeholder="Option..."
                />
                <Input
                  className="w-24 h-6 text-xs"
                  value={item.optionProductCodes?.[opt] ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...item,
                      optionProductCodes: { ...(item.optionProductCodes ?? {}), [opt]: e.target.value },
                    } as SetMenuTemplateItem)
                  }
                  placeholder="Code"
                  title="Till product code for this option"
                  data-testid={`input-set-menu-option-code-${item.id}-${i}`}
                />
                <TillMenuPick
                  code={item.optionProductCodes?.[opt]}
                  onPick={(picked) =>
                    onChange({
                      ...item,
                      optionProductCodes: { ...(item.optionProductCodes ?? {}), [opt]: picked.code },
                    } as SetMenuTemplateItem)
                  }
                  onClear={() =>
                    onChange({
                      ...item,
                      optionProductCodes: { ...(item.optionProductCodes ?? {}), [opt]: null },
                    } as SetMenuTemplateItem)
                  }
                  testId={`button-set-menu-option-till-${item.id}-${i}`}
                />
                <TillCodeMark code={item.optionProductCodes?.[opt]} testId={`text-set-menu-option-code-dead-${item.id}-${i}`} />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground"
                  onClick={() => {
                    const updated = item.options.filter((_, idx) => idx !== i);
                    onChange({ ...item, options: updated } as SetMenuTemplateItem);
                  }}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
              <KitchenNameRow
                name={item.optionKitchenNames?.[opt]}
                portions={item.optionPortions?.[opt]}
                onName={(name) => onChange({ ...item, optionKitchenNames: { ...(item.optionKitchenNames ?? {}), [opt]: name } } as SetMenuTemplateItem)}
                onPortions={(count) => onChange({ ...item, optionPortions: { ...(item.optionPortions ?? {}), [opt]: count } } as SetMenuTemplateItem)}
                testId={`${item.id}-${i}`}
                indent="pl-5"
              />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <Input
              className="flex-1 h-6 text-xs"
              value={newOption}
              onChange={(e) => setNewOption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newOption.trim()) {
                  onChange({ ...item, options: [...item.options, newOption.trim()] } as SetMenuTemplateItem);
                  setNewOption("");
                }
              }}
              placeholder="Add option, press Enter..."
            />
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-xs"
              disabled={!newOption.trim()}
              onClick={() => {
                if (newOption.trim()) {
                  onChange({ ...item, options: [...item.options, newOption.trim()] } as SetMenuTemplateItem);
                  setNewOption("");
                }
              }}
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function SetMenuTemplatesSettings() {
  const { toast } = useToast();
  const [showDialog, setShowDialog] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<SetMenuTemplate | null>(null);
  const [formName, setFormName] = useState("");
  const [formItems, setFormItems] = useState<SetMenuTemplateItem[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const { data: templates = [], isLoading } = useQuery<SetMenuTemplate[]>({
    queryKey: ["/api/beo/set-menu-templates"],
  });
  // SCRUM-905: the till's menu at every park the person may open, for the code pickers and their
  // "No longer on the till" marks. A template is the park group's, so a code live at any park is live.
  const tillMenu = useTillMenu(null, { enabled: true, editable: true, allParks: true });

  const createMutation = useMutation({
    mutationFn: (data: { name: string; items: SetMenuTemplateItem[] }) =>
      apiRequest("POST", "/api/beo/set-menu-templates", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/beo/set-menu-templates"] });
      setShowDialog(false);
      toast({ title: "Set menu template created" });
    },
    onError: () => toast({ title: "Failed to create template", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: { name: string; items: SetMenuTemplateItem[] } }) =>
      apiRequest("PUT", `/api/beo/set-menu-templates/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/beo/set-menu-templates"] });
      setShowDialog(false);
      toast({ title: "Set menu template updated" });
    },
    onError: () => toast({ title: "Failed to update template", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/beo/set-menu-templates/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/beo/set-menu-templates"] });
      toast({ title: "Template deactivated" });
    },
    onError: () => toast({ title: "Failed to deactivate template", variant: "destructive" }),
  });

  const openNew = () => {
    setEditingTemplate(null);
    setFormName("");
    setFormItems([]);
    setShowDialog(true);
  };

  const openEdit = (t: SetMenuTemplate) => {
    setEditingTemplate(t);
    setFormName(t.name);
    setFormItems(t.items || []);
    setShowDialog(true);
  };

  const handleSave = () => {
    if (!formName.trim()) {
      toast({ title: "Name is required", variant: "destructive" });
      return;
    }
    const payload = { name: formName.trim(), items: formItems.map(cleanItem) };
    if (editingTemplate) {
      updateMutation.mutate({ id: editingTemplate.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const addItem = (type: "always_included" | "choice_group") => {
    const newItem: SetMenuTemplateItem =
      type === "always_included"
        ? { id: newItemId(), type: "always_included", label: "" }
        : { id: newItemId(), type: "choice_group", label: "", options: [], allowMultiple: false };
    setFormItems((prev) => [...prev, newItem]);
  };

  const updateItem = (idx: number, updated: SetMenuTemplateItem) => {
    setFormItems((prev) => prev.map((item, i) => (i === idx ? updated : item)));
  };

  const removeItem = (idx: number) => {
    setFormItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <TillMenuContext.Provider value={tillMenu}>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Set Menu Templates</CardTitle>
            <CardDescription>
              Create reusable kids set menu templates with always-included items and choice groups (e.g. pick a pizza flavour).
            </CardDescription>
          </div>
          <Button onClick={openNew} data-testid="button-add-set-menu-template">
            <Plus className="h-4 w-4 mr-2" />
            Add Template
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : templates.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No set menu templates yet. Create one to attach it to a BEO's kids menu.
            </div>
          ) : (
            <div className="space-y-2">
              {templates.map((tmpl) => {
                const isExpanded = expandedIds.has(tmpl.id);
                const items = (tmpl.items || []) as SetMenuTemplateItem[];
                // SCRUM-1098 (F4, R6): until every choice has a kitchen name the set menu prints as before.
                const kitchen = setMenuKitchenNamesOf(items);
                return (
                  <div
                    key={tmpl.id}
                    className={`border rounded-md ${!tmpl.isActive ? "opacity-50" : ""}`}
                    data-testid={`set-menu-template-${tmpl.id}`}
                  >
                    <div className="flex items-center justify-between p-3">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <ListChecks className="h-4 w-4 text-emerald-500 shrink-0" />
                        <span className="font-medium text-sm truncate">{tmpl.name}</span>
                        {!tmpl.isActive && <Badge variant="secondary" className="text-xs">Inactive</Badge>}
                        <Badge variant="outline" className="text-xs shrink-0">
                          {items.length} item{items.length !== 1 ? "s" : ""}
                        </Badge>
                        {kitchen.state === "missing" && (
                          <Badge
                            variant="outline"
                            className="text-xs shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                            title={kitchenNamesMissingWords(kitchen) ?? undefined}
                            data-testid={`badge-kitchen-names-missing-${tmpl.id}`}
                          >
                            {KITCHEN_NAMES_MISSING}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => toggleExpand(tmpl.id)}
                          data-testid={`toggle-template-${tmpl.id}`}
                        >
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => openEdit(tmpl)}
                          data-testid={`edit-template-${tmpl.id}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => deleteMutation.mutate(tmpl.id)}
                          disabled={!tmpl.isActive}
                          data-testid={`delete-template-${tmpl.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    {isExpanded && items.length > 0 && (
                      <div className="px-3 pb-3 border-t space-y-1 pt-2">
                        {kitchen.state === "missing" && (
                          <p className="text-xs text-amber-700 dark:text-amber-400" data-testid={`text-kitchen-names-missing-${tmpl.id}`}>
                            {kitchenNamesMissingWords(kitchen)}
                          </p>
                        )}
                        {items.map((item, i) => (
                          <div key={item.id || i} className="flex items-start gap-2 text-sm py-0.5">
                            <Badge
                              variant="outline"
                              className={`text-[10px] px-1.5 shrink-0 mt-0.5 ${
                                item.type === "always_included"
                                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                                  : "bg-blue-500/10 text-blue-600 border-blue-500/30"
                              }`}
                            >
                              {item.type === "always_included" ? "ALWAYS" : "CHOICE"}
                            </Badge>
                            <div>
                              <span>{item.label}</span>
                              {item.qty != null && <span className="ml-1 font-medium">×{item.qty}</span>}
                              {item.productCode && (
                                <span className="text-xs text-muted-foreground ml-1 font-mono">{item.productCode}</span>
                              )}
                              <TillCodeMark code={item.productCode} className="ml-1" testId={`text-set-menu-view-code-dead-${item.id}`} />
                              {item.type === "choice_group" && item.options.length > 0 && (
                                <span className="text-xs text-muted-foreground ml-1">
                                  ({item.options
                                    .map((option) => {
                                      const code = item.optionProductCodes?.[option];
                                      return code ? `${option} ${code}` : option;
                                    })
                                    .join(" / ")})
                                  {item.allowMultiple && " — multi-select"}
                                </span>
                              )}
                              {item.type === "choice_group" &&
                                item.options.map((option, oi) => (
                                  <TillCodeMark
                                    key={option}
                                    code={item.optionProductCodes?.[option]}
                                    name={option}
                                    className="ml-1"
                                    testId={`text-set-menu-view-option-code-dead-${item.id}-${oi}`}
                                  />
                                ))}
                              {item.note && <p className="text-xs text-muted-foreground">{item.note}</p>}
                              {kitchenNamesLine(item) && (
                                <p className="text-xs text-muted-foreground" data-testid={`text-set-menu-view-kitchen-${item.id}`}>
                                  Kitchen print: {kitchenNamesLine(item)}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showDialog} onOpenChange={(open) => { if (!open) setShowDialog(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingTemplate ? "Edit Set Menu Template" : "New Set Menu Template"}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Template Name *</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Standard Birthday Package"
                data-testid="input-set-menu-template-name"
              />
            </div>
            <div className="space-y-2">
              <Label>Items</Label>
              {/* SCRUM-1098 (F4): the kitchen's names and portions are for the kitchen's papers only. */}
              <p className="text-xs text-muted-foreground" data-testid="text-set-menu-kitchen-hint">
                Kitchen print: the kitchen&apos;s name and portions for each choice. The family&apos;s menu link and the POS keep each choice&apos;s own words.
              </p>
              {kitchenNamesMissingWords(setMenuKitchenNamesOf(formItems)) && (
                <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="text-kitchen-names-missing-form">
                  {kitchenNamesMissingWords(setMenuKitchenNamesOf(formItems))}
                </p>
              )}
              <div className="space-y-2">
                {formItems.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-3 border border-dashed rounded-md">
                    No items yet. Add always-included items or choice groups below.
                  </p>
                )}
                {formItems.map((item, idx) => (
                  <ItemEditor
                    key={item.id}
                    item={item}
                    onChange={(updated) => updateItem(idx, updated)}
                    onRemove={() => removeItem(idx)}
                  />
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => addItem("always_included")}
                  data-testid="button-add-always-included"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Always Included
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => addItem("choice_group")}
                  data-testid="button-add-choice-group"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Choice Group
                </Button>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={createMutation.isPending || updateMutation.isPending}
              data-testid="button-save-set-menu-template"
            >
              {(createMutation.isPending || updateMutation.isPending) && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              {editingTemplate ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TillMenuContext.Provider>
  );
}
