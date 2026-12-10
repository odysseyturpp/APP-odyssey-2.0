import * as React from 'react';
import { formatBrlFromCentavos, fromCentavos, parsePtBrNumber, toCentavos } from '../../lib/odyssey/money';
import { cn } from '../../lib/utils';

export interface CurrencyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'defaultValue' | 'onChange'
  > {
  value?: number | string | null;
  valueCentavos?: number | null;
  onValueChange?: (reais: number, centavos: number, formatted: string) => void;
  onRawStringChange?: (reaisDecimalString: string) => void;
  allowEmpty?: boolean;
}

function resolveInitialCentavos(
  value: number | string | null | undefined,
  valueCentavos: number | null | undefined,
  allowEmpty: boolean
): { isEmpty: boolean; centavos: number } {
  if (typeof valueCentavos === 'number' && Number.isFinite(valueCentavos)) {
    return { isEmpty: false, centavos: Math.max(0, Math.round(valueCentavos)) };
  }
  if (value === null || value === undefined || value === '') {
    return { isEmpty: allowEmpty, centavos: 0 };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return { isEmpty: allowEmpty, centavos: 0 };
    return { isEmpty: false, centavos: Math.max(0, toCentavos(value)) };
  }
  const str = String(value).trim();
  if (!str) {
    return { isEmpty: allowEmpty, centavos: 0 };
  }
  const parsed = parsePtBrNumber(str);
  return { isEmpty: false, centavos: Math.max(0, toCentavos(parsed)) };
}

export const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  (
    {
      className,
      value,
      valueCentavos,
      onValueChange,
      onRawStringChange,
      allowEmpty = false,
      placeholder = 'R$ 0,00',
      onKeyDown,
      onPaste,
      ...props
    },
    ref
  ) => {
    const resolved = resolveInitialCentavos(value, valueCentavos, allowEmpty);
    const displayValue = resolved.isEmpty ? '' : formatBrlFromCentavos(resolved.centavos);

    const emitCentavos = (nextCentavos: number, empty = false) => {
      const clamped = Math.max(0, Math.min(Math.round(nextCentavos), 99999999999));
      if (empty) {
        onValueChange?.(0, 0, '');
        onRawStringChange?.('');
        return;
      }
      const reais = fromCentavos(clamped);
      onValueChange?.(reais, clamped, formatBrlFromCentavos(clamped));
      onRawStringChange?.(reais.toFixed(2));
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (!raw || raw.trim() === '') {
        emitCentavos(0, allowEmpty);
        return;
      }
      // Se contiver sinal negativo explícito, ignora negativação e mantém valor absoluto válido
      const cleanRaw = raw.replace(/-/g, '');
      const digits = cleanRaw.replace(/\D/g, '');
      if (!digits) {
        emitCentavos(0, allowEmpty);
        return;
      }
      const nextCentavos = Number.parseInt(digits, 10);
      if (!Number.isFinite(nextCentavos)) {
        return;
      }
      emitCentavos(nextCentavos, false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (['-', '+', 'e', 'E'].includes(e.key)) {
        e.preventDefault();
        return;
      }
      if (
        allowEmpty &&
        (e.key === 'Backspace' || e.key === 'Delete') &&
        resolved.centavos === 0 &&
        !resolved.isEmpty
      ) {
        e.preventDefault();
        emitCentavos(0, true);
        return;
      }
      onKeyDown?.(e);
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = e.clipboardData?.getData('text') || '';
      if (!pasted) {
        onPaste?.(e);
        return;
      }
      e.preventDefault();
      const parsed = parsePtBrNumber(pasted.replace(/-/g, ''));
      if (Number.isFinite(parsed) && parsed >= 0) {
        emitCentavos(toCentavos(parsed), false);
      }
    };

    return (
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={displayValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        className={cn('tabular-nums', className)}
        {...props}
      />
    );
  }
);

CurrencyInput.displayName = 'CurrencyInput';
