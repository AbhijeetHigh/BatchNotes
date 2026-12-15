import { BadgeCheck, GraduationCap } from "lucide-react";
import { cn } from "@/lib/utils";

interface RoleBadgeProps {
  uploadedAsRole?: "student" | "cr" | "faculty" | string;
  section?: string;
  className?: string;
}

/**
 * Accessible upload-tier badge showing role only (no names or emails)
 * with distinct color, icon, and text for Faculty and CR contributions.
 */
export function RoleBadge({ uploadedAsRole, section, className }: RoleBadgeProps) {
  const role = String(uploadedAsRole || "student").toLowerCase();

  if (role === "faculty") {
    return (
      <span
        aria-label="Uploaded by Faculty"
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-indigo/35 bg-indigo-soft px-2.5 py-0.5 text-xs font-semibold text-indigo whitespace-nowrap",
          className,
        )}
      >
        <GraduationCap className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Faculty</span>
      </span>
    );
  }

  if (role === "cr") {
    const cleanSection = String(section || "").trim();
    const label = cleanSection ? `CR · ${cleanSection}` : "CR";
    return (
      <span
        aria-label={`Uploaded by Class Representative${cleanSection ? ` for ${cleanSection}` : ""}`}
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-teal/35 bg-teal-soft px-2.5 py-0.5 text-xs font-semibold text-teal whitespace-nowrap",
          className,
        )}
      >
        <BadgeCheck className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return null;
}
