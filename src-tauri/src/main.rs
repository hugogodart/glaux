// Glaux — cœur de l'application (Rust).
// - Icône dans la barre des menus (Mac) / zone de notification (Windows)
//   qui ouvre et ferme un panneau compact.
// - Fenêtre « Conjoncture » (carte, fiches pays), ouverte à la demande.
// - Données de la BCE et d'Eurostat : téléchargées en arrière-plan, gardées en cache local.

// En version finale sur Windows, évite l'ouverture d'une console noire à côté de l'app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agenda;
mod alerts;
mod central_banks;
mod components;
mod conjuncture;
mod data;
mod debt;
#[cfg(debug_assertions)]
mod demo;
mod desk_data;
mod ecb;
mod europe;
mod eurostat;
mod excel;
mod forecasts;
mod i18n;
mod journal;
mod key_rates;
#[cfg(target_os = "macos")]
mod macos_notify;
mod note;
mod pdf;
mod press;
mod projections;
mod store;
mod taylor;
mod timeline;
mod today;
mod updates;
mod usa;
mod xml;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use alerts::Alert;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, Runtime,
    State, WebviewWindow, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
// Module de notifications de Tauri : Windows et Linux seulement (Mac : macos_notify).
#[cfg(not(target_os = "macos"))]
use tauri_plugin_notification::NotificationExt;

use data::Observation;
use desk_data::DeskData;
use i18n::Lang;
use store::{DashboardView, Store};
use updates::UpdateState;

/// Nom (label) de la fenêtre déclarée dans tauri.conf.json.
const PANEL: &str = "main";

/// Fenêtre « Conjoncture » (v1.0) : vraie fenêtre, créée à la demande et détruite à la fermeture
/// (rien en mémoire quand elle est fermée). Page : desk.html.
const DESK: &str = "desk";

/// Taille de la fenêtre « Conjoncture » à la première ouverture, et taille minimale (points).
const DESK_SIZE: (f64, f64) = (1240.0, 860.0);
const DESK_MIN_SIZE: (f64, f64) = (980.0, 640.0);

/// Identifiant de l'icône de la barre des menus / zone de notification.
const TRAY_ID: &str = "glaux-tray";

/// Délai pendant lequel on ignore un clic sur l'icône juste après la fermeture
/// du panneau. Sans ça : cliquer sur l'icône fait perdre le focus au panneau
/// (qui se masque), puis le même clic le rouvre aussitôt.
const REOPEN_GUARD: Duration = Duration::from_millis(250);

/// Espace entre l'icône et le panneau, et marge avec le bord de l'écran (en points).
const GAP: f64 = 6.0;

/// Hauteur minimale du panneau (en points) : en-tête, une ligne et pied.
const MIN_PANEL_HEIGHT: f64 = 160.0;

/// Largeur minimale du panneau (en points) : celle du panneau normal.
const MIN_PANEL_WIDTH: f64 = 400.0;

/// Fréquence à laquelle le fil d'arrière-plan vérifie si les données sont trop vieilles.
const CHECK_INTERVAL: Duration = Duration::from_secs(5 * 60);

/// Écart (heure réelle) entre deux tours du fil au-delà duquel le système sortait de veille :
/// pendant la veille, le fil est suspendu mais l'horloge avance.
const WAKE_GAP: Duration = Duration::from_secs(15 * 60);

/// Nom de l'événement envoyé à l'interface quand les données changent.
const DASHBOARD_EVENT: &str = "dashboard-updated";

/// Raccourci global qui ouvre ou ferme le panneau depuis n'importe quelle app :
/// ⌃⌥G sur Mac, Ctrl+Alt+G sur Windows. Utile quand l'icône est cachée (encoche des
/// MacBook, menu masqué de la zone de notification de Windows). Peu utilisé ailleurs.
fn panel_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyG)
}

/// Le même raccourci, écrit comme le menu de l'icône l'attend.
const SHORTCUT_TEXT: &str = "Ctrl+Alt+G";

/// Événement envoyé à l'interface après un clic sur une notification : elle demande alors
/// l'indicateur à ouvrir (`take_pending_open`). Mac seulement.
#[cfg(target_os = "macos")]
const OPEN_EVENT: &str = "open-indicator";

/// État partagé de l'app.
struct PanelState {
    /// Moment où le panneau a été masqué pour la dernière fois.
    last_hidden: Mutex<Option<Instant>>,
    /// Position et taille de l'icône à l'écran (en pixels physiques),
    /// mises à jour à chaque survol ou clic sur l'icône.
    tray_rect: Mutex<Option<(PhysicalPosition<f64>, PhysicalSize<f64>)>>,
    /// Indicateur à ouvrir (clic sur une notification), en attente que l'interface le lise :
    /// au lancement de Glaux par ce clic, elle n'est pas encore prête à recevoir l'événement.
    pending_open: Mutex<Option<&'static str>>,
}

/// Mémorise où se trouve l'icône, pour placer le panneau juste à côté.
fn remember_tray_rect(app: &AppHandle, event: &TrayIconEvent) {
    let rect = match event {
        TrayIconEvent::Click { rect, .. }
        | TrayIconEvent::Enter { rect, .. }
        | TrayIconEvent::Move { rect, .. }
        | TrayIconEvent::Leave { rect, .. } => rect,
        _ => return,
    };
    save_tray_rect(app, rect);
}

/// Enregistre la position et la taille de l'icône.
fn save_tray_rect(app: &AppHandle, rect: &tauri::Rect) {
    // Le système fournit déjà des pixels physiques : facteur d'échelle 1.
    let position = rect.position.to_physical::<f64>(1.0);
    let size = rect.size.to_physical::<f64>(1.0);
    if let Ok(mut saved) = app.state::<PanelState>().tray_rect.lock() {
        *saved = Some((position, size));
    }
}

/// Place le panneau contre l'icône, à sa taille actuelle.
fn place_panel(app: &AppHandle, window: &WebviewWindow) {
    if let Ok(size) = window.outer_size() {
        place_panel_sized(
            app,
            window,
            PhysicalSize::new(size.width as f64, size.height as f64),
        );
    }
}

/// Écran qui contient un point (en pixels physiques).
///
/// Pas `monitor_from_point` de Tauri : sur Mac, il compare ces pixels physiques à des points
/// (écran Retina = 2 pixels par point) et ne trouve aucun écran dès que l'icône est dans la
/// moitié droite de la barre des menus. Le panneau n'était alors jamais recalé sur l'écran.
fn monitor_at(window: &WebviewWindow, x: f64, y: f64) -> Option<Monitor> {
    let inside = |m: &Monitor| {
        let (p, s) = (m.position(), m.size());
        let (left, top) = (p.x as f64, p.y as f64);
        x >= left && x < left + s.width as f64 && y >= top && y < top + s.height as f64
    };
    window
        .available_monitors()
        .ok()
        .and_then(|monitors| monitors.into_iter().find(inside))
        .or_else(|| window.current_monitor().ok().flatten())
}

/// Position et taille de l'icône : celle vue au dernier survol ou clic, sinon demandée à
/// l'icône elle-même (premier lancement, raccourci clavier avant tout clic).
fn tray_rect(app: &AppHandle) -> Option<(PhysicalPosition<f64>, PhysicalSize<f64>)> {
    let saved = app
        .state::<PanelState>()
        .tray_rect
        .lock()
        .ok()
        .and_then(|saved| *saved);
    if saved.is_some() {
        return saved;
    }
    let rect = app.tray_by_id(TRAY_ID)?.rect().ok().flatten()?;
    save_tray_rect(app, &rect);
    app.state::<PanelState>()
        .tray_rect
        .lock()
        .ok()
        .and_then(|saved| *saved)
}

/// Icône introuvable (masquée par le système) : panneau dans le coin de l'écran, en haut à
/// droite sous la barre des menus (Mac) ou en bas à droite au-dessus de la barre des tâches.
fn place_in_corner(window: &WebviewWindow, panel: PhysicalSize<f64>) -> bool {
    let Some(monitor) = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
    else {
        return false;
    };
    let gap = GAP * monitor.scale_factor();
    let area = monitor.work_area();
    let (area_x, area_y) = (area.position.x as f64, area.position.y as f64);
    let (area_w, area_h) = (area.size.width as f64, area.size.height as f64);
    let x = (area_x + area_w - panel.width - gap).max(area_x + gap);
    let y = if cfg!(target_os = "macos") {
        area_y + gap
    } else {
        (area_y + area_h - panel.height - gap).max(area_y + gap)
    };
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
    true
}

/// Écran du panneau : celui de l'icône (ou, à défaut, celui où est la fenêtre).
fn panel_monitor(app: &AppHandle, window: &WebviewWindow) -> Option<Monitor> {
    match tray_rect(app) {
        Some((pos, size)) => {
            monitor_at(window, pos.x + size.width / 2.0, pos.y + size.height / 2.0)
        }
        None => window.current_monitor().ok().flatten(),
    }
}

/// Place le panneau contre l'icône, pour une taille donnée (en pixels physiques) :
/// - icône en haut de l'écran (barre des menus Mac) → panneau en dessous ;
/// - icône en bas (barre des tâches Windows) → panneau au-dessus ;
/// - toujours dans la zone utile de l'écran (sans barre des menus, Dock ni barre des tâches).
///
/// Icône introuvable : coin de l'écran (`place_in_corner`).
fn place_panel_sized(app: &AppHandle, window: &WebviewWindow, panel: PhysicalSize<f64>) -> bool {
    let Some((tray_pos, tray_size)) = tray_rect(app) else {
        return place_in_corner(window, panel);
    };
    let Some(monitor) = panel_monitor(app, window) else {
        return false;
    };

    let gap = GAP * monitor.scale_factor();
    let (panel_w, panel_h) = (panel.width, panel.height);
    let area = monitor.work_area();
    let (area_x, area_y) = (area.position.x as f64, area.position.y as f64);
    let (area_w, area_h) = (area.size.width as f64, area.size.height as f64);
    let screen_mid = monitor.position().y as f64 + monitor.size().height as f64 / 2.0;

    // Horizontal : centré sous l'icône, sans sortir de la zone utile.
    let x = (tray_pos.x + tray_size.width / 2.0 - panel_w / 2.0)
        .min(area_x + area_w - panel_w - gap)
        .max(area_x + gap);

    // Vertical : selon que l'icône est dans la moitié haute ou basse de l'écran,
    // puis ramené dans la zone utile (le Dock ne recouvre pas le bas du panneau).
    let below_icon = tray_pos.y < screen_mid;
    let y = if below_icon {
        tray_pos.y + tray_size.height + gap
    } else {
        tray_pos.y - panel_h - gap
    }
    .min(area_y + area_h - panel_h - gap)
    .max(area_y + gap);

    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
    true
}

/// Ajuste la taille du panneau (calculée par l'interface, en points) sans le décoller de
/// l'icône : il raccourcit quand on masque des indicateurs ; `width` : panneau agrandi.
///
/// Mac : changer la taille d'une fenêtre garde son coin bas-gauche fixe ; le panneau
/// est donc replacé juste après, pour que son bord haut reste sous l'icône.
#[tauri::command]
fn resize_panel(app: AppHandle, height: f64, width: Option<f64>) -> Result<(), String> {
    if !height.is_finite() || width.is_some_and(|w| !w.is_finite()) {
        return Err("taille invalide".into());
    }
    let window = app.get_webview_window(PANEL).ok_or("panneau introuvable")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let current = window.inner_size().map_err(|e| e.to_string())?;

    // Pas plus grand que la zone utile de l'écran (sans barre des menus ni Dock) :
    // au-delà, la liste défile.
    let area = panel_monitor(&app, &window)
        .map(|m| {
            let (area, s) = (m.work_area(), m.scale_factor());
            (area.size.width as f64 / s, area.size.height as f64 / s)
        })
        .unwrap_or((1440.0, 820.0));
    let max_height = (area.1 - 2.0 * GAP).max(MIN_PANEL_HEIGHT);
    let height = height.round().clamp(MIN_PANEL_HEIGHT, max_height);
    // Largeur : celle demandée (panneau agrandi) ou la largeur actuelle.
    let width = match width {
        Some(w) => w
            .round()
            .clamp(MIN_PANEL_WIDTH, (area.0 - 2.0 * GAP).max(MIN_PANEL_WIDTH)),
        None => current.width as f64 / scale,
    };
    let same_height = (current.height as f64 / scale - height).abs() < 1.0;
    let same_width = (current.width as f64 / scale - width).abs() < 1.0;
    if same_height && same_width {
        return Ok(()); // déjà à la bonne taille
    }

    let top_left = window.outer_position().ok();
    window
        .set_size(LogicalSize::new(width, height))
        .map_err(|e| e.to_string())?;
    let size = PhysicalSize::new(width * scale, height * scale);
    if !place_panel_sized(&app, &window, size) {
        // Icône pas encore repérée : le bord haut du panneau reste où il était.
        if let Some(position) = top_left {
            let _ = window.set_position(position);
        }
    }
    Ok(())
}

/// Masque le panneau et note l'heure.
fn hide_panel(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PANEL) {
        let _ = window.hide();
        if let Ok(mut last) = app.state::<PanelState>().last_hidden.lock() {
            *last = Some(Instant::now());
        }
    }
}

/// Place le panneau contre l'icône puis l'affiche au premier plan.
fn show_panel(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(PANEL) {
        place_panel(app, &window);
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Affiche la fenêtre « Conjoncture » au premier plan (créée si besoin) et masque le panneau.
///
/// Mac : tant qu'elle est ouverte, Glaux devient une app ordinaire (icône dans le Dock, ⌘⇥,
/// barre des menus) ; il redevient une app de barre des menus à sa fermeture (`desk_closed`).
fn show_desk(app: &AppHandle) {
    hide_panel(app);
    let app = app.clone();
    // Hors du fil principal : sous Windows, créer une fenêtre depuis une commande ou un
    // événement bloque l'app (WebView2).
    std::thread::spawn(move || {
        #[cfg(target_os = "macos")]
        {
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
            let _ = app.show();
        }
        let window = match app.get_webview_window(DESK) {
            Some(window) => window,
            None => match create_desk(&app) {
                Ok(window) => window,
                Err(e) => {
                    eprintln!("Fenêtre « Conjoncture » : {e}");
                    // Deux clics rapides : l'autre appel l'a créée, elle reste dans le Dock.
                    if app.get_webview_window(DESK).is_none() {
                        desk_closed(&app);
                    }
                    return;
                }
            },
        };
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    });
}

/// Crée la fenêtre, à la taille de la dernière fois, sans dépasser l'écran.
fn create_desk(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let store = app.state::<Store>();
    let (width, height) = store.desk_size().unwrap_or(DESK_SIZE);
    let (max_width, max_height) = app
        .primary_monitor()?
        .map(|m| {
            let (area, scale) = (m.work_area(), m.scale_factor());
            (
                f64::from(area.size.width) / scale,
                f64::from(area.size.height) / scale,
            )
        })
        .unwrap_or(DESK_SIZE);
    tauri::WebviewWindowBuilder::new(app, DESK, tauri::WebviewUrl::App("desk.html".into()))
        .title(desk_title(store.lang()))
        .inner_size(
            width.min(max_width).max(DESK_MIN_SIZE.0),
            height.min(max_height - 40.0).max(DESK_MIN_SIZE.1),
        )
        .min_inner_size(DESK_MIN_SIZE.0, DESK_MIN_SIZE.1)
        .center()
        .theme(Some(tauri::Theme::Dark))
        // Bleu nuit dès l'ouverture : pas d'éclair blanc avant l'affichage de la page.
        .background_color(tauri::window::Color(0x0E, 0x1A, 0x2B, 0xFF))
        .build()
}

/// Retient la taille de la fenêtre à sa fermeture (pas en plein écran ni agrandie : la fenêtre
/// rouvrirait à la taille de l'écran).
fn remember_desk_size(window: &tauri::Window) {
    if window.is_fullscreen().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return;
    }
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else {
        return;
    };
    let size = size.to_logical::<f64>(scale);
    let store = window.app_handle().state::<Store>();
    if let Err(e) = store.set_desk_size(size.width, size.height) {
        eprintln!("Taille de la fenêtre non enregistrée : {e}");
    }
}

fn desk_title(lang: Lang) -> &'static str {
    lang.pick("Glaux · Conjoncture", "Glaux · Macro monitor")
}

/// Fenêtre « Conjoncture » fermée : sur Mac, Glaux quitte le Dock.
fn desk_closed(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// Bouton « Conjoncture » du panneau (⌘D / Ctrl+D).
#[tauri::command]
fn open_desk(app: AppHandle) {
    show_desk(&app);
}

/// Carte de conjoncture (`country` : « fr » ; None : zone euro). `complete` : « cache » (sans
/// réseau), « eurostat » ou « all » (historiques longs téléchargés s'ils manquent).
#[tauri::command]
async fn get_map(
    app: AppHandle,
    country: Option<String>,
    complete: String,
) -> Result<conjuncture::MapView, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        match complete.as_str() {
            "eurostat" => store.complete_map(country.as_deref(), false),
            "all" => store.complete_map(country.as_deref(), true),
            _ => store.map(country.as_deref()),
        }
    })
    .await
    .map_err(|e| format!("carte interrompue : {e}"))?
}

/// Règle de Taylor : chiffres mensuels de la zone euro (`complete` : comme `get_map`).
#[tauri::command]
async fn get_taylor(app: AppHandle, complete: String) -> Result<taylor::TaylorView, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Store>().taylor(match complete.as_str() {
            "eurostat" => Some(false),
            "all" => Some(true),
            _ => None,
        })
    })
    .await
    .map_err(|e| format!("règle de Taylor interrompue : {e}"))?
}

/// Tâche longue de la fenêtre (réseau, calculs), hors du fil principal.
async fn in_background<T: Send + 'static>(
    app: AppHandle,
    task: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || task(&app))
        .await
        .map_err(|e| format!("tâche interrompue : {e}"))?
}

/// Écran « Aujourd'hui ». `complete` : comme pour `get_map`.
#[tauri::command]
async fn get_today(app: AppHandle, complete: String) -> Result<today::TodayView, String> {
    in_background(app, move |app| {
        let complete = match complete.as_str() {
            "eurostat" => Some(false),
            "all" => Some(true),
            _ => None,
        };
        let today = chrono::Local::now().date_naive();
        app.state::<Store>().today(complete, today)
    })
    .await
}

/// Actualités des institutions. `refresh` : flux relus s'ils ont plus d'une demi-heure ; sinon,
/// les dernières reçues, tout de suite (null : aucune). De même pour les deux commandes suivantes.
#[tauri::command]
async fn get_press(
    app: AppHandle,
    refresh: bool,
) -> Result<Option<desk_data::Dated<Vec<press::Article>>>, String> {
    in_background(app, move |app| app.state::<DeskData>().press(refresh)).await
}

/// Carte d'Europe : 5 indicateurs, 27 pays.
#[tauri::command]
async fn get_europe(
    app: AppHandle,
    refresh: bool,
) -> Result<Option<desk_data::Dated<europe::Europe>>, String> {
    in_background(app, move |app| app.state::<DeskData>().europe(refresh)).await
}

/// Indices et poids des composantes de l'inflation (décomposition, simulateur).
#[tauri::command]
async fn get_components(
    app: AppHandle,
    refresh: bool,
) -> Result<Option<desk_data::Dated<components::Components>>, String> {
    in_background(app, move |app| {
        let latest = app.state::<Store>().latest_inflation();
        app.state::<DeskData>()
            .components(refresh, latest.as_deref())
    })
    .await
}

/// Projections trimestrielles de la BCE, ce qu'elle attend des prochaines publications, surprises
/// des 12 derniers mois.
#[tauri::command]
async fn get_outlook(app: AppHandle, refresh: bool) -> Result<projections::Outlook, String> {
    in_background(app, move |app| {
        let today = chrono::Local::now().date_naive();
        let editions = app.state::<DeskData>().projections(refresh, today);
        app.state::<Store>().outlook(editions, today)
    })
    .await
}

/// Dette publique de la zone euro et de 8 pays.
#[tauri::command]
async fn get_debt(
    app: AppHandle,
    refresh: bool,
) -> Result<Option<desk_data::Dated<Vec<debt::Area>>>, String> {
    in_background(app, move |app| app.state::<DeskData>().debt(refresh)).await
}

/// 25 ans d'histoire par pays, pour la machine à remonter le temps.
#[tauri::command]
async fn get_timeline(
    app: AppHandle,
    refresh: bool,
) -> Result<Option<desk_data::Dated<timeline::Timeline>>, String> {
    in_background(app, move |app| {
        let today = chrono::Local::now().date_naive();
        app.state::<DeskData>().timeline(refresh, today)
    })
    .await
}

/// Taux des banques centrales et réaction du marché aux décisions de la BCE. BRI injoignable : la
/// BCE seule, plutôt qu'un écran vide.
#[tauri::command]
async fn get_banks(app: AppHandle, refresh: bool) -> Result<central_banks::BanksView, String> {
    in_background(app, move |app| {
        let world = app.state::<DeskData>().banks(refresh).unwrap_or_else(|e| {
            eprintln!("Banques centrales : {e}");
            None
        });
        app.state::<Store>().banks(world, refresh)
    })
    .await
}

/// Ouvre un article dans le navigateur. Seulement le lien d'une actualité reçue d'une des
/// institutions suivies : l'interface ne peut pas faire ouvrir une autre adresse.
#[tauri::command]
fn open_article(data: State<'_, DeskData>, link: String) -> Result<(), String> {
    if !link.starts_with("https://") || !data.is_article(&link) {
        return Err("lien inconnu".into());
    }
    #[cfg(target_os = "macos")]
    let opened = std::process::Command::new("open").arg(&link).spawn();
    #[cfg(target_os = "windows")]
    let opened = std::process::Command::new("explorer").arg(&link).spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let opened = std::process::Command::new("xdg-open").arg(&link).spawn();
    opened
        .map(|_| ())
        .map_err(|e| format!("navigateur introuvable : {e}"))
}

/// Fiche d'un pays, ou de la zone euro : derniers chiffres comparés sur la même période, à la
/// zone euro ou à un autre pays (`compare`).
#[tauri::command]
fn get_sheet(
    store: State<'_, Store>,
    country: Option<String>,
    compare: Option<String>,
) -> Result<conjuncture::SheetView, String> {
    store.sheet(country.as_deref(), compare.as_deref())
}

/// « Quoi de neuf » : publications et révisions repérées ces dernières semaines.
#[tauri::command]
fn get_news(store: State<'_, Store>) -> Vec<conjuncture::News> {
    store.news()
}

/// Journal de prévisions : prévisions enregistrées, bilan, et ce qui peut être prévu.
#[tauri::command]
fn get_journal(store: State<'_, Store>) -> Result<journal::JournalView, String> {
    store.journal(chrono::Local::now().date_naive())
}

/// Enregistre une prévision datée du jour (`period` : « 2026-12 », « 2026-Q4 » ou une décision).
#[tauri::command]
fn add_forecast(
    store: State<'_, Store>,
    series: String,
    period: String,
    value: f64,
    reason: String,
) -> Result<journal::JournalView, String> {
    let today = chrono::Local::now().date_naive();
    store.add_forecast((&series, &period), value, &reason, today)
}

/// Supprime une prévision du jour (les autres font partie du bilan).
#[tauri::command]
fn remove_forecast(store: State<'_, Store>, id: u32) -> Result<journal::JournalView, String> {
    store.remove_forecast(id, chrono::Local::now().date_naive())
}

/// Clic sur l'icône : ouvre le panneau s'il est fermé, le ferme sinon.
fn toggle_panel(app: &AppHandle) {
    let Some(window) = app.get_webview_window(PANEL) else {
        return;
    };

    if window.is_visible().unwrap_or(false) {
        hide_panel(app);
        return;
    }

    let just_hidden = app
        .state::<PanelState>()
        .last_hidden
        .lock()
        .ok()
        .and_then(|last| *last)
        .map(|t| t.elapsed() < REOPEN_GUARD)
        .unwrap_or(false);

    if !just_hidden {
        show_panel(app);
    }
}

/// Données actuelles du tableau de bord (appelée par l'interface au démarrage).
#[tauri::command]
fn get_dashboard(app: AppHandle) -> DashboardView {
    dashboard_view(&app)
}

/// Vue complète : données + version et mises à jour + éventuel refus des notifications (Mac).
fn dashboard_view(app: &AppHandle) -> DashboardView {
    let mut view = app.state::<Store>().view(chrono::Local::now().date_naive());
    view.version = app.package_info().version.to_string();
    let updates = app.state::<UpdateState>();
    view.update = updates.available();
    view.updating = updates.installing();
    view.update_error = updates.error();
    view.autostart = autostart_enabled(app);
    #[cfg(target_os = "macos")]
    {
        view.notification_error = macos_notify::last_error().map(|e| e.message(view.language));
    }
    view
}

/// Historique d'un indicateur pour la vue détail (`months` : 12, 60, 120, ou 1200 pour tout
/// l'historique). `until` : fin de la période d'une série mensuelle (comparaison de deux séries
/// sur la même fenêtre). Hors du fil principal : au-delà de 5 ans, un téléchargement peut
/// prendre plusieurs secondes.
#[tauri::command]
async fn get_history(
    app: AppHandle,
    id: String,
    months: u32,
    until: Option<String>,
) -> Result<Vec<Observation>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let today = chrono::Local::now().date_naive();
        app.state::<Store>()
            .history(&id, months, today, until.as_deref())
    })
    .await
    .map_err(|e| format!("historique interrompu : {e}"))?
}

/// Image PNG reçue de l'interface en binaire brut (pas de JSON).
/// Vérification minimale : un PNG commence toujours par ces 8 octets.
fn png_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a [u8], String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("image manquante".into());
    };
    if !bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Err("le fichier reçu n'est pas une image PNG".into());
    }
    Ok(bytes)
}

/// Valeur d'un en-tête de la requête (vide si absent).
fn header<'a>(request: &'a tauri::ipc::Request<'_>, name: &str) -> &'a str {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
}

/// Formats d'image connus (nom du fichier) : portrait 4:5, paysage 16:9, story 9:16.
const EXPORT_FORMATS: [&str; 3] = ["portrait", "landscape", "story"];

/// Enregistre l'image exportée (PNG) dans Images/Glaux, puis la montre dans le Finder
/// (ou l'Explorateur sous Windows). Renvoie le chemin du fichier.
///
/// En-têtes : « x-indicator » (indicateur ou groupe) et « x-format ».
/// Le nom du fichier est construit ici à partir de valeurs connues, jamais du texte reçu.
#[tauri::command]
fn save_png(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let bytes = png_body(&request)?;
    let name = store::export_name(header(&request, "x-indicator"))
        .ok_or_else(|| "indicateur inconnu".to_string())?;
    let format = EXPORT_FORMATS
        .into_iter()
        .find(|f| *f == header(&request, "x-format"))
        .unwrap_or("portrait");

    let dir = app
        .path()
        .picture_dir()
        .map_err(|e| format!("dossier Images introuvable : {e}"))?
        .join("Glaux");
    std::fs::create_dir_all(&dir).map_err(|e| format!("création du dossier impossible : {e}"))?;

    let stamp = chrono::Local::now().format("%Y-%m-%d_%H%M%S");
    let path: PathBuf = dir.join(format!("Glaux_{name}_{format}_{stamp}.png"));
    std::fs::write(&path, bytes).map_err(|e| format!("enregistrement impossible : {e}"))?;

    reveal_in_file_manager(&path);
    Ok(path.to_string_lossy().into_owned())
}

/// Pages JPEG reçues de l'interface, mises bout à bout dans le corps de la requête ;
/// en-tête « x-pages » : leurs tailles en octets (« 152034,148790,… »), pour les séparer.
fn jpeg_pages<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<Vec<&'a [u8]>, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("pages manquantes".into());
    };
    let lengths = header(request, "x-pages")
        .split(',')
        .map(|n| {
            n.trim()
                .parse::<usize>()
                .map_err(|_| "tailles des pages illisibles")
        })
        .collect::<Result<Vec<_>, _>>()?;
    if lengths.iter().sum::<usize>() != bytes.len() {
        return Err("pages incomplètes".into());
    }
    let mut pages = Vec::with_capacity(lengths.len());
    let mut start = 0;
    for length in lengths {
        pages.push(&bytes[start..start + length]);
        start += length;
    }
    Ok(pages)
}

/// Assemble les pages en PDF, l'enregistre dans Images/Glaux (« Glaux_{name}_{date}.pdf »),
/// puis le montre dans le Finder (ou l'Explorateur). Renvoie le chemin du fichier.
/// `width` : largeur imposée des pages (voir `pdf::build`).
fn save_pdf(
    app: &AppHandle,
    pages: &[&[u8]],
    title: &str,
    name: &str,
    width: Option<f64>,
) -> Result<String, String> {
    let pdf = pdf::build(pages, title, "Glaux", width)?;
    let dir = app
        .path()
        .picture_dir()
        .map_err(|e| format!("dossier Images introuvable : {e}"))?
        .join("Glaux");
    std::fs::create_dir_all(&dir).map_err(|e| format!("création du dossier impossible : {e}"))?;
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H%M%S");
    let path: PathBuf = dir.join(format!("Glaux_{name}_{stamp}.pdf"));
    std::fs::write(&path, pdf).map_err(|e| format!("enregistrement impossible : {e}"))?;
    reveal_in_file_manager(&path);
    Ok(path.to_string_lossy().into_owned())
}

/// Enregistre le carrousel LinkedIn (PDF, une page par image) dans Images/Glaux.
/// Corps et en-tête « x-pages » : voir `jpeg_pages`.
#[tauri::command]
fn save_carousel(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let pages = jpeg_pages(&request)?;
    let lang = app.state::<Store>().lang();
    save_pdf(
        &app,
        &pages,
        lang.pick(
            "Glaux — la zone euro en chiffres",
            "Glaux — the euro area in numbers",
        ),
        lang.pick("carrousel", "carousel"),
        None,
    )
}

/// Enregistre la fiche d'un pays (PDF A4) dans Images/Glaux. En-tête « x-country » : code du
/// pays, ou vide pour la zone euro ; corps et « x-pages » : voir `jpeg_pages`.
#[tauri::command]
fn save_sheet(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let pages = jpeg_pages(&request)?;
    let lang = app.state::<Store>().lang();
    // Nom du fichier : un code connu, jamais le texte reçu.
    let country = header(&request, "x-country");
    let code = match ecb::COUNTRIES.into_iter().find(|known| *known == country) {
        Some(code) => code,
        None if country.is_empty() => lang.pick("zone_euro", "euro_area"),
        None => return Err(format!("pays inconnu : {country}")),
    };
    let name = format!("{}_{code}", lang.pick("fiche", "sheet"));
    let title = lang.pick("Glaux — fiche de conjoncture", "Glaux — macro sheet");
    save_pdf(&app, &pages, title, &name, Some(pdf::A4_WIDTH))
}

// ---------- Note macro mensuelle (src-tauri/src/note.rs) ----------

/// Note macro du mois : faits du mois, analyse enregistrée, texte du post.
#[tauri::command]
fn get_note(store: State<'_, Store>) -> note::NoteView {
    store.note(chrono::Local::now().date_naive())
}

/// Enregistre l'analyse de la note (`month` : « 2026-12 ») et renvoie la note à jour
/// (le texte du post change avec l'analyse).
#[tauri::command]
fn set_note_analysis(
    store: State<'_, Store>,
    month: String,
    text: String,
) -> Result<note::NoteView, String> {
    store.set_note_analysis(&month, &text)?;
    Ok(store.note(chrono::Local::now().date_naive()))
}

/// Copie le texte du post (titre, analyse, chiffres, sources) dans le presse-papiers.
#[tauri::command]
fn copy_note(app: AppHandle) -> Result<(), String> {
    let post = app
        .state::<Store>()
        .note(chrono::Local::now().date_naive())
        .post;
    app.clipboard()
        .write_text(post)
        .map_err(|e| format!("copie impossible : {e}"))
}

/// Enregistre la note en PDF (pages 4:5 dessinées par l'interface) dans Images/Glaux.
/// Corps et en-tête « x-pages » : voir `jpeg_pages`.
#[tauri::command]
fn save_note(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let pages = jpeg_pages(&request)?;
    let store = app.state::<Store>();
    let title = format!(
        "Glaux — {}",
        store.note(chrono::Local::now().date_naive()).title
    );
    let name = store.lang().pick("note_macro", "macro_note");
    save_pdf(&app, &pages, &title, name, None)
}

/// Exporte toutes les séries dans un fichier Excel (Documents/Glaux), puis le montre dans le
/// Finder (ou l'Explorateur). Construit à partir du cache, sans réseau. Renvoie le chemin.
#[tauri::command]
async fn export_excel(app: AppHandle) -> Result<String, String> {
    // Hors du fil principal : le panneau reste réactif pendant la compression du fichier.
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let lang = store.lang();
        let downloaded = store
            .last_success()
            .and_then(|t| chrono::DateTime::from_timestamp(t, 0))
            .map(|t| {
                t.with_timezone(&chrono::Local)
                    .format("%d/%m/%Y %H:%M")
                    .to_string()
            })
            .unwrap_or_else(|| "—".into());
        let version = app.package_info().version.to_string();
        let forecasts = store.forecasts(chrono::Local::now().date_naive());
        let bytes = excel::build_workbook(
            &store.export_series(),
            &forecasts,
            lang,
            &downloaded,
            &version,
        )?;

        let dir = app
            .path()
            .document_dir()
            .map_err(|e| format!("dossier Documents introuvable : {e}"))?
            .join("Glaux");
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("création du dossier impossible : {e}"))?;
        let stamp = chrono::Local::now().format("%Y-%m-%d_%H%M%S");
        let name = lang.pick("donnees", "data");
        let path: PathBuf = dir.join(format!("Glaux_{name}_{stamp}.xlsx"));
        std::fs::write(&path, bytes).map_err(|e| format!("enregistrement impossible : {e}"))?;

        reveal_in_file_manager(&path);
        Ok(path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| format!("export interrompu : {e}"))?
}

/// Copie l'image exportée dans le presse-papiers, prête à coller dans un post.
#[tauri::command]
fn copy_png(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let bytes = png_body(&request)?;
    let image =
        tauri::image::Image::from_bytes(bytes).map_err(|e| format!("image illisible : {e}"))?;
    app.clipboard()
        .write_image(&image)
        .map_err(|e| format!("copie impossible : {e}"))
}

/// Ouvre le dossier du fichier et le sélectionne (sans attendre ; échec silencieux).
fn reveal_in_file_manager(path: &Path) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn();
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer")
        .arg(format!("/select,{}", path.display()))
        .spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = path;
}

/// Bouton « Actualiser » : lance un téléchargement en arrière-plan.
/// Le résultat arrive dans l'interface par l'événement « dashboard-updated ».
#[tauri::command]
fn refresh_now(app: AppHandle) {
    std::thread::spawn(move || refresh_and_notify(&app));
}

/// Délai avant la notification de confirmation : le temps que macOS rende la main
/// à l'app précédente (voir `set_notifications`).
const CONFIRMATION_DELAY: Duration = Duration::from_millis(900);

/// Active ou désactive les notifications. À l'activation, une notification de
/// confirmation montre tout de suite que ça marche.
///
/// macOS n'affiche pas de bannière pour l'app active : il la range directement dans
/// le Centre de notifications. Comme le clic sur « Alertes » rend Glaux active, on
/// ferme d'abord le panneau et on rend la main à l'app précédente, puis on envoie
/// la confirmation un instant plus tard. (Les vraies alertes arrivent en général
/// quand on est dans une autre app : elles s'affichent normalement.)
#[tauri::command]
fn set_notifications(app: AppHandle, enabled: bool) -> Result<(), String> {
    let store = app.state::<Store>();
    store.set_notifications(enabled)?;
    let lang = store.lang();
    notify(&app);
    if enabled {
        hide_panel(&app);
        #[cfg(target_os = "macos")]
        let _ = app.hide();
        std::thread::spawn(move || {
            std::thread::sleep(CONFIRMATION_DELAY);
            send_alerts(
                &app,
                &[Alert {
                    title: lang
                        .pick("Alertes Glaux activées", "Glaux alerts are on")
                        .into(),
                    body: lang
                        .pick(
                            "Décisions de la BCE, nouvelles inflations et rappels le jour J.",
                            "ECB decisions, new inflation figures and same-day reminders.",
                        )
                        .into(),
                    indicator: None,
                }],
            );
            // Le temps que macOS réponde (autorisation, envoi), puis on met le panneau à jour :
            // un refus s'y affiche (« Alertes : bloquées »).
            std::thread::sleep(Duration::from_secs(3));
            notify(&app);
        });
    }
    Ok(())
}

// ---------- Démarrage automatique et écran d'accueil ----------

/// Glaux s'ouvre-t-il au démarrage de la session ?
fn autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Inscrit ou retire Glaux des éléments ouverts au démarrage de la session
/// (Mac : LaunchAgent dans ~/Library/LaunchAgents ; Windows : registre).
/// En développement (`tauri dev`), rien n'est inscrit : ce serait le binaire de test.
fn set_autostart(app: &AppHandle, enabled: bool) -> Result<(), String> {
    if cfg!(debug_assertions) {
        eprintln!("Développement : démarrage automatique non modifié (demandé : {enabled})");
        return Ok(());
    }
    let launcher = app.autolaunch();
    let result = if enabled {
        launcher.enable()
    } else {
        launcher.disable()
    };
    result.map_err(|e| format!("démarrage automatique : {e}"))
}

/// Reconstruit le menu de l'icône (langue, case « Ouvrir au démarrage »).
fn refresh_tray_menu(app: &AppHandle) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let menu = tray_menu(app, app.state::<Store>().lang(), autostart_enabled(app))
            .map_err(|e| e.to_string())?;
        tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Écran d'accueil validé (« C'est parti ») : démarrage automatique et alertes selon les
/// cases cochées. Mac : l'autorisation des notifications est demandée maintenant, après
/// que l'utilisateur a vu à quoi elles servent, et non plus au lancement.
#[tauri::command]
fn finish_welcome(app: AppHandle, autostart: bool, alerts: bool) -> Result<(), String> {
    if let Err(e) = set_autostart(&app, autostart) {
        eprintln!("{e}"); // pas bloquant : réglable ensuite dans le menu de l'icône
    }
    app.state::<Store>().finish_welcome(alerts)?;
    #[cfg(target_os = "macos")]
    if alerts {
        macos_notify::request_authorization();
    }
    refresh_tray_menu(&app)?;
    notify(&app);
    Ok(())
}

/// Installe la nouvelle version de Glaux, puis relance l'app.
/// Le panneau affiche « Mise à jour… » pendant le téléchargement ; en cas d'échec,
/// le bouton redevient cliquable avec la raison au survol.
#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    if !updates::begin_install(&app) {
        return Ok(()); // déjà en cours
    }
    notify(&app);
    let result = updates::install(&app).await;
    notify(&app);
    result
}

/// Ordre et visibilité des lignes du panneau (écran « Indicateurs affichés »).
/// `hidden` : toutes les lignes masquées à l'écran.
#[tauri::command]
fn set_layout(app: AppHandle, order: Vec<String>, hidden: Vec<String>) -> Result<(), String> {
    let store = app.state::<Store>();
    store.set_layout(&order, &hidden)?;
    notify(&app);
    // Rubrique « États-Unis » tout juste affichée : ses données arrivent sans attendre.
    if store.us_missing() {
        std::thread::spawn(move || refresh_and_notify(&app));
    }
    Ok(())
}

/// Indicateur à ouvrir après un clic sur une notification (une seule fois), ou rien.
#[tauri::command]
fn take_pending_open(panel: State<'_, PanelState>) -> Option<&'static str> {
    panel.pending_open.lock().ok().and_then(|mut p| p.take())
}

/// Clic sur une notification (Mac) : panneau ouvert, sur l'indicateur concerné s'il y en a un.
#[cfg(target_os = "macos")]
fn open_from_notification(app: &AppHandle, indicator: Option<&'static str>) {
    if let Ok(mut pending) = app.state::<PanelState>().pending_open.lock() {
        *pending = indicator;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        show_panel(&handle);
        let _ = handle.emit(OPEN_EVENT, ());
    });
}

/// Courbe des taux du jour et celle de `months` mois plus tôt (vue détail, image exportée).
#[tauri::command]
fn get_curve(store: State<'_, Store>, months: u32) -> store::CurveView {
    store.curve(months)
}

/// « Par défaut » : ordre d'origine, lignes habituelles, pays par défaut des écarts de taux.
#[tauri::command]
fn reset_layout(app: AppHandle) -> Result<(), String> {
    app.state::<Store>().reset_layout()?;
    notify(&app);
    Ok(())
}

/// Pays d'une ligne à choix (1 à 3) : « yields » (ex. « yield_fr ») ou « spreads » (« spread_gr »).
#[tauri::command]
fn set_selection(app: AppHandle, group: String, members: Vec<String>) -> Result<(), String> {
    app.state::<Store>().set_selection(&group, &members)?;
    notify(&app);
    Ok(())
}

/// Pays d'un indicateur « zone euro ou par pays » (ex. « hicp », « fr ») ; `None` : zone euro.
#[tauri::command]
fn set_country(app: AppHandle, id: String, country: Option<String>) -> Result<(), String> {
    app.state::<Store>().set_country(&id, country.as_deref())?;
    notify(&app);
    Ok(())
}

/// Change la langue de Glaux : interface (renvoyée à l'écran), notifications, menu de l'icône.
#[tauri::command]
fn set_language(app: AppHandle, language: Lang) -> Result<(), String> {
    app.state::<Store>().set_language(language)?;
    if let Some(desk) = app.get_webview_window(DESK) {
        let _ = desk.set_title(desk_title(language));
    }
    refresh_tray_menu(&app)?;
    notify(&app);
    Ok(())
}

/// Menu du clic droit sur l'icône, dans la langue de Glaux : ouvrir (avec le raccourci
/// global affiché), « Ouvrir au démarrage » (case à cocher), quitter.
fn tray_menu<R: Runtime, M: Manager<R>>(
    manager: &M,
    lang: Lang,
    autostart: bool,
) -> tauri::Result<Menu<R>> {
    let open = MenuItem::with_id(
        manager,
        "open",
        lang.pick("Ouvrir Glaux", "Open Glaux"),
        true,
        Some(SHORTCUT_TEXT),
    )?;
    let desk = MenuItem::with_id(
        manager,
        "desk",
        lang.pick("Ouvrir la conjoncture", "Open the macro monitor"),
        true,
        None::<&str>,
    )?;
    let at_login = CheckMenuItem::with_id(
        manager,
        "autostart",
        lang.pick("Ouvrir au démarrage de l'ordinateur", "Open at login"),
        true,
        autostart,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(manager)?;
    let quit = MenuItem::with_id(
        manager,
        "quit",
        lang.pick("Quitter Glaux", "Quit Glaux"),
        true,
        None::<&str>,
    )?;
    Menu::with_items(manager, &[&open, &desk, &at_login, &separator, &quit])
}

/// Affiche des notifications système, si l'utilisateur les a activées dans Glaux.
fn send_alerts(app: &AppHandle, alerts: &[Alert]) {
    if alerts.is_empty() || !app.state::<Store>().notifications_enabled() {
        return;
    }
    for alert in alerts {
        // Mac : système natif d'Apple (le module Tauri n'y fonctionne plus).
        #[cfg(target_os = "macos")]
        macos_notify::show(&alert.title, &alert.body, alert.indicator);

        // Windows et Linux : module de notifications de Tauri.
        #[cfg(not(target_os = "macos"))]
        if let Err(e) = app
            .notification()
            .builder()
            .title(&alert.title)
            .body(&alert.body)
            .show()
        {
            eprintln!("Notification impossible : {e}");
        }
    }
}

/// Rappels du jour J (décision BCE, inflation), envoyés une seule fois.
fn send_due_reminders(app: &AppHandle) {
    let now = chrono::Local::now();
    let reminders = app
        .state::<Store>()
        .take_due_reminders(now.date_naive(), now.time());
    send_alerts(app, &reminders);
}

/// Envoie l'état actuel des données à l'interface.
fn notify(app: &AppHandle) {
    let view = dashboard_view(app);
    let _ = app.emit(DASHBOARD_EVENT, view);
}

/// Télécharge les données (bloquant) en prévenant l'interface au début et à la fin.
fn refresh_and_notify(app: &AppHandle) {
    let store = app.state::<Store>();
    // Une actualisation est déjà en cours : on ne la double pas.
    let Some(guard) = store.try_begin_refresh() else {
        return;
    };
    notify(app); // l'interface affiche « Actualisation… »
    let alerts = store.download_all();
    drop(guard);
    notify(app); // nouvelles valeurs (ou message d'erreur)
    send_alerts(app, &alerts); // taux BCE modifié, nouvelle inflation
}

/// Quitte l'app. Appelée par l'interface : bouton « Quitter » du panneau ou ⌘Q.
/// Sert de solution de secours au menu du clic droit, que macOS n'ouvre pas
/// avec un Ctrl + clic ni si le clic secondaire du trackpad est désactivé.
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn main() {
    // Développement : `cargo run -- --demo <données> <fichier>` écrit les données de la démo web
    // (demo.rs) puis s'arrête, sans ouvrir Glaux.
    #[cfg(debug_assertions)]
    {
        let args: Vec<PathBuf> = std::env::args_os().skip(1).map(PathBuf::from).collect();
        if let [flag, data, output] = args.as_slice() {
            if flag.as_os_str() == "--demo" {
                if let Err(e) = demo::export(data.clone(), output) {
                    eprintln!("Démo : {e}");
                    std::process::exit(1);
                }
                return;
            }
        }
    }
    let builder = tauri::Builder::default();
    // Windows et Linux : une seule copie de Glaux ; la relancer ouvre le panneau de celle qui
    // tourne déjà (sur Mac, le système l'assure : voir RunEvent::Reopen en bas). À déclarer
    // en premier.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_panel(app)
    }));
    // Notifications Windows et Linux : module de Tauri (sur Mac : src/macos_notify.rs).
    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_notification::init());

    builder
        // Presse-papiers (copie de l'image exportée).
        .plugin(tauri_plugin_clipboard_manager::init())
        // Mises à jour automatiques (src/updates.rs ; adresse et clé publique : tauri.conf.json).
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Ouverture au démarrage de la session (Mac : LaunchAgent, sans demande d'autorisation).
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        // Raccourci global ⌃⌥G / Ctrl+Alt+G (enregistré dans setup).
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(UpdateState::default())
        // Commandes Rust que l'interface peut appeler via invoke().
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            get_history,
            refresh_now,
            save_png,
            save_carousel,
            save_sheet,
            open_desk,
            get_map,
            get_sheet,
            get_news,
            get_journal,
            get_taylor,
            get_today,
            get_press,
            get_europe,
            get_banks,
            get_debt,
            get_timeline,
            get_components,
            get_outlook,
            open_article,
            add_forecast,
            remove_forecast,
            get_note,
            set_note_analysis,
            copy_note,
            save_note,
            copy_png,
            export_excel,
            set_notifications,
            set_language,
            set_layout,
            reset_layout,
            set_selection,
            set_country,
            get_curve,
            take_pending_open,
            resize_panel,
            install_update,
            finish_welcome,
            quit_app
        ])
        .manage(PanelState {
            last_hidden: Mutex::new(None),
            tray_rect: Mutex::new(None),
            pending_open: Mutex::new(None),
        })
        .setup(|app| {
            // Mac : pas d'icône dans le Dock ni dans ⌘+Tab (en plus de Info.plist).
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // Cache local des données, dans le dossier de données de l'app.
            let data_dir = app.path().app_data_dir()?;
            app.manage(DeskData::new(data_dir.clone()));
            app.manage(Store::load(data_dir, Lang::system()));

            // Mac : demande l'autorisation au lancement si les alertes sont activées, sauf au
            // premier lancement : l'écran d'accueil la demande (« M'alerter… »), une fois que
            // l'utilisateur sait à quoi elles servent.
            #[cfg(target_os = "macos")]
            if app.state::<Store>().welcomed() && app.state::<Store>().notifications_enabled() {
                macos_notify::request_authorization();
            }
            // Mac : clic sur une notification de Glaux → panneau ouvert sur l'indicateur.
            #[cfg(target_os = "macos")]
            {
                let handle = app.handle().clone();
                macos_notify::on_click(move |indicator| open_from_notification(&handle, indicator));
            }

            // Fil d'arrière-plan : télécharge au démarrage si besoin, puis vérifie
            // toutes les 5 min si les données ont plus de 6 h.
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("glaux-actualisation".into())
                .spawn(move || {
                    let mut last_tick = std::time::SystemTime::now();
                    loop {
                        // Sortie de veille : bien plus de 5 min écoulées depuis le dernier tour.
                        let now = std::time::SystemTime::now();
                        let woke = now
                            .duration_since(last_tick)
                            .is_ok_and(|gap| gap > CHECK_INTERVAL + WAKE_GAP);
                        last_tick = now;

                        if handle.state::<Store>().needs_refresh() {
                            refresh_and_notify(&handle);
                        }
                        send_due_reminders(&handle);
                        // Nouvelle version de Glaux ? (au lancement, toutes les 6 h, au réveil)
                        if handle.state::<UpdateState>().check_due(woke) {
                            updates::check(&handle);
                            notify(&handle);
                        }
                        std::thread::sleep(CHECK_INTERVAL);
                    }
                })?;

            // Menu du clic droit sur l'icône.
            let menu = tray_menu(
                app,
                app.state::<Store>().lang(),
                app.autolaunch().is_enabled().unwrap_or(false),
            )?;

            let tray = TrayIconBuilder::with_id(TRAY_ID)
                .tooltip("Glaux")
                .menu(&menu)
                // Clic gauche = panneau ; clic droit = menu.
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_panel(app),
                    "desk" => show_desk(app),
                    "autostart" => {
                        if let Err(e) = set_autostart(app, !autostart_enabled(app)) {
                            eprintln!("{e}");
                        }
                        let _ = refresh_tray_menu(app);
                        notify(app);
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    remember_tray_rect(tray.app_handle(), &event);

                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_panel(tray.app_handle());
                    }
                });

            // Mac : icône monochrome dédiée, en mode « template » pour que macOS
            // l'affiche en noir ou en blanc selon le thème de la barre des menus.
            #[cfg(target_os = "macos")]
            let tray = tray
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/tray.png"
                ))?)
                .icon_as_template(true);

            // Windows : icône couleur de l'app (une icône noire serait invisible
            // sur une barre des tâches sombre).
            #[cfg(not(target_os = "macos"))]
            let tray = match app.default_window_icon() {
                Some(icon) => tray.icon(icon.clone()),
                None => tray,
            };

            let tray = tray.build(app)?;
            // Position de l'icône dès maintenant, pour placer le panneau avant tout clic.
            if let Ok(Some(rect)) = tray.rect() {
                save_tray_rect(app.handle(), &rect);
            }

            // Raccourci global : ouvre ou ferme le panneau. Déjà pris par une autre app : on
            // continue sans (l'icône reste là).
            if let Err(e) = app
                .global_shortcut()
                .on_shortcut(panel_shortcut(), |app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_panel(app);
                    }
                })
            {
                eprintln!("Raccourci {SHORTCUT_TEXT} indisponible : {e}");
            }

            // Premier lancement : le panneau s'ouvre de lui-même sur l'écran d'accueil, pour
            // montrer où vit Glaux (sinon rien n'apparaît à l'écran).
            if !app.state::<Store>().welcomed() {
                show_panel(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Comme un menu macOS : le panneau se ferme dès qu'on clique ailleurs.
            if window.label() == PANEL {
                if let WindowEvent::Focused(false) = event {
                    hide_panel(window.app_handle());
                }
            }
            if window.label() == DESK {
                match event {
                    WindowEvent::CloseRequested { .. } => remember_desk_size(window),
                    WindowEvent::Destroyed => desk_closed(window.app_handle()),
                    _ => {}
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Glaux n'a pas pu démarrer")
        .run(|app, event| {
            // Mac : relancer Glaux alors qu'il tourne déjà (Finder, Launchpad, Spotlight)
            // ouvre le panneau, au lieu de ne rien faire de visible. Clic sur l'icône du Dock :
            // la fenêtre « Conjoncture », si elle est ouverte.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if app.get_webview_window(DESK).is_some() {
                    show_desk(app);
                } else {
                    show_panel(app);
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
