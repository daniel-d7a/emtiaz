import { forwardRef, useId } from 'react';

type Props = React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  hint?: string;
  error?: string;
};

export const Input = forwardRef<HTMLInputElement, Props>(function Input(
  {
    label,
    hint,
    error,
    id,
    className = '',
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy =
    [ariaDescribedBy, hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className="block">
      {label && (
        <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-ink-soft">
          {label}
        </label>
      )}
      <input
        {...rest}
        id={inputId}
        ref={ref}
        aria-invalid={error ? true : ariaInvalid}
        aria-describedby={describedBy}
        className={`h-10 w-full rounded-xl border bg-white px-3 outline-none focus:border-primary ${
          error ? 'border-secondary' : 'border-line'
        } ${className}`}
      />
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
