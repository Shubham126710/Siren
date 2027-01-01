#[cfg(target_os = "macos")]
use std::env;
#[cfg(target_os = "macos")]
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::process::Command;

fn main() {
    #[cfg(target_os = "macos")]
    compile_macos_rfcomm();

    tauri_build::build();
}

#[cfg(target_os = "macos")]
fn compile_macos_rfcomm() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let src = manifest_dir.join("native").join("macos_rfcomm.m");
    println!("cargo:rerun-if-changed={}", src.display());

    if !src.exists() {
        panic!("Missing native RFCOMM bridge source: {}", src.display());
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let obj = out_dir.join("macos_rfcomm.o");
    let lib = out_dir.join("libsiren_rfcomm.a");

    let status = Command::new("clang")
        .args(["-c", "-fobjc-arc", "-ObjC", "-O2", "-fPIC"])
        .arg(&src)
        .arg("-o")
        .arg(&obj)
        .status()
        .expect("Failed to invoke clang for macos_rfcomm.m");
    assert!(status.success(), "clang failed compiling macos_rfcomm.m");

    let ar_status = Command::new("ar")
        .args(["rcs"])
        .arg(&lib)
        .arg(&obj)
        .status()
        .expect("Failed to invoke ar for libsiren_rfcomm.a");
    assert!(ar_status.success(), "ar failed creating libsiren_rfcomm.a");

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=siren_rfcomm");
    println!("cargo:rustc-link-lib=framework=IOBluetooth");
    println!("cargo:rustc-link-lib=framework=CoreBluetooth");
    println!("cargo:rustc-link-lib=framework=CoreAudio");
    println!("cargo:rustc-link-lib=framework=AudioToolbox");
    println!("cargo:rustc-link-lib=framework=Foundation");
    println!("cargo:rustc-link-lib=framework=AppKit");
}
