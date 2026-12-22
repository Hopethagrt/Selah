use selahcue_server::{start_server, ServerConfig};
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3000);

    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let dist_dir = std::env::var("SELAHCUE_DIST_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| cwd.join("dist"));
    let data_dir = std::env::var("SELAHCUE_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| cwd.join(".selahcue-data"));
    let bibles_dir = std::env::var("SELAHCUE_BIBLES_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| cwd.join("public").join("bibles"));

    match start_server(ServerConfig {
        port,
        dist_dir,
        data_dir,
        bibles_dir,
    })
    .await
    {
        Ok((addr, handle)) => {
            println!("SelahCue Rust server listening on http://{addr}");
            let _ = handle.await;
        }
        Err(err) => {
            eprintln!("Failed starting SelahCue Rust server: {err}");
            std::process::exit(1);
        }
    }
}
