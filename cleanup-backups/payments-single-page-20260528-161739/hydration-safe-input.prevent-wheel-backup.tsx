"use client";
import type { InputHTMLAttributes } from "react";
type HydrationSafeInputProps = InputHTMLAttributes<HTMLInputElement>;
export function HydrationSafeInput(props: HydrationSafeInputProps) {
  return <input {...props} />;
}
