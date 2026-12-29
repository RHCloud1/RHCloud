//! A node whose server has no IPv6 carries `[IPv4]` or `[v4]` in its panel name. The brackets are
//! the mark: a plain "IPV4" only says how this computer reaches the node. The same rule is in
//! `src/rhcloud/node-name.ts` and in the Android app.

use regex::Regex;
use std::sync::LazyLock;

static MARK: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?i)\s*[\[【(（]\s*(?:ip)?v4\s*[\]】)）]\s*").ok());

/// The name without the mark, for the screen.
pub fn display(name: &str) -> String {
    let shown = MARK
        .as_ref()
        .map_or_else(|| name.into(), |mark| mark.replace_all(name, " "));
    let shown = shown.trim();
    if shown.is_empty() { name } else { shown }.to_owned()
}

/// `wanted` in `names`, also when the mark was added or removed since it was picked.
pub fn find<'a>(names: &'a [String], wanted: &str) -> Option<&'a str> {
    let shown = display(wanted);
    names
        .iter()
        .find(|name| *name == wanted)
        .or_else(|| names.iter().find(|name| display(name) == shown))
        .map(String::as_str)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_only_a_mark_in_brackets() {
        for name in [
            "Dallas-UDP [v4]",
            "Dallas-UDP[IPv4]",
            "Dallas-UDP【IPV4】",
            "Dallas-UDP（ipv4）",
        ] {
            assert_eq!(display(name), "Dallas-UDP");
        }
        for name in ["L.A.-TCP-IPV4", "Dallas [v6]", "[v4]"] {
            assert_eq!(display(name), name);
        }
    }

    #[test]
    fn finds_a_node_after_the_mark_was_added() {
        let names = ["L.A.-TCP-IPV4".to_owned(), "Dallas-UDP [v4]".to_owned()];
        assert_eq!(find(&names, "Dallas-UDP"), Some("Dallas-UDP [v4]"));
        assert_eq!(find(&names, "Dallas-UDP [v4]"), Some("Dallas-UDP [v4]"));
        assert_eq!(find(&names, "Frankfurt-UDP"), None);
    }
}
