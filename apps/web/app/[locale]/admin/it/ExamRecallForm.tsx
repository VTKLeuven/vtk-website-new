"use client";

import { SaveForm } from "@/components/ui/SaveForm";
import { saveExamRecallAction } from "@/app/actions/it";

/** One button that flips the switch: there is nothing else to fill in. */
export function ExamRecallForm({ on, burgieclan }: { on: boolean; burgieclan: boolean }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-500">
        {on
          ? "On: one hour after an exam, the app and Burgieclan ask which questions people remember."
          : "Off: nobody sees it, and no notifications are sent."}
      </p>
      {burgieclan ? null : (
        <p className="text-sm text-zinc-500">
          The connection to Burgieclan is not configured on this server, so nothing shows up even when this is on.
        </p>
      )}
      <SaveForm
        action={saveExamRecallAction}
        submitLabel={on ? "Turn off" : "Turn on"}
        savingLabel="Saving..."
        savedMessage="Saved. It applies the next time someone opens the app."
        fallbackErrorMessage="Could not change this."
        disableAutoTranslate
      >
        <input type="hidden" name="on" value={on ? "false" : "true"} />
      </SaveForm>
      <p className="text-xs text-zinc-500">
        Questions that were already sent in still go to Burgieclan after you turn this off, and earn their bricks.
      </p>
    </div>
  );
}
