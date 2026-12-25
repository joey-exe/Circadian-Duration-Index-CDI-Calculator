fn main() {
    // `tauri::generate_context!()` requires `frontendDist` to exist at compile time.
    // Create a placeholder so `cargo test` / `cargo clippy` work before `npm run build`.
    let dist = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dist");
    if !dist.join("index.html").exists() {
        std::fs::create_dir_all(&dist).expect("create dist placeholder directory");
        std::fs::write(
            dist.join("index.html"),
            "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>CDI Calculator</title></head><body>frontend not built</body></html>",
        )
        .expect("write dist placeholder");
    }
    tauri_build::build();
}
