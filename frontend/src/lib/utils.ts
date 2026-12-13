export function cn(...inputs: Array<string | false | null | undefined>): string {
  return inputs.filter(Boolean).join(" ");
}

/** Semantic token helper encoding MAKAUT course categories without hardcoding hex colors. */
export function categoryToneClasses(category?: string): {
  badge: string;
  dot: string;
  cardHover: string;
} {
  if (category === "Practical / Lab") {
    return {
      badge: "border-teal/25 bg-teal-soft text-teal",
      dot: "bg-teal",
      cardHover: "hover:border-teal/45",
    };
  }
  if (category === "Mandatory (Non-Credit)") {
    return {
      badge: "border-accent/25 bg-accent-soft text-accent",
      dot: "bg-accent",
      cardHover: "hover:border-accent/45",
    };
  }
  if (category === "Sessional") {
    return {
      badge: "border-indigo/25 bg-indigo-soft text-indigo",
      dot: "bg-indigo",
      cardHover: "hover:border-indigo/45",
    };
  }
  return {
    badge: "border-primary/25 bg-primary-soft text-primary",
    dot: "bg-primary",
    cardHover: "hover:border-primary/45",
  };
}

export function formatDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadBlob(data: Blob | string, filename: string, mimeType?: string): void {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType ?? "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
