import React, { useId, useState } from "react";
import { Calendar, Eye, EyeOff, Search } from "lucide-react";

interface BaseFieldProps {
  label?: string;
  helperText?: string;
  error?: string;
  id?: string;
  className?: string;
}

const FieldWrapper: React.FC<
  BaseFieldProps & { inputId: string; children: React.ReactNode }
> = ({ label, helperText, error, inputId, className = "", children }) => (
  <div className={`space-y-1.5 ${className}`}>
    {label && (
      <label
        htmlFor={inputId}
        className="block text-xs font-medium text-[var(--text-secondary)]"
      >
        {label}
      </label>
    )}
    {children}
    {error ? (
      <p role="alert" className="text-xs text-[var(--error)]">
        {error}
      </p>
    ) : helperText ? (
      <p className="text-xs text-[var(--text-muted)]">{helperText}</p>
    ) : null}
  </div>
);

export interface TextInputProps
  extends React.InputHTMLAttributes<HTMLInputElement>,
    BaseFieldProps {
  leftIcon?: React.ReactNode;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  helperText,
  error,
  id,
  leftIcon,
  className = "",
  ...props
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <FieldWrapper label={label} helperText={helperText} error={error} inputId={inputId}>
      <div className="relative">
        {leftIcon && (
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
            {leftIcon}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          className={`glass-input ${leftIcon ? "pl-10" : ""} ${
            error ? "border-[var(--error)]" : ""
          } ${className}`}
          {...props}
        />
      </div>
    </FieldWrapper>
  );
};

export const EmailInput: React.FC<TextInputProps> = (props) => (
  <TextInput type="email" autoComplete="email" {...props} />
);

export const NumberInput: React.FC<TextInputProps> = (props) => (
  <TextInput type="number" {...props} />
);

export const SearchInput: React.FC<TextInputProps> = ({ placeholder = "Search...", ...props }) => (
  <TextInput
    type="search"
    placeholder={placeholder}
    leftIcon={<Search className="h-4 w-4" />}
    {...props}
  />
);

export const DatePicker: React.FC<TextInputProps> = (props) => (
  <TextInput type="date" leftIcon={<Calendar className="h-4 w-4" />} {...props} />
);

export const PasswordInput: React.FC<TextInputProps> = ({
  label,
  helperText,
  error,
  id,
  className = "",
  ...props
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  const [visible, setVisible] = useState(false);

  return (
    <FieldWrapper label={label} helperText={helperText} error={error} inputId={inputId}>
      <div className="relative">
        <input
          id={inputId}
          type={visible ? "text" : "password"}
          aria-invalid={Boolean(error) || undefined}
          className={`glass-input pr-10 ${error ? "border-[var(--error)]" : ""} ${className}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </FieldWrapper>
  );
};

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    BaseFieldProps {}

export const Textarea: React.FC<TextareaProps> = ({
  label,
  helperText,
  error,
  id,
  className = "",
  rows = 3,
  ...props
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <FieldWrapper label={label} helperText={helperText} error={error} inputId={inputId}>
      <textarea
        id={inputId}
        rows={rows}
        aria-invalid={Boolean(error) || undefined}
        className={`glass-input ${error ? "border-[var(--error)]" : ""} ${className}`}
        {...props}
      />
    </FieldWrapper>
  );
};

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement>,
    BaseFieldProps {
  options?: SelectOption[];
}

export const Select: React.FC<SelectProps> = ({
  label,
  helperText,
  error,
  id,
  options,
  children,
  className = "",
  ...props
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <FieldWrapper label={label} helperText={helperText} error={error} inputId={inputId}>
      <select
        id={inputId}
        aria-invalid={Boolean(error) || undefined}
        className={`glass-input ${error ? "border-[var(--error)]" : ""} ${className}`}
        {...props}
      >
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
    </FieldWrapper>
  );
};

export interface CheckboxProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  description?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  label,
  description,
  id,
  className = "",
  ...props
}) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <label
      htmlFor={inputId}
      className={`inline-flex items-start gap-2.5 cursor-pointer select-none ${className}`}
    >
      <input
        id={inputId}
        type="checkbox"
        className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
        {...props}
      />
      <span>
        <span className="block text-sm font-medium text-[var(--text-primary)]">{label}</span>
        {description && (
          <span className="block text-xs text-[var(--text-muted)]">{description}</span>
        )}
      </span>
    </label>
  );
};

export interface RadioProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
}

export const Radio: React.FC<RadioProps> = ({ label, id, className = "", ...props }) => {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <label
      htmlFor={inputId}
      className={`inline-flex items-center gap-2.5 cursor-pointer select-none text-sm text-[var(--text-primary)] ${className}`}
    >
      <input
        id={inputId}
        type="radio"
        className="h-4 w-4 border-[var(--border-strong)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)]"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
};

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}) => {
  const autoId = useId();
  const switchId = id || autoId;
  return (
    <div className="flex items-center justify-between gap-3">
      {(label || description) && (
        <label htmlFor={switchId} className="cursor-pointer select-none">
          {label && (
            <span className="block text-sm font-medium text-[var(--text-primary)]">{label}</span>
          )}
          {description && (
            <span className="block text-xs text-[var(--text-muted)]">{description}</span>
          )}
        </label>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] disabled:opacity-50 ${
          checked ? "bg-[var(--accent-primary)]" : "bg-slate-300 dark:bg-slate-700"
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
};
