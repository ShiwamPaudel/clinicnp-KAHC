"use client";

/**
 * address-input.tsx — the Address box. Typing "Ita" offers Itahari, Itahara and
 * so on (lib/places). It only ever suggests: whatever is typed is what is
 * saved, and a new address is offered by itself from the next patient on.
 */
import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { matchAddresses } from "@/lib/places";
import { cn } from "@/lib/cn";

export function AddressInput({
  id,
  value,
  onChange,
  className,
}: {
  id?: string;
  value: string;
  onChange: (address: string) => void;
  /** Dress it as the form around it; without this it looks like every other Input. */
  className?: string;
}) {
  const listId = useId();
  const [saved, setSaved] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  /** No room under the box (the counter's window on a small screen): the list opens above it. */
  const [above, setAbove] = useState(false);

  useEffect(() => {
    let gone = false;
    // No connection, or not allowed: the main places are still offered.
    fetch("/api/patients/addresses", { cache: "no-store" })
      .then(async (r) => {
        const body = r.ok ? ((await r.json()) as { addresses?: string[] }) : null;
        if (!gone && body?.addresses) setSaved(body.addresses);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  const matches = open ? matchAddresses(value, saved) : [];
  const typed = value.trim();
  const isNew = !matches.some((m) => m.toLowerCase() === typed.toLowerCase());
  // the last row keeps what was typed, so a new place never becomes a listed one
  const rows = matches.length === 0 ? [] : isNew ? [...matches, typed] : matches;
  const showing = rows.length > 0;

  // Keep the highlighted row in view while arrowing down the list.
  useEffect(() => {
    if (showing) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [showing, active, listId]);

  function choose(address: string) {
    onChange(address);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, Math.max(0, a + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter") {
      // choose, rather than save the patient with half an address
      e.preventDefault();
      choose(rows[active] ?? typed);
    } else if (e.key === "Escape") {
      // close the list, not the window it is in
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  const box = {
    id,
    value,
    role: "combobox",
    autoComplete: "off",
    "aria-expanded": showing,
    "aria-controls": showing ? listId : undefined,
    "aria-autocomplete": "list" as const,
    "aria-activedescendant": showing ? `${listId}-${active}` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange(e.target.value);
      const at = e.target.getBoundingClientRect();
      const under = window.innerHeight - at.bottom;
      setAbove(under < 236 && at.top > under);
      setActive(0);
      setOpen(true);
    },
    onBlur: () => setOpen(false),
    onKeyDown,
  };

  return (
    <div className="relative">
      {className ? <input {...box} className={cn(className, "w-full")} /> : <Input {...box} />}
      {showing && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Addresses"
          className={cn(
            "absolute inset-x-0 z-20 max-h-56 overflow-y-auto rounded-[8px] border border-line bg-cream-50 py-1 shadow-[0_4px_12px_rgb(22_36_27_/_10%)]",
            above ? "bottom-full mb-1" : "top-full mt-1",
          )}
        >
          {rows.map((r, i) => (
            <li
              key={`${i}:${r}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // keep the box focused; a click inside its label must not reach it either
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.preventDefault();
                choose(r);
              }}
              // only a mouse that moves: one resting where the list opens must not take Enter's row
              onMouseMove={(e) => {
                if (e.movementX !== 0 || e.movementY !== 0) setActive(i);
              }}
              className={cn("cursor-pointer px-3 py-2 text-[14px] text-sage-900", i === active && "bg-sage-75")}
            >
              {isNew && i === rows.length - 1 ? <span className="text-sage-600">Use “{r}”</span> : r}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
