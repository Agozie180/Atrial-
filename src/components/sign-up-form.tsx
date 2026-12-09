"use client";

import { useEffect, useRef } from "react";
import { ActionForm } from "./action-form";
import { InputField } from "./form-fields";
import { signUp } from "@/lib/actions/auth";

export function SignUpForm({ next, enabled }: { next: string; enabled: boolean }) {
  const zoneInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detected && zoneInput.current) zoneInput.current.value = detected;
  }, []);
  return <ActionForm action={signUp} className="stack-form" submit={enabled ? "Create account" : undefined}>
    <input name="next" type="hidden" value={next} />
    <input name="time_zone" type="hidden" defaultValue="UTC" ref={zoneInput} />
    <InputField name="display_name" label="Your name" autoComplete="name" maxLength={80} required />
    <InputField name="email" label="Email address" type="email" autoComplete="email" maxLength={254} required />
    <InputField name="password" label="Password" type="password" autoComplete="new-password" minLength={10} maxLength={72}
      hint="Use at least 10 characters." required />
  </ActionForm>;
}
