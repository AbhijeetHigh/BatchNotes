"use client";

import { MotionConfig } from "motion/react";
import type { ReactNode } from "react";

/** Global Motion configuration respecting the user's reduced-motion preference. */
export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
