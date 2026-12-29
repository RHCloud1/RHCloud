/**
 * A node whose server has no IPv6 carries `[IPv4]` or `[v4]` in its panel name. The brackets are
 * the mark: a plain "IPV4" only says how this computer reaches the node. The same rule is in
 * `src-tauri/src/rhcloud/node_name.rs` and in the Android app.
 */
const MARK = /\s*[[【(（]\s*(?:ip)?v4\s*[\]】)）]\s*/gi

/** The name without the mark, for the screen. */
export const nodeDisplayName = (name: string) =>
  name.replace(MARK, ' ').trim() || name

export const isIpv4Only = (name: string) => name.search(MARK) >= 0
