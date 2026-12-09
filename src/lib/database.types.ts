type Table<Row, Insert = Partial<Row>, Update = Partial<Row>, Relations extends unknown[] = []> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Relations;
};

export type CareProfile = {
  id: string;
  owner_id: string;
  kind: "self" | "dependant";
  name: string;
  relationship: string | null;
  time_zone: string;
  created_at: string;
};
export type Permission = "view" | "manage";
export type CaregiverInvite = {
  id: string;
  care_profile_id: string;
  recipient_email: string;
  permission: Permission;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};
export type CaregiverAccess = {
  care_profile_id: string;
  caregiver_id: string;
  recipient_email: string;
  permission: Permission;
  granted_at: string;
};

type CareEntry = { id: string; care_profile_id: string; created_at: string; time_zone: string };
export type Medication = CareEntry & {
  name: string;
  dosage: string;
  instructions: string | null;
  frequency: "daily" | "weekdays" | "interval";
  interval_days: number;
  weekdays: number[];
  start_date: string;
  end_date: string | null;
  dose_times: string[];
  reminder_minutes: number | null;
  refill_date: string | null;
  refill_at: string | null;
  archived_at: string | null;
  schedule_from: string;
  generated_through: string | null;
};
export type Dose = {
  id: string;
  medication_id: string;
  local_date: string;
  local_time: string;
  scheduled_at: string;
  time_zone: string;
  name: string;
  dosage: string;
  instructions: string | null;
  status: "pending" | "taken" | "skipped" | "missed";
  acted_at: string | null;
  actor_id: string | null;
};
export type VisitStatus = "scheduled" | "completed" | "cancelled";
type ScheduledEntry = CareEntry & {
  scheduled_at: string;
  reminder_minutes: number | null;
  status: VisitStatus;
  completed_at: string | null;
  status_changed_at: string;
  notes: string | null;
};
export type Appointment = ScheduledEntry & {
  purpose: string;
  hospital: string;
  doctor: string | null;
  address: string | null;
  follow_up_to: string | null;
};
export type MedicalTest = ScheduledEntry & {
  name: string;
  laboratory: string;
  result_notes: string | null;
};
export type HealthRecord = CareEntry & {
  title: string;
  category: "note" | "symptom" | "diagnosis" | "procedure" | "other";
  notes: string;
  happened_at: string;
};
export type TimelineEvent = {
  id: string;
  care_profile_id: string;
  kind: "appointment" | "test" | "medication" | "record";
  title: string;
  detail: string;
  status: string;
  event_at: string;
  time_zone: string;
};
export type Goal = {
  id: string;
  user_id: string;
  name: string;
  target_usd: number;
  saved_usd: number;
  target_date: string | null;
  appointment_id: string | null;
  medical_test_id: string | null;
  created_at: string;
};
export type GoalWithCare = Pick<Goal, "id" | "name" | "target_usd" | "saved_usd" | "target_date"> & {
  appointment: Pick<Appointment, "purpose" | "scheduled_at" | "time_zone"> | null;
  test: Pick<MedicalTest, "name" | "scheduled_at" | "time_zone"> | null;
};
export type Notice = {
  id: string;
  user_id: string;
  care_profile_id: string;
  kind: "dose" | "appointment" | "test" | "refill";
  source_id: string;
  event_key: string;
  title: string;
  body: string;
  reference_at: string;
  scheduled_for: string;
  expires_at: string;
  read_at: string | null;
  created_at: string;
};
export type PushSubscription = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  expiration_time: string | null;
  created_at: string;
};
export type PushDelivery = {
  delivery_id: string;
  lease: string;
  notification_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  ttl: number;
};
type DoseRelationship = [{
  foreignKeyName: "medication_doses_medication_id_fkey";
  columns: ["medication_id"];
  isOneToOne: false;
  referencedRelation: "medications";
  referencedColumns: ["id"];
}];

type GoalRelationships = [{
  foreignKeyName: "savings_goals_appointment_id_fkey";
  columns: ["appointment_id"];
  isOneToOne: false;
  referencedRelation: "appointments";
  referencedColumns: ["id"];
}, {
  foreignKeyName: "savings_goals_medical_test_id_fkey";
  columns: ["medical_test_id"];
  isOneToOne: false;
  referencedRelation: "medical_tests";
  referencedColumns: ["id"];
}];

type Fn<Args, Returns = undefined> = { Args: Args; Returns: Returns };

export type Database = {
  public: {
    Tables: {
      care_profiles: Table<CareProfile>;
      caregiver_invites: Table<CaregiverInvite, never, never>;
      caregiver_access: Table<CaregiverAccess, never, never>;
      medications: Table<Medication>;
      medication_doses: Table<Dose, never, never, DoseRelationship>;
      appointments: Table<Appointment>;
      medical_tests: Table<MedicalTest>;
      health_records: Table<HealthRecord>;
      savings_goals: Table<Goal, Partial<Goal>, Partial<Goal>, GoalRelationships>;
      privy_accounts: Table<{ user_id: string; privy_user_id: string }, { user_id: string; privy_user_id: string }, never>;
      notifications: Table<Notice, never, { read_at: string | null }>;
      push_subscriptions: Table<PushSubscription>;
    };
    Views: {
      health_timeline: { Row: TimelineEvent; Relationships: [] };
    };
    Functions: {
      invite_caregiver: Fn<{ profile_id: string; email: string; access_level: Permission }, string>;
      accept_caregiver_invite: Fn<{ invite_id: string }, string>;
      revoke_caregiver_invite: Fn<{ invite_id: string }>;
      remove_caregiver: Fn<{ profile_id: string; member_id: string }>;
      claim_privy_email: Fn<{ email_address: string; privy_id: string }, string | null>;
      refresh_care_profile: Fn<{ profile_id: string; upcoming_days?: number }>;
      record_dose: Fn<{ dose_id: string; outcome: "taken" | "skipped" }>;
      allow_portfolio_lookup: Fn<Record<never, never>, boolean>;
      run_reminder_tick: Fn<Record<never, never>>;
      claim_push_deliveries: Fn<{ batch_size: number }, PushDelivery[]>;
      finish_push_delivery: Fn<{ delivery_id: string; lease: string; outcome: "sent" | "retry" | "expired" | "failed" }>;
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
