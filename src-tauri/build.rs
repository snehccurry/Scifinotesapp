use std::{env, fs, path::Path, process::Command};

/// The small library that starts WebView2 goes into the exe (see `loader.rs`), so the app is one file. It comes with
/// the crate `webview2-com-sys`, in the version that `Cargo.lock` names.
fn starter() -> Result<(), String> {
    println!("cargo:rerun-if-changed=Cargo.lock");
    let want = |k: &str| env::var(k).map_err(|_| format!("{k} is not set"));
    let out = Command::new(want("CARGO")?)
        .args(["metadata", "--format-version", "1", "--offline", "--locked", "--filter-platform", &want("TARGET")?, "--manifest-path"])
        .arg(Path::new(&want("CARGO_MANIFEST_DIR")?).join("Cargo.toml"))
        .output()
        .map_err(|e| e.to_string())?;
    let all: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|_| String::from_utf8_lossy(&out.stderr).into_owned())?;
    let from = all["packages"].as_array().into_iter().flatten().find(|p| p["name"] == "webview2-com-sys").and_then(|p| p["manifest_path"].as_str()).ok_or("webview2-com-sys is not in Cargo.lock")?;
    let kind = match want("CARGO_CFG_TARGET_ARCH")?.as_str() {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "x86",
        other => return Err(format!("WebView2 does not run on {other}")),
    };
    let dll = Path::new(from).with_file_name(kind).join("WebView2Loader.dll");
    // Not fs::copy: that keeps the date from inside the crate, and programs that tidy up build folders take old files away.
    let to = Path::new(&want("OUT_DIR")?).join("WebView2Loader.dll");
    fs::read(&dll).and_then(|b| fs::write(to, b)).map_err(|e| format!("{}: {e}", dll.display()))?;
    Ok(())
}

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        if let Err(e) = starter() {
            panic!("The WebView2 starter library could not be found: {e}");
        }
    }
    tauri_build::build()
}
