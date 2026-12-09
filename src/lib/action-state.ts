export type ActionState = { error?: string; message?: string };
export const emptyAction: ActionState = {};

export function invalid(error: { issues: { message: string }[] }): ActionState {
  return { error: error.issues[0]?.message || "Please check the form and try again." };
}
