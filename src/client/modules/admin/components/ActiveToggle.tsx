export function ActiveToggle({
  checked,
  onChange,
  label,
  text = 'Active',
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  text?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`inline-flex min-h-11 items-center gap-2.5 text-[13px] font-medium select-none ${
        disabled ? 'cursor-not-allowed text-muted opacity-35' : 'press cursor-pointer text-ink-soft'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-glow ${
          checked ? 'border-brand-glow/55 bg-brand' : 'border-line-strong bg-sunken'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
          style={{
            transition: 'transform 220ms cubic-bezier(0.34, 1.4, 0.64, 1)',
            willChange: 'transform',
          }}
        />
      </span>
      {text && <span>{text}</span>}
    </label>
  );
}
