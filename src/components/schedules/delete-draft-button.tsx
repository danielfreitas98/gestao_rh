"use client";

import { startTransition, useActionState } from "react";
import { FormMessage } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { idleFormState } from "@/lib/forms/state";
import { deleteScheduleDraftAction } from "@/modules/schedules/application/actions";

export function DeleteDraftButton({ scheduleId }: { scheduleId: string }) {
  const [state, action, pending] = useActionState(deleteScheduleDraftAction, idleFormState);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData();
        data.set("scheduleId", scheduleId);
        startTransition(() => action(data));
      }}
    >
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Excluindo..." : "Excluir rascunho"}
      </Button>
      <FormMessage message={state.message} />
    </form>
  );
}
