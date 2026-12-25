use std::env;
use std::fs;
use std::io::{self, Read};
use std::process::ExitCode;

use cdi_core::{analyze_activity, AnalyzeRequest, APP_VERSION};

fn usage() {
    eprintln!(
        "CDI Calculator CLI {APP_VERSION}
Usage:
  cdi-cli [--sample] [--json] [--csv PATH]
  cdi-cli --version

Reads CSV from PATH, stdin, or the built-in 3-day sample. Prints JSON analysis.
Offline. No network. Engine: crates/cdi-core."
    );
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|a| a == "-h" || a == "--help") {
        usage();
        return ExitCode::SUCCESS;
    }
    if args.iter().any(|a| a == "--version" || a == "-V") {
        println!("{APP_VERSION}");
        return ExitCode::SUCCESS;
    }

    let mut request = AnalyzeRequest {
        seed: Some(42),
        ..AnalyzeRequest::default()
    };

    if args.iter().any(|a| a == "--sample") || args.is_empty() {
        request.load_sample = true;
    } else if let Some(i) = args.iter().position(|a| a == "--csv") {
        let path = args.get(i + 1).cloned().unwrap_or_else(|| "-".into());
        let text = if path == "-" {
            let mut buf = String::new();
            if io::stdin().read_to_string(&mut buf).is_err() {
                eprintln!("failed to read stdin");
                return ExitCode::from(2);
            }
            buf
        } else {
            match fs::read_to_string(&path) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("failed to read {path}: {e}");
                    return ExitCode::from(2);
                }
            }
        };
        request.csv_text = Some(text);
        request.input_kind = Some("csv".into());
    }

    match analyze_activity(request) {
        Ok(response) => {
            println!("{}", serde_json::to_string_pretty(&response).unwrap_or_default());
            ExitCode::SUCCESS
        }
        Err(err) => {
            eprintln!("{err}");
            ExitCode::from(1)
        }
    }
}
