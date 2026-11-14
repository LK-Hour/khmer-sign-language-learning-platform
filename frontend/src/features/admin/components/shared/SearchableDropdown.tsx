"use client";

import { useCallback, useState } from "react";
import {
  Autocomplete,
  CircularProgress,
  TextField,
  Typography,
} from "@mui/material";
import { useSearchOptions } from "../../hooks/useSearchOptions";
import { useTranslation } from "@/i18n/useTranslation";

export interface SearchableDropdownProps<T> {
  label: string;
  value: T | null;
  onChange: (value: T | null) => void;
  fetchOptions: (query: string) => Promise<T[]>;
  getOptionLabel: (option: T) => string;
  getOptionKey: (option: T) => string | number;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
  placeholder?: string;
  /**
   * For "add to a list" pickers whose `value` stays null after choosing: clear the typed text
   * and refresh the options once an item is picked, so the next one can be chosen straight away.
   * Without it the chosen label stays in the box and filters the list to nothing.
   */
  clearOnSelect?: boolean;
  /**
   * Don't render a visible label: the field sits under its own section caption. The label
   * is kept as the accessible name and shown as the placeholder instead.
   */
  hideLabel?: boolean;
}

/**
 * Searchable dropdown component for foreign key and single-select fields.
 * Wraps MUI Autocomplete with debounced API search via useSearchOptions.
 * Displays bilingual labels (e.g., "name_en · name_kh") and supports
 * full keyboard navigation (arrow keys, Enter, Escape).
 */
export default function SearchableDropdown<T>({
  label,
  value,
  onChange,
  fetchOptions,
  getOptionLabel,
  getOptionKey,
  required = false,
  error = false,
  helperText,
  disabled = false,
  placeholder,
  clearOnSelect = false,
  hideLabel = false,
}: SearchableDropdownProps<T>) {
  const { t } = useTranslation();
  const { options, loading, search } = useSearchOptions<T>({
    fetcher: fetchOptions,
    debounceMs: 300,
    initialFetch: true,
  });

  // Only used (controlled) when `clearOnSelect` is set; otherwise MUI manages the text itself.
  const [typed, setTyped] = useState("");

  const handleInputChange = useCallback(
    (_event: React.SyntheticEvent, inputValue: string, reason: string) => {
      if (clearOnSelect) {
        // "selectOption"/"reset" is MUI writing the chosen option's label into the box.
        const picked = reason === "selectOption" || reason === "reset";
        const next = picked ? "" : inputValue;
        setTyped(next);
        if (reason === "input" || reason === "clear" || picked) search(next);
        return;
      }
      if (reason === "input") {
        search(inputValue);
      }
    },
    [search, clearOnSelect],
  );

  return (
    <Autocomplete<T, false, false, false>
      value={value}
      inputValue={clearOnSelect ? typed : undefined}
      onChange={(_event, newValue) => onChange(newValue)}
      onInputChange={handleInputChange}
      options={options}
      getOptionLabel={getOptionLabel}
      getOptionKey={(option) => String(getOptionKey(option))}
      isOptionEqualToValue={(option, val) =>
        getOptionKey(option) === getOptionKey(val)
      }
      loading={loading}
      disabled={disabled}
      noOptionsText={
        <Typography variant="body2" color="text.secondary">
          {t("ADMIN.NO_RESULTS")}
        </Typography>
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label={hideLabel ? undefined : label}
          placeholder={hideLabel ? label : placeholder}
          required={required}
          error={error}
          helperText={helperText}
          slotProps={{
            ...params.slotProps,
            htmlInput: hideLabel
              ? { ...params.slotProps.htmlInput, "aria-label": label }
              : params.slotProps.htmlInput,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {loading && <CircularProgress color="inherit" size={18} />}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
