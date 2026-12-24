// Données demandées à Rust par les écrans de la fenêtre : la dernière version connue tout de
// suite, puis la version à jour. Rust décide s'il faut vraiment aller sur Internet (desk_data.rs).

import { invoke } from "@tauri-apps/api/core";

import type { Article, BanksView, ComponentsView, DebtArea, Dated, EuropeView, OutlookView, TimelineView } from "./types";

/** Entre deux demandes d'une même donnée : changer d'écran ne redemande rien. */
const QUIET_MS = 60_000;

export class Source<T> {
  value: T | null = null;
  error: string | null = null;
  private askedAt = 0;
  private pending: Promise<void> | null = null;

  constructor(private readonly command: string) {}

  /** `show` : appelé à chaque nouvelle version, et à la fin (même en échec, `error` rempli). */
  async load(show: () => void, force = false): Promise<void> {
    if (this.value) show();
    if (this.pending) return this.pending.then(show);
    if (!force && this.value && Date.now() - this.askedAt < QUIET_MS) return;
    this.askedAt = Date.now();
    this.pending = (async () => {
      try {
        if (!this.value) {
          this.value = await invoke<T | null>(this.command, { refresh: false });
          if (this.value) show();
        }
        this.value = (await invoke<T | null>(this.command, { refresh: true })) ?? this.value;
        this.error = null;
      } catch (err) {
        console.error(`${this.command} :`, err);
        this.error = String(err);
      }
    })();
    await this.pending;
    this.pending = null;
    show();
  }
}

export const press = new Source<Dated<Article[]>>("get_press");
export const europe = new Source<Dated<EuropeView>>("get_europe");
export const components = new Source<Dated<ComponentsView>>("get_components");
export const debt = new Source<Dated<DebtArea[]>>("get_debt");
export const timeline = new Source<Dated<TimelineView>>("get_timeline");
export const banks = new Source<BanksView>("get_banks");
export const outlook = new Source<OutlookView>("get_outlook");
