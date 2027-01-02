//! A way to the exchanges where users buy USDT, for those who have no working plan yet: a window of
//! its own whose requests to the exchanges go through a server that refuses everything else. Where
//! that server is and what it lets through is asked from [`entry`], so none of it is in here.
//!
//! The core does the connecting. It gets a local port that leads to this server only, whatever mode
//! the user has chosen, and the window uses that port for the exchanges' domains.

use super::entry::{self, Request};
use crate::{core::CoreManager, utils::dirs};
use anyhow::{Context as _, Result, bail};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use parking_lot::Mutex;
use reqwest::{Method, header::HeaderMap};
use serde_yaml_ng::{Mapping, Value};
use std::{net::Ipv4Addr, time::Duration};
use tauri::{AppHandle, Manager as _, Url, WebviewUrl, WebviewWindowBuilder};

const PATH: &str = "/app/channel";
/// Unlikely to be the name of anything in a profile. Not a node to choose, so lists leave it out.
pub const PROXY: &str = "rhcloud-channel";
const FETCH_TIMEOUT: Duration = Duration::from_secs(12);
const ATTEMPTS: usize = 3;
const PAUSE: Duration = Duration::from_secs(1);

/// What wry sets by itself when there are no other arguments.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

#[derive(Clone, PartialEq, serde::Deserialize)]
struct Settings {
    version: u32,
    domains: Vec<String>,
    exchanges: Vec<Exchange>,
    /// The server as a proxy of the core.
    mihomo: Mapping,
}

#[derive(Clone, PartialEq, serde::Deserialize)]
struct Exchange {
    id: String,
    name: String,
    /// Where to sign up.
    page: Url,
}

#[derive(Clone, PartialEq)]
struct Channel {
    settings: Settings,
    port: u16,
}

static CHANNEL: Mutex<Option<Channel>> = Mutex::new(None);
/// Opening takes a few seconds, and each exchange has only one window.
static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Adds the channel to the core's configuration once the window has been opened.
pub fn apply(config: Mapping) -> Mapping {
    let channel = CHANNEL.lock().clone();
    match channel {
        Some(channel) => add(config, &channel),
        None => config,
    }
}

fn add(mut config: Mapping, channel: &Channel) -> Mapping {
    let mut proxy = channel.settings.mihomo.clone();
    proxy.insert("name".into(), PROXY.into());
    push(&mut config, "proxies", proxy);

    let mut listener = Mapping::new();
    listener.insert("name".into(), PROXY.into());
    listener.insert("type".into(), "mixed".into());
    listener.insert("listen".into(), "127.0.0.1".into());
    listener.insert("port".into(), channel.port.into());
    // Before modes and rules, which are about the user's own nodes.
    listener.insert("proxy".into(), PROXY.into());
    push(&mut config, "listeners", listener);
    config
}

fn push(config: &mut Mapping, key: &str, item: Mapping) {
    let list = config
        .entry(key.into())
        .or_insert_with(|| Value::Sequence(Vec::new()));
    if !list.is_sequence() {
        *list = Value::Sequence(Vec::new());
    }
    if let Value::Sequence(list) = list {
        list.push(item.into());
    }
}

/// Shows the page of an exchange. A window that is already there only comes to the front.
pub async fn open(app: &AppHandle, id: &str) -> Result<()> {
    let _guard = OPENING.lock().await;
    let label = format!("channel-{id}");
    if let Some(window) = app.get_webview_window(&label) {
        window.unminimize()?;
        window.show()?;
        window.set_focus()?;
        return Ok(());
    }
    let settings = fetch().await?;
    let exchange = settings
        .exchanges
        .iter()
        .find(|exchange| exchange.id == id)
        .cloned()
        .context("unknown exchange")?;
    let known = CHANNEL.lock().clone();
    let port = match &known {
        Some(channel) => channel.port,
        None => free_port()?,
    };
    let channel = Channel { settings, port };
    if known.as_ref() != Some(&channel) || !answers(port).await {
        *CHANNEL.lock() = Some(channel.clone());
        if let Err(error) = reload(port).await {
            // The next change of the configuration must not fail because of this.
            *CHANNEL.lock() = None;
            return Err(error);
        }
    }
    let arguments = format!(
        "{BROWSER_ARGS} --proxy-pac-url=data:application/x-ns-proxy-autoconfig;base64,{}",
        STANDARD.encode(proxy_script(&channel)?)
    );
    WebviewWindowBuilder::new(app, label, WebviewUrl::External(exchange.page))
        .title(exchange.name)
        .inner_size(1100.0, 760.0)
        .center()
        // A browser of its own: windows with different arguments can't share one.
        .data_directory(dirs::app_home_dir()?.join("channel-web").join(id))
        .additional_browser_args(&arguments)
        .build()?;
    Ok(())
}

async fn fetch() -> Result<Settings> {
    let response = entry::request(&Request {
        method: Method::GET,
        path: PATH.into(),
        headers: HeaderMap::new(),
        body: None,
        timeout: FETCH_TIMEOUT,
    })
    .await
    .context("no answer")?;
    parse(response.text())
}

fn parse(text: &str) -> Result<Settings> {
    let settings: Settings = serde_json::from_str(text)?;
    if settings.version != 1 || settings.domains.is_empty() || !all_https(&settings.exchanges) {
        bail!("unusable settings");
    }
    Ok(settings)
}

fn all_https(exchanges: &[Exchange]) -> bool {
    exchanges.iter().all(|exchange| exchange.page.scheme() == "https")
}

fn free_port() -> Result<u16> {
    let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

/// Something else may be changing the configuration at the same moment, hence the attempts.
async fn reload(port: u16) -> Result<()> {
    let mut result = Ok(());
    for attempt in 0..ATTEMPTS {
        if attempt > 0 {
            tokio::time::sleep(PAUSE).await;
        }
        result = CoreManager::global().update_config_checked().await;
        if result.is_ok() && answers(port).await {
            return Ok(());
        }
    }
    result?;
    bail!("the core doesn't listen on the port")
}

async fn answers(port: u16) -> bool {
    tokio::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await.is_ok()
}

/// Everything that isn't the exchanges', such as captchas, loads as in any other browser.
fn proxy_script(channel: &Channel) -> Result<String> {
    let domains = serde_json::to_string(&channel.settings.domains)?;
    Ok(format!(
        "function FindProxyForURL(url,host){{var d={domains};host=host.toLowerCase();\
         for(var i=0;i<d.length;i++)if(host===d[i]||dnsDomainIs(host,'.'+d[i]))return 'PROXY 127.0.0.1:{}';\
         return 'DIRECT'}}",
        channel.port
    ))
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "tests assert by panicking")]
mod tests {
    use super::*;

    const TEXT: &str = r#"{"version":1,"domains":["a.test"],
        "exchanges":[{"id":"a","name":"A","package":"test.a","page":"https://a.test/x"}],
        "mihomo":{"name":"other","type":"anytls","server":"192.0.2.1","port":1}}"#;

    #[test]
    fn the_port_leads_to_this_server_only() {
        let channel = Channel {
            settings: parse(TEXT).expect("usable"),
            port: 4321,
        };
        let profile: Mapping = serde_yaml_ng::from_str("proxies: [{name: a}]\nmode: global").expect("valid yaml");
        let expected: Mapping = serde_yaml_ng::from_str(
            "proxies: [{name: a}, {name: rhcloud-channel, type: anytls, server: 192.0.2.1, port: 1}]\n\
             mode: global\n\
             listeners: [{name: rhcloud-channel, type: mixed, listen: 127.0.0.1, port: 4321, proxy: rhcloud-channel}]",
        )
        .expect("valid yaml");
        assert_eq!(add(profile, &channel), expected);
        // Without a profile there are no lists yet.
        assert!(add(Mapping::new(), &channel).contains_key("proxies"));
    }

    #[test]
    fn unusable_answers_are_turned_down() {
        assert!(parse("<html>").is_err());
        assert!(parse(&TEXT.replace("\"version\":1", "\"version\":2")).is_err());
        assert!(parse(&TEXT.replace("[\"a.test\"]", "[]")).is_err());
        assert!(parse(&TEXT.replace("https://", "http://")).is_err());
    }
}
