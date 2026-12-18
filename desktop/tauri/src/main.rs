#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;

#[derive(Serialize)]
struct DesktopRuntimeInfo {
    shell: &'static str,
    platform: &'static str,
    arch: &'static str,
}

#[tauri::command]
fn get_desktop_runtime_info() -> DesktopRuntimeInfo {
    DesktopRuntimeInfo {
        shell: "tauri-v2",
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_desktop_runtime_info])
        .run(tauri::generate_context!())
        .expect("error while running MYRA NEXUS x IRYS desktop shell");
}
