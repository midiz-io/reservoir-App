import * as React from "react";
import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface SearchableSelectProps {
    options: { label: string; value: string }[];
    value: string;
    onValueChange: (value: string) => void;
    placeholder?: string;
    emptyMessage?: string;
    className?: string;
    disabled?: boolean;
}

export function SearchableSelect({
    options,
    value,
    onValueChange,
    placeholder = "Select option...",
    emptyMessage = "No option found.",
    className,
    disabled = false,
}: SearchableSelectProps) {
    const [open, setOpen] = React.useState(false);
    const [search, setSearch] = React.useState("");
    const [highlightedIndex, setHighlightedIndex] = React.useState(0);

    const containerRef = React.useRef<HTMLDivElement>(null);
    const searchInputRef = React.useRef<HTMLInputElement>(null);
    const listRef = React.useRef<HTMLDivElement>(null);

    const selectedOption = React.useMemo(
        () => options.find((option) => option.value === value),
        [options, value]
    );

    const filteredOptions = React.useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return options;
        return options.filter((opt) => opt.label.toLowerCase().includes(q));
    }, [options, search]);

    // Reset search & highlight when opening/closing
    React.useEffect(() => {
        if (open) {
            setSearch("");
            const currentIdx = options.findIndex((o) => o.value === value);
            setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
            // Focus search input after paint (works cleanly inside Radix Dialogs too)
            const id = requestAnimationFrame(() => {
                searchInputRef.current?.focus();
            });
            return () => cancelAnimationFrame(id);
        }
    }, [open, options, value]);

    // Reset highlight when filtered options change
    React.useEffect(() => {
        setHighlightedIndex(0);
    }, [search]);

    // Close when clicking outside this component
    React.useEffect(() => {
        if (!open) return;

        const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };

        document.addEventListener("mousedown", handlePointerDownOutside, true);
        document.addEventListener("touchstart", handlePointerDownOutside, true);
        return () => {
            document.removeEventListener("mousedown", handlePointerDownOutside, true);
            document.removeEventListener("touchstart", handlePointerDownOutside, true);
        };
    }, [open]);

    const handleSelect = (nextValue: string) => {
        onValueChange(nextValue);
        setOpen(false);
        setSearch("");
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlightedIndex((prev) =>
                filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
            );
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlightedIndex((prev) =>
                filteredOptions.length === 0
                    ? 0
                    : (prev - 1 + filteredOptions.length) % filteredOptions.length
            );
        } else if (e.key === "Enter") {
            e.preventDefault();
            const item = filteredOptions[highlightedIndex];
            if (item) {
                handleSelect(item.value);
            }
        } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
        }
    };

    return (
        <div ref={containerRef} className="relative w-full">
            <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                onClick={() => !disabled && setOpen((prev) => !prev)}
                className={cn("w-full justify-between font-normal text-left", className)}
                disabled={disabled}
            >
                <span className={cn("truncate", !selectedOption && "text-muted-foreground")}>
                    {selectedOption ? selectedOption.label : placeholder}
                </span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>

            {open && (
                <div
                    className="absolute left-0 right-0 top-full mt-1 z-[999] rounded-md border bg-popover text-popover-foreground shadow-xl overflow-hidden"
                    onWheel={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center border-b px-3 bg-background">
                        <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                        <input
                            ref={searchInputRef}
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={handleKeyDown}
                            placeholder={placeholder}
                            className="flex h-10 w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearch("");
                                    searchInputRef.current?.focus();
                                }}
                                className="p-1 text-muted-foreground hover:text-foreground"
                                aria-label="Clear search"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </div>

                    <div
                        ref={listRef}
                        role="listbox"
                        className="max-h-60 overflow-y-auto p-1"
                        onWheel={(e) => e.stopPropagation()}
                    >
                        {filteredOptions.length === 0 ? (
                            <div className="py-6 text-center text-sm text-muted-foreground">
                                {emptyMessage}
                            </div>
                        ) : (
                            filteredOptions.map((option, idx) => {
                                const isSelected = option.value === value;
                                const isHighlighted = idx === highlightedIndex;
                                return (
                                    <button
                                        key={`${option.value}-${idx}`}
                                        type="button"
                                        role="option"
                                        aria-selected={isSelected}
                                        onMouseEnter={() => setHighlightedIndex(idx)}
                                        onClick={() => handleSelect(option.value)}
                                        className={cn(
                                            "relative flex w-full cursor-pointer select-none items-center rounded-sm px-2.5 py-2 text-sm text-left outline-none transition-colors",
                                            isHighlighted
                                                ? "bg-primary text-primary-foreground"
                                                : isSelected
                                                    ? "bg-accent text-accent-foreground font-medium"
                                                    : "hover:bg-accent hover:text-accent-foreground"
                                        )}
                                    >
                                        <Check
                                            className={cn(
                                                "mr-2 h-4 w-4 shrink-0",
                                                isSelected ? "opacity-100" : "opacity-0"
                                            )}
                                        />
                                        <span className="truncate">{option.label}</span>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
