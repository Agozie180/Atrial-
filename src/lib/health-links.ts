export function visitHref(kind: "appointment" | "test", id: string) {
  return (kind === "appointment" ? "/appointments" : "/tests") + "?entry=" + id;
}

export function medicationHref(kind: "dose" | "refill", id: string) {
  return "/medications?" + (kind === "dose" ? "dose=" : "plan=") + id;
}
