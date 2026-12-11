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
  recipient_email: string | null;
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
  invite_id: string | null;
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
  status: "pending" | "taken" | "skipped" | "missed" | "cancelled";
  superseded: boolean;
  acted_at: string | null;
  actor_id: string | null;
};
export type DoseStatusChange = {
  id: number;
  dose_id: string;
  from_status: Dose["status"];
  to_status: Dose["status"];
  actor_id: string | null;
  changed_at: string;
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
export type EarnAsset = "SOL" | "USDC" | "USDT" | "JUP";
export type EarnAction = "deposit" | "withdraw" | "redeem" | "send";
export type EarnStatus = "prepared" | "pending" | "confirmed" | "failed" | "expired" | "cancelled";
export type EarnFailure = "chain-rejected" | "preflight-rejected" | "blockhash-expired" | "wallet-cancelled" | "accounting-unavailable";
export type EarnPreference = {
  user_id: string; wallet: string; asset: Exclude<EarnAsset, "JUP">; goal_id: string | null;
  opted_in_at: string; auto_since_slot: number | null;
};
export type EarnDeposit = {
  user_id: string; wallet: string; asset: EarnAsset; signature: string; amount: string;
  slot: number; block_time: string | null; detected_at: string;
};
export type EarnTransaction = {
  id: string; user_id: string; wallet: string; asset: EarnAsset; action: EarnAction; status: EarnStatus;
  protocol: "jupiter-lend" | null; amount: string; expected_assets: string; expected_shares: string;
  destination: string; goal_id: string | null; deposit_signature: string | null; unsigned_transaction: string;
  last_valid_height: number; min_sol_lamports: string; fee_lamports: string; signature: string | null;
  wrapped_sol: boolean;
  actual_assets: string | null; actual_shares: string | null; slot: number | null;
  block_time: string | null; failure: EarnFailure | null; created_at: string; updated_at: string;
};
type DoseRelationship = [{
  foreignKeyName: "medication_doses_medication_id_fkey";
  columns: ["medication_id"];
  isOneToOne: false;
  referencedRelation: "medications";
  referencedColumns: ["id"];
}];

type CaregiverInviteRelationship = [{
  foreignKeyName: "caregiver_invites_care_profile_id_fkey";
  columns: ["care_profile_id"];
  isOneToOne: false;
  referencedRelation: "care_profiles";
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
      caregiver_invites: Table<CaregiverInvite, never, never, CaregiverInviteRelationship>;
      caregiver_access: Table<CaregiverAccess, never, never>;
      medications: Table<Medication>;
      medication_doses: Table<Dose, never, never, DoseRelationship>;
      dose_status_history: Table<DoseStatusChange, never, never>;
      appointments: Table<Appointment>;
      medical_tests: Table<MedicalTest>;
      health_records: Table<HealthRecord>;
      savings_goals: Table<Goal, Partial<Goal>, Partial<Goal>, GoalRelationships>;
      privy_accounts: Table<{ user_id: string; privy_user_id: string }, { user_id: string; privy_user_id: string }, never>;
      notifications: Table<Notice, never, { read_at: string | null }>;
      push_subscriptions: Table<PushSubscription>;
      earn_preferences: Table<EarnPreference>;
      earn_deposits: Table<EarnDeposit>;
      earn_transactions: Table<EarnTransaction>;
    };
    Views: {
      health_timeline: { Row: TimelineEvent; Relationships: [] };
    };
    Functions: {
      invite_caregiver: Fn<{ profile_id: string; email: string; access_level: Permission }, string>;
      caregiver_invite_permission: Fn<{ invite_id: string }, Permission | null>;
      accept_caregiver_invite: Fn<{ invite_id: string }, string>;
      revoke_caregiver_invite: Fn<{ invite_id: string }>;
      remove_caregiver: Fn<{ profile_id: string; member_id: string }>;
      claim_privy_email: Fn<{ email_address: string; privy_id: string }, string | null>;
      refresh_care_profile: Fn<{ profile_id: string; upcoming_days?: number }>;
      record_dose: Fn<{ dose_id: string; outcome: "taken" | "skipped" }>;
      undo_dose: Fn<{ dose_id: string; expected_status: "taken" | "skipped"; expected_acted_at: string }>;
      allow_portfolio_lookup: Fn<Record<never, never>, boolean>;
      allow_earn_request: Fn<{ request_bucket: "read" | "write" }, boolean>;
      allow_privy_exchange: Fn<{ identity_hash: string }, boolean>;
      export_my_atrial_data: Fn<Record<never, never>, unknown>;
      run_reminder_tick: Fn<Record<never, never>>;
      claim_push_deliveries: Fn<{ batch_size: number }, PushDelivery[]>;
      finish_push_delivery: Fn<{ delivery_id: string; lease: string; outcome: "sent" | "retry" | "expired" | "failed" }>;
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
