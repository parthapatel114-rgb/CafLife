"use client";
import { useId, useState } from "react";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { ChevronDown } from "lucide-react";
import { type Caffeine } from "@/lib/model";
import {
  type DrinkMatch,
  activeDrink,
  findDrink,
  keyForName,
  renameDrink,
  resizeDrink,
  servingOptions,
} from "@/lib/servings";

type Option = { label: string; detail?: string };
function Lookup({
  label,
  value,
  items,
  onChange,
  dropdown = false,
}: {
  label: string;
  value: string;
  items: Option[];
  onChange: (value: string, selected: boolean) => void;
  dropdown?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={dropdown ? "field serving-field" : "field"}>
      <label htmlFor={id}>{label}</label>
      <Autocomplete.Root
        open={open && items.length > 0}
        onOpenChange={setOpen}
        items={items}
        itemToStringValue={(item) => item.label}
        value={value}
        onValueChange={(text, event) => onChange(text, event.reason === "item-press")}
        filter={null}
        openOnInputClick={dropdown}
      >
        <Autocomplete.InputGroup className="lookup-control">
          <Autocomplete.Input
            id={id}
            required
            maxLength={120}
            autoComplete="off"
            placeholder={dropdown ? "Select or type a size" : "Find a drink"}
          />
          {dropdown && (
            <Autocomplete.Trigger type="button" aria-label="Show sizes">
              <ChevronDown size={17} />
            </Autocomplete.Trigger>
          )}
        </Autocomplete.InputGroup>
        <Autocomplete.Portal>
          <Autocomplete.Positioner className="lookup-position" sideOffset={5} align="start">
            <Autocomplete.Popup className="lookup-menu">
              <Autocomplete.List>
                {(item: Option) => (
                  <Autocomplete.Item key={item.label} value={item} className="lookup-item">
                    <span>{item.label}</span>
                    {item.detail && <small>{item.detail}</small>}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
    </div>
  );
}

type Props = { value: Caffeine; set: (value: Caffeine) => void; drinks: DrinkMatch[] };
export function DrinkName({ value, set, drinks }: Props) {
  const query = keyForName(value.name);
  const seen = new Set<string>();
  const items = findDrink(value.name, drinks)
    ? []
    : drinks
        .filter(
          (d) => query && [d.name, ...(d.aliases ?? [])].some((n) => keyForName(n).includes(query)),
        )
        .filter((d) => {
          const key = keyForName(d.name);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 6)
        .map((d) => ({
          label: d.name,
          detail: d.id === "favorite" ? "Saved" : d.serving.split(" / ")[0],
        }));
  return (
    <Lookup
      label="Name"
      value={value.name}
      items={items}
      onChange={(name, selected) => set(renameDrink(value, name, drinks, selected))}
    />
  );
}

export function ServingSize({ value, set, drinks }: Props) {
  const match = activeDrink(value, drinks);
  const options = servingOptions(value, match);
  const items = Array.from(new Set(options.map((o) => o.serving)), (label) => {
    const sizes = options.filter((o) => o.serving === label);
    const mg = sizes[0].perServing;
    return { label, detail: sizes.length === 1 && Number.isFinite(mg) ? mg + " mg" : undefined };
  });
  return (
    <Lookup
      label="Serving size"
      dropdown
      value={value.serving}
      items={items}
      onChange={(serving) => set(resizeDrink(value, serving, match))}
    />
  );
}

export function ServingHint({ value, drinks }: Omit<Props, "set">) {
  const match = activeDrink(value, drinks);
  const source = value.preset === match?.id && match?.source;
  return (
    <p className="field-hint" aria-live="polite">
      {source ? (
        <>
          {match.name.startsWith("Starbucks ")
            ? "Starbucks Grande estimate. "
            : "Estimate. Check the label. "}
          <a href={source} target="_blank" rel="noreferrer">
            View source ↗
          </a>
        </>
      ) : value.preset === "favorite" ? (
        "From your saved drinks."
      ) : (
        "Check the label for caffeine per serving."
      )}
    </p>
  );
}
