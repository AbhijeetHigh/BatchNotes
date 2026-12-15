const parsedMinAge = Number.parseInt(process.env.NEXT_PUBLIC_MIN_AGE ?? "", 10);

/**
 * Single source of truth for BatchNotes' self-declared minimum age threshold on the frontend.
 * Configure via NEXT_PUBLIC_MIN_AGE to keep UI text, validation errors, and legal notices in sync.
 */
export const MIN_AGE =
  Number.isFinite(parsedMinAge) && parsedMinAge > 0 ? parsedMinAge : 16;

export function formatMinimumAgeLabel(minAge: number = MIN_AGE): string {
  return `${minAge}+`;
}

export function formatUnderageLabel(minAge: number = MIN_AGE): string {
  return `under ${minAge}`;
}

export function formatAgeConfirmationPrompt(minAge: number = MIN_AGE): string {
  return `I confirm I am ${minAge} or older and have read the Privacy Policy`;
}

export function formatAgeValidationError(minAge: number = MIN_AGE): string {
  return `Confirm that you are ${minAge} or older and have read the Privacy Policy.`;
}
