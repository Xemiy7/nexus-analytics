import { Loader2 } from 'lucide-react';
import { forwardRef, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Input } from './Field';

interface ComboboxProps<T> {
  id: string;
  /** Text in the input. */
  value: string;
  onInputChange: (value: string) => void;
  options: T[];
  loading?: boolean;
  getKey: (option: T) => string;
  renderOption: (option: T) => ReactNode;
  onSelect: (option: T) => void;
  /** Shown under the options, e.g. "Press Enter to keep 'xyz' as a new customer". */
  emptyText?: string;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  onBlur?: () => void;
  name?: string;
}

/**
 * Text input with a suggestion list (WAI-ARIA combobox pattern, list autocomplete).
 * Typing keeps free text; choosing a suggestion calls `onSelect`. Arrow keys move through
 * suggestions, Enter picks the highlighted one, Escape closes the list.
 */
function ComboboxInner<T>(
  {
    id,
    value,
    onInputChange,
    options,
    loading,
    getKey,
    renderOption,
    onSelect,
    emptyText,
    invalid,
    describedBy,
    placeholder,
    onBlur,
    name,
  }: ComboboxProps<T>,
  ref: React.ForwardedRef<HTMLInputElement>,
) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const showList = open && (loading || options.length > 0 || Boolean(emptyText));

  function choose(option: T) {
    onSelect(option);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Enter' && open && active >= 0 && options[active]) {
      // Picking a suggestion must not submit the surrounding form.
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="relative">
      <Input
        ref={ref}
        id={id}
        name={name}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        invalid={invalid}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onInputChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
          onBlur?.();
        }}
        onKeyDown={onKeyDown}
      />
      {loading && open ? (
        <Loader2
          className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-ink-subtle"
          aria-hidden
        />
      ) : null}
      <ul
        id={listId}
        role="listbox"
        hidden={!showList}
        className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-surface p-1 shadow-pop"
      >
        {options.map((option, index) => (
          <li
            key={getKey(option)}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            // mousedown (not click) so the choice lands before the input's blur closes the list.
            onMouseDown={(e) => {
              e.preventDefault();
              choose(option);
            }}
            onMouseEnter={() => setActive(index)}
            className={cn(
              'cursor-pointer rounded-md px-2.5 py-1.5 text-sm text-ink',
              index === active ? 'bg-accent-soft' : 'hover:bg-canvas',
            )}
          >
            {renderOption(option)}
          </li>
        ))}
        {!loading && options.length === 0 && emptyText ? (
          <li role="presentation" className="px-2.5 py-1.5 text-xs text-ink-subtle">
            {emptyText}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export const Combobox = forwardRef(ComboboxInner) as <T>(
  props: ComboboxProps<T> & { ref?: React.ForwardedRef<HTMLInputElement> },
) => ReturnType<typeof ComboboxInner>;
