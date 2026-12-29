//! Installs a newer version of the app from RHCloud's own server. The frontend reads there what is
//! new; here only a package that carries the signature of our key gets installed.

use super::entry;
use crate::core::updater::{DownloadEvent, SilentUpdater, Source, download};
use anyhow::{Context as _, Result};
use tauri::{AppHandle, Url};
use tauri_plugin_updater::{Update, UpdaterBuilder};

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
    let urls = download_urls(&package.urls);
    let first = urls.first().context("no address to download from")?;
    let release = serde_json::json!({
        "version": package.version,
        "url": first.as_str(),
        "signature": package.signature,
    });
    let restore = |builder: UpdaterBuilder| -> Result<Update> {
        // The updater wants an address to ask for news. It is not used: the news is already here.
        builder
            .endpoints(vec![first.clone()])?
            .build()?
            .restore_update(release.clone())?
            .with_context(|| format!("v{} is not newer than this version", package.version))
    };
    let update = restore(SilentUpdater::builder(app_handle).await)?;
    let mut sources: Vec<Source> = urls
        .iter()
        .map(|url| {
            let mut update = update.clone();
            update.download_url = url.clone();
            Source { update, private: false }
        })
        .collect();
    // The last resort, for when all of the download site's domains are blocked.
    if let Some(route) = entry::route(first.path()).await {
        let mut builder = SilentUpdater::builder(app_handle).await;
        if let Some(address) = route.address {
            let host = route.host;
            builder = builder.configure_client(move |client| client.resolve(&host, address));
        }
        let mut update = restore(builder)?;
        update.download_url = route.url;
        update.headers = route.headers;
        update.no_proxy = true;
        sources.push(Source { update, private: true });
    }
    let bytes = download(&sources, on_event).await?;
    Ok((update, bytes))
}

fn download_urls(urls: &[String]) -> Vec<Url> {
    urls.iter()
        .filter_map(|url| Url::parse(url).ok())
        .filter(|url| url.scheme() == "https")
        .collect()
}

#[cfg(test)]
mod tests {
    use super::download_urls;

    #[test]
    fn only_https_is_downloaded_and_the_order_stays() {
        let urls = ["https://b.test/x.exe", "http://c.test/x.exe", "x.exe", "https://a.test/x.exe"];
        let found = download_urls(&urls.map(str::to_owned));
        assert_eq!(
            found.iter().map(|url| url.as_str()).collect::<Vec<_>>(),
            ["https://b.test/x.exe", "https://a.test/x.exe"]
        );
    }
}
