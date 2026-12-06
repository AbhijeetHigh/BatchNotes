"use client";

import { AlertCircle } from "lucide-react";
import { useEffect, useRef } from "react";

export interface FormErrorItem {
  fieldId?: string;
  message: string;
}

export function FormErrorSummary({
  errors,
  title = "Please fix the following:",
}: {
  errors: FormErrorItem[];
  title?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (errors.length > 0) {
      boxRef.current?.focus();
    }
  }, [errors]);

  if (errors.length === 0) return null;

  return (
    <div
      ref={boxRef}
      role="alert"
      tabIndex={-1}
      aria-labelledby="form-error-summary-title"
      className="rounded-lg border border-danger/40 bg-danger-soft p-3.5 text-sm text-danger outline-none"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div>
          <p id="form-error-summary-title" className="font-bold">
            {title}
          </p>
          {errors.length === 1 && !errors[0].fieldId ? (
            <p className="mt-0.5">{errors[0].message}</p>
          ) : (
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {errors.map((err, idx) => (
                <li key={`${err.fieldId ?? "err"}-${idx}`}>
                  {err.fieldId ? (
                    <a href={`#${err.fieldId}`} className="underline hover:opacity-80">
                      {err.message}
                    </a>
                  ) : (
                    err.message
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
