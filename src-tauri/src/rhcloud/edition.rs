//! Both installers hold the same program. The workflow writes the resource file that tells them
//! apart, so the program is compiled once.

use crate::utils::dirs;

const FILE: &str = "edition.txt";

/// Runs before the page's own scripts; `src/rhcloud/domains.ts` reads the flag.
pub fn page_script() -> &'static str {
    let edition = dirs::app_resources_dir()
        .ok()
        .and_then(|dir| std::fs::read_to_string(dir.join(FILE)).ok());
    match edition.as_deref().map(str::trim) {
        Some("s") => "window.__RHCLOUD_S__ = true;\n",
        _ => "",
    }
}
