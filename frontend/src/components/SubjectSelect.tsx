import type { Subject } from "@/lib/subjects";

interface SubjectSelectProps {
  id: string;
  subjects: Subject[];
  value: string;
  onChange: (value: string) => void;
  includeAll?: boolean;
  required?: boolean;
  className?: string;
}

export function SubjectSelect({
  id,
  subjects,
  value,
  onChange,
  includeAll = false,
  required = false,
  className = "",
}: SubjectSelectProps) {
  const groups = new Map<string, Subject[]>();
  for (const sub of subjects) {
    const cat = sub.category || "Courses";
    const list = groups.get(cat) ?? [];
    list.push(sub);
    groups.set(cat, list);
  }

  return (
    <select
      id={id}
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      className={
        className ||
        "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
      }
    >
      <option value="">{includeAll ? "All Subjects" : "Select subject..."}</option>
      {Array.from(groups.entries()).map(([category, items]) => (
        <optgroup key={category} label={category}>
          {items.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.name} ({sub.code})
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
