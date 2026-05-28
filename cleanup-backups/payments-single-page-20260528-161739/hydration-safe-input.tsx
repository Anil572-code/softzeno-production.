"use client";
import type { InputHTMLAttributes, WheelEvent } from "react";
type HydrationSafeInputProps = InputHTMLAttributes<HTMLInputElement>;
export function HydrationSafeInput(props: HydrationSafeInputProps) {
  const handleWheel = (event: WheelEvent<HTMLInputElement>) => {
    if (props.type === "number") {
      event.preventDefault();
      event.currentTarget.blur();
      return;
    }
    props.onWheel?.(event);
  };
  return <input {...props} onWheel={handleWheel} />;
}
