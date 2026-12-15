"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchPublicConfig } from "@/lib/api";

function parseEmails(raw: string): string[] {
  return raw
    .split(/[,\n;]/)
    .map((item) => item.trim())
    .filter((item) => item.includes("@"));
}

const ENV_CONTACT_RAW = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "";

interface PublicContactLinksProps {
  subject: string;
  variant?: "cards" | "inline";
  emptyFallback?: string;
}

/** Displays public support/privacy email(s) sourced strictly from env/backend config, never hardcoded in source. */
export function PublicContactLinks({
  subject,
  variant = "cards",
  emptyFallback = "Configured maintainer contact address (CONTACT_EMAIL)",
}: PublicContactLinksProps) {
  const [rawEmail, setRawEmail] = useState(ENV_CONTACT_RAW);

  useEffect(() => {
    if (ENV_CONTACT_RAW.trim()) return;
    let active = true;
    fetchPublicConfig().then((res) => {
      if (active && res.ok && res.contactEmail) {
        setRawEmail(res.contactEmail);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const emails = useMemo(() => parseEmails(rawEmail), [rawEmail]);

  if (emails.length === 0) {
    return (
      <span className="font-mono text-xs text-fg-muted">
        {emptyFallback}
      </span>
    );
  }

  if (variant === "inline") {
    return (
      <span className="inline-flex flex-wrap gap-x-2 gap-y-1">
        {emails.map((email, idx) => (
          <span key={email}>
            <a
              href={`mailto:${email}?subject=${encodeURIComponent(subject)}`}
              className="font-mono font-semibold text-primary underline underline-offset-2 hover:opacity-80"
            >
              {email}
            </a>
            {idx < emails.length - 1 ? "," : ""}
          </span>
        ))}
      </span>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {emails.map((email) => (
        <a
          key={email}
          href={`mailto:${email}?subject=${encodeURIComponent(subject)}`}
          className="inline-flex min-h-10 items-center rounded-lg border border-border-strong bg-bg px-3 py-1.5 font-mono text-xs font-semibold text-primary transition-colors hover:bg-sunken sm:text-sm"
        >
          {email}
        </a>
      ))}
    </div>
  );
}
