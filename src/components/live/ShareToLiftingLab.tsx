"use client";

import { motion, useReducedMotion } from "motion/react";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { useToast } from "@/components/feedback/Toast";
import { duration, ease } from "@/lib/motion/tokens";
import { waShareUrl } from "@/domain/engagement/team-wins";

/**
 * "Share to Lifting Lab", always the person's own tap. With a picture the phone's share sheet opens
 * (they pick WhatsApp, then the Lifting Lab group). Without one, or where the phone can't share
 * files, it opens WhatsApp with the words ready. wa.me can't open a particular group, so they pick
 * Lifting Lab themselves. Only the lift and the set go in: the card and caption have no fields for
 * bodyweight, photos, food or check-in answers.
 */
export function ShareToLiftingLab({ blob, caption, fileName, className = "btn btn-line" }: { blob: Blob | null; caption: string; fileName: string; className?: string }) {
  const reduce = useReducedMotion();
  const { emit } = useFeedback();
  const toast = useToast();
  const whatsapp = () => {
    window.open(waShareUrl(caption), "_blank", "noopener,noreferrer");
    toast({ title: "Opening WhatsApp", body: "Pick Lifting Lab, then send." });
  };
  const share = () => {
    emit("confirm");
    const file = blob ? new File([blob], fileName, { type: "image/png" }) : null;
    if (file && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
      // called inside the tap, so the phone lets the share sheet open
      navigator.share({ files: [file], text: caption }).catch((e: unknown) => {
        if ((e as { name?: string })?.name !== "AbortError") whatsapp();
      });
      return;
    }
    whatsapp();
  };
  return (
    <motion.button type="button" className={`${className} pf-btn`} data-press="motion" whileTap={reduce ? undefined : { scale: 0.97 }}
      transition={{ duration: duration.fast, ease: ease.out }} onPointerDown={() => emit("selection")} onClick={share}>
      Share to Lifting Lab
    </motion.button>
  );
}
