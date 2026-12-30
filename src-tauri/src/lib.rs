use std::sync::{Arc, Mutex};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{async_runtime, Emitter, State};

mod adapters;

use adapters::mock::MockSoundcoreAdapter;
use adapters::{AdapterError, AncMode, DeviceInfo, HeadphoneAdapter};

pub struct AppState {
    adapter: Arc<Mutex<Box<dyn HeadphoneAdapter + Send>>>,
}

impl AppState {
    fn new(adapter: impl HeadphoneAdapter + 'static) -> Self {
        Self {
            adapter: Arc::new(Mutex::new(Box::new(adapter))),
        }
    }
}

async fn with_adapter<T, F>(state: State<'_, AppState>, op: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&mut dyn HeadphoneAdapter) -> Result<T, AdapterError> + Send + 'static,
{
    let adapter = Arc::clone(&state.adapter);
    async_runtime::spawn_blocking(move || {
        let mut guard = adapter
            .lock()
            .map_err(|_| "Adapter state lock poisoned".to_string())?;
        op(guard.as_mut()).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Background task failed: {err}"))?
}

#[tauri::command]
async fn get_device_info(state: State<'_, AppState>) -> Result<DeviceInfo, String> {
    with_adapter(state, |adapter| adapter.get_device_info()).await
}

#[tauri::command]
async fn get_anc_mode(state: State<'_, AppState>) -> Result<AncMode, String> {
    with_adapter(state, |adapter| adapter.get_anc_mode()).await
}

#[tauri::command]
async fn set_anc_mode(mode: AncMode, state: State<'_, AppState>) -> Result<(), String> {
    with_adapter(state, move |adapter| adapter.set_anc_mode(mode)).await
}

#[tauri::command]
async fn get_eq(state: State<'_, AppState>) -> Result<Vec<i8>, String> {
    with_adapter(state, |adapter| adapter.get_eq()).await
}

#[tauri::command]
async fn set_eq(bands: Vec<i8>, state: State<'_, AppState>) -> Result<(), String> {
    with_adapter(state, move |adapter| adapter.set_eq(bands)).await
}

#[tauri::command]
async fn toggle_connection(state: State<'_, AppState>) -> Result<bool, String> {
    with_adapter(state, |adapter| adapter.toggle_connection()).await
}

#[tauri::command]
async fn select_device(device_id: String, state: State<'_, AppState>) -> Result<DeviceInfo, String> {
    with_adapter(state, move |adapter| adapter.select_device(&device_id)).await
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn build_siren_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    // Siren (Application Menu)
    let app_about = PredefinedMenuItem::about(app, Some("About Siren"), None)?;
    let app_prefs = MenuItem::with_id(app, "siren:prefs", "Preferences…", true, Some("CmdOrCtrl+,"))?;
    let app_onboarding = MenuItem::with_id(app, "siren:onboarding", "Onboarding / Setup…", true, None::<&str>)?;
    let app_quit = PredefinedMenuItem::quit(app, Some("Quit Siren"))?;
    let siren_menu = Submenu::with_items(
        app,
        "Siren",
        true,
        &[
            &app_about,
            &PredefinedMenuItem::separator(app)?,
            &app_prefs,
            &app_onboarding,
            &PredefinedMenuItem::separator(app)?,
            &app_quit,
        ],
    )?;

    // Audio Menu
    let audio_connect = MenuItem::with_id(app, "audio:connect", "Connect / Disconnect Headphone", true, Some("CmdOrCtrl+N"))?;
    let dev_q45 = MenuItem::with_id(app, "audio:device:space-q45", "Soundcore Space Q45", true, None::<&str>)?;
    let dev_lib4 = MenuItem::with_id(app, "audio:device:liberty-4-nc", "Soundcore Liberty 4 NC", true, None::<&str>)?;
    let dev_q30 = MenuItem::with_id(app, "audio:device:life-q30", "Soundcore Life Q30", true, None::<&str>)?;
    let dev_q20i = MenuItem::with_id(app, "audio:device:q20i", "Soundcore Q20i", true, None::<&str>)?;
    let switch_device = Submenu::with_items(app, "Switch Device", true, &[&dev_q45, &dev_lib4, &dev_q30, &dev_q20i])?;
    let audio_anc = MenuItem::with_id(app, "audio:cycle-anc", "Cycle ANC / Transparency / Normal", true, Some("CmdOrCtrl+Shift+A"))?;
    let audio_bypass = MenuItem::with_id(app, "audio:bypass-eq", "Bypass EQ", true, Some("CmdOrCtrl+B"))?;
    let audio_codec = MenuItem::with_id(app, "audio:codec-info", "Sample Rate & Codec Info", true, None::<&str>)?;
    let audio_menu = Submenu::with_items(
        app,
        "Audio",
        true,
        &[
            &audio_connect,
            &switch_device,
            &PredefinedMenuItem::separator(app)?,
            &audio_anc,
            &audio_bypass,
            &PredefinedMenuItem::separator(app)?,
            &audio_codec,
        ],
    )?;

    // Profiles Menu
    let prof_save = MenuItem::with_id(app, "profiles:save", "Save EQ Preset", true, Some("CmdOrCtrl+S"))?;
    let prof_export = MenuItem::with_id(app, "profiles:export", "Export Soundcore Profile…", true, None::<&str>)?;
    let prof_reset = MenuItem::with_id(app, "profiles:reset-flat", "Reset to Flat", true, Some("CmdOrCtrl+0"))?;
    let prof_sync = MenuItem::with_id(app, "profiles:sync", "Sync via Rust Adapter", true, None::<&str>)?;
    let profiles_menu = Submenu::with_items(
        app,
        "Profiles",
        true,
        &[
            &prof_save,
            &prof_export,
            &PredefinedMenuItem::separator(app)?,
            &prof_reset,
            &prof_sync,
        ],
    )?;

    // Stage Menu
    let agent_cycle = MenuItem::with_id(app, "agent:cycle-state", "Cycle Acoustic Stage", true, None::<&str>)?;
    let agent_toggle_stage = MenuItem::with_id(app, "agent:toggle-stage", "Toggle Particle Stage", true, Some("CmdOrCtrl+P"))?;
    let agent_pause = MenuItem::with_id(app, "agent:pause-webgl", "Pause WebGL (Reduced Motion)", true, None::<&str>)?;
    let agent_menu = Submenu::with_items(
        app,
        "Stage",
        true,
        &[
            &agent_cycle,
            &agent_toggle_stage,
            &PredefinedMenuItem::separator(app)?,
            &agent_pause,
        ],
    )?;

    // Window Menu
    let win_mini = MenuItem::with_id(app, "window:mini", "Compact Mini-Player", true, Some("CmdOrCtrl+M"))?;
    let win_focus = MenuItem::with_id(app, "window:focus-stage", "Focus Stage", true, Some("CmdOrCtrl+Ctrl+F"))?;
    let win_dash = MenuItem::with_id(app, "window:dashboard", "Dashboard View", true, Some("CmdOrCtrl+D"))?;
    let win_palette = MenuItem::with_id(app, "window:command", "Quick Command…", true, Some("CmdOrCtrl+K"))?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &win_palette,
            &PredefinedMenuItem::separator(app)?,
            &win_mini,
            &win_focus,
            &win_dash,
        ],
    )?;

    // Docs Menu
    let docs_ref = MenuItem::with_id(app, "docs:acoustic", "Acoustic Reference", true, None::<&str>)?;
    let docs_shortcuts = MenuItem::with_id(app, "docs:shortcuts", "Keyboard Shortcuts", true, Some("CmdOrCtrl+/"))?;
    let docs_diag = MenuItem::with_id(app, "docs:diagnostics", "Adapter Diagnostics", true, None::<&str>)?;
    let docs_menu = Submenu::with_items(
        app,
        "Docs",
        true,
        &[
            &docs_ref,
            &docs_shortcuts,
            &PredefinedMenuItem::separator(app)?,
            &docs_diag,
        ],
    )?;

    Menu::with_items(
        app,
        &[
            &siren_menu,
            &audio_menu,
            &profiles_menu,
            &agent_menu,
            &window_menu,
            &docs_menu,
        ],
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new(MockSoundcoreAdapter::new());

    tauri::Builder::default()
        .manage(app_state)
        .setup(|app| {
            let menu = build_siren_menu(app.handle())?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let _ = app.emit("siren:menu", event.id().0.clone());
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_anc_mode,
            set_anc_mode,
            get_eq,
            set_eq,
            toggle_connection,
            select_device,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Siren application");
}
