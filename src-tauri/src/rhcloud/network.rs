//! Rules this app adds to the core's configuration; the panel's template stays as it is.

use serde_yaml_ng::{Mapping, Value};

/// Names that only the local network's own DNS knows.
const LAN_NAMES: &[&str] = &["+.lan", "+.local", "+.home.arpa", "+.localdomain"];

pub fn apply(config: Mapping) -> Mapping {
    resolve_lan_names(send_names_instead_of_ipv6(config))
}

/// A server without IPv6 can't reach the IPv6 address an app has looked up by itself. The core
/// reads the website's name from the connection and sends that instead, so that the server picks
/// an address it can reach. Connections through the core's own DNS carry the name already.
fn send_names_instead_of_ipv6(mut config: Mapping) -> Mapping {
    if config.contains_key("sniffer") {
        return config;
    }
    let ports = |ports: &[&str]| {
        let mut sniff = Mapping::new();
        sniff.insert("ports".into(), strings(ports));
        Value::Mapping(sniff)
    };
    let mut sniff = Mapping::new();
    sniff.insert("TLS".into(), ports(&["443", "8443"]));
    sniff.insert("QUIC".into(), ports(&["443", "8443"]));
    sniff.insert("HTTP".into(), ports(&["80", "8080-8880"]));

    let mut sniffer = Mapping::new();
    sniffer.insert("enable".into(), true.into());
    sniffer.insert("parse-pure-ip".into(), true.into());
    sniffer.insert("force-dns-mapping".into(), false.into());
    sniffer.insert("override-destination".into(), true.into());
    // IPv4 works everywhere, and local addresses are not proxied.
    sniffer.insert(
        "skip-dst-address".into(),
        strings(&["0.0.0.0/0", "::1/128", "fc00::/7", "fe80::/10"]),
    );
    sniffer.insert("sniff".into(), sniff.into());
    config.insert("sniffer".into(), sniffer.into());
    config
}

/// Otherwise these names get a made-up address, and public DNS servers are asked for the real one.
fn resolve_lan_names(mut config: Mapping) -> Mapping {
    let Some(Value::Mapping(dns)) = config.get_mut("dns") else {
        return config;
    };
    // In the other modes the filter means something else.
    if dns
        .get("fake-ip-filter-mode")
        .and_then(Value::as_str)
        .unwrap_or("blacklist")
        == "blacklist"
    {
        let filter = dns
            .entry("fake-ip-filter".into())
            .or_insert_with(|| Value::Sequence(Vec::new()));
        if filter.is_null() {
            *filter = Value::Sequence(Vec::new());
        }
        if let Value::Sequence(filter) = filter {
            for &name in LAN_NAMES {
                let name = Value::from(name);
                if !filter.contains(&name) {
                    filter.push(name);
                }
            }
        }
    }
    let policy = dns
        .entry("nameserver-policy".into())
        .or_insert_with(|| Value::Mapping(Mapping::new()));
    if policy.is_null() {
        *policy = Value::Mapping(Mapping::new());
    }
    if let Value::Mapping(policy) = policy {
        for &name in LAN_NAMES {
            policy.entry(name.into()).or_insert_with(|| "system".into());
        }
    }
    config
}

fn strings(items: &[&str]) -> Value {
    Value::Sequence(items.iter().map(|&item| Value::from(item)).collect())
}

#[cfg(test)]
#[allow(clippy::expect_used, reason = "tests assert by panicking")]
mod tests {
    use super::*;

    fn mapping(yaml: &str) -> Mapping {
        serde_yaml_ng::from_str(yaml).expect("valid yaml")
    }

    #[test]
    fn looks_for_names_only_behind_ipv6_addresses() {
        let config = apply(mapping("mode: rule"));
        let sniffer = config.get("sniffer").and_then(Value::as_mapping).expect("sniffer");
        assert_eq!(sniffer.get("enable"), Some(&Value::from(true)));
        assert_eq!(sniffer.get("override-destination"), Some(&Value::from(true)));
        let skipped = sniffer
            .get("skip-dst-address")
            .and_then(Value::as_sequence)
            .expect("list");
        assert!(skipped.contains(&Value::from("0.0.0.0/0")));
    }

    #[test]
    fn a_profile_with_its_own_settings_keeps_them() {
        let config = apply(mapping(
            "sniffer: {enable: false}\ndns: {fake-ip-filter: [+.lan, a.test], nameserver-policy: {+.lan: 10.0.0.1}}",
        ));
        assert_eq!(config.get("sniffer"), Some(&Value::from(mapping("enable: false"))));
        assert_eq!(
            config.get("dns"),
            Some(&Value::from(mapping(
                "fake-ip-filter: [+.lan, a.test, +.local, +.home.arpa, +.localdomain]\n\
                 nameserver-policy: {+.lan: 10.0.0.1, +.local: system, +.home.arpa: system, +.localdomain: system}"
            )))
        );
    }

    #[test]
    fn lan_names_are_asked_from_the_local_network() {
        let config = apply(mapping(
            "dns: {enable: true, fake-ip-filter: null, nameserver-policy: null}",
        ));
        let dns = config.get("dns").and_then(Value::as_mapping).expect("dns");
        assert_eq!(dns.get("fake-ip-filter"), Some(&strings(LAN_NAMES)));
        let policy = dns
            .get("nameserver-policy")
            .and_then(Value::as_mapping)
            .expect("policy");
        assert!(
            LAN_NAMES
                .iter()
                .all(|&name| policy.get(name) == Some(&Value::from("system")))
        );

        let listed = apply(mapping(
            "dns: {fake-ip-filter-mode: whitelist, fake-ip-filter: [a.test]}",
        ));
        let dns = listed.get("dns").and_then(Value::as_mapping).expect("dns");
        assert_eq!(dns.get("fake-ip-filter"), Some(&strings(&["a.test"])));
    }

    #[test]
    fn applies_once() {
        let once = apply(mapping("dns: {enable: true}"));
        assert_eq!(apply(once.clone()), once);
    }
}
