/* Field: one input with its label, help and error (foundations 7.1).
   The label is always visible. The error sits under the field, is tied to it with
   aria-describedby and is announced when it appears. */
import { useId } from 'react';
import type {
  FormHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  Ref,
  SelectHTMLAttributes,
} from 'react';
import { cx } from './cx';
import styles from './fields.module.css';

type FieldFrameProps = {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
};

function describedBy(id: string, hint: string | undefined, error: string | undefined, extra?: string): string | undefined {
  const ids = [extra, hint ? `${id}-hint` : undefined, error ? `${id}-error` : undefined].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function FieldFrame({ id, label, hint, error, children }: FieldFrameProps) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && (
        <span className={styles.hint} id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className={styles.error} id={`${id}-error`} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export type TextFieldProps = {
  label: string;
  hint?: string;
  error?: string;
  /** The unit of the value, shown inside the field after it: "working hours", "a day". Read out with the field. */
  suffix?: string;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>;

export function TextField({ label, hint, error, suffix, id, className, ...rest }: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  const input = (
    <input
      type="text"
      {...rest}
      id={fieldId}
      className={cx(styles.input, suffix ? styles.withSuffix : undefined, className)}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(fieldId, hint, error, [rest['aria-describedby'], suffix ? `${fieldId}-suffix` : undefined].filter(Boolean).join(' ') || undefined)}
    />
  );
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error}>
      {suffix ? (
        <span className={styles.suffixFrame}>
          {input}
          <span className={styles.suffix} id={`${fieldId}-suffix`}>
            {suffix}
          </span>
        </span>
      ) : (
        input
      )}
    </FieldFrame>
  );
}

export type SelectProps = {
  label: string;
  hint?: string;
  error?: string;
  ref?: Ref<HTMLSelectElement>;
} & SelectHTMLAttributes<HTMLSelectElement>;

export function Select({ label, hint, error, id, className, children, ...rest }: SelectProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <FieldFrame id={fieldId} label={label} hint={hint} error={error}>
      <select
        {...rest}
        id={fieldId}
        className={cx(styles.input, styles.select, className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error, rest['aria-describedby'])}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

export type CheckboxProps = {
  label: string;
  ref?: Ref<HTMLInputElement>;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>;

export function Checkbox({ label, className, ...rest }: CheckboxProps) {
  return (
    <label className={cx(styles.checkbox, className)}>
      <input {...rest} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}

export type RadioOption = { value: string; label: string; hint?: string; disabled?: boolean };

export type RadioGroupProps = {
  /** The question, shown as the group's legend. */
  label: string;
  /** Hide the legend visually; it is still read out. */
  hideLabel?: boolean;
  name: string;
  value: string;
  options: RadioOption[];
  onChange(value: string): void;
};

/** One choice out of a few, each with its own explanation under it. A fieldset, so it is read as one question. */
export function RadioGroup({ label, hideLabel = false, name, value, options, onChange }: RadioGroupProps) {
  const id = useId();
  return (
    <fieldset className={styles.radioGroup}>
      <legend className={cx(styles.label, hideLabel && styles.hiddenLegend)}>{label}</legend>
      {options.map((option) => (
        <label key={option.value} className={cx(styles.checkbox, styles.radio)}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            aria-describedby={option.hint ? `${id}-${option.value}` : undefined}
          />
          <span>
            {option.label}
            {option.hint && (
              <span className={styles.hint} id={`${id}-${option.value}`}>
                {option.hint}
              </span>
            )}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export type FormProps = FormHTMLAttributes<HTMLFormElement>;

/** Lays out fields in one column that stops at 480 px (foundations 3.2). */
export function Form({ className, noValidate = true, ...rest }: FormProps) {
  return <form {...rest} noValidate={noValidate} className={cx(styles.form, className)} />;
}
