// Démo web : remplace « @tauri-apps/api/event ». Un seul événement : le tableau de bord, renvoyé
// quand le visiteur change de langue.

import type { DashboardView } from "../types";

type Handler = (event: { payload: DashboardView }) => void;

const handlers: Handler[] = [];

export async function listen<T>(_name: string, handler: (event: { payload: T }) => void): Promise<() => void> {
  handlers.push(handler as unknown as Handler);
  return () => undefined;
}

export function emitDashboard(view: DashboardView): void {
  handlers.forEach((handler) => handler({ payload: view }));
}
