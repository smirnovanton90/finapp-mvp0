"use client";

import { AuthInput } from "@/components/ui/auth-input";

export function AuthOtpInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <AuthInput
      icon="lock"
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
      placeholder="Код из письма"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      disabled={disabled}
      controlClassName="h-[50px] md:h-10"
      className="text-center text-lg font-semibold tracking-[0.45em]"
    />
  );
}
