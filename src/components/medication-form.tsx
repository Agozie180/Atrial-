"use client";

import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import type { Medication } from "@/lib/database.types";
import { saveMedication } from "@/lib/actions/health";
import { weekdays } from "@/lib/schedule";
import { ActionForm } from "./action-form";
import { Field, InputField, ReminderField, TextField } from "./form-fields";

export function MedicationForm({ medication, profile, timeZoneField, today }: {
  medication?: Medication;
  profile: string;
  timeZoneField: ReactNode;
  today: string;
}) {
  const [frequency, setFrequency] = useState<Medication["frequency"]>(medication?.frequency ?? "daily");
  const [times, setTimes] = useState((medication?.dose_times ?? ["08:00"]).map((value, index) => ({ id: index, initial: value.slice(0, 5) })));
  const [nextId, setNextId] = useState(times.length);
  return <ActionForm action={saveMedication} className="stack-form" pendingLabel="Saving medication…"
    submit={medication ? "Save medication" : "Add medication"}>
    <input type="hidden" name="profile_id" value={profile} />
    {medication && <input type="hidden" name="id" value={medication.id} />}
    <div className="form-grid">
      <InputField name="name" label="Medication name" maxLength={100} required defaultValue={medication?.name} />
      <InputField name="dosage" label="Dosage" maxLength={100} required defaultValue={medication?.dosage} placeholder="e.g. 1 tablet" />
    </div>
    <TextField name="instructions" label="Dosage instructions (optional)" maxLength={1000} defaultValue={medication?.instructions ?? ""}
      placeholder="e.g. take with breakfast" />
    <div className="form-grid">
      <Field label="Frequency"><select name="frequency" value={frequency} onChange={(event) => setFrequency(event.currentTarget.value as Medication["frequency"])}>
        <option value="daily">Every day</option><option value="weekdays">Specific weekdays</option><option value="interval">Every few days</option>
      </select></Field>
      {frequency === "interval" && <InputField name="interval_days" label="Repeat every (days)" type="number" min={1} max={365}
        defaultValue={medication?.interval_days ?? 2} required />}
    </div>
    {frequency === "weekdays" && <fieldset className="field"><legend>Days of the week</legend><div className="check-grid">
      {weekdays.map((day, index) => <label key={day} className="check-option">
        <input type="checkbox" name="weekdays" defaultChecked={medication?.weekdays.includes(index + 1)} value={index + 1} />{day.slice(0, 3)}
      </label>)}
    </div></fieldset>}
    <div className="dose-fields">
      {times.map((time, index) => <div key={time.id} className="dose-field-row">
        <InputField label={"Dose time " + (index + 1)} name="dose_times" type="time" defaultValue={time.initial} required />
        {times.length > 1 && <button type="button" className="icon-button" aria-label={"Remove dose time " + (index + 1)}
          onClick={() => setTimes(times.filter((item) => item.id !== time.id))}><X size={17} /></button>}
      </div>)}
      {times.length < 12 && <button type="button" className="text-button small justify-self-start"
        onClick={() => { setTimes([...times, { id: nextId, initial: "" }]); setNextId(nextId + 1); }}>
        <Plus size={16} /> Add dose time
      </button>}
    </div>
    <div className="form-grid">
      <InputField name="start_date" label="Start date" type="date" min="1900-01-01" max="2200-12-31" required
        defaultValue={medication?.start_date ?? today} />
      <InputField name="end_date" label="End date (optional)" type="date" min="1900-01-01" max="2200-12-31"
        defaultValue={medication?.end_date ?? ""} />
      {timeZoneField}
      <ReminderField value={medication ? medication.reminder_minutes : 0} short />
    </div>
    <InputField name="refill_date" label="Refill reminder date (optional)" type="date" min="1900-01-01" max="2200-12-31"
      defaultValue={medication?.refill_date ?? ""} hint="Atrial sends refill reminders at 9:00 AM in the medication’s time zone." />
  </ActionForm>;
}
