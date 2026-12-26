fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_snapshot",
            "dispatch",
            "export_data",
            "restore_backup",
            "open_widget",
            "close_widget",
            "enter_fullscreen",
            "leave_fullscreen",
            "login_startup",
            "open_project_link",
            "check_update",
            "install_update",
        ]),
    ))
    .expect("Tauri build configuration");
}
