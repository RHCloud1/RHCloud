use super::{CmdResult, StringifyErr as _, coded_error};
use crate::{
    core::updater::DownloadEvent,
    rhcloud::{channel, entry, secrets, update},
};
use reqwest::{Method, header::HeaderMap};
use std::{collections::HashMap, time::Duration};
use tauri::{AppHandle, ipc::Channel};

#[derive(serde::Deserialize, specta::Type)]
pub struct EntryRequest {
    /// Path and query on the panel.
    path: String,
    headers: HashMap<String, String>,
    /// The request is a POST when there is one.
    body: Option<String>,
    timeout_ms: u32,
    /// For a request that must not happen twice: it goes out once, right after this was answered.
    probe_path: Option<String>,
    /// What the panel announced: names to reach the server by, and its own domains.
    entry_hosts: Vec<String>,
    panel_hosts: Vec<String>,
}

#[derive(serde::Serialize, specta::Type)]
pub struct EntryResponse {
    status: u16,
    body: String,
}

/// Asks the panel without using its domains. Null when that isn't possible at the moment.
#[tauri::command]
#[specta::specta]
pub async fn rhcloud_request(request: EntryRequest) -> CmdResult<Option<EntryResponse>> {
    if !request.path.starts_with('/') {
        return Ok(None);
    }
    entry::learn(request.entry_hosts, request.panel_hosts);
    let probe_path = request.probe_path;
    let request = entry::Request {
        method: if request.body.is_some() {
            Method::POST
        } else {
            Method::GET
        },
        path: request.path,
        headers: HeaderMap::try_from(&request.headers).stringify_err()?,
        body: request.body,
        timeout: Duration::from_millis(request.timeout_ms.into()),
    };
    let response = match probe_path {
        Some(probe_path) => entry::request_once(&request, probe_path)
            .await
            .map_err(|error| coded_error("RHCLOUD_UNCONFIRMED", error))?,
        None => entry::request(&request).await,
    };
    Ok(response.map(|response| EntryResponse {
        status: response.status().as_u16(),
        body: response.text().to_owned(),
    }))
}

#[tauri::command]
#[specta::specta]
pub async fn rhcloud_load_secrets() -> CmdResult<Option<String>> {
    tokio::task::spawn_blocking(secrets::load)
        .await
        .stringify_err()?
        .stringify_err()
}

#[tauri::command]
#[specta::specta]
pub async fn rhcloud_save_secrets(text: String) -> CmdResult {
    tokio::task::spawn_blocking(move || secrets::save(&text))
        .await
        .stringify_err()?
        .stringify_err()
}

/// Downloads and installs a newer version; the app is closed on the way. False when cancelled, with
/// `cancel_update_download`.
#[tauri::command]
#[specta::specta]
pub async fn rhcloud_install_update(
    app_handle: AppHandle,
    update_package: update::UpdatePackage,
    on_event: Channel<DownloadEvent>,
) -> CmdResult<bool> {
    update::install(&app_handle, update_package, |event| {
        let _ = on_event.send(event);
    })
    .await
    .stringify_err()
}

/// Opens an exchange where users buy USDT, which also works without a plan.
#[tauri::command]
#[specta::specta]
pub async fn rhcloud_open_exchange(app_handle: AppHandle, id: String) -> CmdResult {
    channel::open(&app_handle, &id).await.stringify_err()
}
