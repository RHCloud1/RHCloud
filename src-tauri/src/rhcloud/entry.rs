//! The app's own way to the panel, for networks where the panel's domains are blocked.
//!
//! This repository is public, so what it consists of is not in here: the build passes it in
//! `RHCLOUD_ENTRY`, a JSON object with the fields of [`Config`]. Without it, and also while this
//! way doesn't work, every function answers `None` and the caller uses the panel's domains. Only
//! the interface of the panel and its shop is reachable through it, never the user's own traffic.

use crate::utils::network::{DEFAULT_USER_AGENT, HttpResponse, NetworkManager};
use clash_verge_logging::{Type, logging};
use futures::{StreamExt as _, stream::FuturesUnordered};
use parking_lot::Mutex;
use reqwest::{
    Client, Method, StatusCode,
    header::{HeaderMap, HeaderValue, USER_AGENT},
};
use serde_yaml_ng::{Mapping, Value};
use std::{
    net::{IpAddr, SocketAddr},
    sync::{
        LazyLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tauri::Url;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const RACE_TIMEOUT: Duration = Duration::from_secs(4);
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
const IDLE_TIMEOUT: Duration = Duration::from_secs(40);
const PAUSES: [Duration; 2] = [Duration::from_secs(60), Duration::from_secs(5 * 60)];

/// Answered by the network in front of the server, the server itself isn't asked.
const RACE_PATH: &str = "/cdn-cgi/trace";

/// Subscription links on these domains may be fetched through here.
const PANEL_DOMAINS: [&str; 2] = ["rhcloud.cc", "ffhy.uk"];

#[derive(serde::Deserialize)]
struct Config {
    /// Names of the server; the next one is only used when nothing answers for the one before.
    hosts: Vec<String>,
    /// Any of them serves `hosts`, so a polluted DNS doesn't matter.
    addresses: Vec<IpAddr>,
    /// The server ignores requests without this header.
    header: String,
    key: String,
}

static CONFIG: LazyLock<Option<Config>> = LazyLock::new(|| {
    let raw = option_env!("RHCLOUD_ENTRY").filter(|raw| !raw.trim().is_empty())?;
    match serde_json::from_str(raw) {
        Ok(config) => Some(config),
        Err(error) => {
            logging!(error, Type::Network, "unusable entry settings in this build: {error}");
            None
        }
    }
});

pub struct Request {
    pub method: Method,
    /// Starts with a slash.
    pub path: String,
    pub headers: HeaderMap,
    pub body: Option<String>,
    /// For the whole request, connecting included.
    pub timeout: Duration,
}

/// A client that is tied to the address that answered first.
#[derive(Clone)]
struct Link {
    id: u64,
    config: &'static Config,
    host: &'static str,
    client: Client,
}

struct Health {
    failures: usize,
    paused_until: Option<Instant>,
}

static LINK: tokio::sync::Mutex<Option<Link>> = tokio::sync::Mutex::const_new(None);
static LINK_ID: AtomicU64 = AtomicU64::new(0);
static HEALTH: Mutex<Health> = Mutex::new(Health {
    failures: 0,
    paused_until: None,
});

/// Sends a request that may be repeated.
pub async fn request(request: &Request) -> Option<HttpResponse> {
    let response = attempt(request).await?;
    is_answer(&response).then_some(response)
}

/// Sends `request` exactly once, over a connection on which `probe_path` has just been answered.
/// `None` means that nothing was sent. After an error it is unknown whether it arrived.
pub async fn request_once(request: &Request, probe_path: String) -> reqwest::Result<Option<HttpResponse>> {
    let probe = Request {
        method: Method::GET,
        path: probe_path,
        headers: HeaderMap::new(),
        body: None,
        timeout: PROBE_TIMEOUT,
    };
    if self::request(&probe).await.is_none() {
        return Ok(None);
    }
    let Some(link) = LINK.lock().await.clone() else {
        return Ok(None);
    };
    match send(&link, request).await {
        Ok(response) => Ok(Some(response)),
        Err(error) if error.is_connect() => {
            forget(&link).await;
            failed("the connection was lost before sending");
            Ok(None)
        }
        Err(error) => Err(error.without_url()),
    }
}

/// Fetches the subscription behind `url`, which may be on any of the panel's domains: only the path
/// matters. `None` for foreign links and for everything that isn't a usable profile.
pub async fn subscription(url: &Url, user_agent: Option<&str>, timeout: Duration) -> Option<HttpResponse> {
    let path = subscription_path(url)?;
    let user_agent = HeaderValue::from_str(user_agent.unwrap_or(DEFAULT_USER_AGENT)).ok()?;
    let response = attempt(&Request {
        method: Method::GET,
        path,
        headers: HeaderMap::from_iter([(USER_AGENT, user_agent)]),
        body: None,
        timeout,
    })
    .await?;
    if response.status().is_success() && is_profile(response.text()) {
        HEALTH.lock().failures = 0;
        return Some(response);
    }
    if is_gateway_error(response.status()) {
        failed("the entry can't reach the panel");
    }
    None
}

/// In TUN mode the core also gets this app's own connections. They stay direct, so that an expired
/// plan can still be renewed.
pub fn keep_direct(mut config: Mapping) -> Mapping {
    if let Some(entry) = CONFIG.as_ref()
        && let Ok(program) = std::env::current_exe()
        && let Some(program) = program.file_name().and_then(|name| name.to_str())
        && let Some(rule) = direct_rule(&entry.addresses, program)
        && let Some(Value::Sequence(rules)) = config.get_mut("rules")
    {
        rules.insert(0, Value::from(rule));
    }
    config
}

/// Addresses first, so that the core only has to look up the program for connections to them, and
/// without resolving the names of all the others.
fn direct_rule(addresses: &[IpAddr], program: &str) -> Option<String> {
    // These would end the rule early, and the core refuses the whole configuration then.
    if addresses.is_empty() || program.contains([',', '(', ')']) {
        return None;
    }
    let addresses = addresses
        .iter()
        .map(|address| {
            let bits = if address.is_ipv4() { 32 } else { 128 };
            format!("(IP-CIDR,{address}/{bits},no-resolve)")
        })
        .collect::<Vec<_>>()
        .join(",");
    Some(format!("AND,((OR,({addresses})),(PROCESS-NAME,{program})),DIRECT"))
}

fn subscription_path(url: &Url) -> Option<String> {
    let host = url.host_str()?;
    let known = PANEL_DOMAINS.iter().any(|domain| {
        host.strip_suffix(domain)
            .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
    });
    let path = url.path();
    if !known || !(path == "/api/v1/client/subscribe" || path.starts_with("/s/")) {
        return None;
    }
    Some(match url.query() {
        Some(query) => format!("{path}?{query}"),
        None => path.to_owned(),
    })
}

fn is_profile(text: &str) -> bool {
    serde_yaml_ng::from_str::<Mapping>(text.trim_start_matches('\u{feff}'))
        .is_ok_and(|profile| profile.contains_key("proxies") || profile.contains_key("proxy-providers"))
}

/// The panel answers in JSON, errors included; anything else comes from something in between.
fn is_answer(response: &HttpResponse) -> bool {
    let text = response.text().trim_start();
    if text.starts_with(['{', '[']) {
        HEALTH.lock().failures = 0;
        return true;
    }
    if is_gateway_error(response.status()) || !text.starts_with('<') {
        failed("no answer from the panel");
    }
    false
}

/// Something in front of the panel can't reach what is behind it.
const fn is_gateway_error(status: StatusCode) -> bool {
    matches!(status.as_u16(), 502 | 504 | 520..=530)
}

async fn attempt(request: &Request) -> Option<HttpResponse> {
    if paused() {
        return None;
    }
    let link = link().await?;
    match send(&link, request).await {
        Ok(response) => return Some(response),
        Err(error) => {
            forget(&link).await;
            if error.is_timeout() && !error.is_connect() {
                failed("no answer in time");
                return None;
            }
        }
    }
    // The address no longer works, for example after switching networks: look for another one, once.
    let link = self::link().await?;
    match send(&link, request).await {
        Ok(response) => Some(response),
        Err(_) => {
            forget(&link).await;
            failed("the connection keeps breaking");
            None
        }
    }
}

async fn send(link: &Link, request: &Request) -> reqwest::Result<HttpResponse> {
    let mut builder = link
        .client
        .request(request.method.clone(), format!("https://{}{}", link.host, request.path))
        .headers(request.headers.clone())
        .header(link.config.header.as_str(), link.config.key.as_str())
        .timeout(request.timeout);
    if let Some(body) = &request.body {
        builder = builder.body(body.clone());
    }
    let response = builder.send().await?;
    let status = response.status();
    let headers = response.headers().clone();
    Ok(HttpResponse::new(status, headers, response.text().await?.into()))
}

/// The address in use, or else the one that answers first now. Whoever asks meanwhile waits for it.
async fn link() -> Option<Link> {
    let config = CONFIG.as_ref()?;
    let mut slot = LINK.lock().await;
    if slot.is_none() && !paused() {
        for host in &config.hosts {
            if let Some(client) = race(config, host).await {
                *slot = Some(Link {
                    id: LINK_ID.fetch_add(1, Ordering::Relaxed),
                    config,
                    host,
                    client,
                });
                break;
            }
        }
        if slot.is_none() {
            failed("no address answered");
        }
    }
    slot.clone()
}

async fn forget(link: &Link) {
    let mut slot = LINK.lock().await;
    if slot.as_ref().is_some_and(|current| current.id == link.id) {
        *slot = None;
    }
}

/// Asks every address at once, and the one from the system's DNS as well.
async fn race(config: &Config, host: &str) -> Option<Client> {
    let tls = NetworkManager::build_static_webpki_tls_config().ok()?;
    let mut attempts = config
        .addresses
        .iter()
        .copied()
        .map(Some)
        .chain([None])
        .map(|address| {
            let tls = tls.clone();
            async move {
                let client = build_client(tls, host, address).ok()?;
                let response = client.get(format!("https://{host}{RACE_PATH}")).send().await.ok()?;
                // Read to the end, so that the connection can carry the next request.
                response.bytes().await.ok()?;
                Some(client)
            }
        })
        .collect::<FuturesUnordered<_>>();
    let first = async {
        while let Some(client) = attempts.next().await {
            if client.is_some() {
                return client;
            }
        }
        None
    };
    tokio::time::timeout(RACE_TIMEOUT, first).await.ok().flatten()
}

fn build_client(tls: rustls::ClientConfig, host: &str, address: Option<IpAddr>) -> reqwest::Result<Client> {
    let mut builder = Client::builder()
        .tls_backend_rustls()
        .tls_backend_preconfigured(tls)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        // Whether something may be sent again is decided here, not in the library.
        .retry(reqwest::retry::never())
        .connect_timeout(CONNECT_TIMEOUT)
        .pool_idle_timeout(IDLE_TIMEOUT);
    if let Some(address) = address {
        builder = builder.resolve(host, SocketAddr::new(address, 443));
    }
    builder.build()
}

fn paused() -> bool {
    HEALTH.lock().paused_until.is_some_and(|until| Instant::now() < until)
}

/// Not tried again for a while: waiting for a blocked entry would slow down every request.
fn failed(reason: &str) {
    let mut health = HEALTH.lock();
    let now = Instant::now();
    if health.paused_until.is_some_and(|until| now < until) {
        return;
    }
    let pause = PAUSES[health.failures.min(PAUSES.len() - 1)];
    health.paused_until = Some(now + pause);
    health.failures += 1;
    drop(health);
    logging!(
        warn,
        Type::Network,
        "own entry paused for {}s: {reason}",
        pause.as_secs()
    );
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "tests assert by panicking")]
mod tests {
    use super::{direct_rule, is_profile, subscription_path};
    use std::net::IpAddr;
    use tauri::Url;

    fn path_of(url: &str) -> Option<String> {
        subscription_path(&Url::parse(url).expect("valid url"))
    }

    #[test]
    fn only_subscriptions_of_the_panel_are_fetched_through_the_entry() {
        assert_eq!(
            path_of("https://www.rhcloud.cc/api/v1/client/subscribe?token=a&flag=meta").as_deref(),
            Some("/api/v1/client/subscribe?token=a&flag=meta")
        );
        assert_eq!(path_of("https://sys.ffhy.uk/s/token").as_deref(), Some("/s/token"));
        assert_eq!(path_of("https://rhcloud.cc/s/token").as_deref(), Some("/s/token"));
        assert_eq!(path_of("https://notrhcloud.cc/s/token"), None);
        assert_eq!(path_of("https://rhcloud.cc.example.com/s/token"), None);
        assert_eq!(path_of("https://www.rhcloud.cc/api/v1/user/info"), None);
    }

    #[test]
    fn only_a_profile_with_nodes_counts() {
        assert!(is_profile("\u{feff}port: 7890\nproxies: []\n"));
        assert!(is_profile("proxy-providers: {}\n"));
        assert!(!is_profile("{\"status\":\"fail\",\"message\":\"token is error\"}"));
        assert!(!is_profile("<html></html>"));
        assert!(!is_profile(""));
    }

    #[test]
    fn the_direct_rule_covers_only_this_program() {
        let addresses = [IpAddr::from([192, 0, 2, 1]), IpAddr::from([192, 0, 2, 2])];
        assert_eq!(
            direct_rule(&addresses, "RHCloud.exe").as_deref(),
            Some(
                "AND,((OR,((IP-CIDR,192.0.2.1/32,no-resolve),(IP-CIDR,192.0.2.2/32,no-resolve))),\
                 (PROCESS-NAME,RHCloud.exe)),DIRECT"
            )
        );
        assert_eq!(direct_rule(&addresses, "RHCloud (1).exe"), None);
        assert_eq!(direct_rule(&[], "RHCloud.exe"), None);
    }
}
