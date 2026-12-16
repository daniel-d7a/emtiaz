import { forwardRef, useId, type ReactNode } from 'react';

type Props = React.SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
};

export const Select = forwardRef<HTMLSelectElement, Props>(function Select(
  {
    label,
    hint,
    error,
    id,
    className = '',
    children,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const hintId = `${selectId}-hint`;
  const errorId = `${selectId}-error`;
  const describedBy =
    [ariaDescribedBy, hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="block">
      {label && (
        <label htmlFor={selectId} className="mb-1 block text-sm font-semibold text-ink-soft">
          {label}
        </label>
      )}
      <select
        {...rest}
        id={selectId}
        ref={ref}
        aria-invalid={error ? true : ariaInvalid}
        aria-describedby={describedBy}
        className={`h-10 w-full rounded-xl border bg-white px-3 outline-none focus:border-primary ${
          error ? 'border-secondary' : 'border-line'
        } ${className}`}
      >
        {children}
      </select>
      {hint && (
        <span id={hintId} className="mt-1 block text-xs text-ink-soft">
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} role="alert" className="mt-1 block text-xs font-semibold text-secondary">
          {error}
        </span>
      )}
    </div>
  );
});
