use std::env;
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use wpay_event_fixtures::fixture_json;

fn main() -> ExitCode {
    let mut args = env::args().skip(1);
    let mut output: Option<PathBuf> = None;
    let mut check = false;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--check" => check = true,
            "--output" | "-o" => {
                output = Some(PathBuf::from(
                    args.next().expect("--output requires a path"),
                ));
            }
            other => {
                eprintln!("unknown argument: {other}");
                return ExitCode::from(2);
            }
        }
    }
    let path = output.unwrap_or_else(|| {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../apps/indexer/fixtures/contract-events.json")
    });
    let generated = fixture_json();
    if check {
        let existing = match fs::read_to_string(&path) {
            Ok(value) => value,
            Err(error) => {
                eprintln!("cannot read {}: {error}", path.display());
                return ExitCode::from(1);
            }
        };
        if existing != generated {
            eprintln!(
                "contract event fixtures differ from {}; regenerate with --output {}",
                path.display(),
                path.display()
            );
            return ExitCode::from(1);
        }
        println!("contract event fixtures match {}", path.display());
        return ExitCode::SUCCESS;
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("create fixture directory");
    }
    fs::write(&path, generated).expect("write fixture file");
    println!("wrote {}", path.display());
    ExitCode::SUCCESS
}
