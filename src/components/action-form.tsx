"use client";

import { startTransition, useActionState, type FormEvent, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import { emptyAction, type ActionState } from "@/lib/action-state";

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

export function ActionForm({ action, children, submit, className, confirm, pendingLabel }: {
  action: Action;
  children: ReactNode;
  submit?: string;
  className?: string;
  confirm?: string;
  pendingLabel?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, emptyAction);
  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (confirm && !window.confirm(confirm))) return;
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }
  return (
    <form action={dispatch} onSubmit={submitForm} className={className} aria-busy={pending}>
      <fieldset className="action-fields" disabled={pending}>
        {children}
        {submit && <button type="submit" className="button primary">
          {pending && <LoaderCircle className="spin" size={17} aria-hidden="true" />}
          {submit}
        </button>}
      </fieldset>
      {pending && pendingLabel && <p className="small muted" role="status">{pendingLabel}</p>}
      {state.error && <p className="form-message error-message" role="alert"><AlertCircle size={17} />{state.error}</p>}
      {state.message && <p className="form-message success-message" role="status"><CheckCircle2 size={17} />{state.message}</p>}
    </form>
  );
}
