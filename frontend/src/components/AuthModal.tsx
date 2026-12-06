"use client";

import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { useEffect } from "react";
import { AuthCard } from "@/components/AuthCard";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

/** Spring-animated modal dialog surfacing Firebase Email/Password and Google authentication anywhere on the landing page. */
export function AuthModal({ open, onClose }: AuthModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-4"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Student Sign In and Registration"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", bounce: 0.18, visualDuration: 0.28 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[90svh] w-full max-w-md overflow-y-auto rounded-2xl border border-border-strong bg-surface p-6 shadow-md sm:p-7"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="absolute right-4 top-4 rounded-lg p-1.5 text-fg-subtle transition-colors hover:bg-sunken hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <AuthCard id="modal-auth-panel" embedded />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
