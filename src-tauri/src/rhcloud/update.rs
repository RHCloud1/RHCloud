//! Installs a newer version of the app from RHCloud's own server. The frontend reads there what is
//! new; here only a package that carries the signature of our key gets installed.

use crate::core::updater::{DownloadEvent, SilentUpdater, download};
use anyhow::{Context as _, Result};
use tauri::{AppHandle, Url};
use tauri_plugin_updater::Update;

#[derive(serde::Deserialize, specta::Type)]
pub struct UpdatePackage {
    version: String,
    /// The same file on several domains, best first.
    urls: Vec<String>,
    /// Made by minisign's rules, and for this version only.
    signature: String,
}

/// False when cancelled, see [`SilentUpdater::cancel_download`].
pub async fn install(
    app_handle: &AppHandle,
    package: UpdatePackage,
    on_event: impl Fn(DownloadEvent) + Sync,
) -> Result<bool> {
    let version = package.version.clone();
    SilentUpdater::global()
        .install_prepared(&version, prepare(app_handle, package, on_event))
        .await
}

async fn prepare(
    app_handle: &AppHandle,
    package: UpdatePackage,
    on_event: impl Fn(DownloadEvent) + Sync,
) -> Result<(Update, Vec<u8>)> {
    let sources = sources(&package.urls);
    let first = sources.first().context("no address to download from")?;
    let release = serde_json::json!({
        "version": package.version,
        "url": first.as_str(),
        "signature": package.signature,
    });
    // The updater wants an address to ask for news. It is not used: the news is already here.
    let update = SilentUpdater::builder(app_handle)
        .await
        .endpoints(vec![first.clone()])?
        .build()?
        .restore_update(release)?
        .with_context(|| format!("v{} is not newer than this version", package.version))?;
    let bytes = download(&update, &sources, on_event).await?;
    Ok((update, bytes))
}

fn sources(urls: &[String]) -> Vec<Url> {
    urls.iter()
        .filter_map(|url| Url::parse(url).ok())
        .filter(|url| url.scheme() == "https")
        .collect()
}

#[cfg(test)]
mod tests {
    use super::sources;

    #[test]
    fn only_https_is_downloaded_and_the_order_stays() {
        let urls = ["https://b.test/x.exe", "http://c.test/x.exe", "x.exe", "https://a.test/x.exe"];
        let found = sources(&urls.map(str::to_owned));
        assert_eq!(
            found.iter().map(|url| url.as_str()).collect::<Vec<_>>(),
            ["https://b.test/x.exe", "https://a.test/x.exe"]
        );
    }
}
