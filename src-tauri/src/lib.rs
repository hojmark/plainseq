mod files;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            files::list_files,
            files::list_dirs,
            files::read_file,
            files::read_asset,
            files::write_asset,
            files::recycle_asset,
            files::list_assets,
            files::open_asset,
            files::recycle_file,
            files::rename_file,
            files::write_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
